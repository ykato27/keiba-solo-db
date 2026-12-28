"""地方競馬の読み取りと採点が正しいことを、作りもののデータで確かめる。"""

import io
import zipfile
from datetime import datetime

import numpy as np
import pandas as pd
import pytest

from experiments import nar_dev as dev
from keiba.nar import fetch, parse


def test_通過順とタイムの読み取り():
    assert parse.corner("(1,9),12,(3,4),2-7") == {1: 1, 9: 1, 12: 3, 3: 4, 4: 4, 2: 6, 7: 7}
    assert parse.corner(None) == {} and parse.seconds("2043") == 124.3 and parse.seconds("595") == 59.5 and np.isnan(parse.seconds(""))


def test_組み合わせの番号は_順番の決まりがない券種だけ_小さい順にする():
    d = pd.DataFrame({"race_id": ["r"] * 5, "賭式": ["馬複", "馬単", "３連複", "３連単", "単勝"], "番号1": ["12", "12", "10", "10", "7"], "番号2": ["3", "3", "2", "2", None], "番号3": [None, None, "11", "11", None], "オッズ": ["1.5"] * 5})
    assert parse.odds_of(d)["code"].tolist() == [312, 1203, 21011, 100211, 7]


def test_終わった月は1回だけ_今月は1日1回だけ取る(tmp_path, monkeypatch):
    monkeypatch.setattr(fetch, "RAW", tmp_path)
    now = datetime.now()
    month = f"{now:%Y%m}"
    assert fetch.wanted("race", month, now)
    (tmp_path / f"{month}_race.zip").write_bytes(b"x")
    (tmp_path / "202001_race.zip").write_bytes(b"x")
    assert not fetch.wanted("race", month, now) and not fetch.wanted("race", "202001", now)
    assert fetch.months("202511", "202602") == ["202511", "202512", "202601", "202602"]


def test_断られたら止まり_ZIPでないものは保存しない(monkeypatch):
    class Reply:
        status_code, content = 403, b""

        def raise_for_status(self):
            pass

    monkeypatch.setattr(fetch.requests, "get", lambda *a, **k: Reply())
    with pytest.raises(fetch.Refused):
        fetch.get("race")
    Reply.status_code, Reply.content = 200, "<html>".encode()
    with pytest.raises(zipfile.BadZipFile):
        fetch.get("race")
    body = io.BytesIO()
    with zipfile.ZipFile(body, "w") as z:
        z.writestr("a.csv", "1")
    Reply.content = body.getvalue()
    assert fetch.get("race") == body.getvalue()


def world(n: int, wrong: float, seed: int = 1) -> list[dict]:
    """本当の勝ちやすさが分かっている作りもの。wrong は、オッズが本当の確率からずれている大きさ。能力モデルは本当の確率を知っている。"""
    rng, out = np.random.default_rng(seed), []
    for k in range(n):
        m = int(rng.integers(6, 10))
        p = dev.softmax(rng.normal(0, 1, m))
        q = dev.softmax(np.log(p) + rng.normal(0, wrong, m))
        t, s = dev.tensor(p, 1, 1), dev.tensor(q, 1, 1)
        top = np.unravel_index(rng.choice(m ** 3, p=t.ravel() / t.sum()), (m, m, m))
        i, j, l = (x.ravel() for x in np.indices((m, m, m)))
        full = (i != j) & (j != l) & (i != l)
        trif = np.stack([i, j, l], 1)[full]
        pairs = np.stack([x.ravel() for x in np.indices((m, m))], 1)
        ordered, low, first2 = pairs[pairs[:, 0] != pairs[:, 1]], pairs[pairs[:, 0] < pairs[:, 1]], s.sum(2)
        any3 = first2 + s.sum(1) + s.sum(0)
        trio = trif[(trif[:, 0] < trif[:, 1]) & (trif[:, 1] < trif[:, 2])]
        box = sum(np.transpose(s, x) for x in ((0, 1, 2), (0, 2, 1), (1, 0, 2), (1, 2, 0), (2, 0, 1), (2, 1, 0)))
        price = lambda chance, rate: rate / np.maximum(chance, 1e-9)  # noqa: E731
        out.append({"id": f"r{k:05d}", "date": f"2026-{3 + k * 4 // n:02d}-{1 + k % 28:02d}", "month": f"2026-{3 + k * 4 // n:02d}", "no": np.arange(1, m + 1), "odds": .8 / q, "ability": p, "top": [int(x) for x in top],
                    "pool": {"exacta": (ordered, price(first2[ordered[:, 0], ordered[:, 1]], .75)), "trifecta": (trif, price(s[trif[:, 0], trif[:, 1], trif[:, 2]], .725)), "quinella": (low, price((first2 + first2.T)[low[:, 0], low[:, 1]], .75)),
                             "wide": (low, price((any3 + any3.T)[low[:, 0], low[:, 1]], .75)), "trio": (trio, price(box[trio[:, 0], trio[:, 1], trio[:, 2]], .725))}})
    return sorted(out, key=lambda r: (r["date"], r["id"]))


def test_オッズが正しい世界では_上積みは出ず_ほとんど買わない():
    races = world(600, 0)
    a, bets = dev.run(races, "2026-04-01", "2026-12-31", "ability", dev.KINDS)
    b, _ = dev.run(races, "2026-04-01", "2026-12-31", "market", [])
    assert abs((a["ll"] - b["ll"]).mean()) < .02
    share = {k: len(v) / len(a) for k, v in bets.items()}
    assert max(share.values()) < .3, share


def test_オッズがずれた世界では_正しい確率を見つけて_利益が出る():
    races = world(600, .6)
    a, bets = dev.run(races, "2026-04-01", "2026-12-31", "ability", ["win", "quinella", "wide"])
    b, _ = dev.run(races, "2026-04-01", "2026-12-31", "market", [])
    assert (a["ll"] - b["ll"]).mean() > .05
    for k, v in bets.items():
        assert len(v) > 200 and v["back"].mean() > 1.1, (k, len(v), v["back"].mean())


def test_2回目の決まりでも_オッズが正しければほとんど買わず_ずれていれば利益が出る():
    fair, kinds = world(600, 0), ["win", "quinella", "exacta", "trio"]
    a, bets = dev.run(fair, "2026-04-01", "2026-12-31", "pools", kinds, second=True)
    share = {k: len(v) / len(a) for k, v in bets.items()}
    assert max(share.values()) < .3, share
    _, bets = dev.run(world(600, .6), "2026-04-01", "2026-12-31", "ability", kinds, second=True)
    for k, v in bets.items():
        assert v["odds"].max() <= 50 and len(v) > 200 and v["back"].mean() > 1.1, (k, len(v), v["back"].mean())


def test_先の月の結果は_前の月の採点に影響しない():
    races = world(300, .4)
    first, _ = dev.run(races, "2026-04-01", "2026-04-30", "ability", [])
    for r in races:
        if r["month"] > "2026-04":
            r["top"] = r["top"][::-1]
    again, _ = dev.run(races, "2026-04-01", "2026-04-30", "ability", [])
    assert np.allclose(first["ll"], again["ll"])
