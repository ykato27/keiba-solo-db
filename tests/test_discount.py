"""見込みを控えめにする候補が、「割安と見た馬だけを下げる」という狙いどおりに働くことを確かめる。"""

import numpy as np
import pandas as pd
import pytest

from experiments import discount

CARD = pd.DataFrame({"race_id": ["a"] * 4, "odds": [2.0, 5.0, 12.0, 20.0], "p_market": [.45, .30, .15, .10], "tree": [.40, .38, .14, .08], "net": [.44, .30, .16, .10], "p": [.42, .34, .15, .09]})


@pytest.mark.parametrize("name", discount.BOUNDS)
def test_係数が0なら今の予想と同じで_上げると割安と見た馬だけが下がる(name):
    d = CARD.assign(p=CARD["p"] / CARD["p"].sum())
    same = discount.adjusted(d.assign(p_market=d["p_market"]), name, 1.0 if name == "shrink_up" else 0.0)
    np.testing.assert_allclose(same, d["p"], atol=1e-12)
    less = discount.adjusted(d, name, 0.5)
    assert less.sum() == pytest.approx(1)
    assert less[1] < d["p"][1], "期待値が1を超える2番の見込みが下がらない"
    assert less[0] >= d["p"][0] and less[3] >= d["p"][3], "割安でない馬まで下げている"
