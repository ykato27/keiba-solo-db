"""サイトで使う、地方競馬の係数を決める（2026年3〜9月の確定オッズ）。成績は計算しない。使い方: uv run python -m experiments.nar_fit → web/nar.json と experiments/shrink_nar.json"""

import json

import numpy as np

from experiments import nar_dev as dev
from keiba.paths import ROOT


def main() -> None:
    races = dev.load("2026-09-30")
    w = dev.logit([(dev.signs(r, "pools"), [r["top"][0]]) for r in races])
    b = float(dev.logit([(np.log(1 / r["odds"])[:, None], [r["top"][0]]) for r in races])[0])
    for r in races:
        r["p"] = dev.softmax(dev.signs(r, "pools") @ w)
    l2, l3 = dev.discount(races)
    (ROOT / "web" / "nar.json").write_text(json.dumps({"about": "地方競馬の係数（experiments/nar_fit.py）。w は 単勝・馬単・3連単・馬複・ワイド・3連複 の順", "w": w.round(4).tolist(), "b": round(b, 3), "l2": round(l2, 2), "l3": round(l3, 2), "rate": {"win": .8, "place": .8, "quinella": .75, "wide": .75, "exacta": .75, "trio": .725, "trifecta": .725},
                                                       "bias": dict.fromkeys(["win", "place", "quinella", "wide", "exacta", "trio", "trifecta"], 1), "sigma": {"win": 0, "place": .2, "quinella": .22, "wide": .24, "exacta": .21, "trio": .32, "trifecta": .31}}, ensure_ascii=False))
    grid, like = np.round(np.arange(0, 1.01, .05), 2), np.zeros(21)
    for r in races:
        if r["month"] == "2026-03":
            continue
        market = dev.softmax(-b * np.log(r["odds"]))
        edge = np.log(r["p"] / market)
        for i, s in enumerate(grid):
            q = market * np.exp(np.where(edge > 0, edge * s, edge))
            like[i] += np.log(q[r["top"][0]] / q.sum())
    (ROOT / "experiments" / "shrink_nar.json").write_text(json.dumps({"about": "地方競馬の2026年4〜9月での、s ごとの対数尤度の合計。scripts/forward.mjs が、新しいレースの分を足して s を選び直す", "races": len(races), "grid": grid.tolist(), "like": like.round(3).tolist()}, ensure_ascii=False))
    print("係数", w.round(3), "b", round(b, 3), "l2, l3", l2, l3, "s", grid[like.argmax()], "差", (like.max() - like[-1]).round(2), (like.max() - like[0]).round(2))
    r = races[-1]
    (ROOT / "tests" / "fixtures" / "nar_race.json").write_text(json.dumps({"about": "作りもの。Python と画面の計算が一致するかを確かめる", **made(w)}, ensure_ascii=False))
    assert r["p"].sum().round(6) == 1


def made(w) -> dict:
    rng, n = np.random.default_rng(4), 6
    q = dev.softmax(rng.normal(0, 1, n))
    t = dev.tensor(q, .9, .8)
    pair = {f"{i + 1}-{j + 1}": round(float(.75 / t.sum(2)[i, j]), 1) for i in range(n) for j in range(n) if i != j}
    trif = {f"{i + 1}-{j + 1}-{k + 1}": round(float(.72 / t[i, j, k]), 1) for i in range(n) for j in range(n) for k in range(n) if len({i, j, k}) == 3}
    low = {k: round(v * .6, 1) for k, v in pair.items() if int(k[0]) < int(k[2])}
    trio = {k: round(v * .3, 1) for k, v in trif.items() if int(k[0]) < int(k[2]) < int(k[4])}
    win = {str(i + 1): round(float(.8 / q[i]), 1) for i in range(n)}
    pool = {"exacta": pair, "trifecta": trif, "quinella": low, "wide": low, "trio": trio}
    race = {"no": np.arange(1, n + 1), "odds": np.array(list(win.values())), "pool": {k: (np.array([[int(x) - 1 for x in c.split("-")] for c in v]), np.array(list(v.values()))) for k, v in pool.items()}}
    return {"win": win, "pool": pool, "w": w.round(4).tolist(), "p": dev.softmax(dev.signs(race, "pools") @ w.round(4)).round(8).tolist()}


if __name__ == "__main__":
    main()
