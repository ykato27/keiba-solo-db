"""組み合わせの試験。役に立つ予測に重みが寄り、重みに未来の結果が入らないことを確かめる。"""

import numpy as np
import pandas as pd

from experiments import improve3
from keiba import model


def data(seed=0, races=2400):
    rng = np.random.default_rng(seed)
    ids = np.repeat([f"{i:06d}" for i in range(races)], 10)
    starts = model.group_index(ids)
    lm, hidden = rng.normal(0, 1, len(ids)), rng.normal(0, 0.5, len(ids))  # hidden=市場が知らない力
    true = model.softmax(lm + hidden, starts)
    score = (np.log(true) + rng.gumbel(size=len(ids))).reshape(races, 10)
    finish = (np.argsort(np.argsort(-score, 1), 1) + 1).ravel()
    return pd.DataFrame({"race_id": ids, "quarter": np.repeat([f"Q{i * 6 // races}" for i in range(races)], 10), "finish_pos": finish,
                         "p_market": model.softmax(lm, starts), "good": model.softmax(lm + 0.5 * hidden, starts),
                         "noise": model.softmax(lm + rng.normal(0, 0.3, len(ids)), starts)})


def test_役に立つ予測に重みが寄る():
    w = improve3.fit_weights(data(), ["good", "noise"])
    assert 1.6 < w[0] < 2.4  # ずれを半分に抑えた予測は、2倍に広げるのが正しい
    assert w[1] < 0.15


def test_重みは_後の四半期の結果で変わらない():
    d = data()
    changed = d.copy()
    late = changed["quarter"] >= "Q4"
    changed.loc[late, "finish_pos"] = 11 - changed.loc[late, "finish_pos"]
    (a, wa), (b, wb) = improve3.stacked(d, ["good", "noise"]), improve3.stacked(changed, ["good", "noise"])
    early = (d["quarter"] <= "Q4").to_numpy()
    np.testing.assert_allclose(a[early], b[early])
    assert wa["Q4"] == wb["Q4"] and wa["Q5"] != wb["Q5"]
