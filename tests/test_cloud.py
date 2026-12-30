"""Cloudflareでの更新が、途中で止まっても前の状態を壊さず、余計な公開もしないことを確かめる。"""

import json
import os
import shutil
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from keiba import cloud, light
from keiba.jraen import FetchBlocked


class Memory:
    def __init__(self):
        self.kept = {}

    def get(self, key):
        if key not in self.kept:
            raise subprocess.CalledProcessError(1, "wrangler")  # 本物も、ないキーではこの形で失敗する
        return self.kept[key]

    def put(self, key, value):
        assert len(value) <= 25 * 1024 * 1024
        self.kept[key] = value

    def delete(self, key):
        del self.kept[key]


@pytest.fixture
def world(tmp_path, monkeypatch):
    """12/20までの結果を持つ保存場所と、通信も計算もしない部品。done に、行ったことが順に残る。"""
    base, data = tmp_path / "base", tmp_path / "data"
    base.mkdir(), data.mkdir()
    for names in cloud.GROUPS.values():
        for name in names:
            (base / name).write_text("前") if "." in name else (base / name).mkdir(parents=True)
    store, done = Memory(), []
    cloud.save(store, {"groups": {}, "until": "20261220", "commit": "a"}, list(cloud.GROUPS), base)
    monkeypatch.setattr(cloud, "DATA_DIR", data)
    monkeypatch.setattr(cloud, "RAW_DIR", data / "jraen")
    monkeypatch.setenv("WORKERS_CI_COMMIT_SHA", "a")
    monkeypatch.setattr(cloud.update, "connect", lambda years: (None, ["20261220", "20261226", "20261227"]))
    monkeypatch.setattr(cloud, "take_results", lambda c, days, now: done.append(("結果", days)) if days else None)
    monkeypatch.setattr(cloud, "take_cards", lambda c, day: done.append(("出馬表", day)) or True)
    monkeypatch.setattr(cloud, "predict", lambda day, results: (data / "races.parquet").write_text("後") if results else None)
    monkeypatch.setattr(cloud, "publish", lambda changed: done.append(("書き出し", changed)) or True)
    monkeypatch.setattr(cloud, "shell", lambda *a: done.append("公開"))
    monkeypatch.setattr(cloud.export, "FILMS", data / "films.json")
    monkeypatch.setattr(cloud.export, "CALENDAR", data / "calendar.json")
    monkeypatch.setattr(cloud.study, "plan", lambda *a: [])  # 夜の学習は test_study.py で確かめる
    monkeypatch.delenv("YOUTUBE_API_KEY", raising=False)

    def at(*when):
        monkeypatch.setattr(cloud, "datetime", type("Clock", (datetime,), {"now": classmethod(lambda cls, tz=None: datetime(*when))}))
        done.clear()
        return cloud.run(store, False)

    return store, done, at, monkeypatch


def test_変わったことがなければ_公開しない(world):
    store, done, at, _ = world
    before = dict(store.kept)
    assert at(2026, 12, 22, 20, 15) == 0 and done == [] and store.kept == before


def test_夕方は結果_夜は翌日の予想を載せ_同じことを繰り返さない(world):
    store, done, at, _ = world
    at(2026, 12, 26, 17, 45)
    assert done == [("結果", ["20261226"]), ("書き出し", None), "公開"] or done == [("結果", ["20261226"]), ("書き出し", {"2026-12-26"}), "公開"]
    at(2026, 12, 26, 18, 0)
    assert done == []
    at(2026, 12, 26, 20, 15)
    assert done == [("出馬表", "20261227"), ("書き出し", {"2026-12-27"}), "公開"]
    at(2026, 12, 27, 8, 40)
    assert ("出馬表", "20261227") in done and done[-1] == "公開"


def test_直前オッズの記録があれば取り込み_なければそのまま進む(world):
    store, done, at, _ = world
    at(2026, 12, 26, 17, 45)
    assert "live" not in cloud.load(store)["groups"] or not (cloud.DATA_DIR / "live" / "2026-12-26.json").exists()
    kept = json.dumps({"day": "2026-12-27", "posts": {}, "log": {"202612270601": [{"slot": "t05", "asOf": "9:45", "odds": {"1": 2.0}}]}}).encode()
    store.put("odds/2026-12-27", kept)
    at(2026, 12, 27, 17, 45)
    assert (cloud.DATA_DIR / "live" / "2026-12-27.json").read_bytes() == kept
    assert cloud.load(store)["groups"]["live"] and done[-1] == "公開"
    assert store.kept["odds/2026-12-27"] == kept, "元の記録は消さない"


def test_映像が付いたら_その日だけを書き直す_G1なら名レースの一覧も作り直す(world):
    store, done, at, patch = world
    kept = cloud.load(store)
    store.put("manifest", json.dumps(kept | {"films": {}}).encode())
    found = {"202612200609": {"id": "v", "name": "てすと杯", "grade": "G3"}}
    patch.setattr(cloud.videos, "update", lambda old, since: found)
    at(2026, 12, 22, 12, 0)
    assert done == [("書き出し", {"2026-12-20"}), "公開"] and json.loads((cloud.export.FILMS).read_text()) == found
    at(2026, 12, 22, 12, 30)
    assert done == [], "同じ映像では公開し直さない"
    patch.setattr(cloud.videos, "update", lambda old, since: found | {"202612200611": {"id": "w", "name": "てすと記念", "grade": "G1"}})
    at(2026, 12, 22, 13, 0)
    assert done == [("書き出し", None), "公開"]


def test_夜の学習の予定を立てられなくても_毎日の更新は終わる(world):
    store, done, at, patch = world

    def broken(*a):
        raise RuntimeError("読めない")

    patch.setattr(cloud.study, "plan", broken)
    assert at(2026, 12, 26, 17, 45) == 0
    assert done[-1] == "公開" and cloud.load(store)["until"] == "20261226"


def test_夜の回は学習だけを進め_コードが変わっていれば公開を先にする(world):
    store, done, at, patch = world
    at(2026, 12, 27, 1, 30)
    done.clear()
    patch.setattr(cloud.study, "night", lambda store, now: done.append("学習") or 0)
    assert cloud.watched(store) == 0 and done == ["学習"] and "health" not in store.kept
    patch.setenv("WORKERS_CI_COMMIT_SHA", "b")
    done.clear()
    cloud.watched(store)
    assert "学習" not in done and done[-1] == "公開"


def test_夜に公開できない版は_一晩に1回しか試さない(world):
    store, done, at, patch = world
    patch.setenv("WORKERS_CI_COMMIT_SHA", "b")

    def reject(changed):
        done.append("書き出し")
        raise SystemExit("点検で止まった")

    patch.setattr(cloud, "publish", reject)
    with pytest.raises(SystemExit):
        at(2026, 12, 27, 1, 0)
    store.kept.pop("study", None)
    done.clear()
    with pytest.raises(SystemExit):
        cloud.watched(store)
    assert cloud.watched(store) == 0 and done.count("書き出し") == 1


def test_改良案の一式が壊れていても_毎日の更新は終わる(world):
    store, done, at, patch = world
    manifest = cloud.load(store)
    manifest["groups"]["rivals"] = ["blob/bad/0"]
    store.kept |= {"blob/bad/0": b"x", "manifest": json.dumps(manifest).encode()}
    at(2026, 12, 26, 17, 45)
    assert done[-1] == "公開"


def test_地方の更新が失敗しても_中央は続き_その日は取り直さない(world):
    store, done, at, patch = world
    store.put("manifest", json.dumps(cloud.load(store) | {"nar": {}}).encode())

    def broken(*a):
        raise ValueError("形が変わった")

    patch.setattr(cloud.daily, "update", broken)
    assert at(2026, 12, 27, 8, 40) == 0
    assert ("出馬表", "20261227") in done and done[-1] == "公開" and cloud.load(store)["nar"]["day"] == "2026-12-27"


def test_中央の開催がない朝も_地方の分だけを公開する(world):
    store, done, at, patch = world
    store.put("manifest", json.dumps(cloud.load(store) | {"nar": {}}).encode())
    patch.setattr(cloud.daily, "update", lambda store, manifest, now: manifest["nar"].update(day=f"{now:%Y-%m-%d}") or True)
    assert at(2026, 12, 23, 8, 40) == 0 and done == [("書き出し", set()), "公開"]
    assert at(2026, 12, 23, 9, 0) == 0 and done == [], "同じ日にもう一度は取らない"


def test_公開で失敗したら_次の回に_全部を書き出し直して公開する(world):
    store, done, at, patch = world

    def broken(*a):
        raise RuntimeError("公開できない")

    patch.setattr(cloud, "shell", broken)
    with pytest.raises(RuntimeError):
        at(2026, 12, 26, 17, 45)
    assert cloud.load(store)["until"] == "20261226", "取り込んだ結果は残す"
    patch.setattr(cloud, "shell", lambda *a: done.append("公開"))
    at(2026, 12, 26, 18, 0)
    assert done == [("書き出し", None), "公開"]
    assert not cloud.load(store)["waiting"]


def test_コードが変わったときは_結果がなくても公開する(world):
    _, done, at, patch = world
    patch.setenv("WORKERS_CI_COMMIT_SHA", "b")
    at(2026, 12, 22, 12, 0)
    assert done == [("書き出し", None), "公開"]
    at(2026, 12, 22, 12, 30)
    assert done == []


def test_コードが変わった回に_予想へ理由を足して残す_失敗しても公開する(world):
    _, done, at, patch = world
    kept, save = [], cloud.save
    patch.setattr(cloud, "save", lambda store, manifest, groups, *a: kept.extend(groups) or save(store, manifest, groups, *a))
    patch.setattr(cloud.upcoming, "explain_last", lambda: True)
    patch.setenv("WORKERS_CI_COMMIT_SHA", "b")
    assert at(2026, 12, 22, 12, 0) == 0 and "公開" in done and "forecasts" in kept

    def broken():
        raise MemoryError("x")

    kept.clear()
    patch.setattr(cloud.upcoming, "explain_last", broken)
    patch.setenv("WORKERS_CI_COMMIT_SHA", "c")
    assert at(2026, 12, 22, 13, 0) == 0 and "公開" in done and "forecasts" not in kept


def test_時刻の合図でも_版の番号はGitから渡す(tmp_path):
    root = Path(cloud.__file__).resolve().parents[1]
    tools, bare = tmp_path / "bin", tmp_path / "bare"
    tools.mkdir(), (bare / "scripts").mkdir(parents=True)
    for name, body in {"uv": 'echo "$WORKERS_CI_COMMIT_SHA"', "npm": "true"}.items():
        (tools / name).write_text(f"#!/bin/bash\n{body}\n")
        (tools / name).chmod(0o755)
    (bare / "scripts/cloud.sh").write_text((root / "scripts/cloud.sh").read_text())
    env = {**os.environ, "PATH": f"{tools}:{os.environ['PATH']}", "KEIBA_DATA_DIR": str(tmp_path / "data"), "WORKERS_CI_COMMIT_SHA": "main", "KEIBA_GATE": "off"}  # 合図の回にCloudflareが渡す値
    env.pop("WORKERS_CI_BRANCH", None)
    sent = lambda where: subprocess.run(["bash", str(where / "scripts/cloud.sh")], env=env, capture_output=True, text=True, check=True).stdout.strip()
    head = subprocess.run(["git", "-C", str(root), "rev-parse", "HEAD"], capture_output=True, text=True, check=True).stdout.strip()
    assert sent(root) == head
    assert sent(bare) == "main", "Gitから読めないときは、渡された値のまま動く"


@pytest.fixture
def repo(tmp_path):
    """版 a と b がある、作りものの置き場所と、その写し。b が main の最新。印は mark で付ける。"""
    root, origin, clone, tools = Path(cloud.__file__).resolve().parents[1], tmp_path / "origin", tmp_path / "clone", tmp_path / "bin"
    git = lambda *a, at=origin: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", "-C", str(at), *a], capture_output=True, text=True, check=True).stdout.strip()
    (origin / "scripts").mkdir(parents=True), tools.mkdir()
    subprocess.run(["git", "init", "-q", "-b", "main", str(origin)], check=True)
    (origin / "scripts/cloud.sh").write_text((root / "scripts/cloud.sh").read_text())
    ids = {}
    for name in "ab":
        (origin / "version").write_text(name)
        if name == "b":  # 新しい版では、動いている最中のファイル自身も変わる
            with (origin / "scripts/cloud.sh").open("a") as f:
                f.write("echo 'ここは動かない'\n" * 50)
        git("add", "-A"), git("commit", "-qm", name)
        ids[name] = git("rev-parse", "HEAD")
    for name, body in {"uv": 'echo "動いた版 $(cat version) $WORKERS_CI_COMMIT_SHA"; exit ${UV_STATUS:-0}', "npm": "true"}.items():
        (tools / name).write_text(f"#!/bin/bash\n{body}\n")
        (tools / name).chmod(0o755)
    subprocess.run(["git", "clone", "-q", "--depth", "1", f"file://{origin}", str(clone)], check=True)
    env = {k: v for k, v in os.environ.items() if not k.startswith(("WORKERS_", "KEIBA_"))} | {"PATH": f"{tools}:{os.environ['PATH']}", "KEIBA_DATA_DIR": str(tmp_path / "data"), "KEIBA_ORIGIN": f"file://{origin}", "KEIBA_WAIT": "1", "KEIBA_PAUSE": "0.2", "KEIBA_FIRST": ids["a"]}
    go = lambda **more: subprocess.run(["bash", str(clone / "scripts/cloud.sh")], env=env | more, capture_output=True, text=True)
    return ids, (lambda kind, name: git("update-ref", f"refs/{kind}/main", ids[name])), go


def test_品質チェックに通った版は_そのまま公開する(repo):
    ids, mark, go = repo
    mark("checked", "b")
    out = go()
    assert out.returncode == 0 and f"動いた版 b {ids['b']}" in out.stdout
    assert go(UV_STATUS="2").returncode == 2, "更新の失敗は、失敗として伝える"


@pytest.mark.parametrize("failed", [True, False], ids=["通らなかった", "結果が届かない"])
def test_品質チェックに通っていない版は公開せず_最後に通った版で更新を続ける(repo, failed):
    ids, mark, go = repo
    mark("checked", "a")
    if failed:
        mark("failed", "b")
    out = go()
    assert out.returncode == 1 and f"動いた版 a {ids['a']}" in out.stdout and "動いた版 b" not in out.stdout and "ここは動かない" not in out.stdout


def test_通った版が1つもなければ_この仕組みを入れる前の版で更新を続ける(repo):
    ids, _, go = repo
    out = go()
    assert out.returncode == 1 and f"動いた版 a {ids['a']}" in out.stdout


def test_待つ間にもっと新しい版が入ったら_すぐに待つのをやめ_失敗にはしない(repo, tmp_path):
    ids, mark, go = repo
    mark("checked", "a")
    subprocess.run(["git", "-C", str(tmp_path / "origin"), "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "c"], check=True)
    began = time.monotonic()
    out = go(KEIBA_WAIT="60")
    assert out.returncode == 0 and f"動いた版 a {ids['a']}" in out.stdout and time.monotonic() - began < 20
    assert go(KEIBA_WAIT="60", UV_STATUS="2").returncode == 2


@pytest.mark.parametrize("code, good", [(0, True), (3, False), (1, None), (127, None)])
def test_点検は_中央の問題なら止め_地方だけの問題なら知らせて続ける(monkeypatch, code, good):
    monkeypatch.setattr(cloud.subprocess, "run", lambda *a, **k: subprocess.CompletedProcess(a, code))
    if good is None:
        with pytest.raises(SystemExit):
            cloud.sound()
    else:
        assert cloud.sound() is good


def test_通信の失敗では_この仕組みを入れる前の版に戻さない(repo, tmp_path):
    ids, mark, go = repo
    mark("checked", "a")
    real = shutil.which("git")
    (tmp_path / "bin/git").write_text(f'#!/bin/bash\n[ "$1" = fetch ] && [ "${{@: -1}}" = refs/checked/main ] && exit 128\nexec {real} "$@"\n')
    (tmp_path / "bin/git").chmod(0o755)
    out = go(KEIBA_FIRST=ids["b"])
    assert out.returncode != 0 and "動いた版" not in out.stdout


def test_地方のデータの問題は_次に公開して直るまで知らせ続ける(world):
    store, _, at, patch = world
    seen = lambda: json.loads(store.kept["health"])["trouble"]
    patch.setattr(cloud, "publish", lambda changed: False)
    at(2026, 12, 26, 17, 45)
    assert json.loads(store.get("manifest"))["odd"]
    cloud.watched(store)
    assert seen() == [cloud.ODD], "公開するものがない回でも消さない"
    patch.setattr(cloud, "publish", lambda changed: True)
    patch.setenv("WORKERS_CI_COMMIT_SHA", "b")
    cloud.watched(store)
    assert seen() == []


def test_急ぐときは_品質チェックを待たずに公開できる(repo):
    ids, _, go = repo
    assert f"動いた版 b {ids['b']}" in go(KEIBA_GATE="off").stdout


def test_終わり方を残し_見張りが読めるようにする(world):
    store, _, at, patch = world
    seen = lambda: json.loads(store.kept["health"])
    at(2026, 12, 26, 17, 45)
    assert cloud.watched(store) == 0 and seen() == {"at": "2026-12-26T17:45:00+09:00", "ok": True, "trouble": []}
    patch.setattr(cloud, "take_cards", lambda c, day: False)
    at(2026, 12, 26, 20, 15)
    assert cloud.watched(store) == 0 and not seen()["ok"] and len(seen()["trouble"]) == 1, "出馬表が取れなかった夜"

    def broken(*a):
        raise RuntimeError("公開できない")

    patch.setattr(cloud, "run", broken)
    with pytest.raises(RuntimeError):
        cloud.watched(store)
    assert not seen()["ok"] and "公開できない" not in store.kept["health"].decode(), "誰でも読めるので、細かい理由は出さない"


def test_取得を拒否されたら_保存した結果を進めず_失敗として終わる(world):
    store, done, at, patch = world

    def refuse(*a):
        raise FetchBlocked("403")

    patch.setattr(cloud, "take_results", refuse)
    assert at(2026, 12, 26, 17, 45) == 2
    assert done == [] and cloud.load(store)["until"] == "20261220"


def test_保存は_大きな中身を分けて置き_使わなくなった分だけ消す(tmp_path, monkeypatch):
    monkeypatch.setattr(cloud, "PART", 1000)
    monkeypatch.setattr(cloud, "GROUPS", {"tables": ["a.bin"], "still": ["b.bin"]})
    (tmp_path / "a.bin").write_bytes(np.random.default_rng(1).bytes(5000))
    (tmp_path / "b.bin").write_bytes(b"b")
    store = Memory()
    first = json.loads(json.dumps(cloud.save(store, {"groups": {}}, ["tables", "still"], tmp_path)))
    assert len(first["groups"]["tables"]) >= 5
    (tmp_path / "a.bin").write_bytes(np.random.default_rng(2).bytes(500))
    second = cloud.save(store, cloud.load(store), ["tables"], tmp_path)
    assert set(store.kept) == {"manifest", *second["groups"]["tables"], *first["groups"]["still"]}
    out = tmp_path / "out"
    out.mkdir()
    cloud.unpack(cloud.fetch(store, second["groups"]["tables"]), out)
    assert (out / "a.bin").read_bytes() == (tmp_path / "a.bin").read_bytes()


@pytest.mark.parametrize("when, day", [((2026, 12, 26, 20, 15), "20261227"), ((2026, 12, 27, 8, 40), "20261227"), ((2026, 12, 27, 12, 0), None), ((2026, 12, 31, 20, 15), "20270101")])
def test_予想を出す日(when, day):
    assert cloud.target(datetime(*when)) == day


TORCH = """
import sys, numpy as np, torch
from pathlib import Path
from keiba import light, net
at = Path(sys.argv[1]); g = np.load(at / "in.npz"); mean, std, flags = net.scaler(g["X"])
np.savez(at / "scale.npz", mean=mean, std=std, flags=flags); torch.manual_seed(5)
nets = {f"{k}_1": net.NETS[k](g["X"].shape[1] + int(flags.sum())) for k in net.NETS}
for one in nets.values():
    for p in one.parameters():
        torch.nn.init.normal_(p, std=.3)  # 最後の層は0で始まるので、乱数を入れて違いが出るようにする
torch.save({k: v.state_dict() for k, v in nets.items()}, at / "nets.pt"); light.convert(at)
np.save(at / "torch.npy", net.predict(at, {"kinds": list(net.NETS), "seeds": [1]}, g["X"], g["offset"], g["ids"]))
"""


def test_numpyだけの計算が_torchと一致する(tmp_path):
    rng, n = np.random.default_rng(3), 40
    X = rng.normal(size=(n, 12)).astype(np.float32)
    X[rng.random(X.shape) < .1] = np.nan
    ids, offset = np.repeat(["a", "b", "c"], [18, 9, 13]), rng.normal(size=n)
    np.savez(tmp_path / "in.npz", X=X, offset=offset, ids=ids)
    subprocess.run([sys.executable, "-c", TORCH, tmp_path], check=True, cwd=cloud.ROOT)  # torch と LightGBM を同じ処理に入れると落ちる
    ours = light.predict(tmp_path, {"kinds": ["mean", "attention"], "seeds": [1]}, X, offset, ids)
    assert np.abs(np.stack(ours) - np.load(tmp_path / "torch.npy")).max() < 1e-5
    assert np.allclose(pd.Series(ours[0]).groupby(ids).sum(), 1)
