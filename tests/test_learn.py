"""Kaggleでの学習が、頼む時期を間違えず、点検に通らないモデルを受け取らず、失敗しても更新を止めないことを確かめる。"""

import json
import shutil
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from keiba import forecast, learn

DAYS = ["20270327", "20270328", "20270403", "20270404"]


@pytest.fixture(autouse=True)
def keys(monkeypatch):
    monkeypatch.setenv("KAGGLE_USERNAME", "someone")
    monkeypatch.setenv("KAGGLE_API_TOKEN", "secret-token")


def ask(until="20270328", now=datetime(2027, 4, 1, 8, 40), **more):
    return learn.lesson({"until": until, "trained": ["2027Q1"], **more}, now, DAYS)


def test_前の四半期の結果がそろってから_1回だけ頼む(monkeypatch):
    assert ask() == "start"
    assert ask(until="20270327") is None, "最後の開催日の結果がまだない"
    assert ask(now=datetime(2027, 3, 31, 20, 15)) is None, "四半期が変わる前"
    assert ask(trained=["2027Q1", "2027Q2"]) is None
    assert ask(learning={"quarter": "2027Q2", "running": True, "tries": 1}) == "check"
    assert ask(learning={"quarter": "2027Q2", "running": False, "tries": 1}) == "start"
    assert ask(learning={"quarter": "2027Q2", "running": False, "tries": learn.TRIES}) is None
    monkeypatch.delenv("KAGGLE_API_TOKEN")
    assert ask() is None, "鍵がなければ何もしない"


def test_非公開で送り_鍵は送らない(tmp_path, monkeypatch):
    monkeypatch.setattr(learn, "DATA_DIR", tmp_path)
    for n in learn.TABLES:
        (tmp_path / n).write_bytes(b"x")
    sent, seen = [], {}

    def call(*args):
        sent.append(args)
        if "-p" in args:
            folder = Path(args[args.index("-p") + 1])
            seen.update({p.name: p.read_text(errors="ignore") for p in folder.iterdir()})
        return "ready"

    manifest = {"until": "20270328", "trained": []}
    learn.start(manifest, datetime(2027, 4, 1, 8, 40), call, lambda s: None)
    run = json.loads(seen["kernel-metadata.json"])
    assert run["is_private"] is True and run["enable_gpu"] is True and not any("--public" in a or "-u" in a for a in sent)
    assert "secret-token" not in "".join(seen.values()) and 'QUARTER, UNTIL = "2027Q2", "20270328"' in seen["main.py"]
    assert set(json.loads(seen["code.json"])) >= {"keiba/table.py", "keiba/model.yaml", "colab/train.py", "colab/gpu.py"}
    assert manifest["learning"]["running"] and manifest["learning"]["tries"] == 1
    compile(seen["main.py"], "main.py", "exec")


def test_途中で止まったら_次の回に頼み直せる(monkeypatch):
    def broken(*a):
        raise RuntimeError("x")

    monkeypatch.setattr(learn, "TABLES", [])
    manifest = {"until": "20270328", "trained": []}
    with pytest.raises(RuntimeError):
        learn.start(manifest, datetime(2027, 4, 1, 8, 40), broken, lambda s: None)
    assert ask(learning=manifest["learning"]) == "start"


@pytest.fixture
def models(tmp_path, monkeypatch):
    """前のモデルと、Kaggleが返す新しいモデル。予想の計算は、フォルダごとに決めた値を返す部品に差し替える。"""
    old, new = tmp_path / "models" / "2027Q1", tmp_path / "out" / "models" / "2027Q2"
    for folder, quarter, last in ((old, "2027Q1", "202612270912"), (new, "2027Q2", "202703280912")):
        folder.mkdir(parents=True)
        for n in learn.MADE:
            (folder / n).write_text("x")
        (folder / "meta.json").write_text(json.dumps({"quarter": quarter, "last_race": last, "columns": ["a"], "spec": {"k": 1}}))
    monkeypatch.setattr(forecast, "MODELS", tmp_path / "models")
    n, rng = 400, np.random.default_rng(1)
    frame = pd.DataFrame({"race_id": np.repeat([f"2027032809{i:02d}" for i in range(1, 13)] + [f"20270327{i:04d}" for i in range(28)], 10)})
    frame["finish_pos"] = np.tile(np.arange(1, 11), 40)
    edge = {"2027Q1": rng.normal(0, .2, n), "2027Q2": None}
    edge["2027Q2"] = edge["2027Q1"] + rng.normal(0, .05, n)
    monkeypatch.setattr(forecast, "predict", lambda f, folder: pd.DataFrame({"p": .1 * np.exp(edge[folder.name]), "edge": edge[folder.name]}))
    state = {"until": "20270328", "trained": ["2027Q1"], "learning": {"quarter": "2027Q2", "running": True, "tries": 1, "since": "2027-04-01T08:40"}}

    def call(*args):
        if args[1] == "status":
            return 'someone/kaidoki-learn has status "KernelWorkerStatus.COMPLETE"'
        shutil.copytree(tmp_path / "out", args[args.index("-p") + 1], dirs_exist_ok=True)
        return ""

    return tmp_path, frame, edge, state, call, new


def test_点検に通ったモデルだけを受け取る(models):
    base, frame, _, state, call, _ = models
    assert learn.check(state, datetime(2027, 4, 1, 17, 45), lambda before: frame, call) == "2027Q2"
    assert (base / "models" / "2027Q2" / "meta.json").exists() and state["trained"] == ["2027Q1", "2027Q2"] and not state["learning"]["running"]


@pytest.mark.parametrize("harm", ["違う期間", "列が違う", "ファイル不足", "予想が別物", "数字でない"])
def test_おかしいモデルは受け取らない(models, harm):
    base, frame, edge, state, call, new = models
    meta = json.loads((new / "meta.json").read_text())
    if harm == "違う期間":
        (new / "meta.json").write_text(json.dumps(meta | {"last_race": "202704030101"}))
    if harm == "列が違う":
        (new / "meta.json").write_text(json.dumps(meta | {"columns": ["b"]}))
    if harm == "ファイル不足":
        (new / "nets.npz").unlink()
    if harm == "予想が別物":
        edge["2027Q2"] = np.random.default_rng(5).normal(0, .2, 400)
    if harm == "数字でない":
        edge["2027Q2"] = np.full(400, np.nan)
    assert learn.check(state, datetime(2027, 4, 1, 17, 45), lambda before: frame, call) is None
    assert not (base / "models" / "2027Q2").exists() and state["trained"] == ["2027Q1"] and not state["learning"]["running"]


def test_長く終わらないときは_あきらめて頼み直せるようにする(models):
    _, frame, _, state, _, _ = models
    running = lambda *a: 'has status "KernelWorkerStatus.RUNNING"'  # noqa: E731
    assert learn.check(state, datetime(2027, 4, 1, 17, 45), None, running) is None and state["learning"]["running"]
    assert learn.check(state, datetime(2027, 4, 2, 8, 40), None, running) is None and not state["learning"]["running"]
