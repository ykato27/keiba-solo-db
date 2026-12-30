"""地方競馬の朝の更新が、取得の決まりを守り、結果を発走前に混ぜず、失敗しても中央の更新を止めないことを確かめる。"""

import json
import subprocess
from datetime import datetime

import numpy as np
import pandas as pd
import pytest

from keiba.nar import daily, fetch, parse

NOW = datetime(2027, 1, 5, 8, 40)


def table(day: str, no: int, done: bool, name="ウマ"):
    rid = f"{day.replace('-', '')}44{no:02d}"
    race = {"race_id": rid, "date": day, "course": "大井", "race_no": no, "title": "てすと", "distance": 1200, "surface": "dirt", "going": "Good" if done else None, "weather": None, "post_time": "14:20", "condition": "", "purse": 1e6, "jump": False, "last3f": np.nan, "first3f": np.nan, "corners": ""}
    horses = [{"race_id": rid, "frame_no": k, "horse_no": k, "horse_id": f"{name}{k}_2022", "horse_name": f"{name}{k}", "sex": "C", "age": 5, "coat": "", "carried": 56.0, "light": False, "sire": "a", "dam": "b", "damsire": "c", "jockey": "騎手", "jockey_home": "大井",
               "trainer": "調教", "trainer_home": "大井", "owner": "o", "breeder": "p", "weight": np.nan, "weight_diff": np.nan, "record": "", "finish_pos": k if done else np.nan, "time_s": 70.0 + k if done else np.nan, "last3f": np.nan, "popularity": k if done else np.nan,
               "scratched": k == 7, "corner1": pd.NA, "corner2": pd.NA, "corner3": 1.0 if done else pd.NA, "corner4": 1.0 if done else pd.NA} for k in range(1, 8)]
    pay = [{"race_id": rid, "bet": "win", "combo": "1", "payout": 240}] if done else []
    return pd.DataFrame([race]), pd.DataFrame(horses), pd.DataFrame(pay, columns=["race_id", "bet", "combo", "payout"])


def join(*parts):
    return tuple(pd.concat([p[i] for p in parts if len(p[i])] or [parts[0][i]], ignore_index=True) for i in range(3))


class Box:
    def __init__(self, **kept):
        self.kept = kept

    def get(self, key):
        if key not in self.kept:
            raise subprocess.CalledProcessError(1, "wrangler")
        return self.kept[key]


@pytest.fixture(autouse=True)
def place(tmp_path, monkeypatch):
    for name in ("TABLES", "LIVE", "WEB"):
        monkeypatch.setattr(daily, name, tmp_path / name)
    return tmp_path


def test_朝に1日1回だけ取り_2日続けて断られたら止まる():
    assert daily.due({"nar": {}}, NOW) and not daily.due({}, NOW)
    assert not daily.due({"nar": {"day": "2027-01-05"}}, NOW) and not daily.due({"nar": {}}, NOW.replace(hour=17))
    assert daily.months(NOW) == ["202701"] and daily.months(datetime(2027, 2, 1, 8, 40)) == ["202701", "202702"]

    def refuse(month):
        raise fetch.Refused("403")

    manifest = {"nar": {}}
    assert daily.update(Box(), manifest, NOW, refuse) is False and daily.due(manifest, datetime(2027, 1, 6, 8, 40))
    daily.update(Box(), manifest, datetime(2027, 1, 6, 8, 40), refuse)
    assert not daily.due(manifest, datetime(2027, 1, 7, 8, 40))


def test_出馬表と近走を書き_直前オッズの記録があれば前の日に付ける(place):
    shots = [{"slot": "t05", "at": int(datetime(2027, 1, 4, 14, 15).timestamp() * 1000), "win": {"1": 2.4}, "share": {"exacta": {"1": -1}}, "pool": {"exacta": {"1-2": 5}}}]
    box = Box(**{"nar-odds/2027-01-04": json.dumps({"day": "2027-01-04", "posts": {}, "log": {"202701044401": shots}}).encode()})
    months = join(table("2027-01-04", 1, True), table("2027-01-05", 1, False))
    manifest = {"nar": {"refused": 1}}
    assert daily.update(box, manifest, NOW, lambda m: months)
    assert manifest["nar"] == {"day": "2027-01-05", "refused": 0}
    today, before = (json.loads((daily.WEB / f"nar-{d}.json").read_text())[0] for d in ("2027-01-05", "2027-01-04"))
    assert len(today["horses"]) == 6 and "finish" not in today["horses"][0] and today["pay"] == {} and "last" not in today
    assert before["out"] == [7], "取消の馬は、買った分を返還にするために番号を残す"
    assert before["horses"][0]["finish"] == 1 and before["pay"] == {"win": {"1": 240}} and before["last"]["asOf"] == "14:15"
    runs = json.loads((daily.WEB / "nar-horses-2027-01-05.json").read_text())["202701054401/1"]["runs"]
    assert [r[0] for r in runs] == ["2027-01-04"] and json.loads((daily.WEB / "nar-horses-2027-01-04.json").read_text())["202701044401/1"]["runs"] == []
    assert json.loads((daily.WEB / "nar-index.json").read_text())["days"] == [{"date": "2027-01-05", "ahead": True}, {"date": "2027-01-04"}]
    assert "pool" not in (daily.LIVE / "2027-01-04.json").read_text()


def test_その月の分は置き換え_古い分は捨てる():
    daily.merge(table("2027-01-04", 1, False), "202701", "20260101")
    daily.merge(table("2025-01-04", 1, True), "202501", "20240101")
    daily.merge(table("2027-01-04", 1, True), "202701", "20260101")
    kept = pd.read_parquet(daily.TABLES / "runners.parquet")
    assert set(kept["race_id"]) == {"202701044401"} and kept["finish_pos"].notna().sum() == 7


def test_公式CSVの形から読める():
    head = "競馬場,競走年月日,レース番号,発走時刻,レース名,芝ダート区分,距離,馬場,天候,条件,1着賞金(円),上がり3F,ハロンタイム1,ハロンタイム2,ハロンタイム3," + ",".join(f"コーナー通過順{i}" for i in range(1, 9))
    d = pd.DataFrame([dict(zip(head.split(","), ["大井", "20270105", "9", "940", "てすと", "ダート", "1200", None, None, "", "1000000", None, None, None, None, *[None] * 8]))]).assign(race_id="202701054409")
    r = parse.races_of(d).iloc[0]
    assert r["post_time"] == "09:40" and r["date"] == "2027-01-05" and r["going"] is None or pd.isna(r["going"])
