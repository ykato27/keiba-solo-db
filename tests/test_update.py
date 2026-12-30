"""更新の順番を間違えて、欠けた結果や、最後の確認用に残した期間を使ってしまわないことを確かめる。"""

import json
from datetime import datetime

import pandas as pd
import pytest

from keiba import download, export, forecast, upcoming, update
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


def test_2026年の予想は画面に載せても_成績の集計に混ぜない(tmp_path, monkeypatch):
    """2026-01-01〜12-20は、最後の確認に1回だけ使うために残してある。集計に入ると、確認の前に答えを見たことになる。"""
    monkeypatch.setattr(export, "DATA_DIR", tmp_path)
    for name in ("PRED", "PAST", "WEB_DATA"):
        monkeypatch.setattr(export, name, tmp_path / {"PRED": "pred.parquet", "PAST": "past.parquet", "WEB_DATA": "web"}[name])
    monkeypatch.setattr(export, "KEY", tmp_path / "key")
    monkeypatch.setattr(export, "LOOKS", tmp_path / "none")
    monkeypatch.setattr(export, "FORECASTS", tmp_path / "forecasts")
    monkeypatch.setattr(export, "ROOT", tmp_path)
    (tmp_path / "keiba").mkdir()
    (tmp_path / "keiba" / "classics.json").write_text("{}")
    ids, dates = ["202512280601", "202606070501"], ["2025-12-28", "2026-06-07"]
    pd.DataFrame({"race_id": ids, "date": dates, "jump": False, "title": ["RITTO STAKES(L)", "THE YASUDA KINEN (G1)"], "course": "東京", "race_no": 1, "post_time": "15:40", "distance": 1600, "surface": "turf", "going": "Firm"}).to_parquet(tmp_path / "races.parquet")
    pd.DataFrame({"race_id": ids, "horse_id": ["a", "b"], "horse_no": 1, "frame_no": 1, "horse_name": "X", "sex": "C", "age": 4, "carried": 58.0, "jockey": "J", "trainer": "T", "owner": "O", "sire": "S", "dam": "D", "damsire": "E", "popularity": 1, "corner3": 1.0, "corner4": 1.0, "finish_pos": 1.0, "odds": 2.0, "time_s": 95.0}).to_parquet(tmp_path / "runners.parquet")
    ran = pd.read_parquet(tmp_path / "runners.parquet")
    gone = ran.iloc[1:].assign(horse_id="c", horse_no=2, finish_pos=None, odds=None, time_s=None)  # 取消。オッズが付かない
    stopped = ran.iloc[1:].assign(horse_id="d", horse_no=3, finish_pos=None, time_s=None)  # 途中でやめた馬
    pd.concat([ran, gone, stopped]).to_parquet(tmp_path / "runners.parquet")
    pd.DataFrame({"race_id": ids, "bet": "win", "combo": "1", "payout": 200}).to_parquet(tmp_path / "payouts.parquet")
    pd.DataFrame({"race_id": ids[:1], "horse_no": [1], "p_market": [.5], "more": [.5]}).to_parquet(tmp_path / "pred.parquet")
    pd.DataFrame({"race_id": ids[1:], "horse_no": [1], "p_market": [.5], "edge": [.1], "model": ["2026Q2"]}).to_parquet(tmp_path / "past.parquet")
    export.main()
    assert [d["date"] for d in json.loads((tmp_path / "web" / "index.json").read_text())["days"]] == ["2026-06-07", "2025-12-28"]
    shown = json.loads((tmp_path / "web" / "day-2026-06-07.json").read_text())[0]
    assert shown["horses"][0]["edge"] == .1 and shown["cloth"] == "G1" and "early" not in shown and "song" not in shown
    assert shown["out"] == [2] and "out" not in json.loads((tmp_path / "web" / "day-2025-12-28.json").read_text())[0], "返還になるのは取消の馬だけで、途中でやめた馬は外れ"
    assert json.loads((tmp_path / "web" / "day-2025-12-28.json").read_text())[0]["song"] == "栗東ステークス"
    assert [r["d"] for r in json.loads((tmp_path / "record_input.json").read_text())] == ["2025-12-28"]


def test_年末でも_次の開催日が分かる():
    """取得元の日程には、年内は翌年の分が載らない。補わないと、最後の開催日のあと、画面に次の開催日が出なくなる。"""
    this = ["2026-12-26", "2026-12-27"]
    assert export.coming(this, "2026-12-26") == ["2026-12-27", "2027-01-04"]
    assert export.coming(this, "2026-12-27") == ["2027-01-04"]
    assert export.coming([*this, "2027-01-05", "2027-01-09"], "2026-12-27") == ["2027-01-05", "2027-01-09"], "翌年の日程が載ったら、そちらに従う"
    assert export.coming([*this, "2027-01-04", "2027-01-05"], "2027-01-04") == ["2027-01-05"]


def test_四半期のモデルがなければ_それより前のいちばん新しいモデルを使う(tmp_path, monkeypatch):
    monkeypatch.setattr(forecast, "MODELS", tmp_path)
    for q, last in (("2026Q3", "202606280612"), ("2026Q4", "202609270612")):
        (tmp_path / q).mkdir()
        (tmp_path / q / "meta.json").write_text(json.dumps({"last_race": last}))
    assert forecast.folder_for("2027-01-05", "202701050601").name == "2026Q4"
    assert forecast.folder_for("2026-08-01", "202608010401").name == "2026Q3", "あとの四半期のモデルは使わない"
    with pytest.raises(SystemExit):
        forecast.folder_for("2026-05-01", "202605010501")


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


def test_改良案の予想があれば_画面はそれを使い_もとの予想も残す(tmp_path, monkeypatch):
    """rivals.py が混ぜた予想を足していれば、画面に出る数字は混ぜたもの。比べられるように、もとの予想も vs に残す。"""
    monkeypatch.setattr(export, "DATA_DIR", tmp_path)
    for name in ("PRED", "PAST", "WEB_DATA"):
        monkeypatch.setattr(export, name, tmp_path / {"PRED": "pred.parquet", "PAST": "past.parquet", "WEB_DATA": "web"}[name])
    monkeypatch.setattr(export, "KEY", tmp_path / "key")
    monkeypatch.setattr(export, "LOOKS", tmp_path / "none")
    monkeypatch.setattr(export, "FORECASTS", tmp_path / "forecasts")
    monkeypatch.setattr(export, "ROOT", tmp_path)
    (tmp_path / "keiba").mkdir()
    (tmp_path / "keiba" / "classics.json").write_text("{}")
    rid = "202701040601"
    old = "202512280601"  # 集計に使う期間の、関係ないレース。使わないと、集計の点検が動かない
    pd.DataFrame({"race_id": [old], "date": ["2025-12-28"], "jump": [False], "title": [""], "course": ["中山"], "race_no": [6], "post_time": ["15:40"], "distance": [1600], "surface": ["turf"], "going": ["Firm"]}).to_parquet(tmp_path / "races.parquet")
    pd.DataFrame({"race_id": [old], "horse_id": ["a"], "horse_no": [1], "frame_no": [1], "horse_name": ["X"], "sex": ["C"], "age": [4], "carried": [58.0], "jockey": ["J"], "trainer": ["T"], "owner": ["O"], "sire": ["S"], "dam": ["D"], "damsire": ["E"], "popularity": [1], "corner3": [1.0], "corner4": [1.0], "finish_pos": [1.0], "odds": [2.0], "time_s": [95.0]}).to_parquet(tmp_path / "runners.parquet")
    pd.DataFrame({"race_id": [old], "bet": ["win"], "combo": ["1"], "payout": [200]}).to_parquet(tmp_path / "payouts.parquet")
    pd.DataFrame({"race_id": [old], "horse_no": [1], "p_market": [.5], "more": [.5]}).to_parquet(tmp_path / "pred.parquet")
    pd.DataFrame({"race_id": pd.Series([], dtype=str), "horse_no": pd.Series([], dtype=int), "p_market": pd.Series([], dtype=float), "edge": pd.Series([], dtype=float), "model": pd.Series([], dtype=str)}).to_parquet(tmp_path / "past.parquet")
    folder = tmp_path / "forecasts" / "2026Q4"
    folder.mkdir(parents=True)
    pred = pd.DataFrame({"race_id": [rid, rid], "horse_no": [1, 2], "odds": [2.0, 4.0], "p_market": [.7, .3], "edge": [.1, -.1], "mix": [.3, -.15], "e_base": [.1, -.1], "e_r1": [.5, -.2]})
    pred.to_parquet(folder / "202701031200.parquet", index=False)
    (folder / "202701031200.json").write_text(json.dumps({"races": [{"race_id": rid, "date": "2027-01-04", "post_time": "15:40"}], "runners": [{"race_id": rid, "horse_no": 1}, {"race_id": rid, "horse_no": 2}]}))
    races, runners, payouts, ahead, horses = export.load()
    row = horses.set_index("horse_no").loc[1]
    assert row["edge"] == .3 and row["vs"] == {"base": .1, "r1": .5}
