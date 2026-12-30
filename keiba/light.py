"""学習済みのニューラルネットの計算を、numpy だけで行う。torch の入っていない所（Cloudflare）でも予想できるようにするため。

重みは nets.pt（torch の形式）から nets.npz へ1回だけ直しておく。
使い方: uv run python -m keiba.light 2027Q1
"""

import json
import sys

import numpy as np
from scipy.special import erf

from keiba import model

MAX = 18


def arrays(X, offset, finish, ids):
    """レース × 最大18頭 の形にする。"""
    starts = model.group_index(ids)
    sizes = np.diff(np.append(starts, len(ids)))
    race, slot = np.repeat(np.arange(len(starts)), sizes), np.arange(len(ids)) - np.repeat(starts, sizes)
    x = np.zeros((len(starts), MAX, X.shape[1]), np.float32)
    off, mask, won = np.zeros((len(starts), MAX), np.float32), np.zeros((len(starts), MAX), np.float32), np.zeros((len(starts), MAX), np.float32)
    x[race, slot], off[race, slot], mask[race, slot], won[race, slot] = X, offset, 1, finish == 1
    return (x, off, mask, won), (race, slot)


def apply_scale(X, mean, std, flags):
    """欠けた値は0にし、欠けた印を列に足す。"""
    return np.concatenate([np.nan_to_num(np.clip((X - mean) / std, -5, 5)), np.isnan(X)[:, flags].astype(np.float32)], 1).astype(np.float32)


def silu(x):
    return x / (1 + np.exp(-x))


def linear(w, name, x):
    return x @ w[f"{name}.weight"].T + w[f"{name}.bias"]


def norm(w, name, x):
    d = x - x.mean(-1, keepdims=True)
    return d / np.sqrt((d * d).mean(-1, keepdims=True) + 1e-5) * w[f"{name}.weight"] + w[f"{name}.bias"]


def mean_net(w, x, mask):
    h = silu(linear(w, "embed.4", silu(linear(w, "embed.1", x))))
    middle = (h * mask[..., None]).sum(1, keepdims=True) / mask.sum(1)[:, None, None]
    return linear(w, "head.3", silu(linear(w, "head.1", np.concatenate([h, np.broadcast_to(middle, h.shape)], -1))))[..., 0]


def attention(w, name, x, mask, heads=4):
    n, m, d = x.shape
    q, k, v = (a.reshape(n, m, heads, d // heads).transpose(0, 2, 1, 3) for a in np.split(x @ w[f"{name}.in_proj_weight"].T + w[f"{name}.in_proj_bias"], 3, -1))
    s = np.where(mask[:, None, None] == 0, -np.inf, q @ k.transpose(0, 1, 3, 2) / np.sqrt(d // heads))
    e = np.exp(s - s.max(-1, keepdims=True))
    return linear(w, f"{name}.out_proj", (e / e.sum(-1, keepdims=True) @ v).transpose(0, 2, 1, 3).reshape(n, m, d))


def attention_net(w, x, mask):
    h = silu(linear(w, "embed.1", x))
    for i in range(2):
        at = f"body.layers.{i}"
        h = h + attention(w, f"{at}.self_attn", norm(w, f"{at}.norm1", h), mask)
        g = linear(w, f"{at}.linear1", norm(w, f"{at}.norm2", h))
        h = h + linear(w, f"{at}.linear2", g * (1 + erf(g / np.sqrt(2))) / 2)
    return linear(w, "head", h)[..., 0]


NETS = {"mean": mean_net, "attention": attention_net}


def ready(folder, spec: dict, offset, ids):
    """特徴量を渡すと、種類ごとに、種の平均の勝つ確率を返す関数。重みは1回だけ読む。"""
    scale, saved = np.load(folder / "scale.npz"), np.load(folder / "nets.npz")
    mean, std, flags = scale["mean"], scale["std"], scale["flags"]
    weights = {(kind, seed): {k.split("/")[1]: saved[k] for k in saved.files if k.startswith(f"{kind}_{seed}/")} for kind in spec["kinds"] for seed in spec["seeds"]}

    def answer(X) -> list[np.ndarray]:
        (x, off, mask, _), at = arrays(apply_scale(X, mean, std, flags), offset, np.zeros(len(ids)), ids)
        out = []
        for kind in spec["kinds"]:
            total = 0
            for seed in spec["seeds"]:
                score = NETS[kind](weights[kind, seed], x, mask) + off
                e = np.where(mask == 0, 0, np.exp(score - np.where(mask == 0, -np.inf, score).max(1, keepdims=True)))
                total = total + (e / e.sum(1, keepdims=True))[at] / len(spec["seeds"])
            out.append(total.astype(float))
        return out

    return answer


def predict(folder, spec: dict, X, offset, ids) -> list[np.ndarray]:
    return ready(folder, spec, offset, ids)(X)


def convert(folder) -> None:
    import torch

    weights = torch.load(folder / "nets.pt", weights_only=True, map_location="cpu")
    np.savez(folder / "nets.npz", **{f"{net}/{k}": v.numpy() for net, one in weights.items() for k, v in one.items()})


if __name__ == "__main__":
    from keiba.forecast import MODELS

    for name in sys.argv[1:]:
        convert(MODELS / name)
        print(f"{name} を直した", json.loads((MODELS / name / "meta.json").read_text())["last_race"])
