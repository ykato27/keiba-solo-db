"""夜の学習。四半期ごとの学習し直しと、改良案（rivals.py）の学習を、Cloudflareの無料の実行環境だけで進める。

無料枠の1回は20分・メモリ8GBまでなので、仕事を小さく分け、できた分から Cloudflare KV に残す。
    features:<半年>        特徴量の表を半年分作る（2018H1 など）。過去の分は変わらないので、1回だけ作って貯める
    base:<四半期>          もとの予想を、前の四半期までの結果で学習し直す。木とネットの12個に分け、時間が来たら続きを次の回に回す
    renew:<四半期>         当たっていない改良案を入れ替える
    rival:<名前>:<四半期>  改良案を1つ学習する
毎日の更新（cloud.py）が残りの仕事を調べ（plan）、残っていれば、夜の合図（server/worker.js）が30分おきにここ（night）を起こす。

- 学習したモデルは、壊れていないかの点検に通ったものだけを使う。通らなければ、いまのモデルのまま続ける。点検は、成績が良くなったかを確かめるものではない。
- 失敗した仕事は、次の夜にやり直す。7日のうちに3回失敗したら休み、見張りに知らせる。学習のコードが変われば、すぐやり直す。
- 1か月に使う時間にも上限を置き、毎日の更新の分を残す。
"""

import hashlib
import json
import os
import shutil
import signal
import subprocess
import tempfile
import time
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

from keiba import fit, forecast, rivals, table
from keiba.paths import DATA_DIR, ROOT

FEATURES = DATA_DIR / "features"
CODE = ["features", "extra", "ratings", "ridge", "surprise", "model", "table"]  # 特徴量の計算。変わったら、貯めた表を作り直す
MADE = ["tree_1.txt", "tree_2.txt", "nets.npz", "scale.npz", "meta.json"]
TRIES, DAYS, LIMIT, SLOT = 3, 7, 900, 20  # DAYS日のうちに試す回数、1か月に使ってよい分（無料枠は3,000分）、1回の上限（分）
BEGIN, HARD = 9, 17  # 起きてから何分までなら次の1つを始めてよいか、何分で打ち切るか。残りは保存に使う
HOURS = range(1, 5)  # 日本時間
RECENT = 300  # 点検に使う、直前のレースの数
SEALED = ("20260101", "20261220")  # 結果をまとめて採点しないと決めた期間（experiments/plan.yaml、auto.yaml）。点検でも、当たり外れは見ない


def opening(quarter: str) -> str:
    return pd.Period(quarter, "Q").start_time.strftime("%Y%m%d")


def code() -> str:
    return hashlib.sha256(b"".join((ROOT / "keiba" / f"{n}.py").read_bytes() for n in CODE)).hexdigest()[:16]


def tools() -> str:
    """学習のコードと部品。変わったら、失敗の記録と、途中まで学習したモデルを捨てる。"""
    paths = [*(ROOT / "keiba" / f"{n}.py" for n in ("fit", "net", "study")), ROOT / "uv.lock"]
    return hashlib.sha256(code().encode() + b"".join(p.read_bytes() for p in paths)).hexdigest()[:16]


def halves(quarters: list[str]) -> list[str]:
    return sorted({f"{q[:4]}H{1 if q[5] in '12' else 2}" for q in quarters})


def begun() -> float:
    """この回が始まった時刻。部品を入れる時間も、20分の上限に入る（scripts/cloud.sh）。"""
    return float(os.environ.get("KEIBA_BEGUN") or time.time())


def recall(store, manifest: dict) -> dict:
    """途中経過。{todo, code, tools, features: [{quarters, keys}], roster, gone, renewed, failed: {仕事: [日付]}, bad: [点検に通らなかった仕事], spent, half, trash, moved}

    一度でも残したことがあれば（manifest の study）、読めないときは止まる。初めてとみなして続けると、いまの状態を消してしまう。
    """
    try:
        return json.loads(store.get("study"))
    except subprocess.CalledProcessError:
        if manifest.get("study"):
            raise
        return {"features": [], "roster": [{**one, "quarters": []} for one in rivals.roster(Path("/nonexistent"))], "gone": [], "failed": {}, "bad": [], "spent": {}, "half": {}, "trash": []}


def keep(store, state: dict) -> None:
    store.put("study", json.dumps(state, ensure_ascii=False).encode())


def place(store, state: dict, blob: bytes) -> list[str]:
    """KV に置く。先に「捨てるもの」に入れておき、使うと決めたら外す（claim）。途中で止まっても、使わない分が残り続けない。"""
    from keiba import cloud

    keys = cloud.names(blob)
    state["trash"] = [*state["trash"], *keys]
    keep(store, state)
    return cloud.upload(store, blob)


def claim(state: dict, keys: list[str]) -> list[str]:
    state["trash"] = [k for k in state["trash"] if k not in keys]
    return keys


def sweep(store, state: dict, manifest: dict) -> None:
    """捨てるものを消す。ほかで使っているものは消さない。"""
    used = {k for part in state["features"] for k in part["keys"]} | {k for keys in state["half"].get("parts", {}).values() for k in keys}
    used |= {k for keys in [*manifest["groups"].values(), *manifest.get("raw", {}).values()] for k in keys}
    for key in list(state["trash"]):
        if key not in used:
            try:
                store.delete(key)
            except Exception as e:  # 次の夜にもう一度試す
                print(f"{key} を消せない: {type(e).__name__}", flush=True)
                continue
        state["trash"].remove(key)


def refresh(state: dict) -> None:
    """コードが変わっていたら、使えなくなったものを捨てる。"""
    if state.get("tools") != tools():
        state |= {"tools": tools(), "failed": {}, "bad": []}
    if state.get("code") != code():  # 特徴量の計算が変わったので、貯めた表は使えない
        state["trash"] += [k for part in state["features"] for k in part["keys"]]
        state |= {"code": code(), "features": []}


def jobs(state: dict, manifest: dict, days: list[str], now: datetime) -> list[str]:
    """残っている仕事。進める順。前の四半期の結果がそろうまでは、何もしない。"""
    quarter = forecast.quarter_of(f"{now:%Y-%m-%d}")
    before = [d for d in days if d < opening(quarter)]
    if manifest["until"] < opening(quarter) and (not before or manifest["until"] < before[-1]):
        return []
    had = {q for part in state["features"] for q in part["quarters"]}
    need = [str(q) for q in pd.period_range(fit.base()["learn_from"], pd.Period(quarter, "Q") - 1, freq="Q")]
    out = [f"features:{half}" for half in halves([q for q in need if q not in had])]
    if quarter not in manifest.get("trained", []):
        out.append(f"base:{quarter}")
    if state.get("renewed") != quarter:
        return [*out, f"renew:{quarter}"]  # 入れ替えのあとで、学習する案が決まる
    return out + [f"rival:{one['id']}:{quarter}" for one in state["roster"] if quarter not in one["quarters"]]


def failed(state: dict, job: str, now: datetime) -> list[str]:
    return [d for d in state["failed"].get(job, []) if d > f"{now - timedelta(days=DAYS):%Y%m%d}"]


def tired(state: dict, job: str, now: datetime) -> bool:
    return job in state["bad"] or len(failed(state, job, now)) >= TRIES


def choose(state: dict, left: list[str], now: datetime) -> str | None:
    """次に進める仕事。表と、もとの予想は、順番を飛ばさない。改良案は、できないものを飛ばす。同じ夜に、失敗した仕事をくり返さない。"""
    for job in left:
        if not tired(state, job, now) and f"{now:%Y%m%d}" not in state["failed"].get(job, []):
            return job
        if not job.startswith("rival"):
            return None
    return None


def coming(now: datetime) -> datetime:
    """次の夜。"""
    return now if now.hour < HOURS[-1] else now + timedelta(days=1)


def plan(store, manifest: dict, days: list[str], now: datetime) -> list[str]:
    """夜に起こすかどうかを残す。学習が進んでいなければ、見張りに知らせることを返す。"""
    state = recall(store, manifest)
    old = json.dumps(state)
    refresh(state)
    state["days"] = sorted({d for d in [*state.get("days", []), *days] if d >= f"{now.year - 1}"})  # 2月からの一覧には、前の年の開催日が入らない（update.years）
    night, today = coming(now), f"{now:%Y%m%d}"
    left = jobs(state, manifest, state["days"], night)
    state["todo"] = choose(state, left, night) is not None and state["spent"].get(f"{night:%Y-%m}", 0) + SLOT <= LIMIT
    if not state["todo"] or not state.get("moved"):
        state["moved"] = today  # 最後に進んだ日。することがない間は、数えない
    if json.dumps(state) != old:
        keep(store, state)
        print("夜の学習で残っていること", left[:3], f"ほか{max(len(left) - 3, 0)}件", flush=True)
    if not manifest.get("study"):
        manifest["study"] = True
        store.put("manifest", json.dumps(manifest).encode())
    quarter = forecast.quarter_of(f"{now:%Y-%m-%d}")
    late = f"{now - timedelta(days=21):%Y%m%d}" >= opening(quarter) and quarter not in manifest.get("trained", [])
    idle = state["todo"] and state["moved"] < f"{now - timedelta(days=5):%Y%m%d}"  # 夜の合図が届かないときも、ここで分かる
    weak = [job for job in left if tired(state, job, night)]
    return ["夜の学習が進まない"] if late or idle or any(not job.startswith("rival") for job in weak) else ["改良案の学習に失敗した"] if weak else []


def upto(past: tuple, want: list[str]) -> pd.DataFrame:
    """want の四半期の表。それより後のレースは渡さない。値は変わらず、昔の表ほど速く作れる。"""
    races, runners, payouts, laps, scratches = past
    end = pd.Period(want[-1], "Q").end_time.strftime("%Y-%m-%d")
    races = races[races["date"] <= end].reset_index(drop=True)
    runners, payouts = (d[d["race_id"].isin(set(races["race_id"]))].reset_index(drop=True) for d in (runners, payouts))
    ids = races.loc[pd.PeriodIndex(races["date"], freq="Q").astype(str).isin(want), "race_id"]
    return table.build(races, runners, payouts, laps, scratches[scratches["date"].astype(str) <= end], only=set(ids))


def features(state: dict, half: str, store) -> None:
    """まだ表にしていない四半期を、半年分まとめて作る。値は、全レースを一度に計算したときと同じになる（table.build）。"""
    past = table.load()
    had = {q for part in state["features"] for q in part["quarters"]}
    quarter = pd.PeriodIndex(past[0]["date"], freq="Q").astype(str)
    want = sorted({q for q in quarter if halves([q]) == [half] and q not in had and q < forecast.quarter_of(f"{datetime.now():%Y-%m-%d}")})
    frame = upto(past, want)
    out = FEATURES / f"{want[0]}.parquet"
    out.parent.mkdir(parents=True, exist_ok=True)
    small = [c for c in frame if frame[c].dtype.kind == "f"]
    pq.write_table(pa.Table.from_pandas(frame, preserve_index=False), out, compression="zstd", use_dictionary=[c for c in frame if c not in small], column_encoding=dict.fromkeys(small, "BYTE_STREAM_SPLIT"))
    state["features"].append({"quarters": want, "keys": claim(state, place(store, state, out.read_bytes()))})
    print(f"{want[0]}〜{want[-1]} の表 {frame.shape} {out.stat().st_size / 1e6:.0f}MB", flush=True)


def tables(state: dict, store, job: str, now: datetime) -> None:
    """貯めた表を手元に並べる。壊れている分は忘れ、次の回に作り直す。"""
    from keiba import cloud

    FEATURES.mkdir(parents=True, exist_ok=True)
    for part in list(state["features"]):
        try:
            (FEATURES / f"{part['quarters'][0]}.parquet").write_bytes(cloud.fetch(store, part["keys"]))
        except (SystemExit, subprocess.CalledProcessError) as e:
            if isinstance(e, SystemExit) or len(failed(state, job, now)) == TRIES - 1:  # 中身が違うか、何日も読めない
                state["features"].remove(part)
                state["trash"] += part["keys"]
                keep(store, state)
            raise RuntimeError(f"{part['quarters'][0]} の表を読めない") from e


def recent(quarter: str) -> tuple[pd.DataFrame, pd.DataFrame]:
    """点検に使うレース。（その四半期の直前のレース、当たり外れを見てよいレース）"""
    frame = fit.load(FEATURES)
    frame = frame[frame["quarter"] < quarter]
    last = lambda f: f[f["race_id"].isin(set(f["race_id"].drop_duplicates().iloc[-RECENT:]))].reset_index(drop=True)  # noqa: E731
    day = frame["race_id"].str[:8]
    one = frame.groupby("race_id")["finish_pos"].transform(lambda s: (s == 1).sum()) == 1
    return last(frame), last(frame[~day.between(*SEALED) & one])


def sound(folder: Path, quarter: str, spec: dict, near: pd.DataFrame, known: pd.DataFrame, old: Path, least: float = -0.02) -> str | None:
    """学習したモデルが壊れていないかの点検。困る点があれば、その説明を返す。old は、いま使っているもとの予想のモデル。"""
    if missing := [n for n in MADE if not (folder / n).exists()]:
        return f"足りないファイル {missing}"
    meta = json.loads((folder / "meta.json").read_text())
    if meta["quarter"] != quarter or meta["last_race"] >= f"{opening(quarter)}0000" or meta["last_race"] < near["race_id"].max():
        return f"学習した期間が違う（{meta['quarter']}、最後のレース {meta['last_race']}）"
    if meta["spec"] != spec:
        return "設定が、頼んだものと違う"
    late = lambda f: f.assign(race_id="9" + f["race_id"])  # noqa: E731  学習に使ったレースなので、点検のときだけ、期間の確認を通す
    new, now = forecast.predict(late(near), folder), forecast.predict(late(near), old)
    if not np.isfinite(new["p"]).all():
        return "確率が数字にならない馬がいる"
    alike = float(np.corrcoef(new["edge"], now["edge"])[0, 1])
    won = known["finish_pos"].to_numpy() == 1
    better = float(np.log(forecast.predict(late(known), folder)["p"][won]).mean() - np.log(forecast.predict(late(known), old)["p"][won]).mean())
    print(f"点検: いまのモデルとの相関 {alike:.2f}、学習に使ったレースでの当てはまりの差 {better:+.4f}", flush=True)
    if not alike >= 0.6:
        return "いまのモデルと予想が違いすぎる"
    return "いまのモデルより、はっきり悪い" if better < least else None


def train(folder: Path, quarter: str, part: str, minutes: float) -> None:
    """1個だけ学習する。torch は大きいので、毎日の更新では入れず、ここでだけ足す。"""
    run(["uv", "run", "--frozen", "--no-default-groups", "--group", "learn", "python", "-m", "keiba.fit", part, str(FEATURES), quarter, str(folder)], minutes)


def run(command: list[str], minutes: float) -> None:
    """時間が来たら、uv が起こした Python も一緒に止める。"""
    with subprocess.Popen(command, cwd=ROOT, start_new_session=True) as going:
        try:
            status = going.wait(minutes * 60)
        except BaseException:
            os.killpg(going.pid, signal.SIGKILL)
            raise
    if status:
        raise subprocess.CalledProcessError(status, command)


def drop_half(state: dict) -> None:
    state["trash"] += [k for keys in state["half"].get("parts", {}).values() for k in keys]
    state["half"] = {}


def model_of(state: dict, store, job: str, home: Path, spec: dict, quarter: str, start: float) -> bool | None:
    """1つのモデルの学習を、時間の許すところまで進める。できあがって点検に通れば home/<四半期> に置いて True。続きがあれば None。"""
    from keiba import cloud

    old = [f for f in sorted(forecast.MODELS.glob("20*Q*")) if f.name <= quarter][-1]
    mark = hashlib.sha256(json.dumps([job, spec, tools(), [p["keys"] for p in state["features"]]]).encode()).hexdigest()[:16]
    if state["half"].get("mark") != mark:
        drop_half(state)
        state["half"] = {"mark": mark, "parts": {}}
    ready, wanted = state["half"]["parts"], fit.parts(spec)
    with tempfile.TemporaryDirectory() as tmp:
        made = Path(tmp) / quarter
        made.mkdir()
        for part, keys in list(ready.items()):
            try:
                cloud.unpack(cloud.fetch(store, keys), made)
            except SystemExit:  # 壊れた分だけ、学習し直す
                state["trash"] += ready.pop(part)
        (made / "spec.json").write_text(json.dumps(spec))
        for part in [p for p in wanted if p not in ready]:
            used = (time.time() - start) / 60
            if used > BEGIN:
                print(f"{len(ready)}/{len(wanted)}個まで学習した。続きは次の回", flush=True)
                return None
            train(made, quarter, part, HARD - used)
            fresh = [made / f"{part}.txt", made / "meta.json"] if part.startswith("tree") else [made / f"{part}.npz", made / "scale.npz"]
            keys = place(store, state, cloud.pack(fresh, made))
            ready[part] = claim(state, keys)
            keep(store, state)
        if (time.time() - start) / 60 > BEGIN + 3:
            return None  # 点検と保存は、次の回の初めに行う
        fit.join(made, spec)
        bad = sound(made, quarter, spec, *recent(quarter), old, -0.02 if home == forecast.MODELS else -0.04)  # 控えめに学習する改良案は、学習に使ったレースでの当てはまりが少し下がる
        if not bad:
            (home / quarter).mkdir(parents=True, exist_ok=True)
            for name in MADE:
                shutil.copy(made / name, home / quarter / name)
    drop_half(state)
    if bad:
        print(f"新しいモデルは使わない: {bad}", flush=True)
        state["bad"].append(job)  # 同じ種から学習するので、やり直しても同じ結果になる。コードが変わるまで試さない
        return False
    for stale in sorted(home.glob("20*Q*"))[:-3]:
        shutil.rmtree(stale)
    return True


def renew(state: dict, quarter: str) -> None:
    """四半期の変わり目に、当たっていない改良案を1つ入れ替える。"""
    mix, old = rivals.told(), state["roster"]
    new = rivals.renew(old, mix["weights"], mix.get("each", {}), quarter, state["gone"], {job.split(":")[1] for job in state["bad"] if job.startswith("rival")})
    for one in new:
        one.setdefault("quarters", [])
    for one in old:
        if one not in new:
            state["gone"].append(one["change"])
            shutil.rmtree(rivals.HOME / one["id"], ignore_errors=True)
    print("改良案", [(o["id"], o["change"]) for o in new], flush=True)
    state |= {"roster": new, "renewed": quarter, "bad": [job for job in state["bad"] if not job.startswith("rival")]}


def settle(state: dict, left: list[str], now: datetime) -> bool:
    """学習できる案が全部そろったら、いっしょに使い始める。別々の日に混ぜ始めると、先に入った案の割合が、当たり外れと関係なく下がる。"""
    if any(not tired(state, job, now) for job in left):
        return False
    fresh = [one for one in state["roster"] if one["quarters"] and not one.get("on")]
    for one in fresh:
        one["on"] = True
    return bool(fresh)


def due(manifest: dict, now: datetime, commit: str) -> bool:
    """学習する回か。コードが変わったときと、前の公開が終わっていないときは、公開の方を先にする。"""
    return now.hour in HOURS and not manifest.get("waiting") and (not commit or commit == manifest.get("commit"))


def once(store, manifest: dict, now: datetime, commit: str) -> bool:
    """夜に公開を試すのは、1つの版につき一晩1回まで。使った時間も数える。"""
    state = recall(store, manifest)
    mark, month = [f"{now:%Y%m%d}", commit], f"{now:%Y-%m}"
    if state.get("shown") == mark:
        return False
    state |= {"shown": mark, "spent": {month: state["spent"].get(month, 0) + SLOT}}
    keep(store, state)
    return True


def night(store, now: datetime) -> int:
    """時間の許すところまで仕事を進める。始める前に失敗として記録し、進んだら消すので、途中で切られても、くり返し続けることはない。"""
    from keiba import cloud

    start, month, manifest = begun(), f"{now:%Y-%m}", cloud.load(store)
    state = recall(store, manifest)
    refresh(state)
    sweep(store, state, manifest)
    spent = state["spent"].get(month, 0)
    while True:
        left = jobs(state, manifest, state.get("days", []), now)
        job, used = choose(state, left, now), (time.time() - start) / 60
        state["todo"] = job is not None and spent + used + SLOT <= LIMIT
        state["spent"] = {month: round(spent + used + 1)}
        if not state["todo"] or used > (BEGIN / 2 if job.startswith("features") else BEGIN):  # 表は1つに時間がかかるので、早めに切り上げる
            keep(store, state)
            print(f"残り{len(left)}件、今月{state['spent'][month]}分", flush=True)
            return 0
        state["failed"][job], state["spent"] = [*failed(state, job, now), f"{now:%Y%m%d}"], {month: spent + SLOT}
        keep(store, state)
        try:
            had = json.dumps(state["half"])
            done, saved = step(store, state, manifest, job, now, start)
            if done and job in jobs(state, manifest, state.get("days", []), now):
                raise RuntimeError("終わったのに、まだ残っている")  # 同じ仕事をくり返し続けない
        except (Exception, SystemExit) as e:
            print(f"{job} に失敗した: {type(e).__name__}: {e}", flush=True)
            done, saved = False, set()
        if done is not False:
            state["failed"].pop(job, None)
            if done or json.dumps(state["half"]) != had:  # 1つも学習できずに終わった回は、進んだことにしない
                state["moved"] = f"{now:%Y%m%d}"
        if job.startswith("rival") and settle(state, jobs(state, manifest, state.get("days", []), now), now):
            if keys := "rivals" not in saved and manifest["groups"].get("rivals"):
                cloud.unpack(cloud.fetch(store, keys), DATA_DIR)  # 全部そろっていないまま送ると、消してしまう
            saved = {*saved, "rivals"}
        if saved:
            rivals.HOME.mkdir(parents=True, exist_ok=True)
            (rivals.HOME / "roster.json").write_text(json.dumps(state["roster"], ensure_ascii=False))
            cloud.save(store, manifest, sorted(saved), DATA_DIR)
        keep(store, state)
        print(f"{job} {'途中まで' if done is None else 'できた' if done else 'できなかった'}。始めから{(time.time() - start) / 60:.0f}分", flush=True)
        if done is None:
            state["spent"] = {month: round(spent + (time.time() - start) / 60 + 1)}
            keep(store, state)
            return 0


def step(store, state: dict, manifest: dict, job: str, now: datetime, start: float) -> tuple[bool | None, set[str]]:
    """仕事を1つ進める。（できたか、送り直すまとまり）"""
    from keiba import cloud

    kind, name, *more = job.split(":")
    for group in {"features": ["tables"], "renew": ["pages", "rivals"]}.get(kind, ["models", "rivals"]):
        if keys := manifest["groups"].get(group):
            try:
                cloud.unpack(cloud.fetch(store, keys), DATA_DIR)
            except SystemExit:
                if group != "rivals":
                    raise
                print("改良案の一式が壊れているので、学習し直す", flush=True)  # もとの予想の学習まで止めない
                state["trash"] += manifest["groups"].pop("rivals")
                for one in state["roster"]:
                    one |= {"quarters": [], "on": False}
    if kind == "features":
        features(state, name, store)
        return True, set()
    if kind == "renew":
        renew(state, name)
        return True, {"rivals"}
    tables(state, store, job, now)
    if kind == "base":
        done = model_of(state, store, job, forecast.MODELS, fit.base(), name, start)
        if done:
            manifest["trained"] = sorted({*manifest.get("trained", []), name})[-8:]
        return done, {"models"} if done else set()
    one, quarter = next(o for o in state["roster"] if o["id"] == name), more[0]
    done = model_of(state, store, job, rivals.HOME / name, rivals.spec(one["change"]), quarter, start)
    if done:
        one["quarters"] = [*one["quarters"], quarter][-4:]
    return done, {"rivals"} if done else set()
