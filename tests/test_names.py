import json

import pandas as pd

from keiba import names


def test_読みを_JRAの英語表記に合わせてローマ字にする():
    for kana, roma in {"ゆうが": "yuga", "かわだ": "kawada", "しゅう": "shu", "いしばし": "ishibashi", "おおの": "ono", "りゅうせい": "ryusei", "きょうすけ": "kyosuke", "だいち": "daichi", "てっぺい": "teppei", "じゅん": "jun"}.items():
        assert names.roman(kana) == roma, kana
    assert names.reading("'''川田 将雅'''（かわだ ゆうが、[[1985年]]") == ("Yuga Kawada", "川田将雅")
    assert names.reading("'''クリストフ・ルメール'''（Christophe") is None


def test_同じ英語名で日本語名が決められない馬は載せない():
    runners = pd.DataFrame([("A", "1"), ("B", "2"), ("B", "3"), ("C", "4"), ("D", "5")], columns=["horse_name", "horse_id"])
    rows = [{"nk": "1", "ja": "アルファ (競走馬)"}, {"nk": "2", "ja": "ベータ"}, {"nk": "4", "ja": "C horse"}]
    assert names.horses(rows, runners) == {"A": "アルファ"}


def test_載せてある一覧が壊れていない():
    kept = json.loads(names.OUT.read_text())
    assert len(kept["horse"]) > 900 and len(kept["jockey"]) > 150
    assert kept["jockey"]["Yutaka Take"] == "武豊" and kept["horse"]["Shake Your Heart"] == "シェイクユアハート"
