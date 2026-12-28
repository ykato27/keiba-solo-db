"""見込みを控えめにする候補が、「割安と見た馬だけを下げる」という狙いどおりに働くことを確かめる。"""

import numpy as np
import pandas as pd
import pytest

from experiments import discount

CARD = pd.DataFrame({"race_id": ["a"] * 4, "odds": [2.0, 5.0, 6.0, 10.0], "p_market": [.45, .30, .15, .10], "tree": [.40, .38, .14, .08], "net": [.44, .30, .16, .10], "p": [.42, .34, .15, .09]})


@pytest.mark.parametrize("name", discount.BOUNDS)
def test_係数が0なら今の予想と同じで_上げると割安と見た馬だけが下がる(name):
    d = CARD.assign(p=CARD["p"] / CARD["p"].sum())
    same = discount.adjusted(d.assign(p_market=d["p_market"]), name, 1.0 if name == "shrink_up" else 0.0)
    np.testing.assert_allclose(same, d["p"], atol=1e-12)
    less = discount.adjusted(d, name, 0.5)
    assert less.sum() == pytest.approx(1)
    assert less[1] < d["p"][1], "期待値が1を超える2番の見込みが下がらない"
    assert less[0] >= d["p"][0] and less[3] >= d["p"][3], "割安でない馬まで下げている"


def race(day: str, won: int, edge: float = 0.5, rid: str = "a") -> dict:
    """1番だけを、オッズより高く見ているレース。"""
    odds = np.array([6.0, 3.0, 4.0, 5.0, 8.0])
    return {"id": f"{day}{rid}", "d": day, "odds": odds.tolist(), "market": (1 / odds / (1 / odds).sum()).tolist(), "edge": [edge, 0, 0, 0, 0], "w": won}


def test_地方の判定に_始める前と期限の後のレースは入らない():
    d = discount.live([race("2026-12-28", 0), race("2027-01-05", 1), race("2027-12-29", 0)])
    assert d["date"].unique().tolist() == ["2027-01-05"]
    np.testing.assert_allclose(d["p"].sum(), 1)
    assert discount.live([]).empty


def test_割安に見えた馬が負け続ければ_控えめにする候補が合格し_勝ち続ければ合格しない():
    days = [f"2027-01-{i:02d}" for i in range(1, 29)]
    lose, win = (discount.live([race(day, w, 1.0, str(i)) for day in days for i in range(9)]) for w in (1, 0))
    k = {"shrink_up": 0.76, "by_value": 1.0}
    got = discount.verdict(lose, k)
    assert got["chosen"] == "by_value" and got["candidates"]["by_value"]["passed_on"] <= got["candidates"]["shrink_up"]["passed_on"]
    lost = discount.verdict(win, k)
    assert lost["chosen"] is None and all(c["ratio"] < 1 for c in lost["candidates"].values())


def test_期待値が1に届く馬のいないレースは_判定に入らない():
    d = discount.live([race("2027-01-05", 1, 0.05)])
    assert discount.gains(d, "shrink_up", 0.5).empty
    assert discount.verdict(d, {"shrink_up": 0.5})["candidates"]["shrink_up"] == {"ratio": 1.0, "passed_on": None}
