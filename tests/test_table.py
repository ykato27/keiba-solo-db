"""これから走るレースの予想が、検証と同じ計算になることを確かめる。ずれると、検証した成績が当てはまらなくなる。"""

import numpy as np
import pandas as pd
import pytest

from keiba import table
from tests.test_extra import NONE, data

RESULTS = ["finish_pos", "time_s", "corner1", "corner2", "corner3", "corner4"]


@pytest.fixture(scope="module")
def world():
    races, runners, pay = data()
    runners = runners.assign(market_p=(1 / runners["odds"]) / (1 / runners["odds"]).groupby(runners["race_id"]).transform("sum"))
    return races, runners, pay, {r: [12.0, 11.5, 12.0, 11.8, 11.2, 11.9] for r in races["race_id"]}, NONE


def split(world, day):
    """day より前の結果と、結果の列を落とした day の出馬表に分ける。"""
    races, runners, pay, laps, none = world
    ids, before = set(races.loc[races["date"] == day, "race_id"]), set(races.loc[races["date"] < day, "race_id"])
    pick = lambda d, keep: d[d["race_id"].isin(keep)]  # noqa: E731
    past = pick(races, before), pick(runners, before), pick(pay, before), {k: v for k, v in laps.items() if k in before}, none
    drop = lambda d, names: d.drop(columns=[c for c in names if c in d])  # noqa: E731
    return past, (drop(pick(races, ids), ["last3f", "first3f", "sold_win"]), drop(pick(runners, ids), RESULTS))


def test_発走前に戻して計算しても_結果が出たあとの表と同じ値になる(world):
    day = sorted(world[0]["date"].unique())[45]
    past, card = split(world, day)
    after, before = table.build(*world), table.build(*past, card)
    columns = table.columns(after)
    pick = lambda f: f.loc[f["date"] == day, ["race_id", "horse_no", *columns]].reset_index(drop=True)  # noqa: E731
    a, b = pick(after), pick(before)
    assert len(b) == len(card[1]) > 0
    near = [c for c in columns if c.startswith("ridge_")]  # 反復計算で解くので、桁の端までは一致しない
    pd.testing.assert_frame_equal(a.drop(columns=near), b.drop(columns=near))
    assert np.nanmax(np.abs(a[near] - b[near])) < 0.005
    assert before.loc[before["date"] == day, "finish_pos"].isna().all()


def test_結果のない日をまとめて渡すと止まる(world):
    """1日目の馬が全頭負けたことになり、2日目の騎手や馬の評価が下がってしまうため。"""
    days = sorted(world[0]["date"].unique())
    past, one = split(world, days[45])
    _, two = split(world, days[46])
    with pytest.raises(ValueError, match="1日"):
        table.build(*past, tuple(pd.concat(x) for x in zip(one, two)))
    with pytest.raises(ValueError, match="後の"):
        table.build(*world, one)
