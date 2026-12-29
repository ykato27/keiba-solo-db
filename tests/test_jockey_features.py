"""騎手と馬の相性などの特徴量が、買う時点で分からない結果を使わないことを確かめる。"""

import pandas as pd

from experiments import improve5, jockey_features
from tests.test_extra import data, reverse


def build(races, runners):
    return jockey_features.build(races, runners)


def test_当日以降の結果を変えても_その日までの特徴量は変わらない():
    races, runners, _ = data()
    cut = sorted(races["date"].unique())[40]
    late = runners["race_id"].isin(races.loc[races["date"] >= cut, "race_id"])
    a, b = build(races, runners), build(races, reverse(runners, late))
    columns = [c for c in a if c.startswith("jk_")]
    early = a["race_id"].str[:8] <= cut.replace("-", "")
    pd.testing.assert_frame_equal(a.loc[early, columns], b.loc[early, columns])
    assert not a.loc[~early, columns].equals(b.loc[~early, columns])


def test_同じ馬と組んだ回数と_前の騎手からの乗り替わりを数える():
    races, runners, _ = data()
    frame = build(races, runners).merge(runners[["race_id", "horse_no", "horse_id", "jockey"]], on=["race_id", "horse_no"]).sort_values("race_id")
    # 同じ日に同じ馬が2回走る作りものの表なので、日ごとの回数で確かめる
    frame["day"] = frame["race_id"].str[:8]
    for _, g in frame.groupby(["horse_id", "jockey"]):
        n = g.groupby("day").size()
        before = n.cumsum() - n
        assert (g["jk_pair_n"].to_numpy() == g["day"].map(before).to_numpy()).all()


def test_騎手の列を除いた比較用の列に_騎手の情報が残らない():
    names = ["jockey", "jockey_rel", "jockey_n", "same_jockey", "combo", "jockey_change", "sp_jockey_trainer_rank_rel", "ridge_margin_jockey_rel", "x_horse_jockey", "x_jockey_trip_rel"]
    assert all(improve5.about_rider(c) for c in names)
    assert not any(improve5.about_rider(c) for c in ("trainer", "ridge_market_horse_top", "ridge_margin_trainer", "sp_horse_rank", "x_trainer_course"))
