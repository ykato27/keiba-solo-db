"""改良の3回目・ニューラルネット。市場確率を出発点に、レース内のずれだけを学ぶ。

学習をやめる時点は、判定する四半期の直前2四半期で決める。判定する四半期の結果は一切使わない。
"""
import copy
import sys
import time

import numpy as np
import torch
from torch import nn

from keiba import confirm, features, model
from trees3 import load

D = "cuda"
SEEDS, EPOCHS, BATCH, PATIENCE = [1, 2, 3, 4, 5], 40, 256, 6
MAX = 18


class MeanNet(nn.Module):
    """自分の特徴と、出走馬全体の平均だけを見る。"""

    def __init__(self, n):
        super().__init__()
        self.embed = nn.Sequential(nn.Dropout(0.1), nn.Linear(n, 128), nn.SiLU(), nn.Dropout(0.4), nn.Linear(128, 64), nn.SiLU())
        self.head = nn.Sequential(nn.Dropout(0.3), nn.Linear(128, 32), nn.SiLU(), nn.Linear(32, 1))
        nn.init.zeros_(self.head[-1].weight)

    def forward(self, x, mask):
        h = self.embed(x)
        mean = (h * mask[..., None]).sum(1, keepdim=True) / mask.sum(1)[:, None, None]
        return self.head(torch.cat([h, mean.expand_as(h)], -1)).squeeze(-1)


class AttentionNet(nn.Module):
    """出走馬どうしを見比べる。"""

    def __init__(self, n):
        super().__init__()
        self.embed = nn.Sequential(nn.Dropout(0.1), nn.Linear(n, 64), nn.SiLU())
        layer = nn.TransformerEncoderLayer(64, 4, 128, 0.3, "gelu", batch_first=True, norm_first=True)
        self.body = nn.TransformerEncoder(layer, 2, enable_nested_tensor=False)
        self.head = nn.Linear(64, 1)
        nn.init.zeros_(self.head.weight)

    def forward(self, x, mask):
        return self.head(self.body(self.embed(x), src_key_padding_mask=mask == 0)).squeeze(-1)


NETS = {"mean": MeanNet, "attention": AttentionNet}


def pack(X, offset, finish, ids):
    """レース × 最大18頭 の形にする。同着で1着が1頭でないレースは学習に使わない。"""
    starts = model.group_index(ids)
    sizes = np.diff(np.append(starts, len(ids)))
    race, slot = np.repeat(np.arange(len(starts)), sizes), np.arange(len(ids)) - np.repeat(starts, sizes)
    x = np.zeros((len(starts), MAX, X.shape[1]), np.float32)
    off, mask, won = np.zeros((len(starts), MAX), np.float32), np.zeros((len(starts), MAX), np.float32), np.zeros((len(starts), MAX), np.float32)
    x[race, slot], off[race, slot], mask[race, slot], won[race, slot] = X, offset, 1, finish == 1
    return [torch.as_tensor(a, device=D) for a in (x, off, mask, won)], (race, slot), torch.as_tensor(won.sum(1) == 1, device=D)


def scale(X, past):
    """学習期間だけで平均と幅を求める。欠けた値は0にし、欠けた印を列に足す。"""
    mean, std = np.nanmean(X[past], 0), np.nanstd(X[past], 0) + 1e-6
    missing = np.isnan(X)
    flag = missing[:, missing[past].mean(0) > 0.01].astype(np.float32)
    return np.concatenate([np.nan_to_num(np.clip((X - mean) / std, -5, 5)), flag], 1).astype(np.float32)


def nll(net, data, index):
    x, off, mask, won = (a[index] for a in data)
    score = (net(x, mask) + off).masked_fill(mask == 0, -1e9)
    return -(torch.log_softmax(score, 1) * won).sum(1).mean()


def train(kind, data, fit_index, stop_index, seed):
    torch.manual_seed(seed)
    net = NETS[kind](data[0].shape[-1]).to(D)
    steps = EPOCHS * (len(fit_index) // BATCH)
    opt = torch.optim.AdamW(net.parameters(), 1e-3, weight_decay=0.05)
    plan = torch.optim.lr_scheduler.OneCycleLR(opt, 1e-3, total_steps=steps + 1)
    best, kept, wait = np.inf, None, 0
    for _ in range(EPOCHS):
        net.train()
        order = fit_index[torch.randperm(len(fit_index), device=D)]
        for i in range(len(order) // BATCH):
            opt.zero_grad()
            nll(net, data, order[i * BATCH:(i + 1) * BATCH]).backward()
            nn.utils.clip_grad_norm_(net.parameters(), 1.0)
            opt.step()
            plan.step()
        net.eval()
        with torch.no_grad():
            now = nll(net, data, stop_index).item()
        if now < best:
            best, kept, wait = now, copy.deepcopy(net.state_dict()), 0
        elif (wait := wait + 1) >= PATIENCE:
            break
    net.load_state_dict(kept)
    return net.eval()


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
