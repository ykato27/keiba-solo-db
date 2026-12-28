"""発走前のオッズで選んだ場合と、確定オッズで選んだ場合を比べる（issue #23）。決まりは timing.yaml、計算は timing.mjs。

使い方: uv run python -m experiments.timing（先に keiba.update results で、結果と画面用データを新しくする）
"""

import json
import subprocess

import pandas as pd

from keiba import backfill
from keiba.paths import ROOT

SINCE = "20261226"  # これより前の2026年は、最後の確認まで集計しない（plan.yaml）


def edges(past: pd.DataFrame) -> dict[str, dict[str, float]]:
    """確定オッズを入れて計算した予想のずれ。{レースの番号: {馬番: ずれ}}"""
    past = past[past["race_id"].str[:8] >= SINCE]
    return {rid: dict(zip(g["horse_no"].astype(int).astype(str), g["edge"].astype(float))) for rid, g in past.groupby("race_id")}


if __name__ == "__main__":
    late = edges(pd.read_parquet(backfill.OUT))
    subprocess.run(["node", "experiments/timing.mjs"], cwd=ROOT, input=json.dumps(late), text=True, check=True)
