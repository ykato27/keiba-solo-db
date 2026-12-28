"""腕だめしの問題が、封印した期間を使わず、毎回同じ選び方になることを確かめる。"""

import pandas as pd

from keiba import quiz


def table(n, date, start=0, edge=0.1, size=12, known=True):
    rows = [{"race_id": f"{start + i:012d}", "horse_id": f"{start}-{k}" if known else f"{start}-{i}-{k}", "date": date, "edge": edge} for i in range(n) for k in range(size)]
    return pd.DataFrame(rows + ([{"race_id": f"{start}old", "horse_id": f"{start}-{k}", "date": "2023-01-01", "edge": None} for k in range(size)] if known else []))


def named(t, big=5):
    ids = sorted(i for i in t["race_id"].unique() if not i.endswith("old"))
    return pd.Series({i: "DERBY (G1)" if k < big else "SPECIAL" for k, i in enumerate(ids)})


def test_使い終えた期間の_条件がそろった特別レースだけを出す():
    good, late, small = table(40, "2025-05-01"), table(20, "2026-01-05", 1000), table(20, "2025-05-01", 2000, size=9)
    blank, debut = table(20, "2025-05-01", 3000), table(20, "2025-05-01", 4000, known=False)
    blank.loc[blank[blank["edge"].notna()].groupby("race_id").head(1).index, "edge"] = None
    plain = table(20, "2025-05-01", 5000)
    t = pd.concat([good, late, small, blank, debut, plain], ignore_index=True)
    titles = named(t[t["race_id"].str.match(r"^0{8}[0-4]")])
    sets = quiz.pick(t, titles, "2025-12-31")
    ids = [i for s in sets for i in s]
    assert len(sets) == 5 and all(len(s) == 5 for s in sets)
    assert len(set(ids)) == 25 and all(int(i) < 1000 for i in ids)
    assert all("(G1)" in titles[s[-1]] for s in sets)


def test_順番は_渡した表の並びに左右されない():
    t = table(30, "2025-05-01")
    assert quiz.pick(t, named(t), "2025-12-31") == quiz.pick(t.sample(frac=1, random_state=3), named(t), "2025-12-31") != []


def test_問題には_要る分だけを残す():
    out = quiz.slim([{"id": "1", "pay": {"win": {"3": 420}, "trio": {"1-2-3": 900}}}], {"1/3": {"runs": list(range(10)), "sire": "父", "kana": "ウマ"}})
    assert out["races"][0]["pay"] == {"win": {"3": 420}} and out["horses"] == {"1/3": {"runs": [0, 1, 2, 3, 4], "kana": "ウマ"}}
