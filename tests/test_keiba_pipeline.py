"""検証処理そのものの検証。答えが分かっている人工の競馬で、結論が正しく出るかを確かめる。"""

import numpy as np
import pandas as pd
import pytest
import yaml

from experiments import backtest
from keiba import combos, features, model


def synthetic(market_noise: float, seed: int = 0, days: int = 230):
    """真の強さが分かっている競馬。market_noise=0 なら市場は真の勝率を知っている。"""
    rng = np.random.default_rng(seed)
    ability = rng.normal(0, 0.9, 900)
    dates = pd.date_range("2023-01-01", periods=days, freq="4D")
    races, runners, payouts = [], [], []
    for d in dates:
        order = rng.permutation(900)
        for no in range(1, 9):
            horses = order[(no - 1) * 12: no * 12]
            race_id = f"{d:%Y%m%d}05{no:02d}"
            u = ability[horses]
            p = np.exp(u) / np.exp(u).sum()
            m = np.exp(u + rng.normal(0, market_noise, 12))
            odds = np.maximum(np.floor(0.8 / (m / m.sum()) * 10) / 10, 1.0)
            finish = np.empty(12, int)
            score = u + rng.gumbel(size=12)
            finish[np.argsort(-score)] = np.arange(1, 13)
            races.append(dict(race_id=race_id, date=f"{d:%Y-%m-%d}", course="東京", race_no=no, title="", distance=1600,
                              surface="turf", going="Firm", weather="Fine", post_time="10:00", condition="",
                              purse=10_000_000, jump=False, last3f=35.0, first3f=35.0))
            for i, h in enumerate(horses):
                runners.append(dict(race_id=race_id, finish_pos=int(finish[i]), status_raw="", frame_no=1, horse_no=i + 1,
                                    horse_id=str(h), horse_name=f"H{h}", sex="C", age=4, carried=56.0, corner1=i + 1,
                                    corner2=None, corner3=None, corner4=None, time_s=96.0 - 0.25 * score[i], margin="",
                                    popularity=1, odds=float(odds[i]), sire="S", dam="D", damsire="B", jockey="J", trainer="T"))
            win = int(np.argmin(finish))
            payouts.append(dict(race_id=race_id, bet="win", combo=str(win + 1), payout=float(odds[win] * 100)))
    runners = pd.DataFrame(runners)
    inverse = 1 / runners["odds"]
    runners["market_p"] = inverse / inverse.groupby(runners["race_id"]).transform("sum")
    return pd.DataFrame(races), runners, pd.DataFrame(payouts)


PLAN = yaml.safe_load(backtest.PLAN_PATH.read_text())


def run(noise, monkeypatch):
    monkeypatch.setattr(model, "ROUNDS", 60)
    races, runners, payouts = synthetic(noise)
    frame, _ = features.build(races, runners)
    pred = backtest.walk_forward(frame, 200, min_train=5000, min_blend=2500)
    bets = backtest.settle(backtest.candidate_bets(pred, {**PLAN, "grid": {**PLAN["grid"], "bets": ["win"]}}), payouts)
    return pred, bets, payouts


def test_効率的な市場では上積みも利益も出ない(monkeypatch):
    pred, bets, payouts = run(0.0, monkeypatch)
    tested = pred[pred["p"].notna()]
    info = backtest.information_test(tested, PLAN)
    assert info["races"] > 300
    assert abs(info["gain"]) < 0.01
    everything = backtest.summary(backtest.settle(backtest.baseline_bets(pred)["全馬の単勝"], payouts), PLAN)
    assert 0.65 < everything["roi"] < 0.95
    if len(bets):
        assert backtest.summary(bets, PLAN)["ci"][0] < 1.0


def test_歪んだ市場では上積みと利益を見つけられる(monkeypatch):
    pred, bets, _ = run(0.8, monkeypatch)
    info = backtest.information_test(pred[pred["p"].notna()], PLAN)
    assert info["pass"] and info["gain"] > 0.03
    assert backtest.summary(bets[bets["ev"] >= 1.1], PLAN)["roi"] > 1.0


def test_未来の結果を変えても過去の特徴量は変わらない():
    races, runners, _ = synthetic(0.3, days=40)
    before, _ = features.build(races, runners)
    cut = sorted(races["date"].unique())[25]
    changed = runners.copy()
    future = changed["race_id"].isin(races.loc[races["date"] >= cut, "race_id"])
    changed.loc[future, "finish_pos"] = 13 - changed.loc[future, "finish_pos"]
    changed.loc[future, "time_s"] += 3
    after, _ = features.build(races, changed)
    cols = features.columns(before)
    past = before["date"] <= cut  # 当日の特徴量も、当日の結果に影響されてはいけない
    pd.testing.assert_frame_equal(before.loc[past, cols], after.loc[past, cols])
    assert not before.loc[~past, cols].equals(after.loc[~past, cols])


def test_特徴量にオッズを含まない():
    races, runners, _ = synthetic(0.3, days=20)
    frame, _ = features.build(races, runners)
    changed = runners.copy()
    last = changed["race_id"].isin(races.loc[races["date"] == races["date"].max(), "race_id"])
    changed.loc[last, ["odds", "market_p"]] = [99.0, 0.5]
    other, _ = features.build(races, changed)
    cols = features.columns(frame)
    pd.testing.assert_frame_equal(frame[cols], other[cols])


@pytest.mark.parametrize("n", [5, 7, 8, 18])
def test_券種別の確率の合計(n):
    p = np.random.default_rng(n).dirichlet(np.ones(n))
    r = combos.probabilities(p, 0.85, 0.75)
    assert r["place"].sum() == pytest.approx(3 if n >= 8 else 2)
    assert np.triu(r["quinella"]).sum() == pytest.approx(1)
    assert np.triu(r["wide"]).sum() == pytest.approx(3)
    assert sum(r["trio"][c] for c in combos.combos("trio", n)) == pytest.approx(1)


def test_精算は組番の並びで一致させる():
    bets = pd.DataFrame([("r", "d", "wide", "3-11", 0.1, 1.0), ("r", "d", "wide", "3-4", 0.1, 1.0)],
                        columns=["race_id", "date", "bet", "combo", "prob", "ev"])
    paid = pd.DataFrame([dict(race_id="r", bet="wide", combo="3-11", payout=520)])
    assert list(backtest.settle(bets, paid)["payout"]) == [520, 0]
