"""予想のモデルを学習して保存する。Google Colab（T4）の中で動く。手元からは run.py が送って動かす。

使い方: python train.py <表の名前> <四半期>...   例: python train.py features.parquet 2026Q4
それぞれの四半期について、それより前のレースだけで学習し、models/<四半期>/ に保存する。成績は計算も表示もしない。
"""

import json
import sys
import time

import gpu
import lightgbm as lgb
import numpy as np
import pandas as pd
import torch
import yaml

from keiba import net, table
from keiba.paths import DATA_DIR


def say(*x):
    print(time.strftime("%H:%M:%S"), *x, flush=True)


def fit_tree(spec, X, fin, ids, offset, out):
    objective, y = gpu.objective(fin, ids, offset, (1.0,))
    P = {**spec["params"], "device_type": "gpu", "gpu_use_dp": True, "verbose": -1, "num_threads": 1}
    data = gpu.dataset(X, y, P)
    for seed in spec["seeds"]:
        lgb.train({**P, "objective": objective, "seed": seed}, data, spec["rounds"]).save_model(out / f"tree_{seed}.txt")
        say("木", seed)


def fit_net(spec, X, fin, ids, offset, quarter, out):
    stop = sorted(set(quarter))[-spec["stop_quarters"]]
    mean, std, flags = net.scaler(X)
    np.savez(out / "scale.npz", mean=mean, std=std, flags=flags)
    data, (race, _), one = net.pack(net.apply_scale(X, mean, std, flags), offset, fin, ids)
    when = quarter[np.unique(race, return_index=True)[1]]
    learn, check = (torch.nonzero(torch.as_tensor(w, device=net.D) & one).squeeze(1) for w in (when < stop, when >= stop))
    saved = {}
    for kind in spec["kinds"]:
        for seed in spec["seeds"]:
            saved[f"{kind}_{seed}"] = {k: v.cpu() for k, v in net.train(kind, data, learn, check, seed).state_dict().items()}
        say("ネット", kind)
    torch.save(saved, out / "nets.pt")


def main(name, *quarters):
    spec = yaml.safe_load((DATA_DIR / "model.yaml").read_text())
    frame = pd.read_parquet(DATA_DIR / name)
    columns = table.columns(frame)
    X = frame[columns].to_numpy(np.float32)
    q_, fin, ids, lm = (frame[c].to_numpy() for c in ("quarter", "finish_pos", "race_id", "log_market"))
    fin = fin.astype(float)
    for q in quarters:
        out = DATA_DIR / "models" / q
        out.mkdir(parents=True, exist_ok=True)
        b, past = table.market_power(frame, q_ < q), (q_ >= spec["learn_from"]) & (q_ < q)
        say(q, "学習に使う行", int(past.sum()))
        fit_tree(spec["tree"], X[past], fin[past], ids[past], b * lm[past], out)
        fit_net(spec["net"], X[past], fin[past], ids[past], b * lm[past], q_[past], out)
        (out / "meta.json").write_text(json.dumps({"quarter": q, "market_power": b, "last_race": str(ids[past].max()), "columns": columns, "spec": spec}, ensure_ascii=False))
        say(q, "保存")
    print("終了", flush=True)


if __name__ == "__main__":
    main(*sys.argv[1:])
