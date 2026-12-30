"""中央の予想の改良案。もとの予想（base）と同じデータから、設定だけを変えて学習したモデル。決まりは experiments/auto.yaml。

- 案ごとの予想を、発走の前に毎日出して残す（列 e_<名前>）。どの案が当たっているかは、これから走るレースだけで比べる。
- 画面に出す予想は、もとの予想と改良案を混ぜたもの（列 mix）。混ぜる割合は、毎日の採点（scripts/blend.mjs）が決める。
- 四半期が変わるたびに、いちばん当たっていない案をやめ、いちばん当たっている案の設定を少し変えた新しい案を入れる。
"""

import copy
import json
import zlib
from pathlib import Path

import numpy as np
import pandas as pd
import yaml

from keiba import fit, forecast
from keiba.paths import DATA_DIR, ROOT

HOME = DATA_DIR / "rivals"
TROUBLE: list[str] = []  # この回に使えなかった案。毎日の更新（cloud.py）が、見張りに知らせる
RULES = yaml.safe_load((ROOT / "experiments" / "auto.yaml").read_text())["central"]


def roster(home: Path | None = None) -> list[dict]:
    path = (home or HOME) / "roster.json"
    return json.loads(path.read_text()) if path.exists() else [{"id": k, "change": v} for k, v in RULES["first"].items()]


def spec(change: dict) -> dict:
    """もとの設定に、変える所だけを当てはめる。change は {"tree.params.num_leaves": 16} の形。"""
    out = copy.deepcopy(fit.base())
    for key, value in change.items():
        *path, last = key.split(".")
        at = out
        for name in path:
            at = at[name]
        at[last] = value
    return out


def told() -> dict:
    """前の日までの採点（forward.json の mix）。weights は割合、each は案ごとのレースの数と、もとの予想との差。"""
    path = DATA_DIR / "pages" / "forward.json"
    return (json.loads(path.read_text()).get("mix") if path.exists() else None) or {"weights": {}, "races": 0, "each": {}}


def seats(kept: dict[str, float], names: list[str]) -> dict[str, float]:
    """いる案の割合。scripts/blend.mjs の seats と同じ計算（tests/test_rivals.py で確かめる）。"""
    known, new = [n for n in names if n in kept], RULES["newcomer"]
    if not known:
        return {n: 1 - new * (len(names) - 1) if n == "base" else new for n in names}
    fresh, total = len(names) - len(known), sum(kept[n] for n in known)
    return {n: kept[n] / total * (1 - new * fresh) if n in kept else new for n in names}


def parts(day: str, frame: pd.DataFrame, folder: Path) -> list[tuple[str, Path, float]]:
    """その日に使う（名前, モデル, 割合）。先頭が、もとの予想。使えない案は1つずつ外し、残りで続ける。"""
    found, names = {"base": folder}, set(json.loads((folder / "meta.json").read_text())["columns"])
    small = frame[frame["race_id"] == frame["race_id"].iloc[0]]
    for one in roster():
        ready = forecast.ready_folders(HOME / one["id"], day, frame["race_id"].min()) if one.get("on") else []
        if not ready:
            continue
        try:
            if new := set(json.loads((ready[-1] / "meta.json").read_text())["columns"]) - names:
                raise ValueError(f"もとの予想が使わないデータがある {sorted(new)[:3]}")  # 特徴量を足した四半期の途中だけ起こる
            if not np.isfinite(forecast.predict(small, ready[-1])["p"]).all():
                raise ValueError("確率が数字にならない馬がいる")
            found[one["id"]] = ready[-1]
        except Exception as e:
            print(f"改良案 {one['id']} は使わない: {type(e).__name__}: {e}", flush=True)
            TROUBLE.append(one["id"])
    kept, here = told()["weights"], {one["id"] for one in roster()} | {"base"}
    share = seats(kept, [*found, *(n for n in kept if n in here and n not in found)])  # 今日だけ使えない案の割合は、採点（blend.mjs）と同じく取っておく
    total = sum(share[n] for n in found)
    return [(name, at, share[name] / total) for name, at in found.items()]


def mixer(frame: pd.DataFrame, use: list[tuple[str, Path, float]]):
    """もとの予想の列の並びで特徴量を渡すと、混ぜた予想のずれを返す関数と、案ごとのずれを返す関数。"""
    metas = [json.loads((at / "meta.json").read_text()) for _, at, _ in use]
    at = {c: i for i, c in enumerate(metas[0]["columns"])}
    pick = [[at[c] for c in m["columns"]] for m in metas]
    answers = [forecast.ready(frame, folder) for _, folder, _ in use]

    def each(X: np.ndarray) -> tuple[np.ndarray, list[np.ndarray]]:
        got = [answer(X[:, cols]) for answer, cols in zip(answers, pick)]
        return got[0]["p_market"], [g["p"] for g in got]

    def edge(X: np.ndarray) -> np.ndarray:
        market, chances = each(X)
        return np.log(sum(w * p for (_, _, w), p in zip(use, chances)) / market)

    return edge, each


def attach(pred: pd.DataFrame, frame: pd.DataFrame, day: str, folder: Path) -> tuple[pd.DataFrame, list]:
    """もとの予想（p・edge など）はそのまま残し、案ごとのずれ（e_）と、混ぜた予想のずれ（mix）を足す。使った案の一覧も返す（why.py が理由を作るのに使う）。

    改良案のどこかで失敗しても、もとの予想は出す。
    """
    use = [("base", folder, 1.0)]
    try:
        use = parts(day, frame, folder)
        edge, each = mixer(frame, use)
        X = frame[json.loads((folder / "meta.json").read_text())["columns"]].to_numpy(np.float32)
        market, chances = each(X)
        mix = edge(X)
        if not np.isfinite(mix).all():
            raise ValueError("混ぜた予想が数字にならない馬がいる")
        if len(use) > 1:
            pred = pred.assign(mix=mix, **{f"e_{name}": np.log(p / market) for (name, _, _), p in zip(use, chances)})
            print("混ぜる割合", {name: round(w, 3) for name, _, w in use}, flush=True)
    except Exception as e:
        print(f"改良案は使わずに進む: {type(e).__name__}: {e}", flush=True)
        TROUBLE.append("mix")
        use = [("base", folder, 1.0)]
    return pred, use


def renew(old: list[dict], share: dict[str, float], each: dict[str, dict], quarter: str, gone: list[dict] | None = None, broken: set[str] = frozenset()) -> list[dict]:
    """四半期の変わり目の入れ替え。自分のレースが十分にあり、もとの予想より当たっていない案のうち、いちばん悪い1つをやめる。gone は、これまでにやめた設定。broken は、学習しても点検に通らなかった案で、先にやめる。"""
    weak = [one for one in old if one["id"] in broken] or [one for one in old if (e := each.get(one["id"])) and e["races"] >= RULES["enough"] and e["log"] < 0]
    if not weak:
        return old
    worst = min(weak, key=lambda one: each[one["id"]]["log"] / each[one["id"]]["races"] if one["id"] in each else 0)
    best = max([{"id": "base", "change": {}}, *(one for one in old if one is not worst and one["id"] in share)], key=lambda one: share.get(one["id"], 0))
    tried = [one["change"] for one in old] + (gone or []) + [{}]
    rng = np.random.default_rng(zlib.crc32(quarter.encode()))
    for _ in range(200):
        change = dict(best["change"])
        for key in map(str, rng.choice(sorted(RULES["knobs"]), 2, replace=False)):
            values = [v for v in RULES["knobs"][key] if v != change.get(key, standard(key))]  # いまと違う値にする
            change[key] = values[int(rng.integers(len(values)))]
        change = {k: v for k, v in change.items() if v != standard(k)}
        if change not in tried:
            return [one for one in old if one is not worst] + [{"id": f"r{quarter}", "change": change, "from": best["id"]}]
    return old


def standard(key: str):
    at = fit.base()
    for name in key.split("."):
        at = at.get(name) if isinstance(at, dict) else None
    return RULES["standard"].get(key, at)
