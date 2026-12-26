"""発走前のページと結果のページで、同じ馬・同じレースの書き方が同じかを確かめる。

騎手や血統の書き方が違うと、過去の成績と結び付かず、エラーも出ないまま予想だけが変わる。
使い方: uv run python scripts/check_card.py 20261226（その日の結果を取り込んだあとに動かす）
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import numpy as np
import pandas as pd

from keiba import forecast, table, upcoming

HORSE = ["horse_id", "horse_name", "frame_no", "sex", "age", "carried", "sire", "dam", "damsire", "damdam", "jockey", "trainer", "owner", "breeder"]
RACE = ["date", "course", "race_no", "title", "distance", "surface", "condition", "purse", "post_time"]


def main(ymd: str) -> None:
    day = upcoming.dashed(ymd)
    races, runners, payouts, laps, scratches = table.load()
    card_races, card_runners = upcoming.entries(upcoming.latest_cards(ymd), races[races["date"] < day])
    bad = 0
    for name, card, result, keys, columns in (("レース", card_races, races, ["race_id"], RACE), ("馬", card_runners, runners, table.KEYS, HORSE)):
        x = card.merge(result, on=keys, how="left", suffixes=("_card", "_result"), indicator=True)
        print(name, len(card), "結果にない", int((x["_merge"] != "both").sum()))
        x = x[x["_merge"] == "both"]
        for c in columns:
            a, b = x[f"{c}_card"], x[f"{c}_result"]
            off = (a != b) & ~(a.isna() & b.isna())
            bad += int(off.sum())
            if off.any():
                print(f"  違う {c} {off.sum()}件 例:", list(zip(a[off], b[off]))[:3])
    print("書き方の違い", bad, "件")
    # オッズ・馬場・天気だけを結果の値にそろえると、残る差は読み取りの違いだけになる
    ids = set(races.loc[races["date"] == day, "race_id"])
    same = card_runners.drop(columns=["odds", "popularity", "market_p"]).merge(runners[[*table.KEYS, "odds", "popularity", "market_p"]], on=table.KEYS)
    cond = card_races.drop(columns=["going", "weather"]).merge(races[["race_id", "going", "weather"]], on="race_id")
    before = races["date"] < day
    old = set(races.loc[before, "race_id"])
    a = table.build(races[before], runners[runners["race_id"].isin(old)], payouts[payouts["race_id"].isin(old)], {k: v for k, v in laps.items() if k in old},
                    scratches[scratches["date"] < day], (cond, same))
    b = table.build(races, runners, payouts, laps, scratches)
    folder = forecast.MODELS / forecast.quarter_of(day)
    p, q = (forecast.predict(f[f["race_id"].isin(ids)].reset_index(drop=True), folder) for f in (a, b))
    x = p.merge(q, on=table.KEYS)
    print(f"予想を比べた馬 {len(x)}頭、確率の差 最大", float(np.abs(x["p_x"] - x["p_y"]).max()))


if __name__ == "__main__":
    main(sys.argv[1])
