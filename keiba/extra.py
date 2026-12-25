"""手元にあって未使用だった情報を特徴量にする。条件は extra.yaml に固定してある。

その日の全レースを計算してから、その日の結果を反映する。例外は today_ で始まる列で、
同じ日・同じ競馬場の、発走が30分以上前のレースの結果だけを使う。
使い方: uv run python -m keiba.extra（特徴量を保存するだけ。学習は colab/、比較は improve4.py）
"""

import gzip
import math
import re
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pandas as pd

from keiba import features, improve
from keiba.features import Rate, _mean
from keiba.paths import DATA_DIR, RAW_DIR

LAP_RE = re.compile(r"Lap\s*tm\(1/10s\.\)\s*([\d.\-\s]+)")
CACHE = DATA_DIR / "extra_features.parquet"
GAP_MINUTES = 30
SECONDS_PER_PLACE = 0.12  # 4コーナーの順位1つ分のおおよその差。上がりの推定に使う


def _laps(race_id: str) -> tuple:
    page = gzip.decompress((RAW_DIR / race_id[:8] / f"{race_id[8:]}.html.gz").read_bytes()).decode()
    found = LAP_RE.search(re.sub(r"<[^>]+>|&nbsp;", " ", page[page.find("Lap"):]))
    return race_id, [float(x) for x in re.findall(r"\d+\.\d", found.group(1))] if found else []


def load_laps(race_ids: list[str]) -> dict:
    path = DATA_DIR / "laps.parquet"
    if path.exists():
        saved = pd.read_parquet(path)
        if set(race_ids) <= set(saved["race_id"]):
            return {k: list(v) for k, v in zip(saved["race_id"], saved["laps"])}
    with ProcessPoolExecutor(8) as pool:
        rows = list(pool.map(_laps, race_ids, chunksize=200))
    pd.DataFrame(rows, columns=["race_id", "laps"]).to_parquet(path, index=False)
    return dict(rows)


def grade(race: dict) -> int:
    """クラス。新馬0、未勝利1、条件戦2、オープン3、重賞4〜6。"""
    m = re.search(r"\(G([123])\)", race["title"] or "")
    if m:
        return 7 - int(m.group(1))
    c = race["condition"]
    return 0 if "Newcomer" in c else 1 if "Maiden" in c else 2 if "Allowance" in c else 3


def shape(laps: list[float]) -> dict:
    """瞬発力の勝負（最後に急に速くなる）か、持続力の勝負（一定か、最後に止まる）か。"""
    if len(laps) < 5:
        return {"kick": None, "fade": None}
    tail = laps[-4:]
    return {"kick": float(np.mean(laps[1:-3]) - min(tail)), "fade": tail[-1] - min(tail)}


class State:
    def __init__(self):
        self.horse = defaultdict(list)
        self.owner, self.breeder, self.dam, self.damdam = Rate(10.0), Rate(15.0), Rate(3.0), Rate(8.0)
        self.pair, self.trainer_course = Rate(3.0), Rate(8.0)
        self.trainer_rest, self.trainer_grade, self.jockey_trip = Rate(8.0), Rate(8.0), Rate(8.0)
        self.kick, self.fade, self.close = (defaultdict(lambda: [0.0, 0]) for _ in range(3))
        self.scratched = {}

    @staticmethod
    def base(table, key):
        total, n = table[key]
        return total / n if n >= 5 else None

    def row(self, race: dict, r: dict, day: int) -> dict:
        past = self.horse[r["horse_id"]]
        h, last = past[-5:][::-1], past[-1] if past else None
        key, g = (race["course"], race["surface"], race["distance"]), grade(race)
        kick, fade = self.base(self.kick, key), self.base(self.fade, key)
        rest = min((day - last["day"]) // 30, 6) if last else 7
        out = {
            "race_id": race["race_id"], "horse_no": r["horse_no"], "horse_id": r["horse_id"],
            "grade": g, "handicap": int("Handicap" in race["condition"]), "females_only": int("F&M" in race["condition"]),
            "race_no": race["race_no"], "rain": int(race["weather"] not in ("Fine", "Cloudy")),
            "grade_change": g - last["grade"] if last else np.nan,
            "grade_best": max((x["grade"] for x in past if x["placed"]), default=np.nan),
            "close_last": last["close"] if last and last["close"] is not None else np.nan,
            "close_avg5": _mean([x["close"] for x in h]), "close_best5": max((x["close"] for x in h if x["close"] is not None), default=np.nan),
            "moved_avg5": _mean([x["moved"] for x in h]),
            "win_margin": max((x["margin"] for x in h), default=np.nan),
            "stopped_last": int(last["stopped"]) if last else 0,
            "scratched_days": min(day - self.scratched[r["horse_id"]], 400) if r["horse_id"] in self.scratched else np.nan,
            "place_support": _mean([x["support"] for x in h]), "attention": _mean([x["sales"] for x in h[:3]]),
            "kick_fit": _mean([x["kick"] * x["good"] for x in past[-10:] if x["kick"] is not None]),
            "fade_fit": _mean([x["fade"] * x["good"] for x in past[-10:] if x["fade"] is not None]),
            "bias_luck_last": last["bias"] if last and last["bias"] is not None else np.nan, "bias_luck_avg3": _mean([x["bias"] for x in h[:3]]),
            "course_kick": np.nan if kick is None else kick, "course_fade": np.nan if fade is None else fade,
            "owner": self.owner.get(r["owner"]), "breeder": self.breeder.get(r["breeder"]),
            "siblings": self.dam.get(r["dam"]), "siblings_n": self.dam.n[r["dam"]], "damdam": self.damdam.get(r["damdam"]),
            "horse_jockey": self.pair.get((r["horse_id"], r["jockey"])),
            "trainer_course": self.trainer_course.get((r["trainer"], race["course"], race["surface"])),
            "trainer_rest": self.trainer_rest.get((r["trainer"], rest)), "trainer_grade": self.trainer_grade.get((r["trainer"], g)),
            "jockey_trip": self.jockey_trip.get((r["jockey"], race["surface"], features.dist_band(race["distance"]))),
        }
        return out

    def learn(self, race: dict, entries: list[dict], day: int, laps: list[float], place: dict, bias: tuple = (0.0, 0.0)) -> None:
        key, g, s = (race["course"], race["surface"], race["distance"]), grade(race), shape(laps)
        kick, fade, norm = self.base(self.kick, key), self.base(self.fade, key), self.base(self.close, key)
        field = len(entries)
        times = sorted(r["time_s"] for r in entries if r["finish_pos"] and r["time_s"])
        gap = times[1] - times[0] if len(times) > 1 else 0.0
        sales = math.log(race["sold_win"]) - math.log(race["purse"] or 1e7) if race["sold_win"] else None
        closing = {}
        for r in entries:
            if r["finish_pos"] and r["time_s"] and r["corner4"] and race["last3f"]:
                closing[r["horse_id"]] = race["last3f"] + min(r["time_s"] - times[0], 6.0) - SECONDS_PER_PLACE * (r["corner4"] - 1)
        for r in entries:
            pos, p = r["finish_pos"], r["market_p"]
            first = next((r[c] for c in ("corner1", "corner2", "corner3", "corner4") if r[c]), None)
            paid = place.get(r["horse_no"])
            mine = closing.get(r["horse_id"])
            past = self.horse[r["horse_id"]]
            rest = min((day - past[-1]["day"]) // 30, 6) if past else 7
            past.append({
                "day": day, "grade": g, "placed": bool(pos and pos <= 3), "stopped": pos is None,
                "close": None if mine is None or norm is None else norm - mine,
                "moved": (first - pos) / field if first and pos else None,
                "margin": min(gap, 3.0) if pos == 1 else 0.0,
                # 単勝の人気のわりに複勝が低い＝複勝で多く買われていた。入着した馬だけ分かる
                "support": math.log(1 + (r["odds"] - 1) / 4) - math.log(paid / 100) if paid and r["odds"] else None,
                # その日の馬場の偏りに助けられた度合い。前（内）が残る日に前（内）を走っていれば正
                "bias": bias[0] * ((first - 1) / max(field - 1, 1) - 0.5) + bias[1] * ((r["horse_no"] - 1) / max(field - 1, 1) - 0.5) if first else None,
                "sales": sales, "good": 0.5 - (pos - 1) / max(field - 1, 1) if pos else -0.5,
                "kick": s["kick"] - kick if s["kick"] is not None and kick is not None else None,
                "fade": s["fade"] - fade if s["fade"] is not None and fade is not None else None,
            })
            if not p:
                continue
            won = float(pos == 1)
            for table, k in ((self.owner, r["owner"]), (self.breeder, r["breeder"]), (self.dam, r["dam"]), (self.damdam, r["damdam"]),
                             (self.pair, (r["horse_id"], r["jockey"])), (self.trainer_course, (r["trainer"], race["course"], race["surface"])),
                             (self.trainer_rest, (r["trainer"], rest)), (self.trainer_grade, (r["trainer"], g)),
                             (self.jockey_trip, (r["jockey"], race["surface"], features.dist_band(race["distance"])))):
                table.add(k, won, p)
        for table, value in ((self.kick, s["kick"]), (self.fade, s["fade"]), (self.close, _mean(closing.values()) if closing else None)):
            if value is not None:
                table[key][0] += value
                table[key][1] += 1


def minutes(clock: str) -> int:
    h, m = clock.split(":")
    return int(h) * 60 + int(m)


def lean(card: list) -> tuple[list, list]:
    """3着までに入った馬の、最初のコーナーの位置と馬番の偏り。負なら前・内が有利だった。"""
    front, gate = [], []
    for _, rs in card:
        size = max(len(rs) - 1, 1)
        for r in rs:
            if r["finish_pos"] and r["finish_pos"] <= 3:
                gate.append((r["horse_no"] - 1) / size - 0.5)
                if first := next((r[c] for c in ("corner1", "corner2", "corner3", "corner4") if r[c]), None):
                    front.append((first - 1) / size - 0.5)
    return front, gate


def shrink(x: list) -> float:
    return sum(x) / (len(x) + 6)


def today(race: dict, entries: list[dict], card: list) -> list[dict]:
    """同じ日の先行レースの傾向。発走の30分以上前に始まったレースだけを見る。"""
    earlier = [(o, rs) for o, rs in card if o["course"] == race["course"] and minutes(o["post_time"]) <= minutes(race["post_time"]) - GAP_MINUTES]
    front, gate = lean([(o, rs) for o, rs in earlier if o["surface"] == race["surface"]])
    jockey = defaultdict(lambda: [0.0, 0.0])
    for _, rs in earlier:
        for r in rs:
            jockey[r["jockey"]][0] += float(r["finish_pos"] == 1)
            jockey[r["jockey"]][1] += r["market_p"] or 0
    f, g = shrink(front), shrink(gate)
    size = max(len(entries) - 1, 1)
    return [{"today_front": f, "today_gate": g, "today_seen": len(gate), "today_gate_fit": g * ((r["horse_no"] - 1) / size - 0.5),
             "today_jockey": math.log((jockey[r["jockey"]][0] + 1) / (jockey[r["jockey"]][1] + 1))} for r in entries]


RELATIVE = ["close_avg5", "close_best5", "owner", "breeder", "siblings", "place_support", "grade_best", "trainer_rest", "jockey_trip"]


def build(races: pd.DataFrame, runners: pd.DataFrame, payouts: pd.DataFrame, laps: dict, scratches: pd.DataFrame) -> pd.DataFrame:
    state, rows = State(), []
    clean = runners.astype(object).where(runners.notna(), None)
    by_race = {k: g.to_dict("records") for k, g in clean.groupby("race_id")}
    place = defaultdict(dict)
    for race_id, combo, paid in payouts.loc[payouts["bet"] == "place", ["race_id", "combo", "payout"]].itertuples(index=False):
        place[race_id][int(combo)] = paid
    out_by_day = scratches.groupby("date")["horse_id"].apply(list).to_dict()
    for date, group in races.astype(object).where(races.notna(), None).groupby("date", sort=True):
        day = pd.Timestamp(date).toordinal()
        card = [(r, by_race[r["race_id"]]) for r in group.to_dict("records") if r["race_id"] in by_race]
        for race, entries in card:
            for r, extra in zip(entries, today(race, entries, card)):
                rows.append({**state.row(race, r, day), **extra})
        for race, entries in card:
            others = [(o, rs) for o, rs in card if o["race_id"] != race["race_id"] and (o["course"], o["surface"]) == (race["course"], race["surface"])]
            state.learn(race, entries, day, laps.get(race["race_id"], []), place[race["race_id"]], tuple(shrink(x) for x in lean(others)))
        for h in out_by_day.get(date, []):
            state.scratched[h] = day
    frame = pd.DataFrame(rows)
    for c in RELATIVE:
        frame[f"{c}_rel"] = frame[c] - frame.groupby("race_id")[c].transform("mean")
    frame["kick_match"], frame["fade_match"] = frame["kick_fit"] * frame["course_kick"], frame["fade_fit"] * frame["course_fade"]
    return frame.drop(columns="horse_id").rename(columns=lambda c: c if c in ("race_id", "horse_no") or c.startswith("today_") else f"x_{c}")


def main() -> None:
    races, runners, payouts = features.load(improve.TEST_END, improve.LOAD_START)
    raw = pd.read_parquet(DATA_DIR / "runners.parquet", columns=["race_id", "horse_id", "odds"])
    scratches = raw[raw["odds"].isna()].merge(races[["race_id", "date"]], on="race_id")
    extra = build(races, runners, payouts, load_laps(races["race_id"].tolist()), scratches)
    keys = pd.read_parquet(DATA_DIR / "improve2_features.parquet", columns=["race_id", "horse_no", "early_pos"])
    out = keys.merge(extra, on=["race_id", "horse_no"], how="left", validate="1:1", indicator=True)
    assert (out.pop("_merge") == "both").all(), "未使用の情報が付かない行がある"
    out["today_front_fit"] = out["today_front"] * (out.pop("early_pos") - 0.5)
    values = out.columns.drop(["race_id", "horse_no"])
    out[values] = out[values].astype("float32")
    out.to_parquet(CACHE, index=False)
    print("保存", out.shape, "最後の開催", out["race_id"].max())
    print(out[values].describe().T[["count", "mean", "std", "min", "max"]].round(3).to_string())


if __name__ == "__main__":
    main()
