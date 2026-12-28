"""終わったレースの予想を作る。それぞれの四半期より前のレースだけで学習したモデルを使う。

- 使うのは、前日までの成績と確定オッズ。発走前に出した予想があるレースは、そちらを画面に載せる（export.py）。
- 2026年1月1日〜12月20日は、最後の確認に1回だけ使うために残してある期間。画面で1レースずつ見られるように予想は作るが、
  着順や払戻と比べて成績を集計することは、ここでも、ほかのどこでもしない（experiments/plan.yaml）。

使い方: uv run python -m keiba.backfill（features.parquet を作り直したあとに動かす）
"""

import pandas as pd

from keiba import forecast, table
from keiba.paths import DATA_DIR

OUT = DATA_DIR / "predictions_past.parquet"
SINCE = "2026-01-01"  # これより前は、検証した期間の予想（improve4_dev.parquet）がある


def main() -> None:
    add(pd.read_parquet(table.CACHE))


def missing(races: pd.DataFrame) -> set:
    """予想をまだ作っていない、終わったレース。"""
    done = set(pd.read_parquet(OUT, columns=["race_id"])["race_id"]) if OUT.exists() else set()
    return set(races.loc[races["date"] >= SINCE, "race_id"]) - done


def add(frame: pd.DataFrame) -> None:
    frame = frame[frame["date"] >= SINCE].reset_index(drop=True)
    done = pd.read_parquet(OUT) if OUT.exists() else pd.DataFrame(columns=["race_id"])
    frame = frame[~frame["race_id"].isin(set(done["race_id"]))]
    parts = [done] if len(done) else []
    for quarter, rows in frame.groupby("quarter"):
        folder = forecast.folder_for(rows["date"].min(), rows["race_id"].min())
        parts.append(forecast.predict(rows.reset_index(drop=True), folder)[["race_id", "horse_no", "p_market", "edge"]].assign(model=folder.name))
        print(f"{quarter} {rows['race_id'].nunique()}レース（{folder.name} のモデル）", flush=True)
    if len(parts) > bool(len(done)):
        pd.concat(parts, ignore_index=True).to_parquet(OUT, index=False)


if __name__ == "__main__":
    main()
