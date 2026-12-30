"""地方の自動の改善（auto.yaml の local）の出発点 auto_nar.json を作る。1回だけ動かした。

使い方: uv run python -m experiments.auto_nar（地方の2026年3〜9月の記録が要る。10月以降は読まない）
続けて simulate も動かすと、auto.yaml の expect に書いた試算（係数を決めた期間の中だけでの、日ごとの更新のまね）を表示する。
"""

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from experiments import nar_dev as dev
from keiba.paths import ROOT

PULL = 2.0  # 係数を決めたときに、0へ寄せた力（nar_dev.logit と同じ）
BACK = 0.002  # 開催日ごとに、最初の割合へ戻す分（blend.mjs）
START = {"base": 0.8, "add": 0.1, "fast": 0.1}


def curve(rows: list[tuple], w: np.ndarray) -> np.ndarray:
    """記録が係数をどれだけ決めているか。負の対数尤度の2階微分。"""
    H = np.zeros((len(w), len(w)))
    for x, _ in rows:
        p = dev.softmax(x @ w)
        m = p @ x
        H += (x * p[:, None]).T @ x - np.outer(m, m)
    return H


def step(w: np.ndarray, H: np.ndarray, rows: list[tuple]) -> tuple[np.ndarray, np.ndarray]:
    """1日分の記録で係数を直す。scripts/blend.mjs の refit と同じ計算。"""
    v = w.copy()
    for _ in range(12):
        g, A = H @ (v - w), H + curve(rows, v)
        for x, won in rows:
            g += dev.softmax(x @ v) @ x - x[won]
        move = np.linalg.solve(A, g)
        v -= move
        if abs(move).max() < 1e-9:
            break
    return v, A


def simulate(races: list[tuple], cut: str, trust: dict, half: dict) -> dict:
    """cut の月までで係数を決め、それより後を1日ずつ進めたときの、もとの係数との対数尤度の差（合計）。"""
    old = [(x, w) for day, x, w in races if day[:7] <= cut]
    w0 = dev.logit([(x, [w]) for x, w in old])
    H0 = curve(old, w0) + PULL * np.eye(len(w0))
    fits = {"base": (w0, H0)} | {n: (w0, H0 * k) for n, k in trust.items()}
    floor = {n: fits[n][1] for n in trust}
    share, total, last = dict(START), dict.fromkeys([*trust, "mix"], 0.0), None
    for day in sorted({d for d, *_ in races if d[:7] > cut}):
        today = [(x, w) for d, x, w in races if d == day]
        logs = {n: np.array([np.log(dev.softmax(x @ w)[won]) for x, won in today]) for n, (w, _) in fits.items()}
        mix = np.log(sum(share[n] * np.exp(v) for n, v in logs.items()))
        for n in trust:
            total[n] += (logs[n] - logs["base"]).sum()
        total["mix"] += (mix - logs["base"]).sum()
        raw = {n: np.log(share[n]) + v.sum() for n, v in logs.items()}
        top = max(raw.values())
        share = {n: np.exp(v - top) for n, v in raw.items()}
        share = {n: (1 - BACK) * v / sum(share.values()) + BACK * START[n] for n, v in share.items()}
        for n in trust:
            w, H = fits[n]
            if last and n in half:  # 古い記録を忘れる（blend.mjs の forget）
                H = floor[n] + 0.5 ** ((pd.Timestamp(day) - pd.Timestamp(last)).days / half[n]) * (H - floor[n])
            fits[n] = step(w, H, today)
        last = day
    return {"races": sum(d[:7] > cut for d, *_ in races)} | {n: round(float(v), 2) for n, v in total.items()}


def main(*args: str) -> None:
    races = [(r["date"], dev.signs(r, "pools"), r["top"][0]) for r in dev.load("2026-09-30", ability=False)]
    path = Path(ROOT / "experiments" / "auto_nar.json")
    made = json.loads(path.read_text())
    if args == ("simulate",):
        for cut in ("2026-04", "2026-05", "2026-06"):
            print(cut, simulate(races, cut, made["trust"], made["half"]))
        return
    w = np.array(json.loads((ROOT / "web" / "nar.json").read_text())["w"])
    H = curve([(x, won) for _, x, won in races], w) + PULL * np.eye(len(w))
    path.write_text(json.dumps({**made, "H": H.round(2).tolist()}, ensure_ascii=False))
    print(f"{len(races)}レース。前の値との差は最大 {abs(H - np.array(made['H'])).max():.3f}")


if __name__ == "__main__":
    main(*sys.argv[1:])
