"""改良の5回目。騎手と馬の相性、騎手の調子と乗り方を足す。条件は jockey.yaml に、結果を見る前に固定してある。

使い方: uv run python -m experiments.improve5 features → tree / net → compare
学習は四半期ごとに保存するので、途中で止めても続きから動く。GPUは要らない。先に keiba.table で特徴量の表を作っておく。
"""

import argparse
import json
import time

import numpy as np
import pandas as pd
import yaml

from experiments import backtest, confirm, improve, jockey_features
from experiments.improve3 import blend
from keiba import features, model, table

EXTRA = features.DATA_DIR / "jockey_features.parquet"
OUT = features.DATA_DIR / "round5"
SPEC = yaml.safe_load((backtest.ROOT / "keiba" / "model.yaml").read_text())
FIRST, END = "2024Q2", improve.TEST_END
RIDER = ("jockey", "same_jockey", "combo", "sp_jockey", "x_horse_jockey", "x_jockey")


def about_rider(column: str) -> bool:
    return column.startswith(RIDER) or (column.startswith("ridge_") and "_jockey" in column)


def make_features() -> None:
    races, runners, _ = features.load(END, improve.LOAD_START)
    frame = jockey_features.build(races, runners)
    frame.to_parquet(EXTRA, index=False)
    print("特徴量", frame.shape)


def load() -> tuple[pd.DataFrame, dict[str, list[str]]]:
    frame = pd.read_parquet(table.CACHE)
    frame = frame[frame["date"] <= END].reset_index(drop=True)
    base = table.columns(frame)
    extra = pd.read_parquet(EXTRA)
    frame = frame.merge(extra, on=table.KEYS, how="left", validate="1:1")
    new = [c for c in extra if c.startswith("jk_")]
    assert frame["jk_pair_n"].notna().all(), "騎手の特徴量が付かない馬がいる"
    return frame, {"base": base, "jockey": base + new, "without": [c for c in base if not about_rider(c)]}


def split(frame: pd.DataFrame, q: str) -> tuple:
    quarter = frame["quarter"].to_numpy()
    b, past, now = table.market_power(frame, quarter < q), (quarter >= SPEC["learn_from"]) & (quarter < q), quarter == q
    return quarter, frame["finish_pos"].to_numpy(float), frame["race_id"].to_numpy(), b * frame["log_market"].to_numpy(), past, now


def fit_tree(X, frame, q, threads) -> np.ndarray:
    import lightgbm as lgb  # torch と同じ処理では動かさない（net.py の説明を参照）

    _, fin, ids, offset, past, now = split(frame, q)
    starts, y = model.group_index(ids[past]), model.win_target(fin[past], model.group_index(ids[past]))

    def objective(score, _):
        p = model.softmax(score + offset[past], starts)
        return p - y, np.maximum(p * (1 - p), 1e-6)

    params, total = {**SPEC["tree"]["params"], "verbose": -1, "num_threads": threads, "objective": objective}, 0
    data = lgb.Dataset(X[past], label=y, params={k: v for k, v in params.items() if k != "objective"}, free_raw_data=False)
    for seed in SPEC["tree"]["seeds"]:
        booster = lgb.train({**params, "seed": seed}, data, SPEC["tree"]["rounds"])
        total = total + model.softmax(booster.predict(X[now]) + offset[now], model.group_index(ids[now])) / len(SPEC["tree"]["seeds"])
    return total


def fit_net(X, frame, q, threads) -> dict[str, np.ndarray]:
    import torch

    from keiba import net

    torch.set_num_threads(threads)
    quarter, fin, ids, offset, past, now = split(frame, q)
    stop = sorted(set(quarter[past]))[-SPEC["net"]["stop_quarters"]]
    scale = net.scaler(X[past])
    data, (race, _), one = net.pack(net.apply_scale(X[past], *scale), offset[past], fin[past], ids[past])
    when = quarter[past][np.unique(race, return_index=True)[1]]
    learn, check = (torch.nonzero(torch.as_tensor(w, device=net.D) & one).squeeze(1) for w in (when < stop, when >= stop))
    ahead, (r, slot), _ = net.pack(net.apply_scale(X[now], *scale), offset[now], np.zeros(now.sum()), ids[now])
    out = {}
    for kind in SPEC["net"]["kinds"]:
        seeds = SPEC["net"]["seeds"]
        out[f"net_{kind}"] = sum(net.chance(net.train(kind, data, learn, check, s), ahead, r, slot).astype(float) for s in seeds) / len(seeds)
    return out


def run(step: str, names: list[str], quarters: list[str], threads: int) -> None:
    frame, sets = load()
    OUT.mkdir(exist_ok=True)
    for q in quarters or sorted(x for x in set(frame["quarter"]) if x >= FIRST):
        for name in names:
            path = OUT / f"{step}_{name}_{q}.parquet"
            if path.exists():
                continue
            began, X = time.time(), frame[sets[name]].to_numpy(np.float32)
            got = {"tree": fit_tree(X, frame, q, threads)} if step == "tree" else fit_net(X, frame, q, threads)
            frame.loc[frame["quarter"] == q, table.KEYS].assign(**{f"{name}_{k}": v for k, v in got.items()}).to_parquet(path, index=False)
            print(step, name, q, f"{len(sets[name])}列 {time.time() - began:.0f}秒", flush=True)


def compare() -> None:
    plan, rule = yaml.safe_load(backtest.PLAN_PATH.read_text()), yaml.safe_load(confirm.SPEC_PATH.read_text())["betting"]
    frame, _ = load()
    d = frame.loc[frame["quarter"] >= FIRST, [*table.KEYS, "date", "quarter", "odds", "finish_pos", "log_market"]].reset_index(drop=True)
    d["p_market"] = np.nan
    for q in sorted(d["quarter"].unique()):
        now = (d["quarter"] == q).to_numpy()
        d.loc[now, "p_market"] = model.softmax(table.market_power(frame, (frame["quarter"] < q).to_numpy()) * d.loc[now, "log_market"].to_numpy(), model.group_index(d.loc[now, "race_id"].to_numpy()))
    for step, name in (("tree", "base"), ("tree", "jockey"), ("tree", "without"), ("net", "base"), ("net", "jockey")):
        d = d.merge(pd.concat([pd.read_parquet(f) for f in sorted(OUT.glob(f"{step}_{name}_2*.parquet"))]), on=table.KEYS, how="left", validate="1:1")
    for name in ("base", "jockey"):
        d[f"{name}_net"] = blend(d, [f"{name}_net_mean", f"{name}_net_attention"], [0.5, 0.5])
        d[name] = blend(d, [f"{name}_tree", f"{name}_net"], [0.5, 0.5])
    assert d.drop(columns="finish_pos").notna().all().all(), "予測が欠けている"
    result: dict = {"races": int(d["race_id"].nunique())}
    for c, other in (("base", "p_market"), ("jockey", "p_market"), ("jockey", "base"), ("jockey_tree", "base_tree"), ("jockey_net", "base_net"), ("without_tree", "p_market"), ("base_tree", "without_tree")):
        s = result[f"{c} - {other}"] = improve.score(d, c, other, plan)
        print(f"{c:13s} − {other:13s} {s['gain']:+.5f} [{s['ci'][0]:+.5f},{s['ci'][1]:+.5f}]")
    result["effective"] = bool(result["jockey - base"]["ci"][0] > 0)
    payouts = features.load(END, improve.TEST_START)[2]
    for c in ("base", "jockey"):
        w = result[f"{c} 単勝"] = backtest.summary(backtest.settle(confirm.win_bets(d.assign(p=d[c]), rule), payouts), plan)
        print(c, "単勝", w["bets"], "点", w.get("roi"), w.get("ci"))
    print("効いたと言えるか", result["effective"])
    d.to_parquet(features.DATA_DIR / "improve5_dev.parquet", index=False)
    (backtest.ROOT / "reports" / "improve5_dev.json").write_text(json.dumps(result, ensure_ascii=False, indent=1, default=float) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("step", choices=["features", "tree", "net", "compare"])
    parser.add_argument("--sets", nargs="+", choices=["base", "jockey", "without"])
    parser.add_argument("--quarters", nargs="+", default=[])
    parser.add_argument("--threads", type=int, default=4)
    args = parser.parse_args()
    if args.step == "features":
        make_features()
    elif args.step == "compare":
        compare()
    else:
        run(args.step, args.sets or (["base", "jockey", "without"] if args.step == "tree" else ["base", "jockey"]), args.quarters, args.threads)
