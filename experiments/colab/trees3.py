"""改良の3回目・木のモデル。葉の数 {8,16} × 学習回数 {400,800,1600}。四半期ごとに保存する。"""
import time

import lightgbm as lgb
import numpy as np
import pandas as pd
import yaml

import gpu
from experiments import confirm
from keiba import features, model
from experiments import improve2 as I

LEAVES, ROUNDS = [8, 16], [400, 800, 1600]


def load():
    spec = yaml.safe_load(confirm.SPEC_PATH.read_text())["residual"]
    f = pd.read_parquet(I.CACHE)
    cols = I.feature_sets(f, spec["market_columns"])["ridge"]
    base = f[["race_id", "date", "quarter", "horse_no", "odds", "finish_pos", "log_market"]].copy()
    return spec, f[cols].astype(np.float32).to_numpy(), cols, base


def main():
    out = features.DATA_DIR / "trees3"
    out.mkdir(exist_ok=True)
    spec, X, _, base = load()
    q_, fin, ids, lm = (base[c].to_numpy() for c in ("quarter", "finish_pos", "race_id", "log_market"))
    fin = fin.astype(float)
    for q in sorted(x for x in set(q_) if x >= "2024Q2"):
        if (out / f"{q}.parquet").exists():
            continue
        b, past, now, res = confirm.market_power(base, q_ < q), (q_ >= "2018Q1") & (q_ < q), q_ == q, {}
        starts, Xn = model.group_index(ids[now]), X[now]
        obj, y = gpu.objective(fin[past], ids[past], b * lm[past], I.STAGES["win"])
        P = {**spec["params"], "device_type": "gpu", "gpu_use_dp": True, "verbose": -1, "num_threads": 1}
        d = gpu.dataset(X[past], y, P)
        for leaves in LEAVES:
            for seed in I.SEEDS:
                m = lgb.train({**P, "num_leaves": leaves, "objective": obj, "seed": seed}, d, ROUNDS[-1])
                for n in ROUNDS:
                    k = f"tree{leaves}_{n}"
                    res[k] = res.get(k, 0) + model.softmax(m.predict(Xn, num_iteration=n) + b * lm[now], starts) / len(I.SEEDS)
            print(time.strftime("%H:%M:%S"), q, "葉", leaves, flush=True)
        base.loc[now, ["race_id", "horse_no"]].assign(**res).to_parquet(out / f"{q}.parquet")
    print("終了", flush=True)


if __name__ == "__main__":
    main()
