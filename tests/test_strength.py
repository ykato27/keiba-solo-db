"""人気の割に走ったか・力の同時推定が、正しい相手を選び出し、未来の結果を使わないことを確かめる。"""

import numpy as np
import pandas as pd
import pytest

from keiba import ridge, surprise
from tests.test_keiba_pipeline import synthetic


@pytest.fixture(scope="module")
def data():
    races, runners, _ = synthetic(0.3, days=90)
    return races, runners.assign(owner="O", breeder="B2")


@pytest.mark.parametrize("build", [surprise.build, ridge.build])
def test_後の日の結果を変えても_それまでの値は変わらない(data, build):
    races, runners = data
    cut = sorted(races["date"].unique())[70]
    late = runners["race_id"].isin(races.loc[races["date"] >= cut, "race_id"])
    changed = runners.copy()
    for c in ("finish_pos", "time_s"):
        changed.loc[late, c] = changed[late].groupby("race_id")[c].transform(lambda s: s.to_numpy()[::-1])
    a, b = build(races, runners), build(races, changed)
    early = a["race_id"].str[:8] <= cut.replace("-", "")
    pd.testing.assert_frame_equal(a[early], b[early])
    assert not a[~early].equals(b[~early])


def test_市場が見落とした騎手を_人気の割に走ると評価する(data):
    races, runners = data
    good = runners["horse_no"] <= 3
    runners = runners.assign(jockey=np.where(good, "上手", "普通"))
    runners.loc[good, "time_s"] -= 0.6  # 市場が知らない上乗せ
    runners["finish_pos"] = runners.groupby("race_id")["time_s"].rank(method="first").astype(int)
    last = surprise.build(races, runners).tail(96).merge(runners[["race_id", "horse_no", "jockey"]], on=["race_id", "horse_no"])
    mean = last.groupby("jockey")[["sp_jockey_rank", "sp_jockey_margin"]].mean()
    assert (mean.loc["上手"] > mean.loc["普通"]).all() and (mean.loc["上手"] > 0).all()


def test_力の同時推定は_本当の強さの順に並ぶ(data):
    races, runners = data
    out = ridge.build(races, runners).tail(96).merge(runners, on=["race_id", "horse_no"])
    true = np.random.default_rng(0).normal(0, 0.9, 900)[out["horse_id"].astype(int)]
    assert np.corrcoef(out["ridge_margin_horse"], true)[0, 1] > 0.6
