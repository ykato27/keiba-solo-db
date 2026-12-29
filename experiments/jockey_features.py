"""騎手と馬の相性、騎手の調子と乗り方を特徴量にする（5回目の改良の候補。条件は jockey.yaml）。

いまの予想に入っている騎手の情報（全体・コース・距離・調教師との組み合わせ、力の同時推定、同じ馬での勝ち負け）は作り直さず、足りない分だけを作る。
surprise.py と同じく、その日の全レースを計算してから、その日の結果を反映する。
"""

import math
from collections import defaultdict, deque

import numpy as np
import pandas as pd

from keiba import extra, surprise

FORM_DAYS = 45.0   # 騎手の調子を測る半減期（日）
RECENT = 60        # 騎乗数や、人気馬を任されている度合いを数える日数


class Fast(surprise.Shrunk):
    """古い結果を早く忘れる平均。騎手の調子に使う。"""

    def _w(self, day, last):
        return 0.5 ** ((day - last) / FORM_DAYS)

    def get(self, key, day):
        if key not in self.state:
            return 0.0
        total, n, last = self.state[key]
        w = self._w(day, last)
        return total * w / (n * w + self.prior)

    def add(self, key, day, value):
        total, n, last = self.state.get(key, (0.0, 0.0, day))
        w = self._w(day, last)
        self.state[key] = (total * w + value, n * w + 1, day)


def crowd(p: float) -> int:
    return 3 if p >= 0.25 else 2 if p >= 0.1 else 1 if p >= 0.04 else 0


# 名前: (縮める強さ, まとまりの作り方, 平均の種類)
GROUPS = {
    "pair": (2, lambda r, c: (r["horse_id"], r["jockey"]), surprise.Shrunk),
    "form": (20, lambda r, c: r["jockey"], Fast),
    "style": (40, lambda r, c: (r["jockey"], c["style"][r["horse_id"]]), surprise.Shrunk),
    "age": (40, lambda r, c: (r["jockey"], min(r["age"], 4), r["sex"] in ("F", "M")), surprise.Shrunk),
    "crowd": (40, lambda r, c: (r["jockey"], crowd(r["market_p"])), surprise.Shrunk),
    "grade": (40, lambda r, c: (r["jockey"], min(c["grade"], 4)), surprise.Shrunk),
    "sire": (30, lambda r, c: (r["jockey"], r["sire"]), surprise.Shrunk),
    "owner": (20, lambda r, c: (r["jockey"], r["owner"]), surprise.Shrunk),
    "switch": (40, lambda r, c: (r["trainer"], c["switch"][r["horse_id"]]), surprise.Shrunk),
}
PLAIN = ["pair_n", "pair_days", "pair_best", "pair_split", "won_before", "early", "early_fit", "early_n", "rides_day", "rides_recent", "days_off", "trust", "change"]
RELATIVE = [*(f"jk_{k}_{m}" for k in GROUPS for m in ("rank", "margin")), "jk_early", "jk_trust", "jk_change", "jk_pair_split"]


def first_corner(r: dict):
    return next((r[c] for c in ("corner1", "corner2", "corner3", "corner4") if r[c]), None)


def build(races: pd.DataFrame, runners: pd.DataFrame) -> pd.DataFrame:
    clean = runners.astype(object).where(runners.notna(), None)
    by_race = {k: g.to_dict("records") for k, g in clean.groupby("race_id")}
    tables = {(k, m): kind(prior) for k, (prior, _, kind) in GROUPS.items() for m in ("rank", "margin")}
    whole = surprise.Shrunk(40)                                  # 騎手の全体の力。乗り替わりの良し悪しに使う
    front = surprise.Shrunk(40)                                  # いつもの位置より前に出すか（負なら前）
    slope = {"rank": [0.0, 1e-9], "margin": [0.0, 1e-9]}
    last_day, early = {}, defaultdict(list)
    past = defaultdict(list)                                     # 馬ごとの (騎手, 日, 着順の割合, 勝ったか, 人気の割に走ったか)
    mounts = defaultdict(deque)                                  # 騎手ごとの (日, 支持率)
    rows = []
    for date, group in races.astype(object).where(races.notna(), None).groupby("date", sort=True):
        day = pd.Timestamp(date).toordinal()
        card = [(r, by_race[r["race_id"]]) for r in group.to_dict("records") if r["race_id"] in by_race]
        rides = defaultdict(int)
        for _, entries in card:
            for r in entries:
                rides[r["jockey"]] += 1
        learned = []
        for race, entries in card:
            c = surprise.context(race, entries, day, last_day, early)
            c["grade"] = extra.grade(race)
            c["switch"] = {r["horse_id"]: None if not past[r["horse_id"]] else past[r["horse_id"]][-1][0] != r["jockey"] for r in entries}
            keys = [{k: make(r, c) for k, (_, make, _) in GROUPS.items()} for r in entries]
            for r, key in zip(entries, keys):
                j, h = r["jockey"], past[r["horse_id"]]
                own, rest = [x for x in h if x[0] == j], [x for x in h if x[0] != j]
                while mounts[j] and mounts[j][0][0] < day - RECENT:
                    mounts[j].popleft()
                usual = float(np.mean(early[r["horse_id"]][-5:])) if early[r["horse_id"]] else np.nan
                lead = front.get(j, day)
                rows.append({
                    "race_id": race["race_id"], "horse_no": r["horse_no"],
                    **{f"jk_{k}_{m}": t.get(key[k], day) for (k, m), t in tables.items()},
                    "jk_pair_n": len(own), "jk_pair_days": min(day - own[-1][1], 800) if own else np.nan,
                    "jk_pair_best": min(x[2] for x in own) if own else np.nan,
                    # 同じ馬が、この騎手のときと、ほかの騎手のときで、どれだけ違うか。少ない回数は0へ寄せる
                    "jk_pair_split": (float(np.mean([x[4] for x in own]) - np.mean([x[4] for x in rest])) * len(own) * len(rest) / (len(own) * len(rest) + 2 * len(h))
                                      if own and rest else 0.0),
                    "jk_won_before": int(any(x[3] for x in own)) + int(any(x[3] for x in own) and h[-1][0] != j),
                    "jk_early": lead, "jk_early_n": min(front.state.get(j, (0, 0, 0))[1], 2000), "jk_early_fit": lead * (usual - 0.5) if usual == usual else 0.0,
                    "jk_rides_day": rides[j], "jk_rides_recent": len(mounts[j]), "jk_days_off": min(day - mounts[j][-1][0], RECENT) if mounts[j] else RECENT + 1,
                    "jk_trust": sum(math.log(x[1]) for x in mounts[j]) / (len(mounts[j]) + 10) if mounts[j] else np.nan,
                    "jk_change": whole.get(j, day) - whole.get(h[-1][0], day) if h else np.nan,
                })
            learned.append((race, entries, keys))
        for race, entries, keys in learned:
            shown = surprise.outcomes(race, entries, slope)
            for m, value in shown.items():
                for key, v in zip(keys, value):
                    if v is not None:
                        for k in GROUPS:
                            tables[k, m].add(key[k], day, v)
            size = max(len(entries) - 1, 1)
            for r, v in zip(entries, shown["rank"]):
                h, j, pos, corner = r["horse_id"], r["jockey"], r["finish_pos"], first_corner(r)
                if v is not None:
                    whole.add(j, day, v)
                if corner:
                    at = (corner - 1) / size
                    if early[h]:
                        front.add(j, day, at - float(np.mean(early[h][-5:])))
                    early[h].append(at)
                past[h].append((j, day, (pos - 1) / size if pos else 1.0, pos == 1, v or 0.0))
                mounts[j].append((day, r["market_p"]))
                last_day[h] = day
    frame = pd.DataFrame(rows)
    relative = frame[RELATIVE] - frame.groupby("race_id")[RELATIVE].transform("mean")
    frame = pd.concat([frame, relative.add_suffix("_rel")], axis=1)
    names = [c for c in frame if c.startswith("jk_")]
    frame[names] = frame[names].astype("float32")
    return frame
