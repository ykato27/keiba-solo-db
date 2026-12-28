"""地方競馬の予想と買い方の比較。決まりは nar.yaml。学習済みの能力モデルの予想（ability_<日付>.parquet）と、全券種の確定オッズを使う。

使い方:
    uv run python -m experiments.nar_dev dev      # 2026-04〜09 で比べる → reports/nar_dev.json
    uv run python -m experiments.nar_dev dev2     # 2回目の決まりで、買い方だけを比べる → reports/nar_dev2.json
    uv run python -m experiments.nar_dev sealed   # 選んだ1つだけを、2026-10〜12 で1回だけ採点する → reports/nar_sealed.json
"""

import json
import sys

import numpy as np
import pandas as pd
import yaml
from scipy.optimize import minimize

from keiba.nar.parse import OUT
from keiba.paths import ROOT

PLAN = yaml.safe_load((ROOT / "experiments" / "nar.yaml").read_text())
KINDS = PLAN["betting"]["kinds"]
NEED, MOST, TOP, RECENT, CALM = 1.05, 200.0, 5, 1500, 50.0  # RECENT: 券種ごとの係数に使う、直前のレースの数。CALM: (1, 0) へ寄せる強さ（標準偏差0.1に当たる）
GRID = np.arange(0.5, 1.05, 0.05)


def softmax(s):
    e = np.exp(s - s.max())
    return e / e.sum()


def load(until: str, ability: bool = True) -> list[dict]:
    """1レースごとに、単勝の支持率、ほかの券種から見た支持率、能力モデルの確率、着順、組み合わせのオッズ。ability=False なら、能力モデルの予想を読まない。"""
    runners = pd.read_parquet(OUT / "runners.parquet", columns=["race_id", "horse_no", "odds", "finish_pos", "scratched"])
    if ability:
        score = pd.concat([pd.read_parquet(p) for p in sorted(OUT.glob("ability_2*.parquet"))])
    else:
        score = runners.loc[~runners["scratched"] & (runners["race_id"].str[:6] >= PLAN["periods"]["table_month"].replace("-", "")), ["race_id", "horse_no"]].assign(score=0.0)
        score["date"] = pd.to_datetime(score["race_id"].str[:8]).dt.strftime("%Y-%m-%d")
    score = score[score["date"] <= until]
    base = score.merge(runners, on=["race_id", "horse_no"])
    out = []
    for month, days in base.groupby(base["date"].str[:7]):
        odds = pd.read_parquet(OUT / "odds" / f"{month.replace('-', '')}.parquet")
        odds = odds[odds["odds"] > 0].astype({"race_id": str})
        pools = {k: g for k, g in odds.groupby(["race_id", "bet"], observed=True)}
        for rid, g in days.groupby("race_id"):
            g = g.sort_values("horse_no")
            if len(g) < 5 or not (g["odds"] > 0).all() or (g["finish_pos"] == 1).sum() != 1 or (g["finish_pos"] == 2).sum() != 1 or (g["finish_pos"] == 3).sum() != 1:
                continue
            no = g["horse_no"].to_numpy(int)
            at = np.full(100, -1)
            at[no] = np.arange(len(no))
            race = {"id": rid, "date": g["date"].iloc[0], "month": month, "no": no, "odds": g["odds"].to_numpy(float), "ability": softmax(g["score"].to_numpy()), "top": [int(np.flatnonzero(g["finish_pos"] == k)[0]) for k in (1, 2, 3)], "pool": {}}
            for bet, k in (("exacta", 2), ("trifecta", 3), ("quinella", 2), ("wide", 2), ("trio", 3)):
                d = pools.get((rid, bet))
                if d is None:
                    break
                code = d["code"].to_numpy()
                idx = np.stack([code // 100, code % 100] if k == 2 else [code // 10000, code // 100 % 100, code % 100], 1)
                pos = at[idx]
                ok = (pos >= 0).all(1)
                race["pool"][bet] = (pos[ok], d["odds"].to_numpy(float)[ok])
            if len(race["pool"]) == 5:
                out.append(race)
    return sorted(out, key=lambda r: (r["date"], r["id"]))


def signs(race: dict, use: str) -> np.ndarray:
    """条件付きロジットに入れる、馬ごとの手がかり（対数）。"""
    n = len(race["no"])
    cols = [np.log(1 / race["odds"])]
    if use != "market":
        for bet in ("exacta", "trifecta", "quinella", "wide", "trio"):
            pos, odds = race["pool"][bet]
            w = 1 / odds
            share = np.bincount(pos[:, 0], w, n) if bet in ("exacta", "trifecta") else sum(np.bincount(pos[:, j], w, n) for j in range(pos.shape[1]))
            cols.append(np.log(share / share.sum() + 1e-9))
    if use == "ability":
        cols.append(np.log(race["ability"] + 1e-9))
    return np.stack(cols, 1)


def blend(sets: list[tuple[np.ndarray, list[int]]]) -> np.ndarray:
    """2回目の決まり。a + b を1へ（標準偏差0.1）、b を0へ（標準偏差0.5）寄せて、a・b を選ぶ。"""
    def loss(w):
        total, grad = (w.sum() - 1) ** 2 / .02 + w[1] ** 2 / .5, np.array([(w.sum() - 1) / .01, (w.sum() - 1) / .01 + w[1] / .25])
        for x, hit in sets:
            p = softmax(x @ w)
            for h in hit:
                total -= np.log(p[h] + 1e-300)
                grad += p @ x - x[h]
        return total, grad

    return minimize(loss, np.array([1.0, 0.0]), jac=True, method="L-BFGS-B").x


def logit(sets: list[tuple[np.ndarray, list[int]]], pull: float = 1.0) -> np.ndarray:
    """当たった行の対数尤度が最大になる係数。sets は（手がかり, 当たった行）の一覧。

    手がかりどうしがよく似ているので、最初の列（単勝）だけを1、ほかを0とする値へ、軽く寄せる。
    """
    start = np.zeros(sets[0][0].shape[1])
    start[0] = 1

    def loss(w):
        total, grad = pull * ((w - start) ** 2).sum(), 2 * pull * (w - start)
        for x, hit in sets:
            p = softmax(x @ w)
            for h in hit:
                total -= np.log(p[h] + 1e-300)
                grad += p @ x - x[h]
        return total, grad

    return minimize(loss, start, jac=True, method="L-BFGS-B").x


def discount(races: list[dict]) -> tuple[float, float]:
    ll2, ll3 = np.zeros(len(GRID)), np.zeros(len(GRID))
    for r in races:
        a, b, c = r["top"]
        q = r["p"][None] ** GRID[:, None]
        ll2 += np.log(q[:, b] / (q.sum(1) - q[:, a]))
        ll3 += np.log(q[:, c] / (q.sum(1) - q[:, a] - q[:, b]))
    return float(GRID[ll2.argmax()]), float(GRID[ll3.argmax()])


def tensor(p, l2, l3):
    """t[i,j,k] = i→j→k の順で1〜3着になる確率。"""
    n = len(p)
    q2, q3 = p ** l2, p ** l3
    t = p[:, None, None] * (q2[None] / (q2.sum() - q2)[:, None])[:, :, None] * (q3[None, None] / np.maximum(q3.sum() - q3[:, None] - q3[None], 1e-12)[:, :, None])
    i = np.arange(n)
    t[i, i, :] = t[i, :, i] = t[:, i, i] = 0
    return t


def combos(race: dict, bet: str, l2: float, l3: float):
    """（組み合わせ, オッズ, Harville の確率, 当たった行）。"""
    if bet == "win":
        return np.arange(len(race["no"]))[:, None], race["odds"], race["p"], [race["top"][0]]
    pos, odds = race["pool"][bet]
    t = race.setdefault("t", tensor(race["p"], l2, l3))
    first2, a = t.sum(2), pos.T
    if bet == "exacta":
        h, win = first2[a[0], a[1]], [tuple(race["top"][:2])]
    elif bet == "trifecta":
        h, win = t[a[0], a[1], a[2]], [tuple(race["top"])]
    elif bet == "quinella":
        h, win = (first2 + first2.T)[a[0], a[1]], [tuple(sorted(race["top"][:2]))]
    elif bet == "wide":
        w = first2 + t.sum(1) + t.sum(0)
        h, win = (w + w.T)[a[0], a[1]], [tuple(sorted(x)) for x in ((race["top"][0], race["top"][1]), (race["top"][0], race["top"][2]), (race["top"][1], race["top"][2]))]
    else:
        s = sum(np.transpose(t, x) for x in ((0, 1, 2), (0, 2, 1), (1, 0, 2), (1, 2, 0), (2, 0, 1), (2, 1, 0)))
        h, win = s[a[0], a[1], a[2]], [tuple(sorted(race["top"]))]
    found = {tuple(c): i for i, c in enumerate(pos.tolist())}
    return pos, odds, h, [found[w] for w in win if w in found]


def spread(by_day: pd.DataFrame, num: str, den: str, seed: int = 20261228) -> list[float]:
    rng = np.random.default_rng(seed)
    a, b = by_day[num].to_numpy(float), by_day[den].to_numpy(float)
    pick = rng.integers(0, len(a), (4000, len(a)))
    return np.quantile(a[pick].sum(1) / b[pick].sum(1), [.025, .975]).round(4).tolist()


def run(races: list[dict], start: str, end: str, use: str, kinds: list[str], second: bool = False) -> tuple[pd.DataFrame, dict]:
    """月ごとに、それより前の月だけで係数を決めて採点する。second は、nar.yaml の2回目の決まり。"""
    most, least = (50.0, 1.5) if second else (MOST, 1.0)
    months = sorted({r["month"] for r in races})
    X = {r["id"]: signs(r, use) for r in races}
    like, bets = [], {k: [] for k in kinds}
    for i, month in enumerate(months):
        past, now = [r for r in races if r["month"] < month], [r for r in races if r["month"] == month]
        if not past:  # 最初の月は、係数の学習にだけ使う
            w = np.eye(1, X[now[0]["id"]].shape[1])[0]
        else:
            w = logit([(X[r["id"]], [r["top"][0]]) for r in past])
        for r in now:
            r["p"] = softmax(X[r["id"]] @ w)
            r.pop("t", None)
        inside = [r for r in now if start <= r["date"] <= end]
        like += [(r["id"], r["date"], float(np.log(r["p"][r["top"][0]]))) for r in inside]
        if not kinds or not inside:
            continue
        recent = past[-RECENT:]
        l2, l3 = discount(recent)
        for r in recent + inside:
            r.pop("t", None)
        for bet in kinds:
            sets = [(np.stack([-np.log(o), np.log(h + 1e-12)], 1), hit) for r in recent for _, o, h, hit in [combos(r, bet, l2, l3)] if hit]
            c = np.array([0.0, 1.0]) if second and bet == "win" else blend(sets) if second else logit(sets, CALM)
            for r in inside:
                _, o, h, hit = combos(r, bet, l2, l3)
                p = softmax(np.stack([-np.log(o), np.log(h + 1e-12)], 1) @ c) * (3 if bet == "wide" else 1)
                ev = p * o
                fit = np.where((o <= most) & (o >= least), ev, 0)
                pick = [j for j in np.argsort(-fit)[:TOP] if fit[j] >= NEED]
                bets[bet] += [(r["id"], r["date"], float(o[j]), float(p[j]), float(ev[j]), float(o[j]) if j in hit else 0.0) for j in pick]
            print(month, bet, "係数", c.round(2), flush=True)
        for r in recent + inside:
            r.pop("t", None)
    return pd.DataFrame(like, columns=["race_id", "date", "ll"]), {k: pd.DataFrame(v, columns=["race_id", "date", "odds", "p", "ev", "back"]) for k, v in bets.items()}


def roi(d: pd.DataFrame) -> dict:
    if not len(d):
        return {"bets": 0}
    day = d.assign(one=1.0).groupby("date")[["back", "one"]].sum()
    best = d["back"].nlargest(10).sum()
    return {"bets": len(d), "hits": int((d["back"] > 0).sum()), "roi": round(d["back"].mean(), 4), "ci": spread(day, "back", "one"), "roi_without_top10": round((d["back"].sum() - best) / len(d), 4), "expected": round(d["ev"].mean(), 4)}


def main(step: str) -> None:
    start, end = PLAN["periods"][step.rstrip("2")]
    target = ROOT / "reports" / f"nar_{step}.json"
    if target.exists():
        raise SystemExit("採点は済んでいる。やり直さない")
    if step == "dev":
        races = load(end)
        likes = {}
        for use in ("market", "pools", "ability"):
            likes[use], bets = run(races, start, end, use, KINDS if use == "ability" else [])
        gain = {}
        for a, b in (("pools", "market"), ("ability", "pools"), ("ability", "market")):
            d = likes[a].merge(likes[b], on=["race_id", "date"])
            d["diff"], d["one"] = d["ll_x"] - d["ll_y"], 1.0
            gain[f"{a} - {b}"] = {"mean": round(d["diff"].mean(), 5), "ci": spread(d.groupby("date")[["diff", "one"]].sum(), "diff", "one"), "races": len(d)}
        report = {"period": [start, end], "gain": gain, "bets": {k: roi(v) for k, v in bets.items()}}
    elif step == "dev2":
        likes, bets = run(load(end), start, end, "pools", KINDS, second=True)
        report = {"period": [start, end], "races": len(likes), "bets": {k: roi(v) for k, v in bets.items()}}
    else:
        kind = PLAN["chosen"]["kind"]
        races = load(end)
        likes, bets = run(races, start, end, "pools", [kind], second=True)
        base, _ = run(races, start, end, "market", [])
        d = likes.merge(base, on=["race_id", "date"])
        d["diff"], d["one"] = d["ll_x"] - d["ll_y"], 1.0
        report = {"period": [start, end], "gain": {"mean": round(d["diff"].mean(), 5), "ci": spread(d.groupby("date")[["diff", "one"]].sum(), "diff", "one"), "races": len(d)}, "kind": kind, "bets": roi(bets[kind])}
    target.write_text(json.dumps(report, ensure_ascii=False, indent=1))
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(sys.argv[1])
