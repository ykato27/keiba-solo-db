"""市場確率を出発点に、レース内のずれだけを学ぶニューラルネット。学習はColab、予想は手元で動かす。

LightGBM と torch を同じ処理で動かすと、並列計算の部品がぶつかって落ちる（macOS）。
そのため、予想のときは forecast.py から `python -m keiba.net <入力> <出力>` として、別の処理で動かす。
"""

import copy
import json
import sys
from pathlib import Path

import numpy as np
import torch
from torch import nn

from keiba import model

D = "cuda" if torch.cuda.is_available() else "cpu"
EPOCHS, BATCH, PATIENCE = 40, 256, 6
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


def scaler(X):
    """学習期間だけで求めた平均と幅、欠けが1%を超える列。"""
    return np.nanmean(X, 0), np.nanstd(X, 0) + 1e-6, np.isnan(X).mean(0) > 0.01


def apply_scale(X, mean, std, flags):
    """欠けた値は0にし、欠けた印を列に足す。"""
    return np.concatenate([np.nan_to_num(np.clip((X - mean) / std, -5, 5)), np.isnan(X)[:, flags].astype(np.float32)], 1).astype(np.float32)


def chance(net, data, race, slot):
    """馬ごとの勝つ確率。"""
    with torch.no_grad():
        x, off, mask, _ = data
        p = torch.softmax((net(x, mask) + off).masked_fill(mask == 0, -1e9), 1).cpu().numpy()
    return p[race, slot]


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


def predict(folder, spec: dict, X, offset, ids) -> list[np.ndarray]:
    """保存した重みで、種類ごとに、種の平均の確率を返す。"""
    scale, weights = np.load(folder / "scale.npz"), torch.load(folder / "nets.pt", weights_only=True)
    data, (race, slot), _ = pack(apply_scale(X, scale["mean"], scale["std"], scale["flags"]), offset, np.zeros(len(ids)), ids)
    out = []
    for kind in spec["kinds"]:
        total = 0
        for seed in spec["seeds"]:
            m = NETS[kind](data[0].shape[-1]).to(D)
            m.load_state_dict(weights[f"{kind}_{seed}"])
            total = total + chance(m.eval(), data, race, slot) / len(spec["seeds"])
        out.append(total.astype(float))
    return out


if __name__ == "__main__":
    given = np.load(sys.argv[1])
    np.save(sys.argv[2], predict(Path(str(given["folder"])), json.loads(str(given["spec"])), given["X"], given["offset"], given["ids"]))
