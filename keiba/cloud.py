"""Cloudflareの中で、結果の取り込み・予想・公開までを1回で行う（Workers Builds が、時刻の合図と、GitHubへのpushで動かす）。

- 過去の成績・モデル・予想は、Cloudflare KV（非公開の保存場所）に置く。動くたびに取り出し、変わったものだけを戻す。
- 新しい結果も、これから走るレースも、コードの変更もなければ、何もせずに終わる。
- 取得の決まりは download.py と同じ（1件ずつ、3秒以上空ける。403 / 429 なら止める）。

使い方:
    python -m keiba.cloud run                # Cloudflareで動く処理。手元で試すときは --dry を付けると、保存と公開をしない
    python -m keiba.cloud check              # 予行。計算が動くかを、保存も公開もせずに確かめる
    python -m keiba.cloud night              # 夜の学習を1つ進める（study.py）
    uv run python -m keiba.cloud send        # 手元のデータ一式を送る。最初の1回と、モデルを学習し直したとき
    uv run python -m keiba.cloud bring       # Cloudflareが取り込んだ原本と予想を、手元へ写す
"""

import argparse
import gzip
import hashlib
import io
import json
import os
import resource
import secrets
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from datetime import datetime, timedelta
from pathlib import Path

import pandas as pd

from keiba import backfill, download, export, forecast, parse, rivals, snapshot, stats, study, table, upcoming, update, videos
from keiba.jraen import FetchBlocked
from keiba.nar import daily
from keiba.paths import DATA_DIR, RAW_DIR, ROOT

SPACE = "39f461b368b541f3b04542dd4eb80883"  # KV の番号。秘密の値ではない
PART = 24 * 1024 * 1024  # KV に入る1件の大きさは25MBまで
GROUPS = {  # 変わる頻度ごとに、まとめて置く
    "tables": ["races.parquet", "runners.parquet", "payouts.parquet", "laps.parquet", "predictions_past.parquet"],
    "forecasts": ["predictions"],
    "models": ["models"],
    "rivals": ["rivals"],  # 改良案（keiba/rivals.py）
    "live": ["live"],  # 直前オッズの記録（server/raceday.js）
    "nar": ["nar/site", "nar/live", "nar/web"],  # 地方競馬（keiba/nar/daily.py）
    "pages": ["pages"],  # 画面用に書き出したもの
    "still": ["improve4_dev.parquet", "looks.json", "stable.key", "web"],
}


class Store:
    """KV の読み書き。wrangler を通すので、手元でもCloudflareでも、そのときのログインで動く。"""

    def _run(self, *args: str, **more) -> subprocess.CompletedProcess:
        return subprocess.run(["npx", "wrangler", "kv", "key", *args, "--namespace-id", SPACE, "--remote"], cwd=ROOT, check=True, stdout=subprocess.PIPE, **more)

    def get(self, key: str) -> bytes:
        for wait in (3, 10, None):  # 一時的な失敗で、ないとみなさない
            try:
                return self._run("get", key, stderr=subprocess.PIPE).stdout
            except subprocess.CalledProcessError as e:
                if b" - 404" in (e.stderr or b""):  # ないときは、待たない
                    raise
                print(f"{key} を読めない: {(e.stderr or b'').decode(errors='replace')[-300:]}", flush=True)
                if wait is None:
                    raise
                time.sleep(wait)

    def put(self, key: str, value: bytes) -> None:
        with tempfile.NamedTemporaryFile() as f:
            f.write(value)
            f.flush()
            self._run("put", key, "--path", f.name)

    def delete(self, key: str) -> None:
        self._run("delete", key)


def files(names: list[str], base: Path) -> list[Path]:
    found = [base / n for n in names]
    return sorted(p for f in found for p in (f.rglob("*") if f.is_dir() else [f]) if p.is_file() and p.name not in (".DS_Store", "nets.pt"))


def pack(paths: list[Path], base: Path) -> bytes:
    """中身が同じなら、いつ作っても同じバイト列になる。"""
    out = io.BytesIO()
    with gzip.GzipFile(fileobj=out, mode="wb", compresslevel=6, mtime=0) as zipped, tarfile.open(fileobj=zipped, mode="w") as tar:
        for path in paths:
            info = tarfile.TarInfo(str(path.relative_to(base)))
            info.size = path.stat().st_size
            tar.addfile(info, io.BytesIO(path.read_bytes()))
    return out.getvalue()


def unpack(blob: bytes, base: Path) -> None:
    with tarfile.open(fileobj=io.BytesIO(blob)) as tar:
        tar.extractall(base, filter="data")


def names(blob: bytes) -> list[str]:
    return [f"blob/{hashlib.sha256(blob).hexdigest()[:24]}/{i}" for i in range(-(-len(blob) // PART))]


def upload(store, blob: bytes) -> list[str]:
    """中身から決まる名前で置く。途中で止まっても、前の一式は壊れない。"""
    keys = names(blob)
    for i, key in enumerate(keys):
        store.put(key, blob[i * PART:(i + 1) * PART])
    return keys


def fetch(store, keys: list[str]) -> bytes:
    blob = b"".join(store.get(k) for k in keys)
    if hashlib.sha256(blob).hexdigest()[:24] != keys[0].split("/")[1]:
        raise SystemExit("保存した一式が壊れている")
    return blob


def load(store) -> dict:
    return json.loads(store.get("manifest"))


def save(store, manifest: dict, groups: list[str], base: Path = DATA_DIR) -> dict:
    """groups を送り、最後に目録を差し替える。使わなくなった分は、そのあとで消す。"""
    old = [k for g in groups for k in manifest["groups"].get(g, [])]
    for g in groups:
        blob = pack(files(GROUPS[g], base), base)
        if manifest["groups"].get(g, ["blob//0"])[0].split("/")[1] != hashlib.sha256(blob).hexdigest()[:24]:
            manifest["groups"][g] = upload(store, blob)
            print(f"{g} を保存 {len(blob) / 1e6:.1f}MB", flush=True)
    store.put("manifest", json.dumps(manifest).encode())
    used = {k for keys in manifest["groups"].values() for k in keys}
    for key in old:
        if key not in used:
            store.delete(key)
    return manifest


def target(now: datetime) -> str | None:
    """予想を出す開催日。夜は翌日、朝は当日。オッズが載っていない時間帯は出さない。"""
    if now.hour >= snapshot.EVE_HOUR:
        return f"{now + timedelta(days=1):%Y%m%d}"
    return f"{now:%Y%m%d}" if (6, 0) <= (now.hour, now.minute) <= (9, 30) else None


def take_results(client, wanted: list[str], now: datetime) -> None:
    """結果を表に足す。取れないレースがあれば、何も足さずに止まる。

    途中で中止になったレースは、いつまでも取れない。2日たっても取れないものは、中止とみなして先へ進む。
    """
    for day in wanted:
        saved, bad = download.fetch_day(client, day)
        print(f"{day} 保存{saved} 失敗{bad}", flush=True)
        if bad and (not saved or now < datetime.strptime(day, "%Y%m%d") + timedelta(days=2)):
            raise SystemExit(f"取れなかったレースが{bad}件ある。次の回にやり直す")
    if paths := sorted(p for d in wanted for p in (RAW_DIR / d).glob("*.html.gz")):
        parse.add(paths)


def take_cards(client, day: str) -> bool:
    """出馬表と、いまの単勝オッズを取る。"""
    recorder = snapshot.Recorder(client)
    refs = recorder.refs(day)
    for ref in refs:
        recorder.fetch(ref, "eve" if datetime.now() < datetime.strptime(day, "%Y%m%d") else "morning")
    print(f"{day} の出馬表 {recorder.saved}/{len(refs)}", flush=True)
    return recorder.saved > 0


def take_live(store, days: list[str]) -> bool:
    """直前オッズの記録を、1日1ファイルで残す。記録のない日（拒否された日、始める前の日）は、そのまま進む。"""
    folder, found = DATA_DIR / "live", False
    for day in map(upcoming.dashed, days):
        try:
            kept = store.get(f"odds/{day}")
        except subprocess.CalledProcessError:
            print(f"{day} の直前オッズの記録はない", flush=True)
            continue
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f"{day}.json").write_bytes(kept)
        found = True
        print(f"{day} の直前オッズ {sum(map(len, json.loads(kept)['log'].values()))}件", flush=True)
    return found


def predict(day: str | None, results: bool) -> None:
    """表の作り直しは重いので、終わったレースの予想と、これから走るレースの予想を、1回の計算で済ませる。"""
    past = table.load()
    card = upcoming.entries(upcoming.latest_cards(day), past[0]) if day else None
    if card and card[0].empty:
        card = None
    if not card and not results:
        return
    ids = set(card[0]["race_id"]) if card else set()
    frame = table.build(*past, card, only=ids | (backfill.missing(past[0]) if results else set()))
    if results:
        backfill.add(frame[~frame["race_id"].isin(ids)])
    if card:
        rows = frame[frame["race_id"].isin(ids)].reset_index(drop=True)
        folder = forecast.folder_for(upcoming.dashed(day), min(ids))
        upcoming.keep(day, *card, upcoming.told(rows, upcoming.dashed(day), folder))


def explain_last() -> bool:
    """ほかに計算がない回に、最後に出した予想へ理由を付ける。失敗しても、更新は続ける。"""
    try:
        return upcoming.explain_last()
    except Exception as e:
        print(f"理由は付けずに進む: {type(e).__name__}: {e}", flush=True)
        return False


def shell(*args: str) -> None:
    subprocess.run(args, cwd=ROOT, check=True)


ODD = "地方のデータに問題がある"


def sound() -> bool:
    """公開の前の点検。中央のデータがおかしければ、ここで止まり、前の版が公開されたまま残る。地方だけの問題なら False を返して続ける。"""
    code = subprocess.run(["node", "scripts/check-data.mjs", str(export.WEB_DATA)], cwd=ROOT).returncode
    if code not in (0, 3):
        raise SystemExit("データの点検に通らないので、公開しない")
    return code == 0


def publish(changed: set | None) -> bool:
    """画面用に書き出す。changed は書き直す開催日で、None なら全部。地方のデータに問題があれば False を返す。

    実績とペースは、過去の検証から作った動かない数字なので、保存してあるものを使う。
    """
    export.WEB_DATA.mkdir(parents=True, exist_ok=True)
    for folder in ("pages", "web"):
        for path in (DATA_DIR / folder).glob("*.json"):
            shutil.copy(path, export.WEB_DATA / path.name)
    export.main(changed)
    for path in (DATA_DIR / "nar" / "web").glob("*.json"):
        shutil.copy(path, export.WEB_DATA / path.name)
    shell("node", "scripts/forward.mjs")  # 発走前に出した予想と買い目の採点
    good = sound()
    shutil.rmtree(DATA_DIR / "pages", ignore_errors=True)
    shutil.copytree(export.WEB_DATA, DATA_DIR / "pages", ignore=shutil.ignore_patterns("nar-*"))  # 地方の分は nar/web に持つ
    return good


def local(store, manifest: dict, now: datetime) -> bool:
    """地方競馬の朝の更新。ここで失敗しても、中央の更新は続ける。次の朝にやり直す。"""
    try:
        return daily.update(store, manifest, now)
    except Exception as e:
        print(f"地方の更新に失敗した: {type(e).__name__}: {e}", flush=True)
        manifest["nar"]["day"] = f"{now:%Y-%m-%d}"
        return False


def homework(store, manifest: dict, days: list[str] | None, now: datetime, trouble: list[str]) -> None:
    """夜の学習（study.py）ですることが残っているかを調べ、残っていれば夜に起こしてもらう。ここで失敗しても、毎日の更新は済んでいる。"""
    if days is None:
        return
    try:
        trouble += study.plan(store, manifest, days, now)
    except Exception as e:
        trouble.append("夜の学習の予定を立てられない")
        print(f"夜の学習の予定を立てられない: {type(e).__name__}: {e}", flush=True)


def beat(store, ok: bool, trouble: list[str]) -> None:
    """動いた時刻と、うまくいかなかったことを残す。サイトの /health が出し、毎日の見張り（scripts/watch.mjs）が読む。誰でも見られるので、細かい理由は書かない。"""
    try:
        store.put("health", json.dumps({"at": f"{datetime.now():%Y-%m-%dT%H:%M:%S}+09:00", "ok": ok and not trouble, "trouble": trouble}, ensure_ascii=False).encode())
    except Exception as e:
        print(f"動いた時刻を残せない: {type(e).__name__}: {e}", flush=True)


def watched(store) -> int:
    """run を動かし、終わり方を残す。夜の合図で起きた回は、代わりに学習を1つ進める。"""
    trouble: list[str] = []
    try:
        now, commit = datetime.now(), os.environ.get("WORKERS_CI_COMMIT_SHA", "")
        if now.hour in study.HOURS:
            manifest = load(store)
            if study.due(manifest, now, commit):
                return study.night(store, now)
            if not study.once(store, manifest, now, commit):  # 公開のやり直しを、夜の間じゅうくり返さない
                print("この版の公開は、今夜すでに試した", flush=True)
                return 0
        status = run(store, False, trouble)
    except BaseException:
        beat(store, False, [*trouble, "更新が途中で止まった"])
        raise
    beat(store, status == 0, trouble if status == 0 else [*trouble, "取得を拒否された"])
    return status


def run(store, dry: bool, trouble: list[str] | None = None) -> int:
    trouble = [] if trouble is None else trouble
    now, commit = datetime.now(), os.environ.get("WORKERS_CI_COMMIT_SHA", "")
    manifest = load(store)
    if manifest.get("odd"):  # 前に公開した地方のデータの問題。次に公開して直るまで、知らせ続ける
        trouble.append(ODD)
    again = manifest.get("waiting") or (bool(commit) and commit != manifest.get("commit"))  # 前回の公開が終わっていないか、コードが変わった
    results: list[str] = []
    day, status, client, days = None, 0, None, None
    try:
        client, days = update.connect(update.years(now))
        export.CALENDAR.write_text(json.dumps(days))  # 「次の開催日」を画面に出すため
        results = [d for d in update.finished(days, now) if d > manifest["until"]]
        day = target(now)
        day = day if day in days and day > (results or [manifest["until"]])[-1] else None
    except FetchBlocked as e:
        print(f"取得を拒否された: {e}", flush=True)
        status = 2
    old = manifest.get("films", {})  # レースの映像。{レースの番号: {id, name, grade}}
    films = videos.update(old, f"{now - timedelta(days=14):%Y%m%d}")
    films = old if films is None else films
    filmed = {r[:8] for r in {**old, **films} if old.get(r) != films.get(r)}  # 映像が付いた日と、消えた日
    away = not dry and daily.due(manifest, now)
    if not (results or day or again or filmed or away):
        print("変わったことはない")
        if not dry:
            homework(store, manifest, days, now, trouble)
        return status
    for name, keys in manifest["groups"].items():
        try:
            unpack(fetch(store, keys), DATA_DIR)
        except (SystemExit, subprocess.CalledProcessError) as e:
            if name != "rivals":
                raise
            print(f"改良案を読めない: {e}", flush=True)  # なくても、もとの予想で続けられる
            trouble.append("改良案を読めない")
    asked, away = away, away and local(store, manifest, now)
    if asked and not away:
        trouble.append("地方の更新に失敗した")
    try:
        take_results(client, results, now)
        if day and not take_cards(client, day):
            trouble.append("中央の出馬表を取れない")
            day = None
    except FetchBlocked as e:  # 途中で拒否されたら、取得はそこでやめ、いまある分だけで続ける
        print(f"取得を拒否された: {e}", flush=True)
        results, day, status = [], None, 2
    if not (results or day or again or filmed or away):
        if asked:
            save(store, manifest, [])
        if not dry:
            homework(store, manifest, days, now, trouble)
        return status
    export.FILMS.write_text(json.dumps(films, ensure_ascii=False))
    live = take_live(store, results)
    rivals.TROUBLE.clear()
    predict(day, bool(results))
    if rivals.TROUBLE:
        trouble.append("改良案の一部を使えない")
    told = bool(again) and not (day or results) and explain_last()
    fame = any(films.get(r, old.get(r))["grade"] == "G1" for r in {**old, **films} if r[:8] in filmed)  # 名レースの一覧も変わる
    changed = None if again or fame or not manifest["groups"].get("pages") else {upcoming.dashed(d) for d in [*results, *([day] if day else []), *filmed]}
    if dry:
        publish(changed)
        return status
    if results:
        manifest["until"] = results[-1]
    for d in results:  # 原本は、手元へ写すために残す
        manifest.setdefault("raw", {})[d] = upload(store, pack(sorted((RAW_DIR / d).glob("*")), DATA_DIR))
    manifest["films"] = films
    manifest["waiting"] = True  # 公開まで終わらなければ、次の回に公開からやり直す
    save(store, manifest, [*(["tables"] if results else []), *(["forecasts"] if day or told else []), *(["live"] if live else []), *(["nar"] if away else [])])
    trouble[:] = [v for v in trouble if v != ODD]
    manifest["odd"] = not publish(changed)
    if manifest["odd"]:
        trouble.append(ODD)
    trouble += stats.TROUBLE
    shell("npm", "run", "deploy")
    manifest |= {"waiting": False, "commit": commit or manifest.get("commit")}
    save(store, manifest, ["pages", *(["nar"] if away else [])])  # 地方は、採点の控え（scored.json）が増えている
    print(f"公開した。結果 {results}、予想 {day}", flush=True)
    homework(store, manifest, days, now, trouble)
    return status


def check(store) -> None:
    """予行。最後の開催日の1レースを取り直し、その日の予想を計算し直して、保存してある予想と比べる。保存も公開もしない。"""
    begun, manifest = time.time(), load(store)
    for keys in manifest["groups"].values():
        unpack(fetch(store, keys), DATA_DIR)
    client, days = update.connect(update.years(datetime.now()))
    refs = client.fetch_race_refs(manifest["until"])
    print(f"日程{len(days)}日、{manifest['until']} は{len(refs)}レース、結果のページ {download.valid(client.fetch_race_result_html(refs[0]))}", flush=True)
    past = table.load()
    ids = set(past[0].loc[past[0]["date"] == upcoming.dashed(manifest["until"]), "race_id"])
    frame = table.build(*past, only=ids)
    pred = forecast.predict(frame, forecast.folder_for(frame["date"].min(), min(ids)))
    both = pred.merge(pd.read_parquet(backfill.OUT), on=table.KEYS, suffixes=("", "_kept"))
    most = max(resource.getrusage(w).ru_maxrss for w in (resource.RUSAGE_SELF, resource.RUSAGE_CHILDREN)) / (1e9 if sys.platform == "darwin" else 1e6)  # 単位が、Macではバイト、LinuxではKB
    print(f"{len(both)}/{len(pred)}頭 予想の差の最大{(both['edge'] - both['edge_kept']).abs().max():.1e} {time.time() - begun:.0f}秒 1つの処理のメモリ最大{most:.1f}GB", flush=True)


def send(store, first: bool = False) -> None:
    """手元のデータ一式を送る。馬主の番号を作る鍵（stable.key）は送らず、Cloudflare側の鍵を別に持つ。"""
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp)
        for name in GROUPS["tables"] + ["looks.json"]:
            shutil.copy(DATA_DIR / name, base / name)
        shutil.copytree(DATA_DIR / "predictions", base / "predictions")
        quarter = forecast.quarter_of(f"{datetime.now():%Y-%m-%d}")
        for folder in sorted(forecast.MODELS.glob("20*Q*"))[-3:]:
            if not (folder / "nets.npz").exists():
                subprocess.run([sys.executable, "-m", "keiba.light", folder.name], cwd=ROOT, check=True)
            shutil.copytree(folder, base / "models" / folder.name)
        pred = pd.read_parquet(export.PRED, columns=["race_id", "horse_no", "p_market", export.MODEL])
        pred[pred[export.MODEL].notna()].to_parquet(base / "improve4_dev.parquet", index=False)
        (base / "web").mkdir()
        for name in ("record.json", "pace.json"):
            shutil.copy(export.WEB_DATA / name, base / "web" / name)
        if first:
            manifest = {"groups": {}}
            (base / "stable.key").write_bytes(secrets.token_bytes(32))
        else:  # 読めないときは止まる。初めてとみなして続けると、いまの状態を消してしまう
            manifest = load(store)
            with tarfile.open(fileobj=io.BytesIO(fetch(store, manifest["groups"]["still"]))) as tar:
                (base / "stable.key").write_bytes(tar.extractfile("stable.key").read())
        held = max(p.parent.name for p in RAW_DIR.glob("2*/*.html.gz"))
        if manifest.get("until", "") > held:
            raise SystemExit(f"Cloudflareの方が新しい（{manifest['until']}）。先に bring で手元へ写し、表を作り直す")
        manifest["trained"] = sorted(p.name for p in (base / "models").iterdir())
        save(store, manifest | {"until": held, "waiting": True}, [g for g in GROUPS if g not in ("pages", "live", "nar", "rivals")], base)
        print(f"送った。{held} までの結果、モデル {quarter} ほか")


def bring(store) -> None:
    manifest = load(store)
    for name in ("forecasts", "live", "nar"):
        if keys := manifest["groups"].get(name):
            unpack(fetch(store, keys), DATA_DIR)
    for day, keys in manifest.get("raw", {}).items():
        if not (RAW_DIR / day / "index.json").exists():
            unpack(fetch(store, keys), DATA_DIR)
            print(f"{day} の原本を写した")
    parse.build()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("step", choices=["run", "check", "send", "bring", "night"])
    parser.add_argument("--dry", action="store_true", help="保存と公開をしない")
    parser.add_argument("--first", action="store_true", help="send で、保存場所が空のときに付ける")
    args = parser.parse_args()
    if args.step == "night":
        return study.night(Store(), datetime.now())
    if args.step == "run":
        return run(Store(), True) if args.dry else watched(Store())
    if args.step == "send":
        send(Store(), args.first)
    else:
        {"check": check, "bring": bring}[args.step](Store())
    return 0


if __name__ == "__main__":
    sys.exit(main())
