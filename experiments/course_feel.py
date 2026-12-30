"""競馬場ごとの過去の着順で「得意」「苦手」に見える馬は、サイトの予想より勝っているか。自分の補正の幅（web/tune.js の STEP）を決めるための集計。

予想を選ぶためには使わない。使う期間は、すでに何度も使った 2024-04〜2025-12 だけ。
動かし方: KEIBA_DATA_DIR に races・runners と、improve5.py が作る improve5_dev.parquet を置いて `uv run python -m experiments.course_feel`
"""
import numpy as np
import pandas as pd

from keiba.paths import DATA_DIR

MOST, FEW = .2, 2  # 3着内率の差と、比べるのに要る出走の数


def main() -> None:
    pred = pd.read_parquet(DATA_DIR / "improve5_dev.parquet", columns=["race_id", "horse_no", "finish_pos", "base"])
    races = pd.read_parquet(DATA_DIR / "races.parquet", columns=["race_id", "date", "course", "jump"])
    runs = pd.read_parquet(DATA_DIR / "runners.parquet", columns=["race_id", "horse_no", "horse_id", "finish_pos"])
    runs = runs[runs["finish_pos"].notna()].merge(races[~races["jump"].astype(bool)], on="race_id").sort_values(["date", "race_id"])
    runs["top3"] = (runs["finish_pos"] <= 3).astype(float)

    def before(keys: list[str]) -> tuple[pd.Series, pd.Series]:  # そのレースより前の、出走の数と3着以内の数
        group = runs.groupby(keys)
        return group.cumcount(), group["top3"].cumsum() - runs["top3"]

    runs["n"], runs["k"] = before(["horse_id", "course"])
    total, top = before(["horse_id"])
    runs["m"], runs["j"] = total - runs["n"], top - runs["k"]
    rows = pred.merge(runs[["race_id", "horse_no", "n", "k", "m", "j"]], on=["race_id", "horse_no"])
    gap, enough = (rows["k"] + 1) / (rows["n"] + 4) - (rows["j"] + 1) / (rows["m"] + 4), (rows["n"] >= FEW) & (rows["m"] >= FEW)
    print(f"{len(rows):,}頭")
    for name, keep in {"得意": enough & (gap >= MOST), "苦手": enough & (gap <= -MOST)}.items():
        part = rows[keep]
        won, expected = (part["finish_pos"] == 1).sum(), part["base"].sum()
        wide = 1.96 * np.sqrt((part["base"] * (1 - part["base"])).sum()) / expected
        print(f"{name} {len(part):,}頭 予想 {expected:.0f}勝 実際 {won}勝 ずれ {won / expected - 1:+.0%}（±{wide:.0%}）")


if __name__ == "__main__":
    main()
