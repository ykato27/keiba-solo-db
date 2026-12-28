"""「人気の割に走ったか」を、馬・騎手・調教師・血統・枠順などのまとまりごとに持つ。

勝ち負けだけで測ると、1着以外の馬の情報を捨てることになる。着順と着差の両方で、市場の見込み
との差を全頭ぶん使い、点数の少ないまとまりは0へ寄せる。
その日の全レースを計算してから、その日の結果を反映する。
"""

import math
from collections import defaultdict
from statistics import NormalDist

import numpy as np
import pandas as pd

HALF_LIFE = 500.0  # 日。古い結果ほど軽くする
Z = [NormalDist().inv_cdf((i + 0.5) / 100) for i in range(100)]


class Shrunk:
    """減衰つきの平均。prior 件ぶんの「差なし」を足して縮める。"""

    def __init__(self, prior: float):
        self.prior, self.state = prior, {}

    def get(self, key, day: int) -> float:
        if key not in self.state:
            return 0.0
        total, n, last = self.state[key]
        w = 0.5 ** ((day - last) / HALF_LIFE)
        return total * w / (n * w + self.prior)

    def add(self, key, day: int, value: float) -> None:
        total, n, last = self.state.get(key, (0.0, 0.0, day))
        w = 0.5 ** ((day - last) / HALF_LIFE)
        self.state[key] = (total * w + value, n * w + 1, day)


def band(d: int) -> int:
    return 0 if d < 1300 else 1 if d < 1700 else 2 if d < 2100 else 3


WET = {"Yielding", "Soft", "Muddy", "Sloppy", "Good"}

# 名前: (縮める強さ, まとまりの作り方)
GROUPS = {
    "horse": (3, lambda r, c: r["horse_id"]),
    "horse_surface": (3, lambda r, c: (r["horse_id"], c["surface"])),
    "horse_band": (3, lambda r, c: (r["horse_id"], c["band"])),
    "horse_course": (3, lambda r, c: (r["horse_id"], c["course"])),
    "horse_wet": (3, lambda r, c: (r["horse_id"], c["wet"])),
    "jockey": (40, lambda r, c: r["jockey"]),
    "jockey_course": (40, lambda r, c: (r["jockey"], c["course"], c["surface"])),
    "jockey_band": (40, lambda r, c: (r["jockey"], c["surface"], c["band"])),
    "jockey_trainer": (20, lambda r, c: (r["jockey"], r["trainer"])),
    "trainer": (40, lambda r, c: r["trainer"]),
    "trainer_rest": (40, lambda r, c: (r["trainer"], c["rest"][r["horse_id"]])),
    "trainer_age": (40, lambda r, c: (r["trainer"], min(r["age"], 4), c["surface"])),
    "sire_trip": (40, lambda r, c: (r["sire"], c["surface"], c["band"])),
    "sire_wet": (40, lambda r, c: (r["sire"], c["surface"], c["wet"])),
    "sire_course": (40, lambda r, c: (r["sire"], c["course"], c["surface"])),
    "damsire": (40, lambda r, c: (r["damsire"], c["surface"])),
    "breeder": (40, lambda r, c: (r["breeder"], c["surface"])),
    "owner": (40, lambda r, c: r["owner"]),
    "draw": (60, lambda r, c: (c["course"], c["surface"], c["distance"], c["zone"][r["horse_no"]])),
    "draw_wet": (60, lambda r, c: (c["course"], c["surface"], c["wet"], c["zone"][r["horse_no"]])),
    "style_trip": (60, lambda r, c: (c["course"], c["surface"], c["distance"], c["style"][r["horse_id"]])),
}


def build(races: pd.DataFrame, runners: pd.DataFrame, wanted: set | None = None) -> pd.DataFrame:
    by_race = {k: g.to_dict("records") for k, g in runners.astype(object).where(runners.notna(), None).groupby("race_id")}
    tables = {(k, m): Shrunk(prior) for k, (prior, _) in GROUPS.items() for m in ("rank", "margin")}
    last_day, early = {}, defaultdict(list)
    slope = {"rank": [0.0, 1e-9], "margin": [0.0, 1e-9]}  # 人気から見込む着順・着差の傾き
    rows = []
    for date, day_races in races.groupby("date", sort=True):
        day, learned = pd.Timestamp(date).toordinal(), []
        for race in day_races.to_dict("records"):
            entries = by_race.get(race["race_id"])
            if not entries:
                continue
            c = context(race, entries, day, last_day, early)
            keys = [{k: make(r, c) for k, (_, make) in GROUPS.items()} for r in entries]
            for r, key in zip(entries, keys) if wanted is None or race["race_id"] in wanted else ():
                rows.append((race["race_id"], r["horse_no"], *(tables[k, m].get(key[k], day) for k, m in tables)))
            learned.append((race, entries, keys))
        for race, entries, keys in learned:
            for m, value in outcomes(race, entries, slope).items():
                for key, v in zip(keys, value):
                    if v is not None:
                        for k in GROUPS:
                            tables[k, m].add(key[k], day, v)
            for r in entries:
                last_day[r["horse_id"]] = day
                corner = next((r[x] for x in ("corner1", "corner2", "corner3", "corner4") if r[x]), None)
                if corner:
                    early[r["horse_id"]].append((corner - 1) / max(len(entries) - 1, 1))
    names = [f"sp_{k}_{m}" for k, m in tables]
    frame = pd.DataFrame(rows, columns=["race_id", "horse_no", *names])
    relative = frame[names] - frame.groupby("race_id")[names].transform("mean")
    return pd.concat([frame, relative.add_suffix("_rel")], axis=1)


def context(race, entries, day, last_day, early) -> dict:
    size = len(entries)
    rest, style = {}, {}
    for r in entries:
        h = r["horse_id"]
        gap = day - last_day[h] if h in last_day else None
        rest[h] = "初" if gap is None else 0 if gap < 21 else 1 if gap < 63 else 2 if gap < 150 else 3
        past = early[h][-3:]
        style[h] = "不明" if not past else min(int(np.mean(past) * 4), 3)
    return {"course": race["course"], "surface": race["surface"], "distance": race["distance"], "band": band(race["distance"]),
            "wet": race["going"] in WET, "rest": rest, "style": style,
            "zone": {r["horse_no"]: min(int((r["horse_no"] - 1) / size * 4), 3) for r in entries}}


def outcomes(race, entries, slope) -> dict[str, list]:
    """着順と着差を、市場の見込みとの差に直す。止まった馬は最下位として扱う。"""
    lm = np.array([math.log(r["market_p"]) for r in entries])
    lm -= lm.mean()
    size = len(entries)
    pos = np.array([r["finish_pos"] or size for r in entries], dtype=float)
    shown = {"rank": np.array([Z[min(int((size - x + 0.5) / size * 100), 99)] for x in pos])}
    times = [r["time_s"] for r in entries if r["finish_pos"] and r["time_s"]]
    if times:
        best = min(times)
        late = [min(r["time_s"] - best, 4.0) if r["finish_pos"] and r["time_s"] else 4.0 for r in entries]
        shown["margin"] = -np.array(late) / race["distance"] * 1000
    out = {}
    for m, y in shown.items():
        y = y - y.mean()
        a, b = slope[m]
        out[m] = list(y - a / b * lm) if b > 1 else [None] * size
        slope[m][0] += float(y @ lm)
        slope[m][1] += float(lm @ lm)
    return out
