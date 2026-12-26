"""保存したモデルで勝つ確率を計算する。学習はしない。"""

import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import lightgbm as lgb
import numpy as np
import pandas as pd

from keiba import model
from keiba.paths import DATA_DIR, ROOT

MODELS = DATA_DIR / "models"


def quarter_of(date: str) -> str:
    return str(pd.Period(date, "Q"))


def blend(market: np.ndarray, parts: list[np.ndarray], starts: np.ndarray) -> np.ndarray:
    """市場確率に、各予想の市場とのずれを同じ重みで足す。"""
    lm = np.log(market)
    return model.softmax(lm + sum(np.log(p) - lm for p in parts) / len(parts), starts)


def nets(folder: Path, spec: dict, X, offset, ids) -> np.ndarray:
    """ニューラルネットの予想。理由は net.py に書いたとおり、別の処理で動かす。"""
    with TemporaryDirectory() as tmp:
        given, answer = Path(tmp) / "in.npz", Path(tmp) / "out.npy"
        np.savez(given, folder=str(folder), spec=json.dumps(spec), X=X, offset=offset, ids=ids.astype(str))
        subprocess.run([sys.executable, "-m", "keiba.net", given, answer], check=True, cwd=ROOT)
        return np.load(answer)


def predict(frame: pd.DataFrame, folder) -> pd.DataFrame:
    """tree と net は部品の予想、p は両方を合わせた予想、edge はオッズの評価とのずれ。"""
    meta = json.loads((folder / "meta.json").read_text())
    if meta["last_race"] >= frame["race_id"].min():
        raise ValueError("学習に使ったレースを予想しようとしている")
    missing = set(meta["columns"]) - set(frame)
    if missing:
        raise ValueError(f"学習したときの列がない: {sorted(missing)[:5]}")
    X, ids, spec = frame[meta["columns"]].to_numpy(np.float32), frame["race_id"].to_numpy(), meta["spec"]
    starts, offset = model.group_index(ids), meta["market_power"] * frame["log_market"].to_numpy()
    market = model.softmax(offset, starts)
    trees = [model.softmax(lgb.Booster(model_file=folder / f"tree_{s}.txt").predict(X) + offset, starts) for s in spec["tree"]["seeds"]]
    tree, net = sum(trees) / len(trees), blend(market, list(nets(folder, spec["net"], X, offset, ids)), starts)
    p = blend(market, [tree, net], starts)
    return frame[["race_id", "horse_no", "odds"]].assign(p_market=market, tree=tree, net=net, p=p, edge=np.log(p / market))
