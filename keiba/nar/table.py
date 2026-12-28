"""地方競馬の特徴量の表。中央と同じ計算（近走の速さ、相手の強さ、人気の割に走ったか、力の同時推定）に、馬体重や所属などを足す。

オッズのない時期の支持率は、人気順と頭数から見込む（換算表は 2026年3月のオッズだけで作る）。
使い方: python -m keiba.nar.table（メモリを8GBほど使うので、Colab か Kaggle で動かす）
"""

import numpy as np
import pandas as pd

from keiba import ratings, ridge, surprise, table
from keiba.nar.parse import OUT

KEYS = ["race_id", "horse_no"]
ID = [*KEYS, "date", "course", "odds", "market_p", "has_odds", "finish_pos"]
TABLE_MONTH = "2026-03"
NOW = [*table.MARKET[:4], "market_gap"]  # そのレースのオッズから分かる列。能力モデルには見せない（field は頭数なので残す）
HOME = {"門別": "北海道", "盛岡": "岩手", "水沢": "岩手", "園田": "兵庫", "姫路": "兵庫"}  # 所属の書き方が競馬場の名前と違う所


def rank_table(runners: pd.DataFrame) -> pd.Series:
    """（頭数, 人気）ごとの、単勝の支持率の対数の平均。"""
    d = runners[runners["date"].str.startswith(TABLE_MONTH) & (runners["odds"] > 0) & runners["popularity"].notna()].copy()
    d["p"] = 1 / d["odds"]
    d["p"] /= d.groupby("race_id")["p"].transform("sum")
    d["field"] = d.groupby("race_id")["horse_no"].transform("size").clip(5, 16)
    return np.log(d["p"]).groupby([d["field"], d["popularity"].clip(1, 16)]).mean()


def load(day: str | None = None) -> tuple[pd.DataFrame, pd.DataFrame]:
    """終わったレースの表。day（YYYY-MM-DD）を渡すと、それより後は捨て、その日のこれから走るレースも残す。"""
    races, runners = pd.read_parquet(OUT / "races.parquet"), pd.read_parquet(OUT / "runners.parquet")
    if day:
        races = races[races["date"] <= day]
    return clean(races, runners, day)


def clean(races: pd.DataFrame, runners: pd.DataFrame, day: str | None = None) -> tuple[pd.DataFrame, pd.DataFrame]:
    runners = runners.merge(races[["race_id", "date", "course"]], on="race_id")
    ahead = runners["date"] == day
    runners = runners[~runners["scratched"] & (ahead | runners["finish_pos"].notna() | runners["popularity"].notna() | (runners["odds"] > 0))].copy()
    size = runners.groupby("race_id")["horse_no"].transform("size")
    won = runners["race_id"].isin(runners.loc[runners["finish_pos"] == 1, "race_id"]) | (runners["date"] == day)
    runners = runners[(size >= 4) & won].copy()
    table = rank_table(runners)
    field = runners.groupby("race_id")["horse_no"].transform("size").clip(5, 16)
    guess = np.exp(table.reindex(pd.MultiIndex.from_arrays([field, runners["popularity"].fillna(16).clip(1, 16)])).to_numpy())
    real = 1 / runners["odds"].where(runners["odds"] > 0)
    runners["has_odds"] = real.notna().groupby(runners["race_id"]).transform("all")
    p = np.where(runners["has_odds"], real, pd.Series(guess, index=runners.index).fillna(np.nanmin(guess)))
    runners["market_p"] = p / pd.Series(p, index=runners.index).groupby(runners["race_id"]).transform("sum")
    runners["odds"] = runners["odds"].where(runners["has_odds"], 0.8 / runners["market_p"])
    races = races[races["race_id"].isin(set(runners["race_id"]))].sort_values("race_id").reset_index(drop=True)
    races["going"] = races["going"].fillna("Standard")
    return races, runners.sort_values(KEYS).reset_index(drop=True)


def local(races: pd.DataFrame, runners: pd.DataFrame) -> pd.DataFrame:
    """中央の取得元にはなかった情報。どれも発走前に分かる値と、前の日までの成績だけで作る。"""
    d = runners[[*KEYS, "horse_id", "date", "weight", "weight_diff", "light", "jockey_home", "trainer_home", "record", "last3f", "course"]].copy()
    home = d["course"].map(HOME).fillna(d["course"])
    out = d[KEYS].copy()
    out["n_weight"], out["n_weight_diff"], out["n_light"] = d["weight"], d["weight_diff"], d["light"].astype(float)
    out["n_jockey_away"], out["n_trainer_away"] = (d["jockey_home"] != home).astype(float), (d["trainer_home"] != home).astype(float)
    career = d["record"].fillna("").str.extract(r"^(\d+)-(\d+)-(\d+)-(\d+)$").astype(float)
    total = career.sum(axis=1)
    out["n_career"], out["n_career_win"], out["n_career_top3"] = total, (career[0] + .5) / (total + 7), (career[[0, 1, 2]].sum(axis=1) + 1.5) / (total + 7)
    best = d.groupby("race_id")["last3f"].transform("min")
    d["late"] = (d["last3f"] - best).clip(0, 6)
    d = d.sort_values(["horse_id", "date", "race_id"])
    past = d.groupby("horse_id")
    d["n_late3"] = past["late"].transform(lambda s: s.shift().rolling(3, min_periods=1).mean())
    d["n_moved"] = (past["course"].shift() != d["course"]).where(past["course"].shift().notna()).astype(float)
    d["n_weight_gap"] = d["weight"] - past["weight"].transform(lambda s: s.shift().rolling(5, min_periods=1).mean())
    out = out.merge(d[[*KEYS, "n_late3", "n_moved", "n_weight_gap"]], on=KEYS)
    out["n_course"] = d.set_index(KEYS)["course"].astype("category").cat.codes.reindex(pd.MultiIndex.from_frame(out[KEYS])).to_numpy(float)
    for c in ("n_weight", "n_weight_gap", "n_late3", "n_career_win", "n_career_top3"):
        out[f"{c}_rel"] = out[c] - out.groupby("race_id")[c].transform("mean")
    return out


def build(races: pd.DataFrame, runners: pd.DataFrame, only: set | None = None) -> pd.DataFrame:
    """only を渡すと、そのレースの行だけを作る。成績の積み上げは全レースで行うので、値は変わらない（keiba/table.py と同じ考え方）。"""
    wanted = set(runners.loc[runners["horse_id"].isin(runners.loc[runners["race_id"].isin(only), "horse_id"]), "race_id"]) if only else None
    since = races.loc[races["race_id"].isin(only), "date"].min() if only else None
    keep = lambda d: d if only is None else d[d["race_id"].isin(only)].reset_index(drop=True)  # noqa: E731
    frame = keep(ratings.attach(table.prepare(races, runners, tuple(only or ()), wanted), races, runners, wanted))
    for part in (surprise.build(races, runners, wanted), ridge.build(races, runners, 2, since), local(races, runners)):
        frame = frame.merge(keep(part), on=KEYS, how="left", validate="1:1")
    frame = frame.drop(columns=[c for c in ID if c in frame and c not in KEYS]).merge(runners[ID], on=KEYS, validate="1:1")
    names = [c for c in frame if c not in (*ID, *NOW, "race_no", "popularity") and pd.api.types.is_numeric_dtype(frame[c])]
    frame[names] = frame[names].astype("float32")
    return frame[[*ID, *names]]


def main() -> None:
    frame = build(*load())
    frame.to_parquet(OUT / "features.parquet", index=False)
    print("保存", frame.shape, frame["date"].min(), "〜", frame["date"].max(), flush=True)


if __name__ == "__main__":
    main()
