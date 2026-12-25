"""発走前オッズの記録の試験。「買う時点で見えた値」だけが、正しい名前で残ることを確かめる。"""

from datetime import datetime, timedelta

import pytest

from keiba import snapshot
from keiba.jraen import FetchBlocked, FetchError

ROW = ("<tr><td>1</td><td>{no}</td><td><a horseno='20241{no:05d}' bamei='Horse {no}(JPN)'>Horse {no}(JPN)</a></td><td>C2</td><td>56.0</td>"
       "<td>Sire<br>Dam</td><td>Dam Sire<br>Dam Dam</td><td>Jockey A<br>Trainer B</td><td>Owner<br>Breeder</td><td>{no}</td><td>{odds}</td></tr>")


def page(post="10:00", shown="09:30", odds=(2.5, 8.0), extra=""):
    rows = "".join(ROW.format(no=i, odds=o) for i, o in enumerate(odds, 1))
    return (f"<html><body>NAKAYAMA 1R December 26, 2026, 2000m, Turf, Post time {post} Value of race: 10,000,000 Yen "
            f"As of {shown}<table>{rows}</table>{extra}</body></html>")


class Clock:
    def __init__(self, start):
        self.t = start

    def now(self):
        return self.t

    def sleep(self, s):
        self.t += timedelta(seconds=s)


class Client:
    def __init__(self, clock, posts, fail=()):
        self.clock, self.posts, self.fail, self.calls = clock, posts, set(fail), []

    def fetch_meeting_dates(self, year):
        return ["20261226"]

    def fetch_race_refs(self, ymd):
        return [{"race_ymd": ymd, "jo_cd": "06", "kai": "05", "hi": "07", "race_no": n} for n in self.posts]

    def fetch_race_result_html(self, ref):
        self.clock.sleep(4)
        self.calls.append((ref["race_no"], self.clock.t))
        if len(self.calls) in self.fail:
            raise FetchError("一時的な失敗")
        return page(self.posts[ref["race_no"]], f"{self.clock.t:%H:%M}")


def record(tmp_path, start, posts, fail=()):
    clock = Clock(start)
    client = Client(clock, posts, fail)
    rec = snapshot.Recorder(client, tmp_path, clock.now, clock.sleep)
    rec.run_day("20261226")
    return rec, sorted(p.name for p in (tmp_path / "20261226").iterdir())


def test_前夜_朝_30分前_5分前を_発走より前に残す(tmp_path):
    rec, names = record(tmp_path, datetime(2026, 12, 25, 21, 0), {1: "10:00", 2: "10:25"})
    assert {n[:4] + n.split("_")[1] for n in names} == {f"060{r}{s}" for r in (1, 2) for s in ("eve", "morning", "t30", "t05")}
    five = datetime.strptime(next(n for n in names if n.startswith("0601_t05")).split("_")[2][:14], "%Y%m%d%H%M%S")
    assert datetime(2026, 12, 26, 9, 55) <= five < datetime(2026, 12, 26, 9, 58)
    assert rec.missed == 0


def test_発走時刻が変わったら_新しい時刻の5分前に取る(tmp_path):
    clock = Clock(datetime(2026, 12, 25, 21, 0))
    client = Client(clock, {1: "10:00"})
    original = client.fetch_race_result_html

    def delayed(ref):
        if clock.t > datetime(2026, 12, 26, 9, 0):
            client.posts = {1: "10:20"}
        return original(ref)

    client.fetch_race_result_html = delayed
    snapshot.Recorder(client, tmp_path, clock.now, clock.sleep).run_day("20261226")
    last = max(t for _, t in client.calls)
    assert datetime(2026, 12, 26, 10, 15) <= last < datetime(2026, 12, 26, 10, 18)


def test_時刻を過ぎた分を_5分前として保存しない(tmp_path):
    rec, names = record(tmp_path, datetime(2026, 12, 26, 9, 59), {1: "10:00", 2: "12:00"})
    assert not any(n.startswith("0601_t") for n in names)
    assert rec.missed >= 2
    assert any(n.startswith("0602_t05") for n in names)


def test_一時的な失敗は取り直す(tmp_path):
    _, names = record(tmp_path, datetime(2026, 12, 25, 21, 0), {1: "10:00"}, fail={1})
    assert any("_eve_" in n for n in names)


def test_拒否されたら_続けずに止まる(tmp_path):
    clock = Clock(datetime(2026, 12, 25, 21, 0))
    client = Client(clock, {1: "10:00", 2: "10:25"})

    def blocked(ref):
        client.calls.append(ref)
        raise FetchBlocked("HTTP 403")

    client.fetch_race_result_html = blocked
    with pytest.raises(FetchBlocked):
        snapshot.Recorder(client, tmp_path, clock.now, clock.sleep).run_day("20261226")
    assert len(client.calls) == 1


def test_結果が出た後のページは_発走前の記録にしない():
    card = snapshot.parse_card(page(), "20261226", "06", 1)
    assert [r["odds"] for r in card["runners"]] == [2.5, 8.0]
    assert card["runners"][0]["jockey"] == "Jockey A" and card["runners"][0]["damsire"] == "Dam Sire"
    with pytest.raises(ValueError):
        snapshot.parse_card(page(extra="PAY-OFF"), "20261226", "06", 1)
