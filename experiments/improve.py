"""予想の改良の比較。候補と選び方は plan.yaml の「予想の改良」に、結果を見る前に固定してある。

判定に使うのは開発期間（2024-04〜2025-12）だけ。2026年は読まない。
使い方: uv run python -m experiments.improve
"""

import json
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pandas as pd
import yaml

from experiments import backtest, confirm
from keiba import features, model, ratings

LOAD_START, TRAIN_START, TEST_START, TEST_END = "2017-01-01", "2018-01-01", "2024-04-01", "2025-12-31"
ROUNDS = [50, 100, 200, 400, 800]
SEEDS = [1, 2, 3]


def _fit(job) -> tuple:
    q, name, b, spec, train, test = job
    starts = model.group_index(test["ids"])
    total = np.zeros((len(ROUNDS), len(test["ids"])))
    for seed in SEEDS:
        booster = confirm.fit_residual(train["X"], train["finish"], train["ids"], b * train["lm"], {**spec, "rounds": ROUNDS[-1]}, seed)
        for k, n in enumerate(ROUNDS):
            total[k] += model.softmax(booster.predict(test["X"], num_iteration=n) + b * test["lm"], starts)
    return q, name, total / len(SEEDS)


def predict(frame: pd.DataFrame, sets: dict[str, list[str]], spec: dict, workers: int = 6) -> pd.DataFrame:
    first, test_first = pd.Period(TRAIN_START, "Q"), pd.Period(TEST_START, "Q")
    quarter = frame["quarter"].to_numpy()
    base = {"finish": frame["finish_pos"].to_numpy(float), "ids": frame["race_id"].to_numpy(), "lm": frame["log_market"].to_numpy()}
    matrix = {k: frame[c].astype(float).to_numpy() for k, c in sets.items()}
    out = frame[["race_id", "date", "quarter", "horse_no", "odds", "finish_pos"]].copy()
    jobs = []
    for q in sorted(x for x in set(quarter) if x >= test_first):
        b, now = confirm.market_power(frame, quarter < q), quarter == q
        past = (quarter >= first) & (quarter < q)
        out.loc[now, "p_market"] = model.softmax(b * base["lm"][now], model.group_index(base["ids"][now]))
        for name, X in matrix.items():
            jobs.append((q, name, b, spec, *({"X": X[m], **{k: v[m] for k, v in base.items()}} for m in (past, now))))
    with ProcessPoolExecutor(workers) as pool:
        for q, name, p in pool.map(_fit, jobs):
            for k, n in enumerate(ROUNDS):
                out.loc[quarter == q, f"{name}_{n}"] = p[k]
    return out[out["p_market"].notna()]


def score(pred: pd.DataFrame, column: str, other: str, plan: dict) -> dict:
    won = pred[pred["finish_pos"] == 1].drop_duplicates("race_id")
    gain = (np.log(won[column]) - np.log(won[other])).to_numpy()
    return {"gain": float(gain.mean()), "ci": backtest.day_bootstrap(won["date"], gain, np.ones(len(won)), plan)}


def main() -> None:
    plan, spec = yaml.safe_load(backtest.PLAN_PATH.read_text()), yaml.safe_load(confirm.SPEC_PATH.read_text())
    races, runners, payouts = features.load(TEST_END, LOAD_START)
    base = confirm.prepare(races, runners)
    market = spec["residual"]["market_columns"]
    skip = {"quarter", *market}
    now = market + [c for c in features.columns(base) if c not in skip]
    frame = ratings.attach(base, races, runners)
    sets = {"now": now, "rated": now + ratings.COLUMNS}
    pred = predict(frame, sets, spec["residual"])
    pred.to_parquet(features.DATA_DIR / "improve_dev.parquet")
    rule, result = spec["betting"], {}
    for name in sets:
        for n in ROUNDS:
            c = f"{name}_{n}"
            bets = confirm.win_bets(pred.assign(p=pred[c]), rule)
            row = {"over_market": score(pred, c, "p_market", plan), "over_now_50": score(pred, c, "now_50", plan),
                   "win_bets": backtest.summary(backtest.settle(bets, payouts), plan)}
            result[c] = row
            w = row["win_bets"]
            print(f"{c:10s} 市場へ{row['over_market']['gain']:+.5f} [{row['over_market']['ci'][0]:+.5f},{row['over_market']['ci'][1]:+.5f}]"
                  f"  今との差{row['over_now_50']['gain']:+.5f}  単勝{w['bets']}点 {w.get('roi', float('nan')):.3f}", flush=True)
    (backtest.ROOT / "reports" / "improve_dev.json").write_text(json.dumps(result, ensure_ascii=False, indent=1, default=float))


if __name__ == "__main__":
    main()
