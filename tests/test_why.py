"""予想の理由が、予想の値と食い違わず、使っている列を漏らさないことを確かめる。"""

import json
import re
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
import pytest

from keiba import export, forecast, light, table, upcoming, why
from tests.test_table import split, world  # noqa: F401

ROOT = Path(__file__).resolve().parent.parent
SPEC = {"tree": {"seeds": [1]}, "net": {"kinds": ["mean"], "seeds": [1]}}


@pytest.fixture(scope="module")
def made(world, tmp_path_factory):  # noqa: F811
    """作りもののレースで学習した小さなモデルと、その最後の開催日の特徴量。"""
    folder, day = tmp_path_factory.mktemp("models") / "2020Q1", sorted(world[0]["date"].unique())[45]
    folder.mkdir()
    past, card = split(world, day)
    frame = table.build(*past, card)
    names, now = table.columns(frame), frame[frame["date"] == day].reset_index(drop=True)
    old = frame[frame["date"] < day]
    X, rng = old[names].to_numpy(np.float32), np.random.default_rng(3)
    lgb.train({"objective": "regression", "num_leaves": 6, "min_data_in_leaf": 5, "verbose": -1, "num_threads": 1}, lgb.Dataset(X, label=(old["finish_pos"] == 1).astype(float)), 30).save_model(folder / "tree_1.txt")
    mean, std, flags = np.nan_to_num(np.nanmean(X, 0)), np.nan_to_num(np.nanstd(X, 0)) + 1, np.isnan(X).mean(0) > .01
    np.savez(folder / "scale.npz", mean=mean, std=std, flags=flags)
    shapes = {"embed.1": (len(names) + int(flags.sum()), 128), "embed.4": (128, 64), "head.1": (128, 32), "head.3": (32, 1)}
    np.savez(folder / "nets.npz", **{f"mean_1/{k}.weight": rng.normal(0, .1, (b, a)) for k, (a, b) in shapes.items()}, **{f"mean_1/{k}.bias": np.zeros(b) for k, (_, b) in shapes.items()})
    (folder / "meta.json").write_text(json.dumps({"quarter": "2020Q1", "market_power": 1.0, "last_race": old["race_id"].max(), "columns": names, "spec": SPEC}))
    return folder, now, past, card


def test_理由の合計は_予想とオッズの評価とのずれと同じ(made):
    folder, now, *_ = made
    pred = forecast.predict(now, folder)
    out = why.attach(pred, now, folder)
    assert np.abs(pred["edge"]).max() > .01
    np.testing.assert_allclose(out[why.COLUMNS].sum(axis=1), out["edge"], atol=1e-6)
    pd.testing.assert_frame_equal(out[pred.columns.tolist()], pred)


def test_使っている列は_どれか1つのまとまりに入る(made):
    names = json.loads((made[0] / "meta.json").read_text())["columns"]
    groups = {c: why.group_of(c) for c in names}
    assert set(groups.values()) == set(why.GROUPS)
    expected = {"log_market": "odds", "wet_diff": "fit", "sire_wet": "blood", "speed_last": "speed", "speed_same_trip_rel": "fit", "rate_market_rel": "crowd", "ridge_market_horse_rel": "crowd", "ridge_margin_jockey": "jockey",
                "ridge_surface_horse_top": "power", "sp_horse_rank": "crowd", "sp_horse_course_margin": "fit", "x_horse_jockey": "jockey", "x_trainer_grade": "stable", "x_grade": "state", "x_course_kick": "fit", "carried_rel": "state", "jockey_change": "jockey"}
    assert {c: groups[c] for c in expected} == expected


def test_画面の名前の並びは_計算の並びと同じ():
    names = re.findall(r'^  \["(\w+)", "', (ROOT / "web" / "why.js").read_text(), re.M)
    assert names == list(why.GROUPS)


def test_効いた分だけを分ける():
    """片方の列だけを見る計算なら、もう片方の分け前は0。掛け合わせる計算なら、半分ずつになる。"""
    X, plain, groups = np.array([[2.0, 5.0]]), np.zeros((1, 2)), np.array([0, 1])
    np.testing.assert_allclose(why.split(lambda x: x[:, 0] * 3, X, plain, groups), [[6, 0]])
    np.testing.assert_allclose(why.split(lambda x: x[:, 0] * x[:, 1], X, plain, groups), [[5, 5]])


def test_理由が作れなくても_予想は変えずに返す(made, monkeypatch):
    folder, now, *_ = made
    pred = forecast.predict(now, folder)
    monkeypatch.setattr(why, "explain", lambda *a: pred[table.KEYS].assign(**dict.fromkeys(why.COLUMNS, 1.0)))
    assert why.attach(pred, now, folder) is pred, "合計が合わない理由は付けない"


def test_出してある予想に_あとから理由だけを足す(made, world, tmp_path, monkeypatch):  # noqa: F811
    folder, now, _, (races, runners) = made
    monkeypatch.setattr(upcoming, "OUT", tmp_path / "predictions")
    monkeypatch.setattr(forecast, "MODELS", folder.parent)
    monkeypatch.setattr(table, "load", lambda: world)  # その日の結果も、先の日の結果も入っている
    pred, day = forecast.predict(now, folder), races["date"].iloc[0].replace("-", "")
    upcoming.keep(day, races.assign(as_of="08:40", as_of_day=races["date"].iloc[0]), runners, pred)
    before = pd.read_parquet(path := next((tmp_path / "predictions").rglob("*.parquet")))
    assert upcoming.explain_last() and not upcoming.explain_last(), "2回目は何もしない"
    after = pd.read_parquet(path)
    pd.testing.assert_frame_equal(after[before.columns.tolist()], before)
    np.testing.assert_allclose(after[why.COLUMNS].sum(axis=1), after["edge"], atol=1e-3)


def test_画面には整数で渡し_理由のない予想には付けない():
    d = pd.DataFrame({c: [.0123, np.nan] for c in why.COLUMNS})
    assert export.reasons(d) == [[12] * len(why.COLUMNS), None] and export.reasons(d[[]]) == [None, None]


def test_計算を分けても_予想は前と同じ(made):
    folder, now, *_ = made
    X, ids = now[json.loads((folder / "meta.json").read_text())["columns"]].to_numpy(np.float32), now["race_id"].to_numpy()
    again = light.ready(folder, SPEC["net"], now["log_market"].to_numpy(), ids)
    np.testing.assert_array_equal(again(X)[0], light.predict(folder, SPEC["net"], X, now["log_market"].to_numpy(), ids)[0])
    np.testing.assert_array_equal(again(X)[0], again(X)[0])
