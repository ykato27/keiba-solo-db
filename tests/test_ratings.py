"""相手の強さの補正が、予想の役に立つ形で働き、未来の結果を使わないことを確かめる。"""

from collections import defaultdict

import numpy as np
import pandas as pd

from keiba import ratings
from tests.test_keiba_pipeline import synthetic


def test_後の日の結果を変えても_それまでの力は変わらない():
    races, runners, _ = synthetic(0.3, days=60)
    cut = sorted(races["date"].unique())[40]
    changed = runners.copy()
    late = changed["race_id"].isin(races.loc[races["date"] >= cut, "race_id"])  # 当日の結果も使ってはいけない
    changed.loc[late, "finish_pos"] = changed[late].groupby("race_id")["finish_pos"].transform(lambda s: s.to_numpy()[::-1])
    changed.loc[late, "time_s"] = changed[late].groupby("race_id")["time_s"].transform(lambda s: s.to_numpy()[::-1])
    a, b = ratings.build(races, runners), ratings.build(races, changed)
    early = a["date"] <= cut
    pd.testing.assert_frame_equal(a[early], b[early])
    assert not a[~early]["rate_ability"].equals(b[~early]["rate_ability"])  # 変えた結果は次の日から効く


def test_同じ着差でも_強い相手と走った馬を高く評価する():
    rating = ratings.Rating()
    for h, v in {"強1": 2.0, "強2": 2.0, "弱1": -2.0, "弱2": -2.0, "甲": 0.0, "乙": 0.0}.items():
        rating.value[h], rating.n[h] = v, 5
    shown = np.array([0.0, 0.0, -0.5])  # どちらのレースでも、同じだけ離された3着
    rating.update(["強1", "強2", "甲"], shown, "条件")
    rating.update(["弱1", "弱2", "乙"], shown, "条件")
    assert rating.value["甲"] > 0 > rating.value["乙"]


def test_遅い流れで前にいた馬は_有利だったと記録する():
    race = dict(course="東京", surface="turf", distance=1600, purse=10_000_000)
    entries = [dict(horse_id=h, age=4, market_p=0.5, finish_pos=i, time_s=95.0 + i, corner1=c, corner2=None, corner3=None, corner4=None)
               for i, (h, c) in enumerate([("逃げ", 1), ("中団", 2), ("追込", 3)], start=1)]
    luck, par = defaultdict(list), defaultdict(lambda: [0.0, 0])
    state = [ratings.Rating() for _ in range(3)]
    for first3f in [36.0] * ratings.PAR_RACES + [38.0, 34.0]:
        ratings.learn({**race, "first3f": first3f}, entries, *state, luck, par)
    slow, fast = -2, -1
    assert luck["逃げ"][slow] > 0 > luck["追込"][slow]
    assert luck["逃げ"][fast] < 0 < luck["追込"][fast]
    assert luck["中団"][slow] == 0
