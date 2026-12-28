"""「腕だめし」の問題を選ぶ。1日5レースで、120日で一回りする。

- 使うのは、検証に使い終えた期間（2025年12月まで）のレースだけ。2026年は最後の確認に1回だけ使うので、
  成績を足し合わせられる形では画面に出さない
- 選び方は、結果も予想も見ずに、レースの条件と番号だけで決める。10頭以上が走り、全馬に予想があり、
  7割以上の馬に過去の成績がある、特別レース以上に限る。毎日の5問目は重賞にする
"""

import hashlib

import pandas as pd

DAYS, EACH, LEAST, KNOWN = 120, 5, 10, .7


def pick(runners: pd.DataFrame, titles: pd.Series, end: str) -> list[list[str]]:
    """runners は race_id・horse_id・date・edge の表、titles はレース番号ごとの名前。1日分ずつの、レース番号の一覧を返す。"""
    first = runners.groupby("horse_id")["date"].transform("min")
    past = runners.assign(known=runners["date"] > first)[runners["date"] <= end].groupby("race_id").agg(size=("edge", "size"), told=("edge", "count"), known=("known", "mean"))
    ready = past.index[(past["size"] >= LEAST) & (past["size"] == past["told"]) & (past["known"] >= KNOWN)]
    name = titles.reindex(ready).fillna("").str.strip()
    name = name[name != ""]
    order = sorted(name.index, key=lambda i: hashlib.sha256(f"quiz-{i}".encode()).hexdigest())
    big = [i for i in order if any(g in name[i].upper() for g in ("(G1)", "(G2)", "(G3)"))]
    rest = [i for i in order if i not in set(big)]
    return [rest[k * (EACH - 1) : (k + 1) * (EACH - 1)] + [big[k]] for k in range(min(DAYS, len(big), len(rest) // (EACH - 1)))]


def slim(found: list[dict], info: dict) -> dict:
    """問題に要る分だけを残す。近走は5つ、払戻は単勝だけ。"""
    keep = ("runs", "coat", "kana", "silk", "stable")
    return {"races": [{**r, "pay": {"win": r["pay"].get("win", {})}} for r in found],
            "horses": {k: {f: (v[f][:5] if f == "runs" else v[f]) for f in keep if f in v} for k, v in info.items()}}
