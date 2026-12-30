import numpy as np
import pandas as pd
import pytest

from keiba import export, stats


def tables(days, starters=8):
    """1日2レース（芝1600mの1勝クラスと、同じ条件の別のレース）。馬は毎回同じで、1番の馬がいつも勝つ。"""
    races, runners = [], []
    for d in days:
        for no in (1, 2):
            rid = f"{d.replace('-', '')}06{no:02d}"
            races.append({"race_id": rid, "date": d, "course": "中山", "race_no": no, "title": "", "distance": 1600, "surface": "turf", "going": "Firm", "condition": "MIX, Special Weight, 3-Year-Olds & Up, Allowance", "purse": 15_620_000, "jump": False, "first3f": 35.0, "last3f": 35.0, "post_time": "10:00"})
            for i in range(1, starters + 1):
                runners.append({"race_id": rid, "date": d, "horse_no": i, "frame_no": i, "horse_id": f"{no}{i}", "horse_name": f"H{no}{i}", "finish_pos": i, "popularity": i, "odds": 2.0 * i, "time_s": 95 + .2 * i, "corner1": np.nan, "corner2": np.nan, "corner3": float(starters + 1 - i), "corner4": float(i), "jockey": f"J{i}", "trainer": f"T{i}", "sire": f"S{i}", "damsire": f"D{i}", "field": starters, "best": 95.2, "carried": 56.0})
    return pd.DataFrame(races).set_index("race_id"), pd.DataFrame(runners)


NONE = pd.DataFrame(columns=["horse_id", "race_id", "date", "course", "race_no", "jump", "distance", "finish_pos", "what"])
WEEKS = ["2025-11-01", "2025-11-08", "2025-11-15", "2025-11-22", "2025-11-29", "2025-12-06"]


def built(days=WEEKS, gone=NONE, ahead=None):
    races, runners = tables(days)
    a, h = tables([ahead]) if ahead else (races.iloc[:0], pd.DataFrame())
    made = {}
    stats.build(races, runners, a, h, sorted({*days, *([ahead] if ahead else [])}), {}, gone, made.__setitem__)
    return made


@pytest.mark.parametrize(("condition", "purse", "title", "klass"), [
    ("MIX DES, Handicap, 3-Year-Olds & Up, Allowance", 30_500_000, "GOODLUCK HANDICAP", "2勝"),
    ("MIX DES, Special Weight, 3-Year-Olds & Up, Allowance", 36_050_000, "GRATEFUL STAKES", "3勝"),
    ("MIX DES, Special Weight, 3-Year-Olds & Up, Allowance", 22_690_000, "", "2勝"),
    ("MIX DES, Special Weight, 3-Year-Olds & Up, Allowance", 22_300_000, "SOME TOKUBETSU", "1勝"),
    ("MIX DES, Special Weight, 3-Year-Olds & Up, Allowance", 15_620_000, "", "1勝"),
    ("MIX SD, Weight for Age, 2-Year-Olds, Allowance", 21_980_000, "MANRYO SHO", "1勝"),
    ("INT SD, Special Weight, 3-Year-Olds & Up, Open Class", 42_270_000, "GALAXY STAKES", "OP"),
    ("DES, Weight for Age, 2-Year-Olds, Maiden", 11_280_000, "", "未勝利"),
    ("DES, Weight for Age, 2-Year-Olds, Newcomer", 14_880_000, "", "新馬"),
])
def test_クラスを_条件と賞金とレース名で分ける(condition, purse, title, klass):
    assert stats.classes(pd.DataFrame([{"condition": condition, "purse": purse, "title": title}]))[0].tolist() == [klass]


def test_見比べる数字は_その日より前の結果だけで数える():
    made, longer = built(), built([*WEEKS, "2025-12-13", "2025-12-20"])
    for name in (f"sheet-{d}" for d in WEEKS):
        for a, b in ((x[r][n], longer[name][r][n]) for x in [made[name]] for r in x for n in x[r]):
            # 指数は基準の時計が毎日直るので、数と近走の本数だけを比べる。人気との比も、平均の側が動く
            assert {k: v[:3] for k, v in a.items() if len(k) == 2} == {k: v[:3] for k, v in b.items() if len(k) == 2}
            assert len(a["runs"]) == len(b["runs"]) and a.get("next") == b.get("next") and a.get("gap") == b.get("gap")
    first = made["sheet-2025-11-01"]["202511010601"]["1"]
    assert first == {"runs": []}  # 初めの日は、前の結果が何もない
    third = made["sheet-2025-11-15"]["202511150601"]["1"]
    assert third["jc"][:3] == [4, 4, 4] and third["gap"] == 7 and third["rest"] == "中2週以内"
    assert third["next"] == [0, 0, 0]  # 前走の相手の次のレースは、この日なので、まだ数えない


def test_脚質は最初のコーナーで_4コーナーの先頭とは分ける():
    styles = {k: v for k, *v in built()["course-06t1600"]["style"]}
    assert styles["逃げ"][:3] == [12, 0, 0] and styles["追込"][1] == 12  # 最初は8番が先頭で、勝つ1番は最後尾


def test_残してある期間は_人気ごとの成績と人気との比に入れない():
    made = built(["2026-11-28", "2026-12-05", "2026-12-12", "2026-12-26", "2026-12-27"])
    c, weeks = made["course-06t1600"], made["data"]["weeks"]
    assert c["races"] == 10 and c["fav"][0][1] == 4  # 5日のうち、数えるのは最後の2日（4レース）
    assert all(("fav" in d) == (d["day"] > stats.SEALED[1]) for w in weeks for p in w["places"] for d in p["days"])
    assert all(r[4] is None for r in built(["2026-11-21", "2026-11-28", "2026-12-05"])["course-06t1600"]["gate"])


def test_障害と中止を_前走と間隔に入れる():
    races = pd.DataFrame([{"race_id": "a", "date": "2025-12-01", "course": "阪神", "race_no": 4, "jump": True, "distance": 3000}, {"race_id": "b", "date": "2025-12-01", "course": "阪神", "race_no": 5, "jump": False, "distance": 1800}])
    runners = pd.DataFrame([{"race_id": "a", "horse_id": "11", "finish_pos": 3.0, "odds": 4.0}, {"race_id": "b", "horse_id": "12", "finish_pos": np.nan, "odds": 4.0}, {"race_id": "b", "horse_id": "13", "finish_pos": 1.0, "odds": 4.0}, {"race_id": "b", "horse_id": "14", "finish_pos": np.nan, "odds": np.nan}])
    gone = stats.others(races, runners)
    assert dict(zip(gone["horse_id"], gone["what"])) == {"11": "障害", "12": "中止"}  # 平地の着順がある馬と、取消の馬は入れない
    row = built(gone=gone)["sheet-2025-12-06"]["202512060601"]
    assert row["1"]["off"] == {"day": "2025-12-01", "place": "阪神4R", "what": "障害", "jump": 1, "finish": 3} and row["1"]["gap"] == 5
    assert "finish" not in row["2"]["off"] and "off" not in row["3"] and row["3"]["gap"] == 7


def test_これから走るレースがあってもなくても作れる():
    assert built()["data"]["soon"] == []
    made = built(ahead="2025-12-13")
    assert set(made["sheet-2025-12-13"]) == {"202512130601", "202512130602"} and made["data"]["until"] == "2025-12-06"
    assert made["sheet-2025-12-13"]["202512130601"]["1"]["jc"][0] == 12


def test_人気との比は_偶然と言いにくいときだけ印を付ける():
    u = pd.DataFrame({"by": ["a"] * 100 + ["b"] * 20, "win": 0, "in3": [1] * 50 + [0] * 50 + [1] * 5 + [0] * 15, "exp": .2})
    assert stats.tally(u, "by") == {"a": [100, 0, 50, 2.5, 1], "b": [20, 0, 5, 1.25]}


def test_封印の内と外が混ざっても_中の着順は比に入らない():
    u = pd.DataFrame({"date": ["2025-06-01"] * 10 + ["2026-06-01"] * 10, "popularity": 1, "field": 16, "in3": [1, 0] * 5 + [1] * 10})
    told = stats.expected(u)
    assert told[:10].tolist() == [.5] * 10 and told[10:].isna().all()
    u["win"], u["exp"], u["by"] = 0, told, "a"
    assert stats.tally(u, "by")["a"] == [20, 0, 15, 1.0]


def test_集計が失敗しても_予想の書き出しは止めず_見張りに知らせる(tmp_path, monkeypatch):
    monkeypatch.setattr(export, "DATA_DIR", tmp_path)  # 表がないので失敗する
    monkeypatch.setattr(export, "WEB_DATA", tmp_path)
    (tmp_path / "data.json").write_text("前の集計")
    export.numbers(None, None, None, None, ["2026-12-27"], {}, None)
    assert stats.TROUBLE == ["データの集計に失敗した"] and (tmp_path / "data.json").read_text() == "前の集計"


def test_一部の日だけを書き直すときも_まだない日の分は作る(tmp_path, monkeypatch):
    races, runners = tables(WEEKS)
    races.reset_index().to_parquet(tmp_path / "races.parquet")
    runners.drop(columns=["date", "field", "best"]).to_parquet(tmp_path / "runners.parquet")
    monkeypatch.setattr(export, "DATA_DIR", tmp_path)
    monkeypatch.setattr(export, "WEB_DATA", tmp_path)
    for d in WEEKS[1:]:
        (tmp_path / f"sheet-{d}.json").write_text("前のまま")
    export.numbers(races, runners, races.iloc[:0], pd.DataFrame(), WEEKS, {}, {WEEKS[-1]})
    assert not stats.TROUBLE
    assert [d for d in WEEKS if (tmp_path / f"sheet-{d}.json").read_text() != "前のまま"] == [WEEKS[0], WEEKS[-1]]


def test_通過順は_記録のあるコーナーを全部わたす():
    races, runners = tables(WEEKS[:1])
    runners.loc[0, ["corner1", "corner2", "corner3", "corner4"]] = [7, 6, 5, 2]
    assert export.past_runs(runners.iloc[:1], races, "2026-01-01")[0][12] == [7, 6, 5, 2]
    assert export.past_runs(runners.iloc[1:2], races, "2026-01-01")[0][12] == [7, 2]
