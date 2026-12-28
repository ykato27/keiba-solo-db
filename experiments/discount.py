"""「割安」と見た馬の見込みを控えめにする候補。決まりは discount.yaml。

使い方:
    uv run python -m experiments.discount fit      # 係数を1回だけ推定する（reports/discount.json）
    uv run python -m experiments.discount count    # これから走るレースの記録が、判定できる点数までたまったか
    uv run python -m experiments.discount fit_local   # 地方の係数を1回だけ推定する（reports/discount_nar.json）
    uv run python -m experiments.discount local       # 地方の途中経過。何度見てもよい（決まりは discount.yaml の local）
"""

import argparse
import json

import numpy as np
import pandas as pd
from scipy.optimize import minimize_scalar

from experiments import nar_dev
from keiba import model
from keiba.paths import DATA_DIR, ROOT
from keiba.upcoming import OUT

REPORT = ROOT / "reports" / "discount.json"
NEED, MAX_ODDS = 1700, 50.0
LOCAL, SCORED = ROOT / "reports" / "discount_nar.json", DATA_DIR / "nar" / "live" / "scored.json"
SINCE, UNTIL, SURE = "2026-12-29", "2027-12-28", 40.0  # 地方の判定に使う期間と、合格の線
BANDS = [0, .8, .9, 1, 1.05, 1.15, 1.3, np.inf]
BOUNDS = {"shrink_up": (0, 1), "disagree": (0, 3), "by_value": (0, 1)}


def adjusted(d: pd.DataFrame, name: str, k: float) -> np.ndarray:
    """d は p_market・tree・net・p・odds の列を持つ、レース順の表。直したあとの確率を返す。"""
    market = d["p_market"].to_numpy()
    edge, p = np.log(d["p"].to_numpy() / market), d["p"].to_numpy()
    if name == "shrink_up":
        new = np.where(edge > 0, edge * k, edge)
    elif name == "disagree":
        gap = np.abs(np.log(d["tree"].to_numpy() / d["net"].to_numpy()))
        new = np.where(edge > 0, np.maximum(edge - k * gap, 0), edge)
    else:
        new = edge - k * np.log(np.maximum(p * d["odds"].to_numpy(), 1))
    return model.softmax(np.log(market) + new, model.group_index(d["race_id"].to_numpy()))


def fit() -> None:
    if REPORT.exists():
        raise SystemExit("係数は推定済み。結果を見て推定し直さない")
    d = pd.read_parquet(DATA_DIR / "improve4_dev.parquet")
    d = d[d["more"].notna()].rename(columns={"more": "p", "more_tree": "tree", "more_net": "net"}).sort_values(["race_id", "horse_no"])
    won = (d["finish_pos"] == 1).to_numpy()
    out = {}
    for name, bounds in BOUNDS.items():
        out[name] = round(float(minimize_scalar(lambda k: -np.log(adjusted(d, name, k)[won]).sum(), bounds=bounds, method="bounded").x), 4)
    REPORT.write_text(json.dumps({"fitted_on": [d["date"].min(), d["date"].max()], "coefficients": out}, ensure_ascii=False, indent=1))
    print(out)


def count() -> None:
    days = [max(p.glob("*.parquet")) for p in sorted(OUT.glob("2*"))]
    d = pd.concat([pd.read_parquet(p) for p in days]) if days else pd.DataFrame({"p": [], "odds": []})
    n = int(((d["p"] * d["odds"] >= 1) & (d["odds"] < MAX_ODDS)).sum())
    print(f"{len(days)}開催日、対象{n}点。判定まであと{max(NEED - n, 0)}点")


def targets(d: pd.DataFrame) -> pd.Series:
    """いまの予想で期待値1.00以上・50倍未満の馬。"""
    return (d["p"] * d["odds"] >= 1) & (d["odds"] < MAX_ODDS)


def gains(d: pd.DataFrame, name: str, k: float) -> pd.Series:
    """対象馬のいるレースごとの、勝ち馬に付けた確率の比（候補 ÷ いまの予想）の対数。d は、レースの順に並んだ表。"""
    new, use = np.log(adjusted(d, name, k) / d["p"].to_numpy()), targets(d).groupby(d["race_id"]).transform("any").to_numpy()
    keep = use & d["won"].to_numpy()
    return pd.Series(new[keep], index=pd.MultiIndex.from_frame(d.loc[keep, ["date", "race_id"]]))


def calibration(d: pd.DataFrame, by: pd.Series) -> list[dict]:
    """期待値の帯ごとの、点数と、勝つ見込み・実際の頭数。"""
    g = d[d["odds"] < MAX_ODDS].assign(back=d["won"] * d["odds"], ev=d["p"] * d["odds"]).groupby(by, observed=True)
    return [{"band": str(b), "bets": len(x), "market": round(x["p_market"].sum(), 1), "expected": round(x["p"].sum(), 1), "won": int(x["won"].sum()), "roi_expected": round(x["ev"].mean(), 3), "roi": round(x["back"].mean(), 3)} for b, x in g]


def reach(gain: pd.Series, days: list[str], horizon: tuple = (91, 183, 365)) -> dict:
    """効き目が推定どおりだったとき、開催日の数ごとの、合格の線に届いている割合。開催日を引き直して求める。"""
    day = gain.groupby(level="date").sum().reindex(days, fill_value=0).to_numpy()
    path = np.cumsum(np.random.default_rng(20261229).choice(day, (4000, max(horizon))), axis=1)
    top = np.maximum.accumulate(path, axis=1) >= np.log(SURE)
    return {str(n): round(float(top[:, n - 1].mean()), 2) for n in horizon}


def local_dev() -> pd.DataFrame:
    """地方の2026年4〜9月。月ごとに、それより前の月だけで決めた係数の予想。封印した10月以降は読まない。"""
    start, end = nar_dev.PLAN["periods"]["dev"]
    races = nar_dev.load(end, ability=False)
    nar_dev.run(races, start, end, "pools", [])  # race["p"] に、その月の予想が入る
    out = []
    for month in sorted({r["month"] for r in races if r["date"] >= start}):
        b = float(nar_dev.logit([(np.log(1 / r["odds"])[:, None], [r["top"][0]]) for r in races if r["month"] < month])[0])
        out += [pd.DataFrame({"race_id": r["id"], "date": r["date"], "odds": r["odds"], "p": r["p"], "p_market": nar_dev.softmax(-b * np.log(r["odds"])), "won": np.arange(len(r["no"])) == r["top"][0]}) for r in races if r["month"] == month]
    return pd.concat(out, ignore_index=True)


def fit_local() -> None:
    if LOCAL.exists():
        raise SystemExit("係数は推定済み。結果を見て推定し直さない")
    d = local_dev()
    won, days, found = d["won"].to_numpy(), sorted(d["date"].unique()), {}
    for name in ("shrink_up", "by_value"):
        k = round(float(minimize_scalar(lambda k: -np.log(adjusted(d, name, k)[won]).sum(), bounds=BOUNDS[name], method="bounded").x), 4)
        g = gains(d, name, k)
        found[name] = {"k": k, "gain": round(float(g.sum()), 2), "reach": reach(g, days)}
    ev = d["p"] * d["odds"]
    report = {"fitted_on": [days[0], days[-1]], "races": int(d["race_id"].nunique()), "candidates": found, "target": calibration(d, targets(d))[-1], "by_value": calibration(d, pd.cut(ev, BANDS, right=False))}
    LOCAL.write_text(json.dumps(report, ensure_ascii=False, indent=1))
    print(json.dumps(report, ensure_ascii=False, indent=1))


def live(rows: list[dict]) -> pd.DataFrame:
    """毎日の採点（scripts/forward.mjs）が貯めた、直前オッズでの予想と結果。"""
    parts = []
    for r in sorted(rows, key=lambda r: (r["d"], r["id"])):
        if SINCE <= r["d"] <= UNTIL:
            market = np.array(r["market"])
            p = market * np.exp(np.array(r["edge"]))
            parts.append(pd.DataFrame({"race_id": r["id"], "date": r["d"], "odds": r["odds"], "p": p / p.sum(), "p_market": market, "won": np.arange(len(p)) == r["w"]}))
    return pd.concat(parts, ignore_index=True) if parts else pd.DataFrame()


def verdict(d: pd.DataFrame, coefficients: dict[str, float]) -> dict:
    """候補ごとの比の積。一度でも線に届けば合格。複数なら先に届いた方、同じ日なら積が大きい方。"""
    out = {}
    for name, k in coefficients.items():
        path = gains(d, name, k).cumsum()
        crossed = path[path >= np.log(SURE)]
        out[name] = {"ratio": float(f"{np.exp(path.iloc[-1] if len(path) else 0):.4g}"), "passed_on": crossed.index[0][0] if len(crossed) else None}
    passed = [n for n in out if out[n]["passed_on"]]
    return {"candidates": out, "chosen": min(passed, key=lambda n: (out[n]["passed_on"], -out[n]["ratio"])) if passed else None}


def local() -> None:
    d = live(json.loads(SCORED.read_text()) if SCORED.exists() else [])
    if d.empty:
        print("地方の記録はまだない")
        return
    k = {n: c["k"] for n, c in json.loads(LOCAL.read_text())["candidates"].items()}
    print(json.dumps({"races": int(d["race_id"].nunique()), "days": int(d["date"].nunique()), "until": d["date"].max(), **verdict(d, k), "target": next((x for x in calibration(d, targets(d)) if x["band"] == "True"), None)}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    steps = {"fit": fit, "count": count, "fit_local": fit_local, "local": local}
    parser.add_argument("step", choices=steps)
    steps[parser.parse_args().step]()
