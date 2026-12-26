"""改良の3回目・ニューラルネット。市場確率を出発点に、レース内のずれだけを学ぶ。

学習をやめる時点は、判定する四半期の直前2四半期で決める。判定する四半期の結果は一切使わない。
"""
import sys
import time

import numpy as np
import torch

from experiments import confirm
from keiba import features, model
from keiba.net import NETS, apply_scale, pack, scaler, train
from trees3 import load

D = "cuda"
SEEDS = [1, 2, 3, 4, 5]


def scale(X, past):
    return apply_scale(X, *scaler(X[past]))


def main(only=None):
    out = features.DATA_DIR / "nets3"
    out.mkdir(exist_ok=True)
    _, X, _, base = load()
    q_, fin, ids, lm = (base[c].to_numpy() for c in ("quarter", "finish_pos", "race_id", "log_market"))
    quarters = sorted(set(q_))
    for q in [x for x in quarters if x >= "2024Q2" and (only is None or x == only)]:
        if (out / f"{q}.parquet").exists():
            continue
        b, use, now, res = confirm.market_power(base, q_ < q), (q_ >= "2018Q1") & (q_ <= q), q_ == q, {}
        stop = quarters[quarters.index(q) - 2]
        data, (race, slot), one = pack(scale(X, (q_ >= "2018Q1") & (q_ < q))[use], b * lm[use], fin[use].astype(float), ids[use])
        when = q_[use][np.unique(race, return_index=True)[1]]
        fit_index, stop_index = (torch.nonzero(torch.as_tensor(w, device=D) & one).squeeze(1) for w in (when < stop, (when >= stop) & (when < q)))
        target = np.flatnonzero(when == q)
        inside = np.isin(race, target)
        for kind in NETS:
            total = 0
            for seed in SEEDS:
                net = train(kind, data, fit_index, stop_index, seed)
                with torch.no_grad():
                    x, off, mask, _ = (a[torch.as_tensor(target, device=D)] for a in data)
                    p = torch.softmax((net(x, mask) + off).masked_fill(mask == 0, -1e9), 1).cpu().numpy()
                total = total + p / len(SEEDS)
            res[f"net_{kind}"] = total[race[inside] - target[0], slot[inside]]
            print(time.strftime("%H:%M:%S"), q, kind, flush=True)
        base.loc[now, ["race_id", "horse_no"]].assign(**res).to_parquet(out / f"{q}.parquet")
    print("終了", flush=True)


if __name__ == "__main__":
    main(*sys.argv[1:])
