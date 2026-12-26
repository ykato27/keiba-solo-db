"""確認実験の試験。小さな優位を見逃さず、無い優位を作り出さないことを確かめる。"""

import copy

import numpy as np
import pandas as pd
import pytest
import yaml

from experiments import backtest, confirm
from tests.test_keiba_pipeline import synthetic

SPEC = yaml.safe_load(confirm.SPEC_PATH.read_text())
PLAN = yaml.safe_load(backtest.PLAN_PATH.read_text())
PERIOD = {"load_start": "2023-01-01", "train_start": "2023-07-01", "test_start": "2024-04-01", "test_end": "2025-12-31"}

LONG = {"load_start": "2023-01-01", "train_start": "2024-01-01", "test_start": "2025-01-01", "test_end": "2030-12-31"}


def quick():
    spec = copy.deepcopy(SPEC)
    spec["residual"]["seeds"] = [1]
    return spec


@pytest.fixture(scope="module")
def predicted():
    out = {}
    for noise in (0.0, 0.3):  # 0.0=市場が真の勝率を知っている、0.3=過去の成績に市場が見落とした情報がある
        races, runners, payouts = synthetic(noise, days=700)  # 少なすぎると、有る優位も検出できない
        out[noise] = confirm.predict(confirm.prepare(races, runners), LONG, quick()), payouts
    return out


def test_市場が正しければ_上積みがあるとは言わない(predicted):
    info = confirm.information(predicted[0.0][0], PLAN)
    assert not info["pass"]


def test_市場の見落としがあれば_上積みを検出する(predicted):
    info = confirm.information(predicted[0.3][0], PLAN)
    assert info["pass"]
    assert info["over_reference"]["gain"] < 0.02  # わずかな歪みで見つけられること


def test_後の四半期の結果を変えても_前の予測は変わらない():
    races, runners, _ = synthetic(0.3, days=170)
    changed = runners.copy()
    late = changed["race_id"].str[:8] >= "20240701"
    changed.loc[late, "finish_pos"] = changed[late].groupby("race_id")["finish_pos"].transform(lambda s: s.to_numpy()[::-1])
    a, b = (confirm.predict(confirm.prepare(races, r), PERIOD, quick()) for r in (runners, changed))
    early = (a["date"] < "2024-07-01") & a["p"].notna()
    assert early.sum() > 500
    np.testing.assert_allclose(a.loc[early, "p"], b.loc[early, "p"])


def test_馬連の実回収率は_買うレースより後の払戻を使わない(predicted):
    pred, _ = predicted[0.3]
    rule = {**SPEC["betting"], "ev": 0.0, "pair_prior_bets": 1}
    top2 = pred[pred["finish_pos"] <= 2].groupby("race_id")["horse_no"].apply(lambda s: "-".join(map(str, sorted(s))))
    pay = pd.concat([pd.DataFrame({"race_id": top2.index, "bet": k, "combo": top2.to_numpy(), "payout": 2000.0}) for k in ("quinella", "wide")])
    rich = pay.assign(payout=np.where(pay["race_id"].str[:4] == "2027", 90000.0, pay["payout"]))
    first, second = (confirm.pair_bets(pred, x, rule) for x in (pay, rich))
    until = lambda d: d[d["date"] < "2027-04-01"].reset_index(drop=True)  # 2027年第1四半期までは過去の払戻が同じ
    pd.testing.assert_frame_equal(until(first), until(second))
    assert not first["ev"].equals(second["ev"])  # その後の四半期には反映される


def test_点数が足りない買い方は_回収率が高くても合格にしない():
    bets = pd.DataFrame({"race_id": [f"2024{i:02d}010101" for i in range(1, 11)], "date": [f"2024-{i:02d}-01" for i in range(1, 11)], "bet": "win", "combo": "1"})
    pay = bets[["race_id", "bet", "combo"]].assign(payout=300.0)
    out = confirm.judge(bets, pay, SPEC["betting"], PLAN)
    assert out["roi"] == 3.0 and not out["pass"]
