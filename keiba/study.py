"""夜の学習。四半期ごとの学習し直しと、改良案（rivals.py）の学習を、Cloudflareの無料の実行環境だけで進める。

無料枠の1回は20分・メモリ8GBまでなので、仕事を小さく分け、1回に1つだけ進めて Cloudflare KV に残す。
    features:<年>       特徴量の表を1年分作る。過去の分は変わらないので、1回だけ作って貯める
    base:<四半期>       もとの予想を、前の四半期までの結果で学習し直す。木とネットの12個に分け、時間が来たら続きを次の回に回す
    rival:<名前>:<四半期>  改良案を1つ学習する
毎日の更新（cloud.py）が残りの仕事を調べ（plan）、残っていれば、夜の合図（server/worker.js）が30分おきにここ（night）を起こす。

- 学習したモデルは、点検に通ったものだけを使う。通らなければ、いまのモデルのまま続ける。
- 同じ仕事は3回まで。1か月に使う時間にも上限を置き、毎日の更新の分を残す。
"""

import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import time
from datetime import datetime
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
TRIES, LIMIT, SLOT = 3, 900, 20  # 1つの仕事を試す回数、1か月に使ってよい分（無料枠は3,000分）、1回の上限（分）
BEGIN = 9  # 学習で、次の1個を始めてよいのは、起きてから何分までか。いちばん長い1個が約5分かかる
HOURS = range(1, 5)  # 日本時間
RECENT = 300  # 点検に使う、直前のレースの数


def opening(quarter: str) -> str:
    return pd.Period(quarter, "Q").start_time.strftime("%Y%m%d")


def code() -> str:
    return hashlib.sha256(b"".join((ROOT / "keiba" / f"{n}.py").read_bytes() for n in CODE)).hexdigest()[:16]


def recall(store) -> dict:
    """途中経過。{todo, code, features: [{quarters, keys}], roster, renewed, tries, spent, stuck, half: 途中まで学習したモデル}"""
    try:
        return json.loads(store.get("study"))
    except subprocess.CalledProcessError:
        return {"features": [], "roster": [{**one, "quarters": []} for one in rivals.roster(Path("/nonexistent"))], "tries": {}, "spent": {}}


def keep(store, state: dict) -> None:
    store.put("study", json.dumps(state, ensure_ascii=False).encode())


def jobs(state: dict, manifest: dict, days: list[str], now: datetime) -> list[str]:
    """残っている仕事。進める順。前の四半期の結果がそろうまでは、何もしない。"""
    quarter = forecast.quarter_of(f"{now:%Y-%m-%d}")
    before = [d for d in days if d < opening(quarter)]
    if not before or manifest["until"] < before[-1]:
        return []
    had = {q for part in state["features"] for q in part["quarters"]} if state.get("code") == code() else set()
    need = [str(q) for q in pd.period_range(fit.base()["learn_from"], pd.Period(quarter, "Q") - 1, freq="Q")]
    out = [f"features:{year}" for year in sorted({q[:4] for q in need if q not in had})]
    if quarter not in manifest.get("trained", []):
        out.append(f"base:{quarter}")
    if state.get("renewed") != quarter:
        return [*out, f"renew:{quarter}"]  # 入れ替えのあとで、学習する案が決まる
    return out + [f"rival:{one['id']}:{quarter}" for one in state["roster"] if quarter not in one["quarters"]]


def choose(state: dict, left: list[str]) -> str | None:
    """次に進める仕事。表と、もとの予想は、順番を飛ばさない。改良案は、できないものを飛ばす。"""
    for job in left:
        if state["tries"].get(job, 0) < TRIES:
            return job
        if not job.startswith("rival"):
            return None
    return None


def plan(store, manifest: dict, days: list[str], now: datetime) -> bool:
    """夜に起こすかどうかを残す。表か、もとの予想の学習ができないまま止まっていれば True。"""
    state = recall(store)
    left = jobs(state, manifest, days, now)
    job = choose(state, left)
    stuck = bool(left) and job is None and not left[0].startswith("rival")
    new = {**state, "todo": bool(job) and state["spent"].get(f"{now:%Y-%m}", 0) + SLOT <= LIMIT, "days": [d for d in days if d >= f"{now.year - 1}"], "stuck": stuck}
    if new != state:
        keep(store, new)
        print("夜の学習で残っていること", left[:3], f"ほか{max(len(left) - 3, 0)}件", flush=True)
    return stuck


def features(state: dict, year: str, store) -> None:
    """まだ表にしていない四半期を、1年分まとめて作る。値は、全レースを一度に計算したときと同じになる（table.build）。"""
    from keiba import cloud

    past = table.load()
    had = {q for part in state["features"] for q in part["quarters"]}
    races = past[0]
    quarter = pd.PeriodIndex(races["date"], freq="Q").astype(str)
    want = sorted({q for q in quarter if q[:4] == year and q not in had and q < forecast.quarter_of(f"{datetime.now():%Y-%m-%d}")})
    frame = table.build(*past, only=set(races.loc[quarter.isin(want), "race_id"]))
    out = FEATURES / f"{want[0]}.parquet"
    out.parent.mkdir(parents=True, exist_ok=True)
    small = [c for c in frame if frame[c].dtype.kind == "f"]
    pq.write_table(pa.Table.from_pandas(frame, preserve_index=False), out, compression="zstd", use_dictionary=[c for c in frame if c not in small], column_encoding=dict.fromkeys(small, "BYTE_STREAM_SPLIT"))
    state["features"].append({"quarters": want, "keys": cloud.upload(store, out.read_bytes())})
    print(f"{want[0]}〜{want[-1]} の表 {frame.shape} {out.stat().st_size / 1e6:.0f}MB", flush=True)


def recent(quarter: str) -> pd.DataFrame:
    """点検に使う、その四半期の直前のレース。"""
    frame = fit.load(FEATURES)
    frame = frame[frame["quarter"] < quarter]
    frame = frame[frame.groupby("race_id")["finish_pos"].transform(lambda s: (s == 1).sum()) == 1]
    return frame[frame["race_id"].isin(set(frame["race_id"].drop_duplicates().iloc[-RECENT:]))].reset_index(drop=True)


def sound(folder: Path, quarter: str, spec: dict, frame: pd.DataFrame, old: Path) -> str | None:
    """学習したモデルの点検。困る点があれば、その説明を返す。old は、いま使っているもとの予想のモデル。"""
    if missing := [n for n in MADE if not (folder / n).exists()]:
        return f"足りないファイル {missing}"
    meta = json.loads((folder / "meta.json").read_text())
    if meta["quarter"] != quarter or meta["last_race"] >= f"{opening(quarter)}0000" or meta["last_race"] < frame["race_id"].max():
        return f"学習した期間が違う（{meta['quarter']}、最後のレース {meta['last_race']}）"
    if meta["spec"] != spec:
        return "設定が、頼んだものと違う"
    late = frame.assign(race_id="9" + frame["race_id"])  # 学習に使ったレースなので、点検のときだけ、期間の確認を通す
    new, now = forecast.predict(late, folder), forecast.predict(late, old)
    if not np.isfinite(new["p"]).all():
        return "確率が数字にならない馬がいる"
    won = frame["finish_pos"].to_numpy() == 1
    better, alike = float(np.log(new["p"][won]).mean() - np.log(now["p"][won]).mean()), float(np.corrcoef(new["edge"], now["edge"])[0, 1])
    print(f"点検: いまのモデルとの相関 {alike:.2f}、勝ち馬の当てはまりの差 {better:+.4f}", flush=True)
    if alike < 0.6:
        return "いまのモデルと予想が違いすぎる"
    return "いまのモデルより、はっきり悪い" if better < -0.02 else None  # 学習に使ったレースなので、少なくとも同じくらいは当たるはず


def train(folder: Path, quarter: str, part: str, minutes: float) -> None:
    """1個だけ学習する。torch は大きいので、毎日の更新では入れず、ここでだけ足す。"""
    subprocess.run(["uv", "run", "--frozen", "--no-default-groups", "--group", "learn", "python", "-m", "keiba.fit", part, str(FEATURES), quarter, str(folder)], cwd=ROOT, check=True, timeout=minutes * 60)


def drop_half(state: dict, store) -> None:
    keys = [k for part in state.get("half", {}).get("parts", {}).values() for k in part]
    state["half"] = {}
    keep(store, state)  # 先に忘れてから消す。途中で止まっても、ないものを読みに行かない
    for key in keys:
        store.delete(key)


def model_of(state: dict, store, job: str, home: Path, spec: dict, quarter: str, begun: float) -> bool | None:
    """1つのモデルの学習を、時間の許すところまで進める。できあがって点検に通れば home/<四半期> に置いて True。続きがあれば None。"""
    from keiba import cloud

    old = [f for f in sorted(forecast.MODELS.glob("20*Q*")) if f.name <= quarter][-1]
    mark = hashlib.sha256((json.dumps([job, spec, code()]) + "".join((ROOT / "keiba" / f"{n}.py").read_text() for n in ("fit", "net"))).encode()).hexdigest()[:16]
    if state.get("half", {}).get("mark") != mark:
        drop_half(state, store)
        state["half"] = {"mark": mark, "parts": {}}
    ready, wanted = state["half"]["parts"], fit.parts(spec)
    with tempfile.TemporaryDirectory() as tmp:
        made = Path(tmp) / quarter
        made.mkdir()
        for keys in ready.values():
            cloud.unpack(cloud.fetch(store, keys), made)
        (made / "spec.json").write_text(json.dumps(spec))
        for part in [p for p in wanted if p not in ready]:
            used = (time.time() - begun) / 60
            if used > BEGIN:
                print(f"{len(ready)}/{len(wanted)}個まで学習した。続きは次の回", flush=True)
                return None
            train(made, quarter, part, SLOT - 4 - used)
            fresh = [made / f"{part}.txt", made / "meta.json"] if part.startswith("tree") else [made / f"{part}.npz", made / "scale.npz"]
            ready[part] = cloud.upload(store, cloud.pack(fresh, made))
            state["tries"].pop(job, None)  # 1個でも進めば、失敗の回数は数え直す
            keep(store, state)
        fit.join(made, spec)
        bad = sound(made, quarter, spec, recent(quarter), old)
        if not bad:
            (home / quarter).mkdir(parents=True, exist_ok=True)
            for name in MADE:
                shutil.copy(made / name, home / quarter / name)
    if bad:
        print(f"新しいモデルは使わない: {bad}", flush=True)
        state["tries"][job] = TRIES  # 同じ種から学習するので、やり直しても同じ結果になる
        drop_half(state, store)
        return False
    for stale in sorted(home.glob("20*Q*"))[:-3]:
        shutil.rmtree(stale)
    return True


def renew(state: dict, quarter: str) -> None:
    """四半期の変わり目に、当たっていない改良案を1つ入れ替える。"""
    path = DATA_DIR / "pages" / "forward.json"
    mix = (json.loads(path.read_text()).get("mix") if path.exists() else None) or {"weights": {}, "races": 0}
    old = state["roster"]
    new = rivals.renew(old, mix["weights"], mix["races"], quarter)
    for one in new:
        one.setdefault("quarters", [])
    for gone in {o["id"] for o in old} - {o["id"] for o in new}:
        shutil.rmtree(rivals.HOME / gone, ignore_errors=True)
    print("改良案", [(o["id"], o["change"]) for o in new], flush=True)
    state |= {"roster": new, "renewed": quarter}


def due(manifest: dict, now: datetime, commit: str) -> bool:
    """夜の回か。コードが変わったときと、前の公開が終わっていないときは、公開の方を先にする。"""
    return now.hour in HOURS and not manifest.get("waiting") and (not commit or commit == manifest.get("commit"))


def night(store, now: datetime) -> int:
    """仕事を1つ進める。始める前に回数と時間を記録するので、途中で切られても、くり返し続けることはない。"""
    from keiba import cloud

    begun, month, manifest, state = time.time(), f"{now:%Y-%m}", cloud.load(store), recall(store)
    if state.get("code") != code():  # 特徴量の計算が変わったので、貯めた表は使えない
        old, state["features"], state["code"], state["tries"] = state["features"], [], code(), {}
        keep(store, state)
        for part in old:
            for key in part["keys"]:
                store.delete(key)
    left = jobs(state, manifest, state.get("days", []), now)
    job = choose(state, left)
    spent = state["spent"].get(month, 0)
    if not job or spent + SLOT > LIMIT:
        state["todo"] = False
        keep(store, state)
        print("夜の学習で、いま進めることはない", flush=True)
        return 0
    state["tries"][job], state["spent"] = state["tries"].get(job, 0) + 1, {month: spent + SLOT}
    keep(store, state)
    print(f"{job}（{state['tries'][job]}回目）", flush=True)
    kind, name, *more = job.split(":")
    for group in {"features": ["tables"], "renew": ["pages", "rivals"]}.get(kind, ["models", "rivals"]):
        if keys := manifest["groups"].get(group):
            cloud.unpack(cloud.fetch(store, keys), DATA_DIR)
    done, changed = True, []
    try:
        if kind == "features":
            features(state, name, store)
        elif kind == "renew":
            renew(state, name)
            changed = ["rivals"]
        else:
            FEATURES.mkdir(parents=True, exist_ok=True)
            for part in state["features"]:
                (FEATURES / f"{part['quarters'][0]}.parquet").write_bytes(cloud.fetch(store, part["keys"]))
            if kind == "base":
                if done := model_of(state, store, job, forecast.MODELS, fit.base(), name, begun):
                    manifest["trained"], changed = sorted({*manifest.get("trained", []), name})[-8:], ["models"]
            else:
                one, quarter = next(o for o in state["roster"] if o["id"] == name), more[0]
                if done := model_of(state, store, job, rivals.HOME / name, rivals.spec(one["change"]), quarter, begun):
                    one["quarters"], changed = [*one["quarters"], quarter][-4:], ["rivals"]
    except Exception as e:
        print(f"{job} に失敗した: {type(e).__name__}: {e}", flush=True)
        done, changed = False, []
    if changed:
        rivals.HOME.mkdir(parents=True, exist_ok=True)
        (rivals.HOME / "roster.json").write_text(json.dumps(state["roster"], ensure_ascii=False))
        cloud.save(store, manifest, changed, DATA_DIR)
    if done:
        state["tries"].pop(job, None)
        if state.get("half"):
            drop_half(state, store)
    state["spent"][month] = spent + round((time.time() - begun) / 60 + 3)  # 準備の時間を足す
    left = jobs(state, manifest, state.get("days", []), now)
    state["todo"] = choose(state, left) is not None
    keep(store, state)
    print(f"{job} {'途中まで' if done is None else 'できた' if done else 'できなかった'}。{(time.time() - begun) / 60:.0f}分。残り{len(left)}件、今月{state['spent'][month]}分", flush=True)
    return 0
