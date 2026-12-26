"""「割安」と見た馬の見込みを控えめにする候補。決まりは discount.yaml。

使い方:
    uv run python -m experiments.discount fit      # 係数を1回だけ推定する（reports/discount.json）
    uv run python -m experiments.discount count    # これから走るレースの記録が、判定できる点数までたまったか
"""

import argparse
import json

import numpy as np
import pandas as pd
from scipy.optimize import minimize_scalar

from keiba import model
from keiba.paths import DATA_DIR, ROOT
from keiba.upcoming import OUT

REPORT = ROOT / "reports" / "discount.json"
NEED, MAX_ODDS = 1700, 50.0
BOUNDS = {"shrink_up": (0, 1), "disagree": (0, 3), "by_value": (0, 1)}


def adjusted(d: pd.DataFrame, name: str, k: float) -> np.ndarray:
    """d は p_market・tree・net・p・odds の列を持つ、レース順の表。直したあとの確率を返す。"""
    market = d["p_market"].to_numpy()
    edge, p = np.log(d["p"].to_numpy() / market), d["p"].to_numpy()
    if name == "shrink_up":
        new = np.where(edge > 0, edge * k, edge)
    elif name == "disagree":
        gap = np.abs(np.log(d["tree"].to_numpy() / d["net"].to_numpy()))
        new = np.where(edge > 0, np.maximum(edge - k * gap, 0), edge)
    else:
        new = edge - k * np.log(np.maximum(p * d["odds"].to_numpy(), 1))
    return model.softmax(np.log(market) + new, model.group_index(d["race_id"].to_numpy()))


def fit() -> None:
    if REPORT.exists():
        raise SystemExit("係数は推定済み。結果を見て推定し直さない")
    d = pd.read_parquet(DATA_DIR / "improve4_dev.parquet")
    d = d[d["more"].notna()].rename(columns={"more": "p", "more_tree": "tree", "more_net": "net"}).sort_values(["race_id", "horse_no"])
    won = (d["finish_pos"] == 1).to_numpy()
    out = {}
    for name, bounds in BOUNDS.items():
        out[name] = round(float(minimize_scalar(lambda k: -np.log(adjusted(d, name, k)[won]).sum(), bounds=bounds, method="bounded").x), 4)
    REPORT.write_text(json.dumps({"fitted_on": [d["date"].min(), d["date"].max()], "coefficients": out}, ensure_ascii=False, indent=1))
    print(out)


def count() -> None:
    days = [max(p.glob("*.parquet")) for p in sorted(OUT.glob("2*"))]
    d = pd.concat([pd.read_parquet(p) for p in days]) if days else pd.DataFrame({"p": [], "odds": []})
    n = int(((d["p"] * d["odds"] >= 1) & (d["odds"] < MAX_ODDS)).sum())
    print(f"{len(days)}開催日、対象{n}点。判定まであと{max(NEED - n, 0)}点")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("step", choices=["fit", "count"])
    {"fit": fit, "count": count}[parser.parse_args().step]()
