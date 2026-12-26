"""毛色と勝負服を、記事の書き方の違いによらず読み取れること。"""

from keiba.export import appearance
from keiba.looks import coat_of, silk_of
from keiba.pace import band, rate


def test_coat():
    assert coat_of("{{競走馬\n| 名 = A\n| 色 = [[黒鹿毛]]<ref name=\"jbis\"/>\n| 種 = x") == "黒鹿毛"
    assert coat_of("| 色 = [[栃栗毛]]\n") == "栃栗毛"
    assert coat_of("| 名 = A\n") is None


def test_silk():
    assert silk_of("設立。勝負服の柄は'''黒、赤十字襷、袖黄縦縞'''で、冠名は用いない。") == "黒、赤十字襷、袖黄縦縞"
    assert silk_of("[[勝負服]]の柄は[[緑]]、白二本輪、白袖赤一本輪。") == "緑、白二本輪、白袖赤一本輪"
    assert silk_of("服色は青、桃襷、桃袖であるが、これは松本が") == "青、桃襷、桃袖"
    assert silk_of("勝負服については不明。") is None


def test_owner_name_is_not_exposed():
    class Row:
        horse_id, owner = "1", "Taro Yamada"

    looks = {"coat": {"1": "鹿毛"}, "silk": {}}
    made = appearance(Row, looks, b"a")
    assert made["coat"] == "鹿毛" and "silk" not in made and "Yamada" not in str(made)
    assert made == appearance(Row, looks, b"a") and made["stable"] != appearance(Row, looks, b"b")["stable"]  # 鍵がなければ計算できない
    assert "stable" not in appearance(Row, {"coat": {}, "silk": {"Taro Yamada": "黒、赤襷"}}, b"a")


def test_pace_helpers():
    import pandas as pd

    assert [band(d) for d in (1200, 1400, 1600, 1800, 2000)] == ["短", "短", "中", "中", "長"]
    assert rate(pd.Series([1, 16]), pd.Series([16, 16])).tolist() == [0, 1]
