"""発走前のページから作る予想が、欠けた情報や古い情報を黙って使わないことを確かめる。"""

import gzip

import pandas as pd
import pytest

from keiba import jraen, upcoming
from tests.test_snapshot import page

PAST = pd.DataFrame({"date": ["2026-12-20", "2026-12-26", "2026-12-26"], "course": ["中山", "中山", "阪神"], "surface": ["turf"] * 3, "going": ["Soft", "Yielding", "Good"]})


def race(**k):
    return {"date": "2026-12-27", "course": "中山", "surface": "turf", **k}


def test_馬場は同じ競馬場の直近から借り_なければ良とする():
    assert upcoming.borrow_going(PAST, race()) == ("Yielding", "2026-12-26")
    assert upcoming.borrow_going(PAST, race(surface="dirt")) == ("Standard", None)
    assert upcoming.borrow_going(PAST, race(date="2026-12-24")) == ("Firm", None), "4日前の馬場は借りない"


def test_結果の抜けた開催日を見つける(tmp_path, monkeypatch):
    monkeypatch.setattr(upcoming, "RAW_DIR", tmp_path / "a")
    monkeypatch.setattr(upcoming, "ODDS_DIR", tmp_path / "b")
    for d in ("a/20261220", "a/20261227", "b/20261226"):
        (tmp_path / d).mkdir(parents=True)
    assert upcoming.missing_days("2026-12-20", "2026-12-27") == ["2026-12-26"]
    assert upcoming.missing_days("2026-12-26", "2026-12-27") == []


def save(folder, slot, stamp, **k):
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"0601_{slot}_{stamp}.html.gz").write_bytes(gzip.compress(page(**k).encode()))


def test_最後に保存したオッズを使い_時刻を区切ればそれ以前だけを使う(tmp_path, monkeypatch):
    monkeypatch.setattr(upcoming, "ODDS_DIR", tmp_path)
    save(tmp_path / "20261226", "eve", "20261225204600", odds=(2.5, 8.0))
    save(tmp_path / "20261226", "t30", "20261226093000", odds=(3.5, 4.0))
    save(tmp_path / "20261226", "morning", "20261226084500", odds=(3.0, 6.0))  # 名前の順では最後になる
    odds = lambda **k: [r["odds"] for r in upcoming.latest_cards("20261226", **k)[0]["runners"]]  # noqa: E731
    assert odds() == [3.5, 4.0] and odds(until="0900") == [3.0, 6.0]
    assert upcoming.latest_cards("20261226")[0]["race"]["as_of_day"] == "2026-12-26"


def test_オッズの付いていない馬を除いて_市場の評価を割り直す(tmp_path, monkeypatch):
    monkeypatch.setattr(upcoming, "ODDS_DIR", tmp_path)
    save(tmp_path / "20261227", "eve", "20261226204600", odds=(2.0, 4.0, "--"))
    races, runners = upcoming.entries(upcoming.latest_cards("20261227"), PAST)
    assert runners["horse_no"].tolist() == [1, 2] and runners["market_p"].sum() == pytest.approx(1)
    assert races["going"].tolist() == ["Yielding"] and runners["owner"].tolist() == ["Owner"] * 2


def test_別々に動く処理でも_間隔を空けて1件ずつ取る(tmp_path, monkeypatch):
    clock, slept = [1000.0], []
    monkeypatch.setattr(jraen.time, "time", lambda: clock[0])
    monkeypatch.setattr(jraen.time, "sleep", lambda s: (slept.append(s), clock.__setitem__(0, clock[0] + s)))
    lock = tmp_path / "fetch.lock"
    with jraen.turn(3.0, lock):
        clock[0] += 1
    clock[0] += 1
    with jraen.turn(3.0, lock):  # 別の処理から呼んだのと同じ
        pass
    assert slept == [0.0, 2.0]
