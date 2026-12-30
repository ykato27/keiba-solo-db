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


def weights() -> dict[str, float]:
    """前の日までの採点で決まった割合。"""
    path = DATA_DIR / "pages" / "forward.json"
    return (json.loads(path.read_text()).get("mix") or {}).get("weights", {}) if path.exists() else {}


def seats(kept: dict[str, float], names: list[str]) -> dict[str, float]:
    """いる案の割合。scripts/blend.mjs の seats と同じ計算（tests/test_rivals.py で確かめる）。"""
    known, new = [n for n in names if n in kept], RULES["newcomer"]
    if not known:
        return {n: 1 - new * (len(names) - 1) if n == "base" else new for n in names}
    fresh, total = len(names) - len(known), sum(kept[n] for n in known)
    return {n: kept[n] / total * (1 - new * fresh) if n in kept else new for n in names}


def parts(day: str, first_race: str, folder: Path) -> list[tuple[str, Path, float]]:
    """その日に使う（名前, モデル, 割合）。先頭が、もとの予想。モデルがまだない案は入れない。"""
    found = {"base": folder}
    for one in roster():
        ready = forecast.ready_folders(HOME / one["id"], day, first_race)
        if ready:
            found[one["id"]] = ready[-1]
    share = seats(weights(), list(found))
    return [(name, at, share[name]) for name, at in found.items()]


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
        use = parts(day, frame["race_id"].min(), folder)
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
        use = [("base", folder, 1.0)]
    return pred, use


def renew(old: list[dict], share: dict[str, float], races: int, quarter: str) -> list[dict]:
    """四半期の変わり目の入れ替え。十分なレースで比べていて、割合が最初より下がった案だけを、1つやめる。"""
    seen = [one for one in old if one["id"] in share]
    if not seen or races < RULES["enough"]:
        return old
    worst = min(seen, key=lambda one: share[one["id"]])
    if share[worst["id"]] >= RULES["newcomer"]:
        return old
    best = max([{"id": "base", "change": {}}, *seen], key=lambda one: share.get(one["id"], 0))
    tried = [one["change"] for one in old] + [{}]
    rng = np.random.default_rng(zlib.crc32(quarter.encode()))
    for _ in range(200):
        change = dict(best["change"])
        for key in rng.choice(sorted(RULES["knobs"]), 2, replace=False):
            values = RULES["knobs"][key]
            change[str(key)] = values[int(rng.integers(len(values)))]
        change = {k: v for k, v in change.items() if v != standard(k)}
        if change not in tried:
            return [one for one in old if one is not worst] + [{"id": f"r{quarter}", "change": change, "from": best["id"]}]
    return old


def standard(key: str):
    at = fit.base()
    for name in key.split("."):
        at = at.get(name) if isinstance(at, dict) else None
    return RULES["standard"].get(key, at)
