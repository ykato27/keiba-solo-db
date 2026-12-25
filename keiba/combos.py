"""勝率から、複勝・ワイド・馬連・三連複の的中確率を求める（Harville の式＋Stern型の補正）。

2着・3着の争いでは力の差が縮むので、勝率をべき乗（l2, l3 < 1）してから割り当てる。
l2, l3 は学習期間の着順から推定する。
"""

from itertools import combinations, permutations

import numpy as np


def top3_tensor(p: np.ndarray, l2: float, l3: float) -> np.ndarray:
    """t[i,j,k] = i→j→k の順で1〜3着になる確率。"""
    n = len(p)
    q2, q3 = p ** l2, p ** l3
    off = ~np.eye(n, dtype=bool)
    second = q2[None, :] / (q2.sum() - q2)[:, None] * off
    rest = q3.sum() - q3[:, None] - q3[None, :]
    third = q3[None, None, :] / np.maximum(rest, 1e-12)[:, :, None]
    t = p[:, None, None] * second[:, :, None] * third
    i = np.arange(n)
    t[i, :, i] = 0
    t[:, i, i] = 0
    return t


def probabilities(p: np.ndarray, l2: float, l3: float) -> dict[str, np.ndarray]:
    """各券種の的中確率。複勝は3着以内（8頭以上のとき）、7頭以下は2着以内。"""
    n = len(p)
    if n < 4:
        return {}
    t = top3_tensor(p, l2, l3)
    order2 = t.sum(axis=2)
    pair3 = order2 + t.sum(axis=1) + t.sum(axis=0)
    place = order2.sum(1) + order2.sum(0) + (t.sum(axis=(0, 1)) if n >= 8 else 0)
    trio = sum(np.transpose(t, axes) for axes in permutations(range(3)))
    return {"win": p, "place": place, "quinella": order2 + order2.T, "wide": pair3 + pair3.T, "trio": trio}


def fit_discount(races: list[tuple[np.ndarray, int, int, int]]) -> tuple[float, float]:
    """(勝率, 1着, 2着, 3着の位置) の一覧から l2, l3 を最尤推定する（格子探索）。"""
    grid = np.arange(0.60, 1.05, 0.05)
    ll2, ll3 = np.zeros(len(grid)), np.zeros(len(grid))
    for p, a, b, c in races:
        for g, l in enumerate(grid):
            q = p ** l
            ll2[g] += np.log(q[b] / (q.sum() - q[a]))
            ll3[g] += np.log(q[c] / (q.sum() - q[a] - q[b]))
    return float(grid[ll2.argmax()]), float(grid[ll3.argmax()])


def combos(kind: str, n: int):
    size = {"win": 1, "place": 1, "quinella": 2, "wide": 2, "trio": 3}[kind]
    return list(combinations(range(n), size))
