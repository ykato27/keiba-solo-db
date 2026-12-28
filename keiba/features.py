"""発走前に分かる情報だけから特徴量を作る。

開催日を古い順に1日ずつ処理し、「その日の全レースの特徴量を計算」してから
「その日の結果を状態に反映」する。順序が固定なので、同じ日や未来の結果は入らない。
予想（結果が無い出馬表）も同じ State.features を通すので、検証と本番で計算がずれない。
"""

import math
from collections import defaultdict, deque

import numpy as np
import pandas as pd

from keiba.paths import DATA_DIR

WET = {"Yielding", "Soft", "Muddy", "Sloppy", "Good"}
HISTORY = 12


def dist_band(d: int) -> int:
    return 0 if d < 1300 else 1 if d < 1700 else 2 if d < 2100 else 3


class Rate:
    """市場の期待勝率に対する実績（A/E）を、事前分布で縮小して持つ。直近重視で減衰。"""

    def __init__(self, prior: float = 6.0):
        self.prior = prior
        self.won = defaultdict(float)
        self.exp = defaultdict(float)
        self.n = defaultdict(int)

    def get(self, key) -> float:
        return math.log((self.won[key] + self.prior) / (self.exp[key] + self.prior))

    def add(self, key, won: float, expected: float) -> None:
        self.won[key] = self.won[key] * 0.9985 + won
        self.exp[key] = self.exp[key] * 0.9985 + expected
        self.n[key] += 1


class Mean:
    def __init__(self, prior: float = 20.0):
        self.prior = prior
        self.total = defaultdict(float)
        self.n = defaultdict(float)

    def get(self, key, default=0.0) -> float:
        return (self.total[key] + self.prior * default) / (self.n[key] + self.prior)

    def add(self, key, value: float) -> None:
        self.total[key] += value
        self.n[key] += 1


class State:
    def __init__(self):
        self.horse = defaultdict(lambda: deque(maxlen=HISTORY))
        self.career = defaultdict(lambda: [0, 0, 0])  # 出走・勝ち・3着内
        self.jockey, self.trainer, self.combo = Rate(), Rate(), Rate()
        self.jockey_course = Rate(10.0)
        self.sire, self.damsire = Rate(15.0), Rate(15.0)
        self.draw = Mean(60.0)
        self.par_sum, self.par_n = defaultdict(float), defaultdict(float)
        self.class_level = Mean(15.0)

    # ---- 特徴量 -------------------------------------------------------
    def features(self, race: dict, runners: list[dict]) -> list[dict]:
        surface, distance = race["surface"], race["distance"]
        band, wet = dist_band(distance), race["going"] in WET
        date = pd.Timestamp(race["date"]).toordinal()
        size = len(runners)
        rows = []
        for r in runners:
            h = list(self.horse[r["horse_id"]])[::-1]  # 新しい順
            starts, wins, top3 = self.career[r["horse_id"]]
            speed = [x["speed"] for x in h if x["speed"] is not None]
            same = [x["speed"] for x in h if x["speed"] is not None and x["surface"] == surface]
            near = [
                x["speed"] for x in h
                if x["speed"] is not None and x["surface"] == surface and x["band"] == band
            ]
            last = h[0] if h else None
            pos = [x["early"] for x in h[:5] if x["early"] is not None]
            weights = np.array([0.7 ** i for i in range(len(speed))])
            f = {
                "race_id": race["race_id"],
                "horse_no": r["horse_no"],
                "field": size,
                "distance": distance,
                "is_turf": int(surface == "turf"),
                "wet": int(wet),
                "month": int(race["date"][5:7]),
                "log_purse": math.log(race["purse"] or 1e7),
                "age": r["age"],
                "female": int(r["sex"] in ("F", "M")),
                "gelding": int(r["sex"] == "G"),
                "carried": r["carried"],
                "gate_rel": (r["horse_no"] - 1) / max(size - 1, 1),
                "starts": starts,
                "win_rate": (wins + 0.5) / (starts + 7),
                "top3_rate": (top3 + 1.5) / (starts + 7),
                "days_off": min(date - last["date"], 500) if last else np.nan,
                "speed_last": speed[0] if speed else np.nan,
                "speed_2": speed[1] if len(speed) > 1 else np.nan,
                "speed_best5": max(speed[:5]) if speed else np.nan,
                "speed_ewm": float((weights * speed).sum() / weights.sum()) if speed else np.nan,
                "speed_same_surface": max(same[:6]) if same else np.nan,
                "speed_same_trip": float(np.mean(near[:4])) if near else np.nan,
                "speed_trend": speed[0] - float(np.mean(speed[1:4])) if len(speed) > 1 else np.nan,
                "behind_last": last["behind"] if last else np.nan,
                "behind_avg3": _mean([x["behind"] for x in h[:3]]),
                "finish_avg3": _mean([x["finish_rel"] for x in h[:3]]),
                "mkt_last": last["mkt"] if last else np.nan,
                "mkt_avg4": _mean([x["mkt"] for x in h[:4]]),
                "beat_mkt_avg4": _mean([x["beat_mkt"] for x in h[:4]]),
                "class_change": math.log((race["purse"] or 1e7) / last["purse"]) if last else np.nan,
                "dist_change": distance - last["distance"] if last else np.nan,
                "surface_change": int(last["surface"] != surface) if last else 0,
                "runs_surface": sum(x["surface"] == surface for x in h),
                "wet_diff": _mean([x["finish_rel"] for x in h if x["wet"]])
                - _mean([x["finish_rel"] for x in h if not x["wet"]]) if wet else np.nan,
                "course_finish": _mean([x["finish_rel"] for x in h if x["course"] == race["course"]]),
                "early_pos": float(np.mean(pos)) if pos else np.nan,
                "carried_change": r["carried"] - last["carried"] if last and r["carried"] else np.nan,
                "same_jockey": int(last["jockey"] == r["jockey"]) if last else 0,
                "jockey": self.jockey.get(r["jockey"]),
                "jockey_n": min(self.jockey.n[r["jockey"]], 3000),
                "jockey_course": self.jockey_course.get((r["jockey"], race["course"], surface)),
                "trainer": self.trainer.get(r["trainer"]),
                "combo": self.combo.get((r["jockey"], r["trainer"])),
                "sire_trip": self.sire.get((r["sire"], surface, band)),
                "sire_wet": self.sire.get((r["sire"], surface, "wet")) if wet else 0.0,
                "damsire": self.damsire.get((r["damsire"], surface)),
                "draw_bias": self.draw.get(
                    (race["course"], surface, distance, _gate_zone(r["horse_no"], size))
                ),
            }
            rows.append(f)
        self._relative(rows)
        return rows

    @staticmethod
    def _relative(rows: list[dict]) -> None:
        """同じレースの相手との差に直す。勝敗は相対比較で決まるため。"""
        for key in (
            "speed_last", "speed_best5", "speed_ewm", "speed_same_surface", "speed_same_trip",
            "behind_avg3", "finish_avg3", "mkt_last", "mkt_avg4", "beat_mkt_avg4", "carried",
            "jockey", "trainer", "sire_trip", "top3_rate", "win_rate", "class_change", "early_pos",
        ):
            values = np.array([float(r[key]) if r[key] is not None else np.nan for r in rows])
            ok = ~np.isnan(values)
            mean = values[ok].mean() if ok.any() else np.nan
            top = values[ok].max() if ok.any() else np.nan
            for r, v in zip(rows, values):
                r[f"{key}_rel"] = v - mean
                if key in ("speed_ewm", "speed_best5", "mkt_avg4"):
                    r[f"{key}_top"] = v - top
        early = np.array([r["early_pos"] for r in rows], dtype=float)
        front = int(np.nansum(early < 0.25)) if len(early) else 0
        for r in rows:
            r["front_runners"] = front

    # ---- 状態の更新 ---------------------------------------------------
    def update_day(self, races: list[tuple[dict, list[dict]]]) -> None:
        residuals = defaultdict(list)
        prepared = []
        for race, runners in races:
            key = (race["course"], race["surface"], race["distance"])
            cls = (race["surface"], round(math.log(race["purse"] or 1e7) * 2), runners[0]["age"] == 2)
            times = sorted(r["time_s"] for r in runners if r["time_s"] and r["finish_pos"])
            level = None
            if len(times) >= 3:
                lead = float(np.mean(times[:3]))
                if self.par_n[key] >= 3:
                    par = self.par_sum[key] / self.par_n[key]
                    level = (lead - par) / race["distance"] * 1000
                    residuals[(race["course"], race["surface"])].append(
                        level - self.class_level.get(cls)
                    )
            prepared.append((race, runners, key, cls, times, level))
        variant = {k: float(np.median(v)) for k, v in residuals.items()}
        for race, runners, key, cls, times, level in prepared:
            v = variant.get((race["course"], race["surface"]), 0.0)
            par = self.par_sum[key] / self.par_n[key] if self.par_n[key] >= 3 else None
            band, date = dist_band(race["distance"]), pd.Timestamp(race["date"]).toordinal()
            wet, best = race["going"] in WET, times[0] if times else None
            field = len(runners)
            for r in runners:
                pos, p = r["finish_pos"], r["market_p"]
                won, placed = float(pos == 1), float(pos is not None and pos <= 3)
                rel = (pos - 1) / max(field - 1, 1) if pos else 1.0
                speed = behind = None
                if r["time_s"] and pos and best:
                    behind = min(r["time_s"] - best, 6.0)
                    if par is not None:
                        raw = (r["time_s"] - par) / race["distance"] * 1000 - v
                        speed = float(np.clip(-raw, -5, 5))
                first = next((r[c] for c in ("corner1", "corner2", "corner3", "corner4") if r[c]), None)
                self.horse[r["horse_id"]].append(
                    {
                        "date": date, "speed": speed, "behind": behind if behind is not None else 6.0,
                        "finish_rel": rel, "mkt": math.log(p) if p else None,
                        "beat_mkt": won - (p or 0), "surface": race["surface"], "band": band,
                        "distance": race["distance"], "purse": race["purse"] or 1e7, "wet": wet,
                        "course": race["course"], "carried": r["carried"], "jockey": r["jockey"],
                        "early": (first - 1) / max(field - 1, 1) if first else None,
                    }
                )
                c = self.career[r["horse_id"]]
                c[0] += 1
                c[1] += int(won)
                c[2] += int(placed)
                if p:
                    self.jockey.add(r["jockey"], won, p)
                    self.jockey_course.add((r["jockey"], race["course"], race["surface"]), won, p)
                    self.trainer.add(r["trainer"], won, p)
                    self.combo.add((r["jockey"], r["trainer"]), won, p)
                    self.sire.add((r["sire"], race["surface"], band), won, p)
                    if wet:
                        self.sire.add((r["sire"], race["surface"], "wet"), won, p)
                    self.damsire.add((r["damsire"], race["surface"]), won, p)
                    self.draw.add(
                        (race["course"], race["surface"], race["distance"], _gate_zone(r["horse_no"], field)),
                        won - p,
                    )
            if times:
                lead = float(np.mean(times[:3]))
                self.par_sum[key] += lead - v * race["distance"] / 1000
                self.par_n[key] += 1
                if level is not None:
                    self.class_level.add(cls, level - v)


def _gate_zone(no: int, size: int) -> int:
    return min(int((no - 1) / max(size, 1) * 4), 3)


def _mean(values) -> float:
    values = [v for v in values if v is not None and not math.isnan(v)]
    return float(np.mean(values)) if values else np.nan


def load(end: str | None = None, start: str | None = None) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """平地レースの表を返す。end より後、start より前の日付は読み込み時点で捨てる。"""
    races = pd.read_parquet(DATA_DIR / "races.parquet")
    runners = pd.read_parquet(DATA_DIR / "runners.parquet")
    payouts = pd.read_parquet(DATA_DIR / "payouts.parquet")
    if end:
        races = races[races["date"] <= end]
    if start:
        races = races[races["date"] >= start]
    races = races[~races["jump"]]
    keep = set(races["race_id"])
    runners = runners[runners["race_id"].isin(keep)]
    # 取消・除外は確定オッズが付かない。出走しなかった馬として除く（返還扱い）。
    runners = runners[runners["odds"].notna() & (runners["odds"] > 0)].copy()
    inverse = 1 / runners["odds"]
    runners["market_p"] = inverse / inverse.groupby(runners["race_id"]).transform("sum")
    return races.sort_values("race_id"), runners, payouts[payouts["race_id"].isin(keep)]


def build(races: pd.DataFrame, runners: pd.DataFrame, wanted: set | None = None) -> tuple[pd.DataFrame, State]:
    """wanted を渡すと、そのレースの行だけを作る。成績の積み上げは全レースで行うので、値は変わらない。"""
    state, rows = State(), []
    clean = runners.astype(object).where(runners.notna(), None)
    by_race = {k: g.to_dict("records") for k, g in clean.groupby("race_id")}
    for _, day in races.astype(object).where(races.notna(), None).groupby("date", sort=True):
        card = [(r, by_race[r["race_id"]]) for r in day.to_dict("records") if r["race_id"] in by_race]
        for race, entries in card:
            if wanted is None or race["race_id"] in wanted:
                rows.extend(state.features(race, entries))
        state.update_day(card)
    frame = pd.DataFrame(rows)
    keep = ["race_id", "horse_no", "horse_id", "horse_name", "odds", "market_p", "popularity", "finish_pos", "jockey"]
    names = runners[keep].rename(columns={"jockey": "jockey_name"})
    frame = frame.merge(names, on=["race_id", "horse_no"], how="left", validate="1:1")
    return frame.merge(races[["race_id", "date", "course", "race_no"]], on="race_id"), state


ID_COLUMNS = {
    "race_id", "horse_no", "horse_id", "horse_name", "odds", "market_p", "popularity",
    "finish_pos", "jockey_name", "date", "course", "race_no",
}


def columns(frame: pd.DataFrame) -> list[str]:
    return [c for c in frame.columns if c not in ID_COLUMNS]


# 画面で「なぜ」を説明するときのまとまり。先頭一致で割り当てる。
REASONS = {
    "近走の速さ": ("speed_",),
    "近走の着順": ("behind_", "finish_", "win_rate", "top3_rate"),
    "これまでの人気": ("mkt_", "beat_mkt"),
    "騎手": ("jockey", "same_jockey", "combo"),
    "調教師": ("trainer",),
    "血統": ("sire", "damsire"),
    "距離・馬場への適性": ("dist_change", "surface_change", "runs_surface", "wet_diff", "course_finish"),
    "枠・斤量・脚質": ("gate_rel", "carried", "draw_bias", "early_pos", "front_runners"),
    "間隔・年齢・格": (),
}


def reason_of(column: str) -> str:
    for name, prefixes in REASONS.items():
        if prefixes and column.startswith(prefixes):
            return name
    return "間隔・年齢・格"
