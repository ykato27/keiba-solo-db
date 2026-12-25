"""未使用だった情報の特徴量が、買う時点で分からない結果を使わないことを確かめる。"""

import numpy as np
import pandas as pd

from keiba import extra
from tests.test_keiba_pipeline import synthetic

NONE = pd.DataFrame({"date": [], "horse_id": []})


def data():
    races, runners, _ = synthetic(0.3, days=60)
    races = races.assign(sold_win=5e7, post_time=[f"{9 + n}:00" for n in races["race_no"]])
    runners = runners.assign(owner="O", breeder="B", damdam="G", corner4=runners["corner1"])
    pay = runners[runners["finish_pos"] <= 3].assign(bet="place", combo=lambda d: d["horse_no"].astype(str), payout=200.0)
    return races, runners, pay


def build(races, runners, pay):
    return extra.build(races, runners, pay, {r: [12.0, 11.5, 12.0, 11.8, 11.2, 11.9] for r in races["race_id"]}, NONE)


def reverse(runners, late):
    out = runners.copy()
    for c in ("finish_pos", "time_s"):
        out.loc[late, c] = out[late].groupby("race_id")[c].transform(lambda s: s.to_numpy()[::-1])
    return out


def test_当日以降の結果を変えても_前日までの情報は変わらない():
    races, runners, pay = data()
    cut = sorted(races["date"].unique())[40]
    late = runners["race_id"].isin(races.loc[races["date"] >= cut, "race_id"])
    a, b = build(races, runners, pay), build(races, reverse(runners, late), pay)
    columns = [c for c in a if c.startswith("x_")]
    early = a["race_id"].str[:8] <= cut.replace("-", "")
    pd.testing.assert_frame_equal(a.loc[early, columns], b.loc[early, columns])
    assert not a.loc[~early, columns].equals(b.loc[~early, columns])


def test_当日の傾向は_30分以上前に走ったレースだけを使う():
    races, runners, pay = data()
    day = races["date"].max()
    fifth = races[(races["date"] == day) & (races["race_no"] == 5)]["race_id"].iloc[0]
    a, b = build(races, runners, pay), build(races, reverse(runners, runners["race_id"] == fifth), pay)
    columns = [c for c in a if c.startswith("today_")]
    pick = lambda f, op: f[(f["race_id"].str[:8] == fifth[:8]) & op(f["race_id"].str[-2:].astype(int))][columns]  # noqa: E731
    pd.testing.assert_frame_equal(pick(a, lambda n: n <= 5), pick(b, lambda n: n <= 5))
    assert not np.allclose(pick(a, lambda n: n > 5), pick(b, lambda n: n > 5))
    close = races.assign(post_time=[f"10:{n * 3:02d}" for n in races["race_no"]])
    assert (build(close, runners, pay)["today_seen"] == 0).all()


def test_後半のラップ_複勝払戻_売上_コーナー順位を変えても_前日までの情報は変わらない():
    """当該レースの結果や、締切まで決まらない売上が混ざると、買う時点で使えない予想の成績が良く見えてしまう。"""
    races, runners, pay = data()
    cut = sorted(races["date"].unique())[40]
    late = set(races.loc[races["date"] >= cut, "race_id"])
    laps = {r: [12.0, 11.5, 12.0, 11.8, 11.2, 11.9 + i % 3] for i, r in enumerate(races["race_id"])}
    a = extra.build(races, runners, pay, laps, NONE)
    races2, runners2, pay2 = races.copy(), runners.copy(), pay.copy()
    hit = races2["race_id"].isin(late)
    races2.loc[hit, "last3f"] = races2.loc[hit, "last3f"].astype(float) + 2.0
    races2.loc[hit, "sold_win"] *= 9
    hit = runners2["race_id"].isin(late)
    for c in ("corner1", "corner4", "finish_pos"):
        runners2.loc[hit, c] = runners2[hit].groupby("race_id")[c].transform(lambda s: s.to_numpy()[::-1])
    pay2.loc[pay2["race_id"].isin(late), "payout"] = 900.0
    b = extra.build(races2, runners2, pay2, {k: [13.0, 13.0, 12.5, 12.0, 10.5, 12.9] if k in late else v for k, v in laps.items()}, NONE)
    columns = [c for c in a if c.startswith("x_")]
    early = a["race_id"].str[:8] <= cut.replace("-", "")
    pd.testing.assert_frame_equal(a.loc[early, columns], b.loc[early, columns])
    changed = {c for c in columns if not a.loc[~early, c].equals(b.loc[~early, c])}
    assert {"x_kick_fit", "x_close_last", "x_place_support", "x_attention", "x_bias_luck_last"} <= changed, "変えた情報が届いておらず、この試験は何も確かめていない"


def test_馬場の偏りに助けられた馬は_次走で割り引けるように正の値になる():
    entries = [{"horse_no": i, "finish_pos": i, "corner1": i, "corner2": None, "corner3": None, "corner4": i} for i in range(1, 11)]
    front, gate = (extra.shrink(x) for x in extra.lean([({}, entries)] * 4))
    assert front < 0 and gate < 0
    luck = lambda pos: front * ((pos - 1) / 9 - 0.5)  # noqa: E731
    assert luck(1) > 0 > luck(10)
