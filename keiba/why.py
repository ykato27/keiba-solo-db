"""1頭ごとに、予想がオッズの評価からずれた理由を、使ったデータのまとまりに分ける。画面の「この確率になった理由」に出す。

1. 使う列を GROUPS の10のまとまりに分ける。
2. あるまとまりを「見なかったこと」にするには、その列を、レースの出走馬の平均に置き換える（全頭が同じなら、差は付かない）。
3. まとまりを1つずつ足していき、足したときの変化を、足す順番を変えながら平均する（シャープレイ値の近似）。
   順番は20通り。4レースで、すべての組み合わせ（1,024通り）の答えと比べた差は、平均0.0006、最大0.0045だった（対数。0.01が約1%）。

分けた値（対数）の合計は、予想とオッズの評価とのずれ（edge）と必ず同じになる。予想そのものは変えない。
モデルが何に反応したかを示す値で、そのデータが勝ち負けの原因だという意味ではない。
"""

import json
import re
from collections import defaultdict
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

from keiba import forecast, rivals, table

# 上から順に当てはめる。画面の名前と説明は web/why.js にあり、並びは同じにする
GROUPS = {
    "odds": r"log_market|odds_rank|favorite|entropy|field$",
    "fit": r"dist_change|surface_change|runs_surface|wet|course_finish|distance|is_turf|speed_same|sp_horse_(surface|band|course|wet)|x_(kick|fade|course)_",
    "speed": r"speed_|behind_|finish_|win_rate|top3_rate|starts|x_(close|win_margin|stopped|moved)",
    "power": r"rate_(ability|surface)|ridge_(margin|surface)_horse",
    "crowd": r"mkt_|beat_mkt|rate_market|market_gap|ridge_market_horse|sp_horse_(rank|margin)|x_(place_support|attention)",
    "jockey": r"jockey|same_jockey|combo|sp_jockey|ridge_\w+_jockey|x_(horse_)?jockey",
    "stable": r"trainer|sp_(trainer|owner|breeder)|ridge_\w+_trainer|x_(trainer|owner|breeder)",
    "blood": r"sire|damsire|sp_(sire|damsire)|x_(siblings|damdam)",
    "run": r"gate_rel|draw_bias|early_pos|front_runners|sp_(draw|style)|pace_luck|x_bias_luck",
    "state": r"age|female|gelding|carried|days_off|class_change|log_purse|month|x_(grade|handicap|females_only|scratched_days|race_no|rain)",
}
COLUMNS = [f"why_{g}" for g in GROUPS]
ORDERS = 10  # 足す順番の数。逆の順番も使うので、この2倍になる
CHUNK = 40  # 一度に計算するレースの数


def group_of(column: str) -> str:
    return next(g for g, rule in GROUPS.items() if re.match(rule, column))


def weights(n: int) -> dict[int, np.ndarray]:
    """計算する組み合わせ（ビットが立っているまとまりを見る）と、その答えを各まとまりへ足す重み。順番ごとに、逆の順番も使う。"""
    rng, out = np.random.default_rng(7), defaultdict(lambda: np.zeros(n))
    for order in (rng.permutation(n) for _ in range(ORDERS)):
        for way in (order, order[::-1]):
            seen = 0
            for g in map(int, way):
                out[seen][g] -= 1 / (2 * ORDERS)
                seen |= 1 << g
                out[seen][g] += 1 / (2 * ORDERS)
    return out


def split(value, X: np.ndarray, plain: np.ndarray, groups: np.ndarray) -> np.ndarray:
    """value(X) を、列のまとまりごとの分け前に直す。plain は「見なかったこと」にしたときの値。"""
    n, out = groups.max() + 1, 0
    for k, w in weights(n).items():
        out = out + value(np.where(((k >> np.arange(n)) & 1)[groups] == 1, X, plain))[:, None] * w
    return out


def explain(frame: pd.DataFrame, folder: Path, use: list | None = None) -> pd.DataFrame:
    """馬ごとの why_ の列。合計は forecast.predict の edge と同じ。use（rivals.py の parts）を渡すと、混ぜた予想の mix と同じ。"""
    names, parts = json.loads((folder / "meta.json").read_text())["columns"], []
    groups = np.array([list(GROUPS).index(group_of(c)) for c in names])
    races = frame["race_id"].unique()
    for i in range(0, len(races), CHUNK):
        d = frame[frame["race_id"].isin(races[i:i + CHUNK])]
        X, plain = d[names].to_numpy(np.float32), d.groupby("race_id")[names].transform("mean").to_numpy(np.float32)
        edge = rivals.mixer(d, use or [("base", folder, 1.0)])[0]
        parts.append(d[table.KEYS].assign(**dict(zip(COLUMNS, split(edge, X, plain, groups).T))))
    return pd.concat(parts, ignore_index=True)


def attach(pred: pd.DataFrame, frame: pd.DataFrame, folder: Path, use: list | None = None) -> pd.DataFrame:
    """予想に理由を付ける。理由が作れなくても、予想は出す。"""
    try:
        begun, made = datetime.now(), explain(frame, folder, use)
        off = float((made.set_index(table.KEYS)[COLUMNS].sum(axis=1) - pred.set_index(table.KEYS)["mix" if "mix" in pred else "edge"]).abs().max())
        if not off < 1e-3:
            raise ValueError(f"合計が予想のずれと合わない（{off:.1e}）")
        print(f"理由を付けた {len(made)}頭 {(datetime.now() - begun).seconds}秒", flush=True)
        return pred.merge(made, on=table.KEYS, validate="1:1")
    except Exception as e:
        print(f"理由は付けずに進む: {type(e).__name__}: {e}", flush=True)
        return pred
