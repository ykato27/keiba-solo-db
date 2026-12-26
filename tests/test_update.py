"""更新の順番を間違えて、欠けた結果や、最後の確認用に残した期間を使ってしまわないことを確かめる。"""

import json
from datetime import datetime, timedelta

import pandas as pd
import pytest

from keiba import download, export, snapshot, upcoming, update
from keiba.jraen import JraenClient


def test_当日の結果は_払戻が出そろうまで取らない():
    days = ["20261226", "20261227"]
    assert update.finished(days, datetime(2026, 12, 26, 15, 0)) == []
    assert update.finished(days, datetime(2026, 12, 26, 18, 0)) == ["20261226"]


def test_一部しか取れていない日は_取り直しの対象になる(tmp_path, monkeypatch):
    monkeypatch.setattr(update, "RAW_DIR", tmp_path)
    day = tmp_path / "20261226"
    day.mkdir()
    assert update.incomplete("20261226")
    (day / "index.json").write_text(json.dumps([1, 2]))
    (day / "0601.html.gz").touch()
    assert update.incomplete("20261226")
    (day / "0602.html.gz").touch()
    assert not update.incomplete("20261226")


def test_最後の確認用に残した期間の予想は_画面に載せない(tmp_path, monkeypatch):
    """2026-01-01〜12-20の予想と結果が並ぶと、1回だけの確認が済んだのと同じになる。"""
    monkeypatch.setattr(export, "DATA_DIR", tmp_path)
    monkeypatch.setattr(export, "PRED", tmp_path / "pred.parquet")
    races = pd.DataFrame({"race_id": ["202512280601"], "date": ["2025-12-28"], "jump": [False]})
    runners = pd.DataFrame({"race_id": ["202512280601"], "horse_no": [1], "finish_pos": [1.0], "odds": [2.0], "time_s": [70.0]})
    races.to_parquet(tmp_path / "races.parquet")
    runners.to_parquet(tmp_path / "runners.parquet")
    pd.DataFrame({"race_id": ["202512280601"], "bet": ["win"], "combo": ["1"], "payout": [200]}).to_parquet(tmp_path / "payouts.parquet")
    pd.DataFrame({"race_id": ["202512280601"], "horse_no": [1], "p_market": [.5], "more": [.5]}).to_parquet(tmp_path / "pred.parquet")
    card = lambda day: tuple(pd.DataFrame({"race_id": [f"{day.replace('-', '')}0601"], "horse_no": [1], **extra}) for extra in ({"date": [day]}, {"odds": [2.0]}, {"edge": [0.1]}))  # noqa: E731
    monkeypatch.setattr(export, "forecasts", lambda: card("2026-12-20"))
    with pytest.raises(SystemExit, match="最後の確認"):
        export.load()
    monkeypatch.setattr(export, "forecasts", lambda: card("2026-12-27"))
    ahead = export.load()[3]
    assert ahead.index.tolist() == ["202612270601"]


def test_予想は_前夜と朝の記録が終わったあとに出す():
    """記録の途中で予想すると、後半のレースが抜けるか、古いオッズのまま残る。"""
    ymd = "20261227"
    slots = snapshot.slots(ymd, None)
    eve, morning = update.times(ymd)
    longest = timedelta(seconds=36 * 5)  # 3場36レースを1件ずつ
    assert eve >= slots["eve"][0] + longest and morning >= slots["morning"][0] + longest
    assert morning + timedelta(minutes=10) < datetime(2026, 12, 27, 9, 40), "第1レースに間に合わない"


def test_年明けでも_前の年の最後の開催日の結果を取る(monkeypatch, tmp_path):
    """取りこぼすと、結果のない開催日が残っているとして、1月の予想がずっと出なくなる。"""
    calendar = {2026: ["20261226", "20261227"], 2027: []}
    monkeypatch.setattr(update, "RAW_DIR", tmp_path)
    monkeypatch.setattr(update, "JraenClient", lambda **k: type("C", (), {"session": type("S", (), {"headers": {}})(), "fetch_meeting_dates": lambda self, y: calendar[y]})())
    monkeypatch.setattr(update.download, "retry", lambda f, *a: f(*a))
    got = []
    monkeypatch.setattr(update.download, "fetch_day", lambda c, d: got.append(d) or (24, 0))
    monkeypatch.setattr(update.parse, "build", lambda: None)
    now = datetime(2027, 1, 4, 19, 0)
    update.results(*update.connect(update.years(now)), now)
    assert got == ["20261226", "20261227"]


def test_明日が開催日でなくても_今日の結果は取る(monkeypatch):
    done = []
    monkeypatch.setattr(update, "connect", lambda y: (None, []))
    monkeypatch.setattr(update, "results", lambda *a: done.append(1))
    update.auto(False)
    assert done == [1]


@pytest.mark.parametrize("page, cancelled", [
    ("2/9 KYOTO <a>1R</a> MDN D1200* <a>11R</a> OPN (G3) T1800* *cancelled/postponed race(s)", True),
    ("2/9 KYOTO <a>1R</a> MDN D1200* <a>11R</a> OPN (G3) T1800 *cancelled/postponed race(s)", False),
    ("", False),
])
def test_全レースが中止の日だけ_失敗と数えずに次から飛ばす(tmp_path, monkeypatch, page, cancelled):
    """2026-02-09は全レースが延期。失敗と数えると、毎晩の更新がこの日で止まり、予想も画面の公開も行われない。

    一覧を読めなかっただけの日まで中止とみなすと、結果が欠けたまま気付けない。
    """
    for module in (download, upcoming, update):
        monkeypatch.setattr(module, "RAW_DIR", tmp_path)
    monkeypatch.setattr(upcoming, "ODDS_DIR", tmp_path / "odds")
    client = JraenClient(min_interval=0, lock=tmp_path / "lock")
    monkeypatch.setattr(client, "_request", lambda *a, **k: page)
    assert download.fetch_day(client, "20260209") == (0, 0 if cancelled else 1)
    assert update.incomplete("20260209") is not cancelled
    assert upcoming.missing_days("2026-02-08", "2026-02-10") == []


def test_発走したあとに出した予想は_画面に載せない(tmp_path, monkeypatch):
    """画面には「予想は発走前に出したもの」と書いている。昼に予想し直したとき、終わったレースの予想まで入れ替わると、うそになる。"""
    monkeypatch.setattr(export, "FORECASTS", tmp_path)
    (tmp_path / "20261227").mkdir()
    for stamp, edge in (("202612262015", 0.1), ("202612271000", 0.2)):
        ids = ["morning", "main"] if edge == 0.1 else ["morning", "main", "late"]
        races = [{"race_id": i, "date": "2026-12-27", "post_time": {"morning": "9:50", "main": "15:40", "late": "09:55"}[i]} for i in ids]
        (tmp_path / "20261227" / f"{stamp}.json").write_text(json.dumps({"races": races, "runners": [{"race_id": i, "odds": edge} for i in ids]}))
        pd.DataFrame({"race_id": ids, "horse_no": 1, "edge": edge}).to_parquet(tmp_path / "20261227" / f"{stamp}.parquet")
    races, runners, pred = export.forecasts()
    assert sorted(races["race_id"]) == ["main", "morning"], "発走前の予想がないレースは載せない"
    assert pred.set_index("race_id")["edge"].to_dict() == {"main": 0.2, "morning": 0.1}
    assert runners.set_index("race_id")["odds"].to_dict() == {"main": 0.2, "morning": 0.1}, "予想と違う時点のオッズを並べない"
