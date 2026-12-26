"""選んだ1つのモデルで、5券種を同じ決まりで買った場合の成績。決まりは plan.yaml「改良の2回目」。

単勝以外は事前のオッズが手元に無い。市場確率が同じくらいの組み合わせが、過去に平均で何%戻ったかを
それより前の四半期から求め、「予測÷市場」の比を掛けて期待値とする。精算は実際の払戻で行う。
"""

import argparse
import json
import os
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pandas as pd
import yaml

from experiments import backtest, confirm
from keiba import combos, features

KINDS = ["win", "place", "wide", "quinella", "trio"]
LIMIT = {"win": 2, "place": 2, "wide": 3, "quinella": 3, "trio": 5}
BANDS = {"place": [0, .05, .1, .15, .2, .3, .4, .5, .6, .8, 1.01],
         "wide": [0, .002, .005, .01, .02, .05, .1, .2, .3, 1.01],
         "quinella": [0, .002, .005, .01, .02, .05, .1, .2, .3, 1.01],
         "trio": [0, .0002, .0005, .001, .002, .005, .01, .02, .05, 1.01]}
PRIOR_HITS = 100  # 確率帯の回収率を、的中100回ぶん払戻率へ寄せる。少ない的中の高配当を実力と見誤らないため
GRID = np.arange(0.60, 1.05, 0.05)


def _discount(races) -> tuple[np.ndarray, np.ndarray]:
    ll2, ll3 = np.zeros(len(GRID)), np.zeros(len(GRID))
    for p, finish in races:
        i = [np.flatnonzero(finish == k) for k in (1, 2, 3)]
        if any(len(x) != 1 for x in i):
            continue
        a, b, c = (x[0] for x in i)
        q = p[None, :] ** GRID[:, None]
        ll2 += np.log(q[:, b] / (q.sum(1) - q[:, a]))
        ll3 += np.log(q[:, c] / (q.sum(1) - q[:, a] - q[:, b]))
    return ll2, ll3


def _quarter(job) -> tuple[dict, dict]:
    """確率帯ごとの点数と払戻の合計、予測がある四半期は買い目の候補も返す。"""
    races, l2, l3, max_odds = job
    count = {k: np.zeros(len(e) - 1) for k, e in BANDS.items()}
    back = {k: np.zeros(len(e) - 1) for k, e in BANDS.items()}
    chance = {k: np.zeros(len(e) - 1) for k, e in BANDS.items()}
    found = {k: [] for k in BANDS}
    for rid, no, odds, pm, mine, paid in races:
        n = len(no)
        market = combos.probabilities(pm, l2, l3)
        own = combos.probabilities(mine, l2, l3) if mine is not None else None
        for kind, edges in BANDS.items():
            idx = np.array(combos.combos(kind, n))
            key = tuple(idx.T)
            p = market[kind][key]
            band = np.clip(np.searchsorted(edges, p, side="right") - 1, 0, len(edges) - 2)
            names = np.sort(no[idx], axis=1)
            code = names @ (100 ** np.arange(idx.shape[1])[::-1])
            pay = np.zeros(len(idx))
            for c, v in paid.get(kind, ()):
                pay[code == c] = v
            count[kind] += np.bincount(band, minlength=len(edges) - 1)
            back[kind] += np.bincount(band, pay, minlength=len(edges) - 1)
            chance[kind] += np.bincount(band, p, minlength=len(edges) - 1)
            if own is not None:
                ok = (odds[idx] < max_odds).all(axis=1)
                found[kind].append(pd.DataFrame({"race_id": rid, "code": code[ok], "band": band[ok], "pm": p[ok],
                                                 "ratio": own[kind][key][ok] / p[ok], "payout": pay[ok] * 100}))
    return (count, back, chance), {k: pd.concat(v) for k, v in found.items() if v}


def candidates(pred: pd.DataFrame, payouts: pd.DataFrame, column: str, max_odds: float) -> dict[str, pd.DataFrame]:
    """全候補の期待値と払戻。期待値に使う回収率は、その四半期より前だけから求める。"""
    pred = pred[pred["p_market"].notna()].sort_values(["race_id", "horse_no"])
    paid: dict = {}
    for rid, bet, combo, v in payouts[payouts["bet"].isin(list(BANDS))][["race_id", "bet", "combo", "payout"]].itertuples(index=False):
        code = 0
        for x in sorted(map(int, combo.split("-"))):
            code = code * 100 + x
        paid.setdefault(rid, {}).setdefault(bet, []).append((code, v / 100))
    quarters: dict = {}
    for (q, rid), g in pred.groupby(["quarter", "race_id"], sort=True):
        if len(g) >= 5:
            mine = g[column].to_numpy() if g[column].notna().all() else None
            quarters.setdefault(q, []).append((rid, g["horse_no"].to_numpy(), g["odds"].to_numpy(), g["p_market"].to_numpy(), mine,
                                               paid.get(rid, {}), g["finish_pos"].to_numpy(float)))
    names = sorted(quarters)
    with ProcessPoolExecutor(min(4, os.cpu_count() or 1)) as pool:
        fits = list(pool.map(_discount, [[(r[3], r[6]) for r in quarters[q]] for q in names]))
        jobs, s2, s3 = [], np.zeros(len(GRID)), np.zeros(len(GRID))
        for q, (a, b) in zip(names, fits):
            l2, l3 = (float(GRID[s2.argmax()]), float(GRID[s3.argmax()])) if s2.any() else (0.85, 0.75)
            jobs.append(([r[:6] for r in quarters[q]], l2, l3, max_odds))
            s2, s3 = s2 + a, s3 + b
        done = list(pool.map(_quarter, jobs))
    count, back, chance = ({k: np.zeros(len(e) - 1) for k, e in BANDS.items()} for _ in range(3))
    out: dict = {k: [] for k in BANDS}
    for (c, b, h), found in done:
        for k, d in found.items():
            prior = PRIOR_HITS * (count[k] + 1) / (chance[k] + 1e-3)
            rate = (back[k] + prior * backtest.PAYOUT_RATE[k]) / (count[k] + prior)
            out[k].append(d.assign(ev=d["ratio"] * rate[d["band"].to_numpy()]))
        for k in BANDS:
            count[k], back[k], chance[k] = count[k] + c[k], back[k] + b[k], chance[k] + h[k]
    result = {k: pd.concat(v) for k, v in out.items()}
    w = pred[pred[column].notna() & (pred["odds"] < max_odds)]
    result["win"] = pd.DataFrame({"race_id": w["race_id"], "code": w["horse_no"], "pm": w["p_market"], "ratio": w[column] / w["p_market"],
                                  "ev": w[column] * w["odds"], "payout": w["odds"].where(w["finish_pos"] == 1, 0) * 100})
    date = pred.drop_duplicates("race_id").set_index("race_id")["date"]
    return {k: result[k].assign(date=result[k]["race_id"].map(date)) for k in KINDS}


def choose(found: pd.DataFrame, kind: str, floor: float) -> pd.DataFrame:
    d = found[found["ev"] >= floor]
    return d.sort_values(["ev", "code"], ascending=[False, True]).groupby("race_id").head(LIMIT[kind])


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pred", required=True, help="予測の parquet 名（データの置き場からの相対）")
    parser.add_argument("--column", required=True)
    parser.add_argument("--out", required=True, help="reports/ に書く名前")
    args = parser.parse_args()
    plan, rule = yaml.safe_load(backtest.PLAN_PATH.read_text()), yaml.safe_load(confirm.SPEC_PATH.read_text())["betting"]
    pred = pd.read_parquet(features.DATA_DIR / args.pred)
    if pred["date"].max() > plan["development_end"]:
        raise SystemExit("開発期間より後の予測は扱わない")
    payouts = pd.read_parquet(features.DATA_DIR / "payouts.parquet")
    found = candidates(pred, payouts[payouts["race_id"].isin(set(pred["race_id"]))], args.column, rule["max_odds"])
    report = {}
    for kind, d in found.items():
        s = backtest.summary(choose(d, kind, 1.0), plan)
        bins = d.groupby(pd.cut(d["ev"], [0, .6, .7, .8, .9, 1, 1.1, 1.2, 9], right=False), observed=True)["payout"].agg(["size", "mean", "sem"])
        report[kind] = {**s, "by_ev": [{"from": i.left, "to": i.right, "bets": int(r["size"]), "roi": r["mean"] / 100, "se": r["sem"] / 100} for i, r in bins.iterrows()]}
        print(f"{kind:9s} 期待値1.00以上 {s['bets']}点 " + (f"回収率{s['roi']:.3f} [{s['ci'][0]:.3f},{s['ci'][1]:.3f}] 的中率{s['hit_rate']:.3f} 上位5点を除く{s['roi_without_top5']:.3f} 最大の落ち込み{s['max_drawdown']:.0f}円" if s["bets"] else ""))
        print("          " + "  ".join(f"{i.left:.1f}〜:{r['mean'] / 100:.3f}±{r['sem'] / 100:.3f}({int(r['size'])})" for i, r in bins.iterrows()))
    (backtest.ROOT / "reports" / args.out).write_text(json.dumps(report, ensure_ascii=False, indent=1, default=float))


if __name__ == "__main__":
    main()
