"""能力モデル（オッズ不使用）と、市場確率との結合。

1. 能力モデル: LightGBM を「レース内で確率の合計が1になる」損失で学習する。
2. 結合: Benter (1994) の2段階法。p ∝ 能力^a × 市場^b の a, b を、
   能力モデルの学習に使っていない期間の予測だけで推定する。
3. 比較対象の市場確率も同じ期間でべき補正する（a=0 の場合に当たる）。
"""

import numpy as np
from scipy.optimize import minimize

PARAMS = {
    "learning_rate": 0.04, "num_leaves": 24, "min_data_in_leaf": 150, "lambda_l2": 10.0,
    "feature_fraction": 0.6, "bagging_fraction": 0.8, "bagging_freq": 1,
    "verbose": -1, "seed": 7, "num_threads": 8,
}
ROUNDS = 350


def group_index(race_ids: np.ndarray) -> np.ndarray:
    """連続して並んだレースの開始位置。"""
    return np.flatnonzero(np.r_[True, race_ids[1:] != race_ids[:-1]])


def softmax(score: np.ndarray, starts: np.ndarray) -> np.ndarray:
    sizes = np.diff(np.r_[starts, len(score)])
    top = np.repeat(np.maximum.reduceat(score, starts), sizes)
    e = np.exp(score - top)
    return e / np.repeat(np.add.reduceat(e, starts), sizes)


def win_target(finish: np.ndarray, starts: np.ndarray) -> np.ndarray:
    """1着=1。同着は等分する。"""
    y = (finish == 1).astype(float)
    sizes = np.diff(np.r_[starts, len(y)])
    total = np.repeat(np.add.reduceat(y, starts), sizes)
    return np.divide(y, total, out=np.zeros_like(y), where=total > 0)


def fit_ability(X, finish: np.ndarray, race_ids: np.ndarray, rounds: int = ROUNDS):
    import lightgbm as lgb  # net.py と同じ処理で読み込むと落ちるので、使うときだけ読む

    starts = group_index(race_ids)
    y = win_target(finish, starts)

    def objective(score, _):
        p = softmax(score, starts)
        return p - y, np.maximum(p * (1 - p), 1e-6)

    return lgb.train({**PARAMS, "objective": objective}, lgb.Dataset(X, label=y), rounds)


def fit_blend(log_ability, log_market, finish, race_ids, use_ability: bool = True) -> np.ndarray:
    starts = group_index(race_ids)
    y = win_target(finish, starts)

    def loss(w):
        a = w[0] if use_ability else 0.0
        p = softmax(a * log_ability + w[1] * log_market, starts)
        g = p - y
        grad = np.array([g @ log_ability if use_ability else 0.0, g @ log_market])
        return -(y * np.log(np.clip(p, 1e-12, 1))).sum(), grad

    result = minimize(loss, np.array([0.2 if use_ability else 0.0, 0.9]), jac=True, method="BFGS")
    return result.x


def blend(weights, log_ability, log_market, race_ids) -> np.ndarray:
    return softmax(weights[0] * log_ability + weights[1] * log_market, group_index(race_ids))
