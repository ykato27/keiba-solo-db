"""5券種の比較の試験。期待値が過去だけから決まり、市場が正しければ利益が出ないことを確かめる。"""

from itertools import combinations

import numpy as np
import pandas as pd
import pytest

from experiments import tickets
from keiba import combos


def world(edge: float, races=900, seed=0):
    """真の勝率が分かる競馬。払戻は市場の見込みどおりに付き、控除率は2割強。edge は市場が知らない差の大きさ。"""
    rng = np.random.default_rng(seed)
    rows, pays = [], []
    for r in range(races):
        day = pd.Timestamp("2023-01-01") + pd.Timedelta(days=r)
        rid = f"{day:%Y%m%d}0501"
        lm = rng.normal(0, 1, 10)
        true = np.exp(lm + rng.normal(0, edge, 10))
        true, pm = true / true.sum(), np.exp(lm) / np.exp(lm).sum()
        order = np.argsort(-(np.log(true) + rng.gumbel(size=10)))
        finish = np.empty(10, int)
        finish[order] = np.arange(1, 11)
        q = f"{day.year}Q{day.quarter}"
        rows += [(rid, f"{day:%Y-%m-%d}", q, i + 1, 0.8 / pm[i], finish[i], pm[i], true[i] if day.year >= 2024 else np.nan) for i in range(10)]
        market = combos.probabilities(pm, 1.0, 1.0)
        first = [int(x) for x in order[:3]]
        for kind, hit, size, rate in (("place", first, 1, .8), ("quinella", first[:2], 2, .775), ("wide", first, 2, .775), ("trio", first, 3, .75)):
            for c in combinations(sorted(hit), size):
                pays.append((rid, kind, "-".join(str(x + 1) for x in c), 100 * rate / market[kind][c]))
    pred = pd.DataFrame(rows, columns=["race_id", "date", "quarter", "horse_no", "odds", "finish_pos", "p_market", "p"])
    return pred, pd.DataFrame(pays, columns=["race_id", "bet", "combo", "payout"])


def test_市場が正しければ_どの券種も期待値1を超えない():
    found = tickets.candidates(*world(0.0), "p", 1000.0)
    for kind in ("win", "place", "wide", "quinella"):
        assert len(tickets.choose(found[kind], kind, 1.0)) < 0.01 * len(found[kind]), kind


def test_市場の見落としが大きければ_組み合わせの券種で利益が出る():
    found = tickets.candidates(*world(0.5), "p", 1000.0)
    for kind in ("wide", "quinella", "trio"):
        bets = tickets.choose(found[kind], kind, 1.0)
        assert len(bets) > 200 and bets["payout"].mean() > 110, kind
        assert bets.groupby("race_id").size().max() <= tickets.LIMIT[kind]


@pytest.mark.parametrize("kind", ["wide", "quinella", "trio"])
def test_期待値は_その四半期以降の払戻で変わらない(kind):
    pred, payouts = world(0.3)
    later = payouts.assign(payout=payouts["payout"].where(payouts["race_id"] < "20241001", payouts["payout"] * 3))
    a, b = (tickets.candidates(pred, p, "p", 1000.0)[kind] for p in (payouts, later))
    now = (a["date"] < "2025-01-01").to_numpy()
    np.testing.assert_allclose(a["ev"][now], b["ev"][now])
    assert not np.allclose(a["ev"][~now], b["ev"][~now])
