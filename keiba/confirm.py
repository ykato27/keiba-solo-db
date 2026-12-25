"""市場確率を出発点にした予測と、4つの買い方の確認実験。条件は confirm.yaml に固定してある。

使い方:
    uv run python -m keiba.confirm dev       # 開発期間での動作確認
    uv run python -m keiba.confirm confirm   # 2017〜2022年で1回だけ
"""

import argparse
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
import yaml

from keiba import backtest, combos, features, model

SPEC_PATH = Path(__file__).with_name("confirm.yaml")


def prepare(races: pd.DataFrame, runners: pd.DataFrame) -> pd.DataFrame:
    frame, _ = features.build(races, runners)
    frame = frame.sort_values(["race_id", "horse_no"]).reset_index(drop=True)
    frame = frame[frame.groupby("race_id")["finish_pos"].transform("min") == 1].reset_index(drop=True)
    race = frame["race_id"]
    frame["log_market"] = np.log(frame["market_p"])
    frame["odds_rank"] = frame.groupby(race)["odds"].rank()
    frame["favorite"] = frame.groupby(race)["log_market"].transform("max")
    frame["entropy"] = (-frame["market_p"] * frame["log_market"]).groupby(race).transform("sum")
    frame["quarter"] = pd.PeriodIndex(frame["date"], freq="Q")
    return frame


def market_power(frame: pd.DataFrame, past: np.ndarray) -> float:
    d = frame[past]
    lm = d["log_market"].to_numpy()
    w = model.fit_blend(np.zeros(len(d)), lm, d["finish_pos"].to_numpy(float), d["race_id"].to_numpy(), use_ability=False)
    return float(w[1])


def fit_residual(X, finish, ids, offset, spec: dict, seed: int) -> lgb.Booster:
    starts = model.group_index(ids)
    y = model.win_target(finish, starts)

    def objective(score, _):
        p = model.softmax(score + offset, starts)
        return p - y, np.maximum(p * (1 - p), 1e-6)

    params = {**spec["params"], "objective": objective, "seed": seed, "verbose": -1, "num_threads": 2}
    return lgb.train(params, lgb.Dataset(X, label=y), spec["rounds"])


def _quarter(job) -> tuple:
    """1つの四半期を、それより前のデータだけで予測する。"""
    q, b, spec, train, test = job
    out = []
    for X, Xt in ((train["full"], test["full"]), (train["market"], test["market"])):
        starts = model.group_index(test["ids"])
        p = [
            model.softmax(
                fit_residual(X, train["finish"], train["ids"], b * train["lm"], spec, s).predict(Xt) + b * test["lm"], starts
            )
            for s in spec["seeds"]
        ]
        out.append(np.mean(p, axis=0))
    return q, out[0], out[1]


def predict(frame: pd.DataFrame, period: dict, spec: dict, workers: int = 4) -> pd.DataFrame:
    """p=過去の成績も使う予測、p_ref=オッズ由来の変数だけの予測、p_market=べき補正した市場確率。"""
    r = spec["residual"]
    market = r["market_columns"]
    extra = {"log_market", "odds_rank", "favorite", "entropy", "quarter"}
    full = market + [c for c in features.columns(frame) if c not in extra and c not in market]
    first, test_first = pd.Period(period["train_start"], "Q"), pd.Period(period["test_start"], "Q")
    quarter = frame["quarter"].to_numpy()
    frame = frame.assign(p=np.nan, p_ref=np.nan, p_market=np.nan)
    columns = {"full": frame[full].astype(float).to_numpy(), "market": frame[market].astype(float).to_numpy(),
               "finish": frame["finish_pos"].to_numpy(float), "ids": frame["race_id"].to_numpy(),
               "lm": frame["log_market"].to_numpy()}

    def part(mask):
        return {k: v[mask] for k, v in columns.items()}

    jobs = []
    for q in sorted(x for x in set(quarter) if x >= first):
        b = market_power(frame, quarter < q)
        now = quarter == q
        frame.loc[now, "p_market"] = model.softmax(b * columns["lm"][now], model.group_index(columns["ids"][now]))
        if q >= test_first:
            jobs.append((q, b, r, part((quarter >= first) & (quarter < q)), part(now)))
    with ProcessPoolExecutor(workers) as pool:
        for q, p, p_ref in pool.map(_quarter, jobs):
            frame.loc[quarter == q, "p"] = p
            frame.loc[quarter == q, "p_ref"] = p_ref
    return frame


def information(pred: pd.DataFrame, plan: dict) -> dict:
    won = pred[pred["p"].notna() & (pred["finish_pos"] == 1)].drop_duplicates("race_id")
    out = {"races": int(len(won))}
    for name, a, b in (("over_reference", "p", "p_ref"), ("over_market", "p", "p_market"), ("reference_over_market", "p_ref", "p_market")):
        gain = (np.log(won[a]) - np.log(won[b])).to_numpy()
        ci = backtest.day_bootstrap(won["date"], gain, np.ones(len(won)), plan)
        out[name] = {"gain": float(gain.mean()), "ci": ci}
    out["pass"] = bool(out["over_reference"]["ci"][0] > 0)
    return out


def win_bets(pred: pd.DataFrame, rule: dict) -> pd.DataFrame:
    d = pred[pred["p"].notna() & (pred["odds"] < rule["max_odds"])].copy()
    d["ev"] = d["p"] * d["odds"]
    d = d[d["ev"] >= rule["ev"]].sort_values("ev", ascending=False).groupby("race_id").head(rule["max_per_race"]["win"])
    return d.assign(bet="win", combo=d["horse_no"].astype(str))[["race_id", "date", "bet", "combo", "ev"]]


def favorite_place_bets(frame: pd.DataFrame, rule: dict) -> pd.DataFrame:
    d = frame[frame["odds"] < rule["favorite_place_odds"]]
    return d.assign(bet="place", combo=d["horse_no"].astype(str))[["race_id", "date", "bet", "combo"]]


def pair_bets(pred: pd.DataFrame, payouts: pd.DataFrame, rule: dict) -> pd.DataFrame:
    """馬連とワイド。確率帯ごとの実回収率は、買うレースより前の四半期だけから求める。"""
    edges, prior = np.array(rule["pair_bands"]), rule["pair_prior_bets"]
    paid = {k: dict(zip(zip(g["race_id"], g["combo"]), g["payout"])) for k, g in payouts[payouts["bet"].isin(["quinella", "wide"])].groupby("bet")}
    count = {k: np.zeros(len(edges) - 1) for k in paid}
    returned = {k: np.zeros(len(edges) - 1) for k in paid}
    finished, rows = [], []
    for _, part in pred[pred["p_market"].notna()].groupby("quarter"):
        l2, l3 = combos.fit_discount(finished) if len(finished) >= 500 else (0.85, 0.75)
        fresh = []
        for race_id, g in part.groupby("race_id", sort=False):
            if len(g) < 5:
                continue
            no, odds, pm = g["horse_no"].to_numpy(), g["odds"].to_numpy(), g["p_market"].to_numpy()
            market = combos.probabilities(pm, l2, l3)
            mine = combos.probabilities(g["p"].to_numpy(), l2, l3) if g["p"].notna().all() else None
            i, j = np.triu_indices(len(g), 1)
            names = [f"{min(a, b)}-{max(a, b)}" for a, b in zip(no[i], no[j])]
            for kind in paid:
                pk = market[kind][i, j]
                band = np.clip(np.searchsorted(edges, pk, side="right") - 1, 0, len(edges) - 2)
                money = np.array([paid[kind].get((race_id, c), 0.0) for c in names]) / 100
                fresh.append((kind, band, money))
                if mine is None:
                    continue
                rate = (returned[kind] + prior * backtest.PAYOUT_RATE[kind]) / (count[kind] + prior)
                ev = mine[kind][i, j] / pk * rate[band]
                ok = np.flatnonzero((ev >= rule["ev"]) & (odds[i] < rule["max_odds"]) & (odds[j] < rule["max_odds"]))
                for c in ok[np.argsort(-ev[ok])][: rule["max_per_race"][kind]]:
                    rows.append((race_id, g["date"].iloc[0], kind, names[c], ev[c]))
            place = {int(f): k for k, f in enumerate(g["finish_pos"]) if f == f and f <= 3}
            if len(place) == 3:
                finished.append((pm, place[1], place[2], place[3]))
        for kind, band, money in fresh:  # この四半期の結果は、次の四半期から使う
            count[kind] += np.bincount(band, minlength=len(edges) - 1)
            returned[kind] += np.bincount(band, weights=money, minlength=len(edges) - 1)
    return pd.DataFrame(rows, columns=["race_id", "date", "bet", "combo", "ev"])


def judge(bets: pd.DataFrame, payouts: pd.DataFrame, rule: dict, plan: dict) -> dict:
    settled = backtest.settle(bets, payouts)
    out = backtest.summary(settled, plan)
    if out["bets"]:
        low = rule["lower_percentile"]
        out["lower"] = backtest.day_bootstrap(settled["date"], settled["payout"].to_numpy(), np.full(len(settled), 100.0), plan, (low, 100 - low))[0]
    out["pass"] = bool(out["bets"] >= rule["min_bets"] and out["lower"] > 1)
    return out


def run(races, runners, payouts, period: dict, spec: dict, plan: dict) -> dict:
    pred = predict(prepare(races, runners), period, spec)
    rule = spec["betting"]
    pairs = pair_bets(pred, payouts, rule)
    bets = {"単勝": win_bets(pred, rule), "1.5倍未満の馬の複勝": favorite_place_bets(pred, rule),
            "馬連": pairs[pairs["bet"] == "quinella"], "ワイド": pairs[pairs["bet"] == "wide"]}
    return {"period": period, "information": information(pred, plan),
            "betting": {k: judge(v, payouts, rule, plan) for k, v in bets.items()}}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", choices=["dev", "confirm"])
    phase = parser.parse_args().phase
    spec, plan = (yaml.safe_load(p.read_text()) for p in (SPEC_PATH, backtest.PLAN_PATH))
    period = spec["periods"][phase]
    target = backtest.ROOT / "reports" / f"{'confirm' if phase == 'confirm' else 'confirm_dev'}.json"
    if phase == "confirm":
        if target.exists():
            sys.exit(f"確認実験は実施済みです: {target}")
        if not backtest.committed(SPEC_PATH):
            sys.exit("keiba/ に未コミットの変更があります。条件を固めてコミットしてから実行してください。")
    races, runners, payouts = features.load(period["test_end"], period["load_start"])
    per_year = races.groupby(races["date"].str[:4]).size().reindex(
        [str(y) for y in range(int(period["load_start"][:4]), int(period["test_end"][:4]) + 1)], fill_value=0)
    if (per_year < spec["min_races_per_year"]).any():
        sys.exit(f"取得が欠けている年があります: {per_year.to_dict()}")
    result = run(races, runners, payouts, period, spec, plan)
    target.write_text(json.dumps(result, ensure_ascii=False, indent=1, default=float))
    print(json.dumps(result, ensure_ascii=False, indent=1, default=float))
    return 0


if __name__ == "__main__":
    sys.exit(main())
