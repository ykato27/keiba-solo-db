"""改良案を混ぜた予想が、もとの予想の記録を壊さず、失敗しても予想を止めないことを確かめる。"""

import json
import shutil
import subprocess

import numpy as np
import pytest

from keiba import export, fit, forecast, rivals, upcoming, why
from keiba.paths import ROOT
from tests.test_table import world  # noqa: F401
from tests.test_why import made  # noqa: F401


@pytest.fixture
def home(made, tmp_path, monkeypatch):  # noqa: F811
    """改良案を1つ持つ保存場所。もとのモデルの木を、別の割合で合わせたもの。"""
    folder, *_ = made
    at = tmp_path / "rivals" / "r1" / "2020Q1"
    shutil.copytree(folder, at)
    meta = json.loads((at / "meta.json").read_text())
    (at / "meta.json").write_text(json.dumps(meta | {"spec": meta["spec"] | {"share": .9}}))
    (tmp_path / "rivals" / "roster.json").write_text(json.dumps([{"id": "r1", "change": {}, "on": True}]))
    monkeypatch.setattr(rivals, "HOME", tmp_path / "rivals")
    monkeypatch.setattr(rivals, "DATA_DIR", tmp_path)
    return tmp_path


def show(tmp_path, weights):
    (tmp_path / "pages").mkdir(exist_ok=True)
    (tmp_path / "pages" / "forward.json").write_text(json.dumps({"mix": {"weights": weights, "races": 400}}))


def test_もとの予想を残したまま_割合どおりに混ぜ_理由の合計も合う(made, home):  # noqa: F811
    folder, now, *_ = made
    show(home, {"base": .25, "r1": .75})
    plain, out = forecast.predict(now, folder), upcoming.told(now, now["date"].iloc[0], folder)
    for c in plain:
        np.testing.assert_array_equal(plain[c], out[c])
    other = forecast.predict(now, home / "rivals" / "r1" / "2020Q1")["p"]
    assert np.abs(other - plain["p"]).max() > 1e-4
    np.testing.assert_allclose(np.exp(out["mix"]) * out["p_market"], .25 * plain["p"] + .75 * other, atol=1e-12)
    np.testing.assert_allclose(out["e_base"], plain["edge"], atol=1e-12)
    np.testing.assert_allclose(out[why.COLUMNS].sum(axis=1), out["mix"], atol=1e-6)
    told = export.versions(out)
    assert set(told[0]) == {"base", "r1"} and told[0]["base"] == round(plain["edge"].iloc[0], 4)


def test_記録がまだなければ_もとの予想を多めに混ぜる(made, home):  # noqa: F811
    folder, now, *_ = made
    assert [(n, round(w, 6)) for n, _, w in rivals.parts(now["date"].iloc[0], now, folder)] == [("base", .9), ("r1", .1)]


@pytest.mark.parametrize("harm", ["モデルがない", "壊れている"])
def test_改良案が使えなくても_もとの予想を出す(made, home, harm):  # noqa: F811
    folder, now, *_ = made
    if harm == "モデルがない":
        shutil.rmtree(home / "rivals")
    else:
        (home / "rivals" / "r1" / "2020Q1" / "nets.npz").write_bytes(b"x")
    out = upcoming.told(now, now["date"].iloc[0], folder)
    assert "mix" not in out and why.COLUMNS[0] in out and export.versions(out) == [None] * len(out)


def test_割合の決め方は_毎日の採点と同じ():
    cases = [({}, ["base", "r1", "r2", "r3"]), ({"base": .5, "r1": .3, "r2": .2}, ["base", "r1", "r4"]), ({"base": .4, "r1": .6}, ["base"])]
    script = f"import {{ seats }} from './scripts/blend.mjs'; console.log(JSON.stringify({json.dumps(cases)}.map(([w, n]) => seats(w, n))))"
    got = json.loads(subprocess.run(["node", "--input-type=module", "-e", script], cwd=ROOT, check=True, capture_output=True, text=True).stdout)
    for (kept, names), theirs in zip(cases, got):
        assert rivals.seats(kept, names) == pytest.approx(theirs)


def test_決まりにある設定は_どれも学習の設定に当てはまる():
    base, rng = fit.base(), np.random.default_rng(1)
    assert rivals.spec({}) == base
    for one in rivals.roster():
        assert rivals.spec(one["change"]) != base
    for key, values in rivals.RULES["knobs"].items():
        assert rivals.standard(key) in values, key
        assert rivals.spec({key: values[int(rng.integers(len(values)))]})
    assert set(rivals.RULES["knobs"]["drop"]) - {None} <= set(why.GROUPS)


OLD = [{"id": "r1", "change": {"half_life": 3}}, {"id": "r2", "change": {"share": .7}}, {"id": "r3", "change": {"share": .3}}]


def each(**logs):
    return {k: {"races": 400, "log": v} for k, v in logs.items()}


SHARE = {"base": .2, "r1": .7, "r2": .06, "r3": .04}


def test_当たっていない案だけを_いちばん当たっている案を変えたものと入れ替える():
    new = rivals.renew(OLD, SHARE, each(r1=3, r2=-.1, r3=-2), "2027Q2")
    assert [o["id"] for o in new] == ["r1", "r2", "r2027Q2"] and new[-1]["from"] == "r1"
    assert new[-1]["change"] not in [o["change"] for o in OLD] and rivals.renew(OLD, SHARE, each(r1=3, r2=-.1, r3=-2), "2027Q2") == new
    assert rivals.renew(OLD, SHARE, each(r1=3, r2=1) | {"r3": {"races": 299, "log": -9}}, "2027Q2") == OLD, "その案のレースが少ない"
    assert rivals.renew(OLD, SHARE, each(r1=3, r2=.1, r3=.1), "2027Q2") == OLD, "割合が小さくても、もとの予想より当たっていればやめない"
    assert rivals.renew(OLD, {}, {}, "2027Q1") == OLD
    assert [o["id"] for o in rivals.renew(OLD, SHARE, each(r1=3, r3=-2), "2027Q2", [], {"r2"})] == ["r1", "r3", "r2027Q2"], "点検に通らない案を、先にやめる"


def test_入れ替えを何年くり返しても_やめた案は出ず_2か所ずつ変わる():
    now, gone = OLD, []
    for year in range(2027, 2037):
        for q in range(1, 5):
            ids = [o["id"] for o in now]
            new = rivals.renew(now, {"base": .5, ids[0]: .3, ids[1]: .15, ids[2]: .05}, each(**dict(zip(ids, (-1, -2, -3)))), f"{year}Q{q}", gone)
            assert len(new) == 3 and new[-1]["id"] == f"r{year}Q{q}" and all(o["change"] for o in new)
            assert sum(new[-1]["change"].get(k, rivals.standard(k)) != rivals.standard(k) for k in rivals.RULES["knobs"]) == 2, "いちばん大きい割合は、もとの予想"
            gone.append(now[2]["change"])
            assert new[-1]["change"] not in gone + [o["change"] for o in now]
            now = new


def test_1つの案が壊れていても_ほかの案は使い_壊れた案の割合は取っておく(made, home):  # noqa: F811
    folder, now, *_ = made
    for name in ("r2", "r3"):
        shutil.copytree(home / "rivals" / "r1", home / "rivals" / name)
    (home / "rivals" / "roster.json").write_text(json.dumps([{"id": n, "change": {}, "on": n != "r3"} for n in ("r1", "r2", "r3")]))
    (home / "rivals" / "r1" / "2020Q1" / "nets.npz").write_bytes(b"x")
    show(home, {"base": .2, "r1": .6, "r2": .2})
    rivals.TROUBLE.clear()
    assert [(n, round(w, 6)) for n, _, w in rivals.parts(now["date"].iloc[0], now, folder)] == [("base", .5), ("r2", .5)] and rivals.TROUBLE == ["r1"], "r3 は、まだ使い始めていない"
    meta = home / "rivals" / "r2" / "2020Q1" / "meta.json"
    meta.write_text(json.dumps((m := json.loads(meta.read_text())) | {"columns": [*m["columns"], "new"]}))
    assert [n for n, *_ in rivals.parts(now["date"].iloc[0], now, folder)] == ["base"]
