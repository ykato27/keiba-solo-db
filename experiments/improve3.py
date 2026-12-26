"""改良の3回目の比較。候補と選び方は plan.yaml に、結果を見る前に固定してある。学習は colab/ で行う。

使い方: uv run python -m experiments.improve3
"""

import json

import numpy as np
import pandas as pd
import yaml
from scipy.optimize import minimize

from experiments import backtest, improve
from keiba import features, model
from experiments.improve2 import PRED as ROUND2

PRED = features.DATA_DIR / "improve3_dev.parquet"
TREES = [f"tree{leaves}_{n}" for leaves in (8, 16) for n in (400, 800, 1600)]
NETS = ["net_mean", "net_attention"]


def blend(d: pd.DataFrame, columns: list[str], weights) -> np.ndarray:
    """市場確率に、各予測の市場とのずれ log(p/市場) を重みつきで足す。"""
    lm = np.log(d["p_market"].to_numpy())
    drift = sum(w * (np.log(d[c].to_numpy()) - lm) for c, w in zip(columns, weights))
    return model.softmax(lm + drift, model.group_index(d["race_id"].to_numpy()))


def fit_weights(d: pd.DataFrame, columns: list[str]) -> np.ndarray:
    won = (d["finish_pos"] == 1).to_numpy()
    loss = lambda w: -np.log(blend(d, columns, w)[won]).sum()  # noqa: E731
    return minimize(loss, [0.5] * len(columns), bounds=[(0, 3)] * len(columns), method="L-BFGS-B").x


def stacked(d: pd.DataFrame, columns: list[str]) -> tuple[np.ndarray, dict]:
    """重みを、それより前に判定した四半期だけから決める。最初の2四半期は半分ずつ。"""
    out, used, quarters = np.full(len(d), np.nan), {}, sorted(d["quarter"].unique())
    for i, q in enumerate(quarters):
        w = fit_weights(d[d["quarter"] < q], columns) if i >= 2 else np.full(len(columns), 1 / len(columns))
        now = (d["quarter"] == q).to_numpy()
        out[now] = blend(d[now], columns, w)
        used[q] = [round(float(x), 3) for x in w]
    return out, used


def main() -> None:
    plan = yaml.safe_load(backtest.PLAN_PATH.read_text())
    full = pd.read_parquet(ROUND2)[["race_id", "date", "quarter", "horse_no", "odds", "finish_pos", "p_market", "ridge_win_400"]]
    parts = [pd.concat([pd.read_parquet(f) for f in sorted((features.DATA_DIR / k).glob("2*.parquet"))]) for k in ("trees3", "nets3")]
    d = full[full["ridge_win_400"].notna()]
    for p in parts:
        d = d.merge(p, on=["race_id", "horse_no"], how="left", validate="1:1")
    assert d[TREES + NETS].notna().all().all(), "予測が欠けている"
    d["net_both"] = blend(d, NETS, [0.5, 0.5])
    tree = max(TREES, key=lambda c: improve.score(d, c, "p_market", plan)["gain"])
    d["half"] = blend(d, [tree, "net_both"], [0.5, 0.5])
    d["stacked"], weights = stacked(d, [tree, "net_both"])
    result = {"tree": tree, "weights": weights}
    names = [*TREES, *NETS, "half", "stacked"]
    for c in names:
        a, b = improve.score(d, c, "p_market", plan), improve.score(d, c, "ridge_win_400", plan)
        result[c] = {"over_market": a, "over_round2": b}
        print(f"{c:14s} 市場へ{a['gain']:+.5f} [{a['ci'][0]:+.5f},{a['ci'][1]:+.5f}]  2回目との差{b['gain']:+.5f} [{b['ci'][0]:+.5f},{b['ci'][1]:+.5f}]")
    result["chosen"] = max(names, key=lambda c: result[c]["over_market"]["gain"])
    print("木", tree, "重み", weights, "選んだ候補", result["chosen"])
    full.merge(d[["race_id", "horse_no", "net_both", *names]], on=["race_id", "horse_no"], how="left", validate="1:1").to_parquet(PRED)
    (backtest.ROOT / "reports" / "improve3_dev.json").write_text(json.dumps(result, ensure_ascii=False, indent=1, default=float))


if __name__ == "__main__":
    main()
