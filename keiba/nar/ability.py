"""地方競馬の能力モデル。そのレースのオッズを見せずに、勝つ確率を学ぶ。Colab か Kaggle で動かす。

使い方: python -m keiba.nar.ability 2026-03-01 2026-06-01 ...
それぞれの日付より前のレースだけで学習し、その日から次の日付の前日まで（最後は終わりまで）を予想して ability.parquet に書く。成績は表示しない。
"""

import sys
import time

import lightgbm as lgb
import numpy as np
import pandas as pd

from keiba import model
from keiba.nar.parse import OUT
from keiba.nar.table import ID

LEARN_FROM = "2022-07-01"
PARAMS = {"learning_rate": 0.04, "num_leaves": 24, "min_data_in_leaf": 200, "lambda_l2": 20.0, "feature_fraction": 0.5, "bagging_fraction": 0.8, "bagging_freq": 1, "verbose": -1, "seed": 1}
ROUNDS = 500  # 中央の能力モデルと同じ考え方で、成績を見る前に決めた固定の回数


def columns(frame: pd.DataFrame) -> list[str]:
    """当日の馬体重は発走の1時間ほど前まで分からないので、朝の予想に使えない。学習にも入れない。"""
    return [c for c in frame if c not in ID and not c.startswith("n_weight")]


def fit(X, finish, race_ids, rounds: int = ROUNDS) -> lgb.Booster:
    starts = model.group_index(race_ids)
    y = model.win_target(finish, starts)

    def objective(score, _):
        p = model.softmax(score, starts)
        return p - y, np.maximum(p * (1 - p), 1e-6)

    return lgb.train({**PARAMS, "objective": objective}, lgb.Dataset(X, label=y, params=PARAMS), rounds)


def main(cuts: list[str]) -> None:
    frame = pd.read_parquet(OUT / "features.parquet").sort_values(["date", "race_id", "horse_no"]).reset_index(drop=True)
    names, dates = columns(frame), frame["date"].to_numpy()
    X, finish, ids = frame[names].to_numpy(np.float32), frame["finish_pos"].to_numpy(float), frame["race_id"].to_numpy()
    parts = []
    for cut, end in zip(cuts, [*cuts[1:], "9999"]):
        begun, past, ahead = time.time(), (dates >= LEARN_FROM) & (dates < cut), (dates >= cut) & (dates < end)
        booster = fit(X[past], finish[past], ids[past])
        booster.save_model(OUT / f"ability_{cut}.txt")
        parts.append(frame.loc[ahead, ["race_id", "horse_no", "date"]].assign(score=booster.predict(X[ahead]), cut=cut))
        print(cut, "学習", int(past.sum()), "行、予想", int(ahead.sum()), "行", f"{time.time() - begun:.0f}秒", flush=True)
    pd.concat(parts).to_parquet(OUT / "ability.parquet", index=False)


if __name__ == "__main__":
    main(sys.argv[1:])
