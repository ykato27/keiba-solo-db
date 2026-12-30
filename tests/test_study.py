"""夜の学習が、順番と回数と時間を守り、途中で止まっても続きから進み、おかしいモデルを使わないことを確かめる。"""

import json
import shutil
from datetime import datetime

import numpy as np
import pandas as pd
import pytest

from keiba import cloud, fit, forecast, rivals, study, table
from tests.test_cloud import Memory
from tests.test_table import world  # noqa: F401

DAYS = ["20261226", "20261227", "20261228", "20270104", "20270327", "20270328", "20270403"]
NIGHT = datetime(2027, 1, 2, 1, 30)
QUARTERS = [str(q) for q in pd.period_range("2018Q1", "2026Q4", freq="Q")]


@pytest.fixture
def place(tmp_path, monkeypatch):
    """通信も学習もしない部品。学習の代わりに、決めたずれを返すモデルを置く。"""
    monkeypatch.setattr(cloud, "DATA_DIR", tmp_path / "data")
    monkeypatch.setattr(study, "DATA_DIR", tmp_path / "data")
    monkeypatch.setattr(study, "FEATURES", tmp_path / "data" / "features")
    monkeypatch.setattr(forecast, "MODELS", tmp_path / "data" / "models")
    monkeypatch.setattr(rivals, "HOME", tmp_path / "data" / "rivals")
    base = tmp_path / "base"
    (base / "models" / "2026Q4").mkdir(parents=True)
    (base / "models" / "2026Q4" / "meta.json").write_text("{}")
    store = Memory()
    cloud.save(store, {"groups": {}, "until": "20261228", "commit": "a", "trained": ["2026Q4"]}, ["models"], base)
    done, says = [], {"sound": None}

    def features(state, year, store):
        done.append(year)
        state["features"].append({"quarters": [q for q in QUARTERS if q[:4] == year], "keys": cloud.upload(store, year.encode())})

    def train(folder, quarter, part, minutes):
        done.append(("学習", quarter, (folder / "spec.json").read_text(), part))
        if part.startswith("tree"):
            (folder / f"{part}.txt").write_text(part)
            (folder / "meta.json").write_text("{}")
        else:
            np.savez(folder / f"{part}.npz", **{f"{part}/w": np.ones(2)})
            (folder / "scale.npz").write_bytes(b"x")

    monkeypatch.setattr(study, "features", features)
    monkeypatch.setattr(study, "train", train)
    monkeypatch.setattr(study, "recent", lambda q: None)
    monkeypatch.setattr(study, "sound", lambda *a: says["sound"])
    return store, done, says, monkeypatch


def nights(store, count=40, now=NIGHT):
    """朝の予定づくりのあと、することがなくなるまで夜の回をくり返す。回数を返す。"""
    study.plan(store, cloud.load(store), DAYS, now)
    n = 0
    while study.recall(store)["todo"] and n < count:
        study.night(store, now)
        n += 1
    return n


def test_表_もとの予想_改良案の順に_1回に1つずつ進めて終わる(place):
    store, done, *_ = place
    assert nights(store) == 9 + 1 + 1 + 3
    assert done[:9] == [str(y) for y in range(2018, 2027)]
    assert {d[1] for d in done[9:]} == {"2027Q1"} and [d[3] for d in done[9:21]] == fit.parts(fit.base()) and json.loads(done[9][2]) == fit.base()
    assert len(done[9:]) == 12 * 4 and len({d[2] for d in done[9:]}) == 4
    kept, manifest = study.recall(store), cloud.load(store)
    assert manifest["trained"] == ["2026Q4", "2027Q1"] and all(o["quarters"] == ["2027Q1"] for o in kept["roster"]) and kept["tries"] == {}
    before = dict(store.kept)
    assert study.plan(store, manifest, DAYS, NIGHT) is False and store.kept == before, "することがなければ、何も書かない"


def test_できあがったものは_毎日の更新がそのまま読める(place, tmp_path):
    store, *_ = place
    nights(store)
    out, manifest = tmp_path / "fresh", cloud.load(store)
    for group in ("models", "rivals"):
        cloud.unpack(cloud.fetch(store, manifest["groups"][group]), out)
    assert {p.name for p in (out / "models").iterdir()} == {"2026Q4", "2027Q1"}
    names = [o["id"] for o in rivals.roster(out / "rivals")]
    assert names == ["r1", "r2", "r3"] and all((out / "rivals" / n / "2027Q1" / "meta.json").exists() for n in names)


def test_前の四半期の結果がそろうまで始めない(place):
    store, done, *_ = place
    manifest = cloud.load(store) | {"until": "20261227"}
    assert study.jobs(study.recall(store), manifest, DAYS, NIGHT) == []
    assert study.jobs(study.recall(store), manifest | {"until": "20261228"}, DAYS, NIGHT)[0] == "features:2018"


def test_次の四半期は_増えた分の表だけを作り_モデルを学習し直す(place):
    store, done, *_ = place
    nights(store)
    done.clear()
    store.put("manifest", json.dumps(cloud.load(store) | {"until": "20270328"}).encode())
    left = study.jobs(study.recall(store), cloud.load(store), DAYS, datetime(2027, 4, 1, 1, 30))
    assert left == ["features:2027", "base:2027Q2", "renew:2027Q2"]


def test_時間が来たら続きを次の回に回し_学習し直さない(place):
    store, done, _, patch = place
    clock, train = [0.0], study.train
    patch.setattr(study.time, "time", lambda: clock[0])

    def slow(*a):
        clock[0] += 240  # 1個に4分
        train(*a)

    patch.setattr(study, "train", slow)
    assert nights(store) == 9 + 1 + 4 * 4, "1回に3個ずつ、12個を4回で"
    learnt = [(d[2], d[3]) for d in done[9:]]
    assert len(learnt) == len(set(learnt)) == 48
    kept = study.recall(store)
    used = {k for keys in cloud.load(store)["groups"].values() for k in keys} | {k for part in kept["features"] for k in part["keys"]}
    assert kept["half"] == {} and {k for k in store.kept if k.startswith("blob/")} == used, "途中のモデルは残さない"


def test_1個も進まない失敗が3回続いたら_止めて知らせる(place):
    store, done, _, patch = place
    train = study.train

    def broken(folder, quarter, part, minutes):
        if part == "mean_2":
            raise RuntimeError
        train(folder, quarter, part, minutes)

    patch.setattr(study, "train", broken)
    assert nights(store) == 9 + 1 + study.TRIES, "3個進んでから、4個目で3回"
    assert [d[3] for d in done[9:]] == ["tree_1", "tree_2", "mean_1"]
    assert study.plan(store, cloud.load(store), DAYS, NIGHT) is True


def test_点検に通らないモデルは使わず_もとの予想なら止めて知らせ_改良案なら飛ばす(place):
    store, done, says, patch = place
    says["sound"] = "いまのモデルと予想が違いすぎる"
    assert nights(store) == 9 + 1, "同じ種から学習するので、やり直さない"
    assert study.plan(store, cloud.load(store), DAYS, NIGHT) is True and cloud.load(store)["trained"] == ["2026Q4"]
    store.put("manifest", json.dumps(cloud.load(store) | {"trained": ["2027Q1"]}).encode())
    assert nights(store) == 1 + 3 and study.plan(store, cloud.load(store), DAYS, NIGHT) is False


def test_途中で切られても_回数が増えるので_くり返し続けない(place):
    store, done, _, patch = place

    def cut(*a):
        raise KeyboardInterrupt

    patch.setattr(study, "features", cut)
    study.plan(store, cloud.load(store), DAYS, NIGHT)
    for _ in range(study.TRIES):
        with pytest.raises(KeyboardInterrupt):
            study.night(store, NIGHT)
    assert study.night(store, NIGHT) == 0 and study.recall(store)["todo"] is False
    assert study.plan(store, cloud.load(store), DAYS, NIGHT) is True


def test_1か月の時間の上限を超えたら_翌月まで待つ(place):
    store, done, *_ = place
    study.plan(store, cloud.load(store), DAYS, NIGHT)
    study.keep(store, study.recall(store) | {"spent": {"2027-01": study.LIMIT - 5}})
    assert study.night(store, NIGHT) == 0 and done == []
    study.plan(store, cloud.load(store), DAYS, datetime(2027, 2, 1, 8, 40))
    assert study.recall(store)["todo"] is True


def test_特徴量の計算が変わったら_貯めた表を消して作り直す(place):
    store, done, _, patch = place
    nights(store)
    old = [k for part in study.recall(store)["features"] for k in part["keys"]]
    patch.setattr(study, "code", lambda: "new")
    done.clear()
    study.plan(store, cloud.load(store), DAYS, NIGHT)
    patch.setattr(study, "features", lambda state, year, store: done.append(year))
    study.night(store, NIGHT)
    assert done == ["2018"] and not set(old) & set(store.kept)


def test_夜だけ_公開の続きがないときだけ動く():
    m = {"commit": "a", "waiting": False}
    assert study.due(m, NIGHT, "a") and study.due(m, NIGHT, "")
    assert not study.due(m, NIGHT, "b") and not study.due(m | {"waiting": True}, NIGHT, "a") and not study.due(m, datetime(2027, 1, 2, 8, 40), "a")


# ---- 本物の学習と点検。作りもののレースで、小さな設定で動かす ----------------------------------------------
SMALL = {"learn_from": "2020Q1", "tree": {"rounds": 5, "seeds": [1, 2], "params": {"num_leaves": 4, "min_data_in_leaf": 5, "learning_rate": .05}}, "net": {"kinds": ["mean", "attention"], "seeds": [1], "stop_quarters": 1}}


@pytest.fixture(scope="module")
def learned(world, tmp_path_factory):  # noqa: F811
    base = tmp_path_factory.mktemp("fit")
    frame = table.build(*world)
    days = sorted(frame["date"].unique())
    half = dict.fromkeys(days[: len(days) // 2], "2020Q1")
    frame["quarter"] = frame["date"].map(lambda d: half.get(d, "2020Q2"))  # 作りもののレースは短い期間なので、2つに分ける
    frame.to_parquet(base / "features.parquet", index=False)
    made = {}
    for name, spec in {"base": SMALL, "r": SMALL | {"half_life": 1, "drop": "blood", "share": .7}}.items():
        fit.run(base / "features.parquet", spec, "2020Q3", base / name)
        made[name] = base / name
    return frame, made


def test_学習したモデルを予想がそのまま読め_設定の違いが効く(learned):
    frame, made = learned
    late = frame.assign(race_id="9" + frame["race_id"])
    a, b = (forecast.predict(late, made[n]) for n in ("base", "r"))
    assert np.isfinite(a["p"]).all() and np.isfinite(b["p"]).all() and np.abs(a["edge"] - b["edge"]).max() > 1e-4
    np.testing.assert_allclose(b.groupby("race_id")["p"].sum(), 1)
    columns = [json.loads((made[n] / "meta.json").read_text())["columns"] for n in ("base", "r")]
    assert columns[0] == table.columns(frame) and any("sire" in c for c in columns[0]) and not any(c.startswith("sire") for c in columns[1])
    assert not (made["base"] / "spec.json").exists()


@pytest.mark.parametrize("harm", ["違う期間", "設定が違う", "ファイル不足", "予想が別物", "数字でない", "なし"])
def test_おかしいモデルは使わない(learned, tmp_path, monkeypatch, harm):
    frame, made = learned
    folder, edge = tmp_path / "new", np.random.default_rng(1).normal(0, .2, len(frame))
    shutil.copytree(made["base"], folder)
    meta, new = json.loads((folder / "meta.json").read_text()), edge + np.random.default_rng(2).normal(0, .05, len(frame))
    if harm == "違う期間":
        (folder / "meta.json").write_text(json.dumps(meta | {"last_race": "202007040101"}))
    if harm == "ファイル不足":
        (folder / "nets.npz").unlink()
    if harm == "予想が別物":
        new = np.random.default_rng(5).normal(0, .2, len(frame))
    if harm == "数字でない":
        new = np.full(len(frame), np.nan)
    monkeypatch.setattr(forecast, "predict", lambda f, at: pd.DataFrame({"p": .1 * np.exp(e := new if at == folder else edge), "edge": e}))
    monkeypatch.setattr(study, "opening", lambda q: "20240101")
    bad = study.sound(folder, "2020Q3", SMALL | ({"share": 1} if harm == "設定が違う" else {}), frame, made["base"])
    assert (bad is None) == (harm == "なし"), bad
