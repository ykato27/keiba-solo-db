"""予想に使う特徴量の表を1つ作る。終わったレースと、これから走るレースの出馬表を、同じ計算に通す。

使い方: uv run python -m keiba.table（取得済みの全レースの表を features.parquet に保存する）
"""

import os
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pandas as pd

from keiba import extra, features, model, ratings, ridge, surprise
from keiba.paths import DATA_DIR

CACHE = DATA_DIR / "features.parquet"
MARKET = ["log_market", "odds_rank", "favorite", "entropy", "field"]  # オッズから分かる列
KEYS = ["race_id", "horse_no"]
ID = [*KEYS, "date", "quarter", "odds", "finish_pos", "market_p"]


def prepare(races: pd.DataFrame, runners: pd.DataFrame, card: tuple = (), wanted: set | None = None) -> pd.DataFrame:
    """基本の特徴量。1着のいないレースは除くが、これから走るレース（card）は残す。"""
    frame, _ = features.build(races, runners, wanted)
    frame = frame.sort_values(KEYS).reset_index(drop=True)
    decided = frame.groupby("race_id")["finish_pos"].transform("min") == 1
    frame = frame[decided | frame["race_id"].isin(card)].reset_index(drop=True)
    race = frame["race_id"]
    frame["log_market"] = np.log(frame["market_p"])
    frame["odds_rank"] = frame.groupby(race)["odds"].rank()
    frame["favorite"] = frame.groupby(race)["log_market"].transform("max")
    frame["entropy"] = (-frame["market_p"] * frame["log_market"]).groupby(race).transform("sum")
    frame["quarter"] = pd.PeriodIndex(frame["date"], freq="Q")
    return frame


def market_power(frame: pd.DataFrame, past: np.ndarray) -> float:
    """単勝オッズの評価のべき補正。past のレースだけから推定する。"""
    d = frame[past]
    lm = d["log_market"].to_numpy()
    w = model.fit_blend(np.zeros(len(d)), lm, d["finish_pos"].to_numpy(float), d["race_id"].to_numpy(), use_ability=False)
    return float(w[1])


def _only(ids, func, *args) -> pd.DataFrame:
    """計算は全レースで行い、使うレースの行だけを返す。"""
    frame = func(*args)
    return frame if ids is None else frame[frame["race_id"].isin(ids)].reset_index(drop=True)


def _base(races, runners, card, wanted):
    return ratings.attach(prepare(races, runners, card, wanted), races, runners, wanted)


def load() -> tuple:
    """取得済みの全レース。取消の馬は、過去の取消歴を数えるために別に返す。"""
    races, runners, payouts = features.load()
    raw = pd.read_parquet(DATA_DIR / "runners.parquet", columns=["race_id", "horse_id", "odds"])
    scratches = raw[raw["odds"].isna()].merge(races[["race_id", "date"]], on="race_id")
    return races, runners, payouts, extra.load_laps(races["race_id"].tolist()), scratches


def build(races, runners, payouts, laps, scratches, card: tuple | None = None, only: set | None = None) -> pd.DataFrame:
    """card は（レース, 出走馬）の表。結果の列は空でよい。only を渡すと、そのレースの行だけを返す（値は全レースを返すときと同じ）。

    結果の出ていない日を2日ぶん渡すと、1日目の馬が全頭負けたものとして2日目の計算に入る。
    そのため、渡せるのは、最後に結果が出た日より後の1日だけにする。
    """
    ids: tuple = ()
    if card:
        races_, runners_ = card
        if races_["date"].nunique() != 1 or races_["date"].iloc[0] <= races["date"].max():
            raise ValueError("出馬表は、結果のある最後の日より後の、1日ぶんだけを渡す")
        ids = tuple(races_["race_id"])
        races, runners = (pd.concat([a, b.reindex(columns=a.columns)], ignore_index=True)
                          for a, b in ((races, races_), (runners, runners_)))
    # 騎手の乗り替わりなどは、同じ馬の前のレースと比べて求める。そのため、only に出る馬が走ったレースは、すべて行を作る
    wanted = set(runners.loc[runners["horse_id"].isin(runners.loc[runners["race_id"].isin(only), "horse_id"]), "race_id"]) if only else None
    since = races.loc[races["race_id"].isin(only), "date"].min() if only else None
    os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")  # 並べて動かす処理のそれぞれが行列の計算でも並列になると、取り合いになって何倍も遅くなる
    with ProcessPoolExecutor(int(os.environ.get("KEIBA_WORKERS", 4))) as pool:  # 1つで最大4GBほど使う
        parts = [pool.submit(_only, only, _base, races, runners, ids, wanted), pool.submit(_only, only, surprise.build, races, runners, wanted), pool.submit(_only, only, ridge.build, races, runners, 2 if since else 4, since),
                 pool.submit(_only, only, extra.build, races, runners, payouts, laps, scratches, wanted)]
        frame, *rest = (p.result() for p in parts)
    for part in rest:
        frame = frame.merge(part, on=KEYS, how="left", validate="1:1", indicator=True)
        if (frame.pop("_merge") != "both").any():
            raise ValueError("特徴量が付かない馬がいる")
    names = columns(frame)
    out = frame[[*ID, *(c for c in names)]].copy()
    out["quarter"] = out["quarter"].astype(str)
    keep = [c for c in names if c != "log_market"]  # オッズの評価は予想の出発点なので、桁を落とさない
    out[keep] = out[keep].astype("float32")
    return out


def columns(frame: pd.DataFrame) -> list[str]:
    """学習に使う列。並びも決めておく（木は列の並びで結果が変わるため）。"""
    added = [c for c in frame if c.startswith(("sp_", "ridge_"))]
    x = [c for c in frame if c.startswith("x_")]
    skip = {"quarter", *MARKET, *ratings.COLUMNS, *added, *x}
    base = [c for c in features.columns(frame) if c not in skip and not c.startswith("today_")]
    return [*MARKET, *base, *ratings.COLUMNS, *added, *x]


def main() -> None:
    frame = build(*load())
    frame.to_parquet(CACHE, index=False)
    print("保存", frame.shape, frame["date"].min(), "〜", frame["date"].max())


if __name__ == "__main__":
    main()
