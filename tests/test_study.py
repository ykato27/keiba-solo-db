"""夜の学習が、順番と回数と時間を守り、途中で止まっても続きから進み、おかしいモデルを使わないことを確かめる。"""

import json
import shutil
import subprocess
import time
from datetime import datetime, timedelta

import numpy as np
import pandas as pd
import pytest

from keiba import cloud, fit, forecast, rivals, study, table, update
from tests.test_cloud import Memory
from tests.test_table import world  # noqa: F401

DAYS = ["20261226", "20261227", "20261228", "20270104", "20270327", "20270328", "20270403"]
NIGHT = datetime(2027, 1, 2, 1, 30)
QUARTERS = [str(q) for q in pd.period_range("2018Q1", "2027Q1", freq="Q")]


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

    def features(state, half, store):
        done.append(half)
        state["features"].append({"quarters": [q for q in QUARTERS if study.halves([q]) == [half]], "keys": study.claim(state, study.place(store, state, half.encode()))})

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
    monkeypatch.setattr(study, "recent", lambda q: (None, None))
    monkeypatch.setattr(study, "sound", lambda *a: says["sound"])
    monkeypatch.delenv("KEIBA_BEGUN", raising=False)
    return store, done, says, monkeypatch


HALVES = [f"{y}H{h}" for y in range(2018, 2027) for h in (1, 2)]


def nights(store, first=NIGHT, count=30):
    """毎日の更新と、その夜の合図（30分おきに8回）を、することがなくなるまでくり返す。学習が動いた夜の数を返す。"""
    n = 0
    for day in range(count):
        now = first + timedelta(days=day)
        told = study.plan(store, cloud.load(store), DAYS, now - timedelta(hours=5))
        if not study.recall(store, {})["todo"]:
            return n, told
        for k in range(8):
            if study.recall(store, {})["todo"]:
                study.night(store, now + timedelta(minutes=30 * k))
        n += 1
    return n, told


def blobs(store):
    """KV にある一式と、どこかで使っている一式。"""
    kept, manifest = study.recall(store, {}), cloud.load(store)
    used = {k for keys in manifest["groups"].values() for k in keys} | {k for part in kept["features"] for k in part["keys"]} | set(kept["trash"])
    return {k for k in store.kept if k.startswith("blob/")}, used


def test_表_もとの予想_改良案の順に進めて終わる(place):
    store, done, *_ = place
    assert nights(store) == (1, [])
    assert done[:18] == HALVES
    assert {d[1] for d in done[18:]} == {"2027Q1"} and [d[3] for d in done[18:30]] == fit.parts(fit.base()) and json.loads(done[18][2]) == fit.base()
    assert len(done[18:]) == 12 * 4 and len({d[2] for d in done[18:]}) == 4
    kept, manifest = study.recall(store, {}), cloud.load(store)
    assert manifest["trained"] == ["2026Q4", "2027Q1"] and all(o["quarters"] == ["2027Q1"] and o["on"] for o in kept["roster"]) and kept["failed"] == {}
    study.plan(store, manifest, DAYS, NIGHT + timedelta(days=9))
    before = dict(store.kept)
    assert study.plan(store, cloud.load(store), DAYS, NIGHT + timedelta(days=9)) == [] and store.kept == before, "することがなければ、何も書かない"


def test_できあがったものは_毎日の更新がそのまま読める(place, tmp_path):
    store, *_ = place
    nights(store)
    out, manifest = tmp_path / "fresh", cloud.load(store)
    for group in ("models", "rivals"):
        cloud.unpack(cloud.fetch(store, manifest["groups"][group]), out)
    assert {p.name for p in (out / "models").iterdir()} == {"2026Q4", "2027Q1"}
    team = rivals.roster(out / "rivals")
    assert [o["id"] for o in team] == ["r1", "r2", "r3"] and all((out / "rivals" / o["id"] / "2027Q1" / "meta.json").exists() and o["on"] for o in team)


def test_前の四半期の結果がそろうまで始めない(place):
    store, done, *_ = place
    manifest, state = cloud.load(store) | {"until": "20261227"}, study.recall(store, {})
    assert study.jobs(state, manifest, DAYS, NIGHT) == []
    assert study.jobs(state, manifest | {"until": "20261228"}, DAYS, NIGHT)[0] == "features:2018H1"


@pytest.mark.parametrize("now", [datetime(2027, 1, 31, 8, 40), datetime(2027, 2, 1, 8, 40), datetime(2027, 3, 30, 20, 15)])
def test_2月になって前の年の開催日が一覧から消えても_続ける(place, now):
    store, *_ = place
    manifest = cloud.load(store) | {"until": "20270131"}
    listed = [d for d in DAYS if int(d[:4]) in update.years(now)]
    study.plan(store, manifest, listed, now)
    assert study.recall(store, {})["todo"] and len(study.jobs(study.recall(store, {}), manifest, listed, now)) == 18 + 2


def test_次の四半期は_増えた分の表だけを作り_モデルを学習し直す(place):
    store, done, *_ = place
    nights(store)
    left = study.jobs(study.recall(store, {}), cloud.load(store) | {"until": "20270328"}, DAYS, datetime(2027, 4, 1, 1, 30))
    assert left == ["features:2027H1", "base:2027Q2", "renew:2027Q2"]


def slowly(place, minutes):
    """1つの学習に minutes 分かかる時計。"""
    store, done, _, patch = place
    clock, train, night = [0.0], study.train, study.night
    patch.setattr(study.time, "time", lambda: clock[0])

    def slow(*a):
        clock[0] += minutes * 60
        train(*a)

    patch.setattr(study, "train", slow)
    return clock


def test_時間が来たら続きを次の回に回し_学習し直さない(place):
    store, done, *_ = place
    clock = slowly(place, 4)
    n, told = nights(store)
    learnt = [(d[2], d[3]) for d in done[18:]]
    assert n == 2 and told == [] and len(learnt) == len(set(learnt)) == 48, "1回に3個ずつ、16回で"
    have, used = blobs(store)
    assert study.recall(store, {})["half"] == {} and have <= used
    study.night(store, NIGHT)
    assert study.recall(store, {})["trash"] == [] and blobs(store)[0] == blobs(store)[1], "途中のモデルは残さない"


def test_部品を入れるのに時間がかかった回は_始めない(place):
    store, done, _, patch = place
    study.plan(store, cloud.load(store), DAYS, NIGHT)
    patch.setenv("KEIBA_BEGUN", str(time.time() - 12 * 60))
    assert study.night(store, NIGHT) == 0 and done == [] and study.recall(store, {})["todo"] and study.recall(store, {})["spent"]["2027-01"] >= 12


def test_失敗は一晩に1回だけで_7日に3回で休み_知らせ_日がたつかコードが変われば_やり直す(place):
    store, done, _, patch = place
    train, tried = study.train, []

    def broken(folder, quarter, part, minutes):
        if part == "mean_2":
            tried.append(1)
            raise RuntimeError
        train(folder, quarter, part, minutes)

    patch.setattr(study, "train", broken)
    n, told = nights(store)
    assert n == 3 and len(tried) == 3 and told == ["夜の学習が進まない"] and [d[3] for d in done[18:]] == ["tree_1", "tree_2", "mean_1"], "できた分は、学習し直さない"
    later = NIGHT + timedelta(days=8)
    assert nights(store, later, 1)[0] == 1 and len(tried) == 4, "日がたてば、また試す"
    patch.setattr(study, "tools", lambda: "new")
    patch.setattr(study, "train", train)
    assert nights(store, later + timedelta(days=1)) == (1, []) and cloud.load(store)["trained"] == ["2026Q4", "2027Q1"]


def test_点検に通らないモデルは使わず知らせる_改良案なら飛ばす(place):
    store, done, says, patch = place
    says["sound"] = "いまのモデルと予想が違いすぎる"
    assert nights(store) == (1, ["夜の学習が進まない"]) and cloud.load(store)["trained"] == ["2026Q4"]
    assert len(done) == 18 + 12, "同じ種から学習するので、やり直さない"
    store.put("manifest", json.dumps(cloud.load(store) | {"trained": ["2027Q1"]}).encode())
    assert nights(store) == (1, ["改良案の学習に失敗した"]) and not any(o.get("on") for o in study.recall(store, {})["roster"])


def test_改良案は_残りの学習が終わるまで混ぜず_できない案は待たない(place):
    store, done, _, patch = place
    clock, train = slowly(place, 4), study.train
    seen = []

    def watch(folder, quarter, part, minutes):
        seen.append([o.get("on", False) for o in study.recall(store, {})["roster"]])
        if json.loads((folder / "spec.json").read_text()).get("half_life"):
            raise RuntimeError
        train(folder, quarter, part, minutes)

    patch.setattr(study, "train", watch)
    nights(store)
    assert not any(map(any, seen)), "全部そろうまで、どれも使わない"
    assert {o["id"]: o.get("on", False) for o in study.recall(store, {})["roster"]} == {"r1": False, "r2": True, "r3": True}
    out = cloud.DATA_DIR.parent / "fresh"
    cloud.unpack(cloud.fetch(store, cloud.load(store)["groups"]["rivals"]), out)
    assert [o.get("on", False) for o in rivals.roster(out / "rivals")] == [False, True, True] and (out / "rivals" / "r2" / "2027Q1" / "nets.npz").exists()


def test_途中で切られても_同じ夜にくり返さない(place):
    store, done, _, patch = place

    def cut(*a):
        raise KeyboardInterrupt

    patch.setattr(study, "features", cut)
    for day in range(study.TRIES):
        now = NIGHT + timedelta(days=day)
        study.plan(store, cloud.load(store), DAYS, now)
        with pytest.raises(KeyboardInterrupt):
            study.night(store, now)
        assert study.night(store, now) == 0 and study.recall(store, {})["todo"] is False
    assert study.plan(store, cloud.load(store), DAYS, now) == ["夜の学習が進まない"]


def test_1か月の時間の上限を超えたら_翌月まで待つ(place):
    store, done, *_ = place
    study.plan(store, cloud.load(store), DAYS, NIGHT)
    study.keep(store, study.recall(store, {}) | {"spent": {"2027-01": study.LIMIT - 5}})
    assert study.night(store, NIGHT) == 0 and done == []
    study.plan(store, cloud.load(store), DAYS, datetime(2027, 1, 20, 8, 40))
    assert study.recall(store, {})["todo"] is False
    study.plan(store, cloud.load(store), DAYS[3:], datetime(2027, 1, 31, 17, 45))
    assert study.recall(store, {})["todo"] is True


def test_合図が届かないまま日がたったら_知らせる(place):
    store, *_ = place
    days = [study.plan(store, cloud.load(store), DAYS, datetime(2027, 1, d, 8, 40)) for d in (2, 5, 8, 22)]
    assert days == [[], [], ["夜の学習が進まない"], ["夜の学習が進まない"]]


def test_途中経過を読めなければ止まり_消さない(place):
    store, done, _, patch = place
    nights(store)
    before, get = dict(store.kept), store.get

    def flaky(key):
        if key == "study":
            raise subprocess.CalledProcessError(1, "wrangler")
        return get(key)

    patch.setattr(store, "get", flaky)
    for go in (lambda: study.plan(store, cloud.load(store), DAYS, NIGHT), lambda: study.night(store, NIGHT)):
        with pytest.raises(subprocess.CalledProcessError):
            go()
    assert store.kept == before


def test_特徴量の計算が変わったら_貯めた表を消して作り直す(place):
    store, done, _, patch = place
    nights(store)
    old, kill = [k for part in study.recall(store, {})["features"] for k in part["keys"]], store.delete
    patch.setattr(study, "code", lambda: "new")
    done.clear()
    study.plan(store, cloud.load(store), DAYS, NIGHT)

    def flaky(key):
        raise subprocess.CalledProcessError(1, "wrangler")

    patch.setattr(store, "delete", flaky)  # 消せない夜があっても、次の夜に消す
    study.night(store, NIGHT)
    assert done == HALVES
    patch.setattr(store, "delete", kill)
    study.night(store, NIGHT)
    have, used = blobs(store)
    assert have == used and study.recall(store, {})["trash"] == [] and set(old) <= used, "作り直した同じ中身は、消さない"


def test_貯めた表が壊れていたら_その分だけ作り直す(place):
    store, done, _, patch = place
    patch.setattr(study, "features", (lambda make: lambda *a: make(*a))(study.features))
    study.plan(store, cloud.load(store), DAYS, NIGHT)
    broke, train = [], study.train

    def harm(*a):
        if not broke:
            broke.append(study.recall(store, {})["features"][3]["keys"][0])
            store.kept[broke[0]] = b"x"
            raise RuntimeError
        train(*a)

    patch.setattr(study, "train", harm)
    nights(store)
    assert done.count("2019H2") == 2 and len([d for d in done if d in HALVES]) == 19 and "2027Q1" in cloud.load(store)["trained"]


def test_改良案の一式が壊れていても_もとの予想を学習し_改良案も学習し直す(place):
    store, done, *_ = place
    nights(store)
    manifest = cloud.load(store)
    manifest["groups"]["rivals"] = ["blob/bad/0"]
    store.kept |= {"blob/bad/0": b"x", "manifest": json.dumps(manifest | {"until": "20270328"}).encode()}
    assert nights(store, datetime(2027, 4, 2, 1, 0)) == (1, [])
    team = study.recall(store, {})["roster"]
    assert "2027Q2" in cloud.load(store)["trained"] and all(o["on"] and o["quarters"] == ["2027Q2"] for o in team)


def test_1つも学習できない回が続いたら_知らせる(place):
    store, done, _, patch = place
    nights_ = [NIGHT + timedelta(days=d) for d in range(8)]
    study.plan(store, cloud.load(store), DAYS, NIGHT - timedelta(hours=5))
    study.night(store, NIGHT)
    state = study.recall(store, {})
    state["roster"][0]["quarters"], state["moved"], state["todo"] = [], "20270102", True
    study.keep(store, state)
    patch.setattr(study, "model_of", lambda *a: None)
    told = []
    for now in nights_[1:]:
        study.night(store, now)
        told = study.plan(store, cloud.load(store), DAYS, now + timedelta(hours=7))
    assert told == ["夜の学習が進まない"]


def test_夜だけ_公開の続きがないときだけ動く():
    m = {"commit": "a", "waiting": False}
    assert study.due(m, NIGHT, "a") and study.due(m, NIGHT, "")
    assert not study.due(m, NIGHT, "b") and not study.due(m | {"waiting": True}, NIGHT, "a") and not study.due(m, datetime(2027, 1, 2, 8, 40), "a")


def test_時間が来たら_孫の処理も止める(tmp_path):
    mark = tmp_path / "alive"
    with pytest.raises(subprocess.TimeoutExpired):
        study.run(["bash", "-c", f"(sleep 1.5; touch {mark}) & wait"], .5 / 60)
    time.sleep(1.6)
    assert not mark.exists()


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
    bad = study.sound(folder, "2020Q3", SMALL | ({"share": 1} if harm == "設定が違う" else {}), frame, frame, made["base"])
    assert (bad is None) == (harm == "なし"), bad


def test_昔の表は_後のレースを渡さずに作っても同じ値になる(world):  # noqa: F811
    days = sorted(world[0]["date"].unique())
    end = days[len(days) // 2]
    moved = world[0].assign(date=world[0]["date"].where(world[0]["date"] <= end, world[0]["date"].str.replace("2020", "2021")))
    whole = table.build(moved, *world[1:])
    want = sorted(set(whole.loc[whole["date"] <= end, "quarter"]))
    part = study.upto((moved, *world[1:]), want)
    pd.testing.assert_frame_equal(part, whole[whole["quarter"].isin(want)].reset_index(drop=True), rtol=1e-3, atol=1e-3)


def test_点検では_採点しないと決めた期間の当たり外れを見ない(tmp_path, monkeypatch):
    days = ["20251228", "20260105", "20261220", "20261226"]
    frame = pd.DataFrame([{"race_id": f"{d}06{n:02}", "horse_no": h, "finish_pos": h, "quarter": f"{d[:4]}Q{(int(d[4:6]) + 2) // 3}"} for d in days for n in range(1, 13) for h in (1, 2)])
    monkeypatch.setattr(study.fit, "load", lambda folder: frame)
    near, known = study.recent("2027Q1")
    assert set(near["race_id"].str[:8]) == set(days) and set(known["race_id"].str[:8]) == {"20251228", "20261226"}
