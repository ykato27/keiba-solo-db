"""予想の改良の2回目。候補・選び方・買い方の比べ方は plan.yaml に、結果を見る前に固定してある。

判定に使うのは開発期間（2024-04〜2025-12）だけ。2026年は読まない。
使い方: uv run python -m experiments.improve2 features / fit / compare
学習はメモリを使い切るので、手元の fit ではなく colab/ の手順で行う。
"""

import argparse
import json
from concurrent.futures import ProcessPoolExecutor

import lightgbm as lgb
import numpy as np
import pandas as pd
import yaml

from experiments import backtest, confirm, improve
from keiba import features, model, ratings, ridge, surprise

CACHE = features.DATA_DIR / "improve2_features.parquet"
PRED = features.DATA_DIR / "improve2_dev.parquet"
ROUNDS, SEEDS = [100, 200, 400], [1, 2]
STAGES = {"win": (1.0,), "top3": (1.0, 0.8, 0.65)}  # 2着・3着の争いで縮める力の差。1回目の検証で推定した値


def make_features() -> None:
    races, runners, _ = features.load(improve.TEST_END, improve.LOAD_START)
    with ProcessPoolExecutor(3) as pool:
        base, sp, rg = (pool.submit(f, races, runners) for f in (_base, surprise.build, ridge.build))
        frame = base.result()
        for extra in (sp.result(), rg.result()):
            frame = frame.merge(extra, on=["race_id", "horse_no"], how="left", validate="1:1")
    frame.assign(quarter=frame["quarter"].astype(str)).to_parquet(CACHE)
    print("特徴量", frame.shape, flush=True)


def _base(races, runners):
    return ratings.attach(confirm.prepare(races, runners), races, runners)


def fit(X, finish, ids, offset, spec: dict, seed: int, stages: tuple) -> lgb.Booster:
    """市場を出発点に、着順（1着だけ、または3着まで）の起こりやすさを最大にする。"""
    starts = model.group_index(ids)
    sizes = np.diff(np.append(starts, len(ids)))
    top = [(finish == k + 1).astype(float) for k in range(len(stages))]
    counted = [np.repeat(np.add.reduceat(t, starts), sizes) == 1 for t in top]  # 同着・欠けのある着順は使わない
    gone = [np.isin(finish, np.arange(1, k + 1)) for k in range(len(stages))]

    def objective(score, _):
        grad, hess = np.zeros(len(score)), np.zeros(len(score))
        for power, t, use, out in zip(stages, top, counted, gone):
            u = np.where(out, -np.inf, power * (score + offset))
            e = np.exp(u - np.repeat(np.maximum.reduceat(u, starts), sizes))
            p = e / np.repeat(np.add.reduceat(e, starts), sizes)
            grad += power * (p - t) * use
            hess += power ** 2 * p * (1 - p) * use
        return grad, np.maximum(hess, 1e-6)

    params = {**spec["params"], "objective": objective, "seed": seed, "verbose": -1, "num_threads": 2}
    return lgb.train(params, lgb.Dataset(X, label=top[0]), ROUNDS[-1])


_shared: dict = {}


def _load(columns: list[str]) -> None:
    frame = pd.read_parquet(CACHE)
    _shared.update(X=frame[columns].astype(np.float32).to_numpy(), finish=frame["finish_pos"].to_numpy(float),
                   ids=frame["race_id"].to_numpy(), lm=frame["log_market"].to_numpy(), quarter=frame["quarter"].to_numpy())


def _job(job) -> tuple:
    q, b, name, cols, target, spec, seed = job
    s = _shared
    past, now = (s["quarter"] >= "2018Q1") & (s["quarter"] < q), s["quarter"] == q
    booster = fit(s["X"][past][:, cols], s["finish"][past], s["ids"][past], b * s["lm"][past], spec, seed, STAGES[target])
    starts = model.group_index(s["ids"][now])
    return q, f"{name}_{target}", [model.softmax(booster.predict(s["X"][now][:, cols], num_iteration=n) + b * s["lm"][now], starts) for n in ROUNDS]


def feature_sets(frame: pd.DataFrame, market: list[str]) -> dict[str, list[str]]:
    skip = {"quarter", *market, *ratings.COLUMNS}
    new = [c for c in frame if c.startswith(("sp_", "ridge_"))]
    rated = market + [c for c in features.columns(frame) if c not in skip and c not in new] + ratings.COLUMNS
    sp = [c for c in new if c.startswith("sp_")]
    return {"rated": rated, "sp": rated + sp, "ridge": rated + new}


def run_fit() -> None:
    spec = yaml.safe_load(confirm.SPEC_PATH.read_text())
    frame = pd.read_parquet(CACHE)
    sets = feature_sets(frame, spec["residual"]["market_columns"])
    columns = sets["ridge"]
    out = frame[["race_id", "date", "quarter", "horse_no", "odds", "finish_pos"]].copy()
    quarter, jobs = frame["quarter"].to_numpy(), []
    for q in sorted(x for x in set(quarter) if x >= "2018Q1"):  # 券種の回収率の蓄積用に、市場確率は2018年から残す
        b, now = confirm.market_power(frame, quarter < q), quarter == q
        out.loc[now, "p_market"] = model.softmax(b * frame["log_market"].to_numpy()[now], model.group_index(frame["race_id"].to_numpy()[now]))
        if q >= "2024Q2":
            jobs += [(q, b, name, [columns.index(c) for c in cols], target, spec["residual"], seed)
                     for name, cols in sets.items() for target in STAGES for seed in SEEDS]
    total: dict = {}
    with ProcessPoolExecutor(6, initializer=_load, initargs=(columns,)) as pool:
        for i, (q, name, p) in enumerate(pool.map(_job, jobs)):
            for n, x in zip(ROUNDS, p):
                total[q, f"{name}_{n}"] = total.get((q, f"{name}_{n}"), 0) + x / len(SEEDS)
            if i % 12 == 11:
                print(f"学習 {i + 1}/{len(jobs)}", flush=True)
    for (q, c), p in total.items():
        out.loc[quarter == q, c] = p
    out.to_parquet(PRED)


def compare() -> None:
    """保存した予測を比べる。学習をColabで行った場合も同じ処理で採点する。"""
    plan, out, result = yaml.safe_load(backtest.PLAN_PATH.read_text()), pd.read_parquet(PRED), {}
    tested = out[out["rated_win_100"].notna()]
    names = [f"{name}_{target}_{n}" for target in STAGES for name in ("rated", "sp", "ridge") for n in ROUNDS]
    for c in names:
        result[c] = {"over_market": improve.score(tested, c, "p_market", plan), "over_round1": improve.score(tested, c, "rated_win_100", plan)}
        g, o = result[c]["over_market"], result[c]["over_round1"]
        print(f"{c:16s} 市場へ{g['gain']:+.5f} [{g['ci'][0]:+.5f},{g['ci'][1]:+.5f}]  1回目との差{o['gain']:+.5f} [{o['ci'][0]:+.5f},{o['ci'][1]:+.5f}]")
    (backtest.ROOT / "reports" / "improve2_dev.json").write_text(json.dumps(result, ensure_ascii=False, indent=1, default=float))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("step", choices=["features", "fit", "compare"])
    {"features": make_features, "fit": run_fit, "compare": compare}[parser.parse_args().step]()
