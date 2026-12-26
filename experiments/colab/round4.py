"""改良の4回目。3回目の選んだ候補と同じ設定のまま、特徴量だけを増やして学習する（extra.yaml）。

使い方: python round4.py check / tree / net
"""
import sys
import time

import lightgbm as lgb
import numpy as np
import pandas as pd
import torch

import gpu
import nets3
from experiments import confirm
from keiba import features, model
from experiments import improve2 as I
from trees3 import load

LEAVES, ROUNDS = 8, 800  # 3回目で選んだ木


def tables():
    """列の並びは、3回目の列・x_・today_ の順。3回目の列は、増やす前の表から決める。"""
    spec, X, cols, base = load()
    extra = pd.read_parquet(features.DATA_DIR / "extra_features.parquet")
    assert (extra[["race_id", "horse_no"]].to_numpy() == base[["race_id", "horse_no"]].to_numpy()).all(), "行の並びが違う"
    more, today = ([c for c in extra if c.startswith(k)] for k in ("x_", "today_"))
    assert not {c for c in cols if c.startswith(("x_", "today_"))}, "増やす列が基準の列に混ざっている"
    assert len(more) + len(today) + 2 == extra.shape[1]
    X = np.concatenate([X, extra[more + today].to_numpy(np.float32)], 1)
    return spec, X, {"base": len(cols), "more": len(cols) + len(more), "today": X.shape[1]}, base


def tree(spec, X, base, q):
    q_, fin, ids, lm = (base[c].to_numpy() for c in ("quarter", "finish_pos", "race_id", "log_market"))
    b, past, now = confirm.market_power(base, q_ < q), (q_ >= "2018Q1") & (q_ < q), q_ == q
    obj, y = gpu.objective(fin[past].astype(float), ids[past], b * lm[past], I.STAGES["win"])
    P = {**spec["params"], "device_type": "gpu", "gpu_use_dp": True, "verbose": -1, "num_threads": 1, "num_leaves": LEAVES, "objective": obj}
    d, starts = gpu.dataset(X[past], y, {k: v for k, v in P.items() if k != "objective"}), model.group_index(ids[now])
    models = [lgb.train({**P, "seed": s}, d, ROUNDS) for s in I.SEEDS]
    return {"tree": sum(model.softmax(m.predict(X[now]) + b * lm[now], starts) for m in models) / len(models)}


def net(spec, X, base, q):
    """nets3.main と同じ学習。学習をやめる時点は、判定する四半期の直前2四半期だけで決める。"""
    q_, fin, ids, lm = (base[c].to_numpy() for c in ("quarter", "finish_pos", "race_id", "log_market"))
    quarters = sorted(set(q_))
    b, use, now = confirm.market_power(base, q_ < q), (q_ >= "2018Q1") & (q_ <= q), q_ == q
    stop = quarters[quarters.index(q) - 2]
    data, (race, slot), one = nets3.pack(nets3.scale(X, (q_ >= "2018Q1") & (q_ < q))[use], b * lm[use], fin[use].astype(float), ids[use])
    when = q_[use][np.unique(race, return_index=True)[1]]
    fit_index, stop_index = (torch.nonzero(torch.as_tensor(w, device="cuda") & one).squeeze(1) for w in (when < stop, (when >= stop) & (when < q)))
    target = np.flatnonzero(when == q)
    inside, res = np.isin(race, target), {}
    for kind in nets3.NETS:
        total = 0
        for seed in nets3.SEEDS:
            m = nets3.train(kind, data, fit_index, stop_index, seed)
            with torch.no_grad():
                x, off, mask, _ = (a[torch.as_tensor(target, device="cuda")] for a in data)
                total = total + torch.softmax((m(x, mask) + off).masked_fill(mask == 0, -1e9), 1).cpu().numpy() / len(nets3.SEEDS)
        res[f"net_{kind}"] = total[race[inside] - target[0], slot[inside]]
    assert len(res["net_mean"]) == now.sum()
    return res


def main(step):
    spec, X, width, base = tables()
    print(width, flush=True)
    if step == "check":
        base.loc[base["quarter"] == "2024Q2", ["race_id", "horse_no"]].assign(**tree(spec, X[:, :width["base"]], base, "2024Q2")).to_parquet(features.DATA_DIR / "check4.parquet")
        return print("終了", flush=True)
    out = features.DATA_DIR / "round4"
    out.mkdir(exist_ok=True)
    for q in sorted(x for x in set(base["quarter"]) if x >= "2024Q2"):
        path, now = out / f"{step}_{q}.parquet", base["quarter"] == q
        if path.exists():
            continue
        res = {}
        for name in ("more", "today"):
            res |= {f"{name}_{k}": v for k, v in {"tree": tree, "net": net}[step](spec, X[:, :width[name]], base, q).items()}
            print(time.strftime("%H:%M:%S"), step, q, name, flush=True)
        base.loc[now, ["race_id", "horse_no"]].assign(**res).to_parquet(path)
    print("終了", flush=True)


if __name__ == "__main__":
    main(sys.argv[1])
