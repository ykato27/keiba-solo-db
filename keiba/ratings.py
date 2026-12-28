"""相手の強さで補正した力、展開の有利不利、騎手の乗り替わり。

着差や人気は「誰と走ったか」で意味が変わる。弱い相手に勝った馬と強い相手に負けた馬を
同じ物差しで比べるため、出走馬の平均との差から1頭ずつの力を更新していく。
features.py と同じく、その日の全レースを計算してから、その日の結果を反映する。
"""

import math
from collections import defaultdict

import numpy as np
import pandas as pd

MIN_STEP = 0.2       # 新しい結果を反映する割合の下限。小さいほど昔の成績が残る
PAR_RACES = 5        # 前半タイムの基準を使い始めるレース数


class Rating:
    def __init__(self):
        self.value, self.n = {}, defaultdict(int)
        self.level = defaultdict(lambda: [0.0, 0])  # 条件ごとの平均。初出走の馬の出発点に使う

    def get(self, horse, cls) -> float:
        if horse in self.value:
            return self.value[horse]
        total, n = self.level[cls]
        return total / n if n else 0.0

    def update(self, horses: list, shown: np.ndarray, cls) -> None:
        now = np.array([self.get(h, cls) for h in horses])
        gap = (shown - shown.mean()) - (now - now.mean())
        for h, r, g in zip(horses, now, gap):
            self.value[h] = r + max(MIN_STEP, 1 / (self.n[h] + 1.5)) * g
            self.n[h] += 1
            self.level[cls][0] += r
            self.level[cls][1] += 1


def build(races: pd.DataFrame, runners: pd.DataFrame, wanted: set | None = None) -> pd.DataFrame:
    ability, market = Rating(), Rating()
    surface = {"turf": Rating(), "dirt": Rating()}
    luck, par = defaultdict(list), defaultdict(lambda: [0.0, 0])
    by_race = {k: g for k, g in runners.astype(object).where(runners.notna(), None).groupby("race_id")}
    rows = []
    for _, day in races.groupby("date", sort=True):
        card = [(r, by_race[r["race_id"]].to_dict("records")) for r in day.to_dict("records") if r["race_id"] in by_race]
        for race, entries in card:
            if wanted is not None and race["race_id"] not in wanted:
                continue
            cls = class_of(race, entries)
            for r in entries:
                h = r["horse_id"]
                past = luck[h][-3:]
                rows.append({
                    "race_id": race["race_id"], "horse_no": r["horse_no"], "horse_id": h, "date": race["date"],
                    "rate_ability": ability.get(h, cls),
                    "rate_surface": surface[race["surface"]].value.get(h, ability.get(h, cls)),
                    "rate_market": market.get(h, cls),
                    "pace_luck_last": past[-1] if past else np.nan,
                    "pace_luck_avg3": float(np.mean(past)) if past else np.nan,
                })
        for race, entries in card:
            learn(race, entries, ability, surface[race["surface"]], market, luck, par)
    frame = pd.DataFrame(rows)
    race = frame["race_id"]
    for c in ("rate_ability", "rate_surface", "rate_market"):
        frame[f"{c}_rel"] = frame[c] - frame.groupby(race)[c].transform("mean")
        frame[f"{c}_top"] = frame[c] - frame.groupby(race)[c].transform("max")
    return frame


def class_of(race: dict, entries: list[dict]) -> tuple:
    return round(math.log(race["purse"] or 1e7) * 2), all(r["age"] == 2 for r in entries)


def learn(race, entries, ability, surface, market, luck, par) -> None:
    cls = class_of(race, entries)
    priced = [r for r in entries if r["market_p"]]
    if len(priced) >= 2:
        market.update([r["horse_id"] for r in priced], np.log([r["market_p"] for r in priced]), cls)
    done = [r for r in entries if r["finish_pos"] and r["time_s"]]
    if len(done) >= 2:
        times = np.array([r["time_s"] for r in done], dtype=float)
        shown = -np.minimum(times - times.min(), 6.0) / race["distance"] * 1000
        horses = [r["horse_id"] for r in done]
        for h in horses:  # 芝・ダートが初めての馬は、全体の力から始める
            surface.value.setdefault(h, ability.get(h, cls))
        ability.update(horses, shown, cls)
        surface.update(horses, shown, cls)
    first3f = race["first3f"]
    if first3f is None or first3f != first3f:
        return
    base = par[(race["course"], race["surface"], race["distance"])]
    if base[1] >= PAR_RACES:
        slow = float(np.clip(first3f - base[0] / base[1], -3, 3))
        for r in entries:
            corner = next((r[c] for c in ("corner1", "corner2", "corner3", "corner4") if r[c]), None)
            if corner:  # 遅い流れで前にいた馬は得をした（正）、後ろにいた馬は損をした（負）
                luck[r["horse_id"]].append(slow * (0.5 - (corner - 1) / max(len(entries) - 1, 1)))
    base[0] += first3f
    base[1] += 1


def attach(frame: pd.DataFrame, races: pd.DataFrame, runners: pd.DataFrame, wanted: set | None = None) -> pd.DataFrame:
    """confirm.prepare の表に列を足す。"""
    extra = build(races, runners, wanted).drop(columns=["horse_id", "date"])
    out = frame.merge(extra, on=["race_id", "horse_no"], how="left", validate="1:1")
    race = out["race_id"]
    out["market_gap"] = out["log_market"] - out.groupby(race)["log_market"].transform("mean") - out["rate_market_rel"]
    order = out.sort_values(["date", "race_id"])
    out["jockey_change"] = out["jockey"] - order.groupby("horse_id")["jockey"].shift(1)
    return out


COLUMNS = [
    "rate_ability", "rate_surface", "rate_market", "pace_luck_last", "pace_luck_avg3",
    "rate_ability_rel", "rate_ability_top", "rate_surface_rel", "rate_surface_top", "rate_market_rel", "rate_market_top",
    "market_gap", "jockey_change",
]
