"""馬・騎手・調教師の力を、対戦のつながりから同時に推定する。

逐次更新（ratings.py）では、対戦相手が後で強いと分かっても過去の評価は直らない。
週ごとに、その週より前の3年分をまとめて解き直し、着差と人気の両方で力を求める。
"""

from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pandas as pd
from scipy.sparse import csr_matrix
from scipy.sparse.linalg import LinearOperator, cg

WINDOW, HALF_LIFE = 1095, 300.0          # 日
PENALTY = {"horse": 2.0, "jockey": 60.0, "trainer": 60.0}
TARGETS = {"margin": None, "margin_turf": "turf", "margin_dirt": "dirt", "market": None}


def solve(y, race, codes: list[np.ndarray], sizes: list[int], weight, start) -> np.ndarray:
    """レース内の平均を引いた重みつきリッジ回帰。"""
    n = len(y)
    offsets = np.cumsum([0, *sizes[:-1]])
    Z = csr_matrix((np.ones(n * len(codes)), (np.tile(np.arange(n), len(codes)), np.concatenate([c + o for c, o in zip(codes, offsets)]))),
                   shape=(n, sum(sizes)))
    _, r = np.unique(race, return_inverse=True)
    count = np.bincount(r)
    center = lambda v: v - (np.bincount(r, v) / count)[r]  # noqa: E731
    penalty = np.concatenate([np.full(s, p) for s, p in zip(sizes, PENALTY.values())])
    ZT = Z.T.tocsr()
    A = LinearOperator((Z.shape[1],) * 2, matvec=lambda v: ZT @ (weight * center(Z @ v)) + penalty * v)
    beta, _ = cg(A, ZT @ (weight * center(y)), x0=start, rtol=1e-4, maxiter=200)
    return beta


def _target(job) -> tuple[str, pd.DataFrame]:
    name, d, weeks, sizes = job
    codes = [d[f"{k}_code"].to_numpy() for k in PENALTY]
    day, y, ok = d["day"].to_numpy(), d["y"].to_numpy(), d["use"].to_numpy()
    race = d["race_code"].to_numpy()
    offsets = np.cumsum([0, *sizes[:-1]])
    out, beta = np.full((len(d), len(codes)), np.nan), None
    for w in weeks:
        past, now = ok & (day < w) & (day >= w - WINDOW), (day >= w) & (day < w + 7)
        if past.sum() < 3000 or not now.any():
            continue
        beta = solve(y[past], race[past], [c[past] for c in codes], sizes, 0.5 ** ((w - day[past]) / HALF_LIFE), beta)
        for k, c in enumerate(codes):
            out[now, k] = beta[offsets[k] + c[now]]
    return name, pd.DataFrame(out, columns=[f"ridge_{name}_{k}" for k in PENALTY], index=d.index)


def build(races: pd.DataFrame, runners: pd.DataFrame, workers: int = 4, since: str | None = None) -> pd.DataFrame:
    """since（日付）を渡すと、それより前の週は解かずに空のままにする。前の週の答えから解き始めるので、8週だけ手前から助走する。"""
    d = runners[["race_id", "horse_no", "horse_id", "jockey", "trainer", "finish_pos", "time_s", "market_p"]].merge(
        races[["race_id", "date", "surface", "distance"]], on="race_id").reset_index(drop=True)
    d["day"] = pd.to_datetime(d["date"]).map(pd.Timestamp.toordinal)
    d["race_code"] = pd.factorize(d["race_id"])[0]
    sizes = []
    for k, c in (("horse", "horse_id"), ("jockey", "jockey"), ("trainer", "trainer")):
        d[f"{k}_code"], names = pd.factorize(d[c])
        sizes.append(len(names))
        d[f"{k}_code"] = d[f"{k}_code"].clip(lower=0)
    best = d["time_s"].where(d["finish_pos"].notna()).groupby(d["race_id"]).transform("min")
    margin = -(d["time_s"].astype(float) - best).clip(upper=4.0) / d["distance"] * 1000
    weeks = sorted({x - (x - 1) % 7 for x in d["day"]})  # 週の始まり（月曜）
    if since:
        weeks = [w for w in weeks if w >= pd.Timestamp(since).toordinal() - 62]
    jobs = []
    for name, surface in TARGETS.items():
        y = np.log(d["market_p"].astype(float)) if name == "market" else margin
        use = y.notna() & (d["finish_pos"].notna() | (name == "market"))
        if surface:
            use &= d["surface"] == surface
        jobs.append((name, d.assign(y=y.fillna(0.0), use=use)[["day", "y", "use", "race_code", *(f"{k}_code" for k in PENALTY)]], weeks, sizes))
    with ProcessPoolExecutor(workers) as pool:
        parts = [frame for _, frame in pool.map(_target, jobs)]
    out = pd.concat([d[["race_id", "horse_no"]], *parts], axis=1)
    turf = d["surface"].to_numpy() == "turf"
    for k in PENALTY:
        out[f"ridge_surface_{k}"] = np.where(turf, out[f"ridge_margin_turf_{k}"], out[f"ridge_margin_dirt_{k}"])
        out = out.drop(columns=[f"ridge_margin_turf_{k}", f"ridge_margin_dirt_{k}"])
    names = [c for c in out if c.startswith("ridge_")]
    relative = out[names] - out.groupby("race_id")[names].transform("mean")
    top = out[[c for c in names if c.endswith("_horse")]]
    top = (top - top.groupby(out["race_id"]).transform("max")).add_suffix("_top")
    return pd.concat([out, relative.add_suffix("_rel"), top], axis=1)
