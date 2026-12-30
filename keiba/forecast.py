"""保存したモデルで勝つ確率を計算する。学習はしない。"""

import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import lightgbm as lgb
import numpy as np
import pandas as pd

from keiba import light, model
from keiba.paths import DATA_DIR, ROOT

MODELS = DATA_DIR / "models"


def quarter_of(date: str) -> str:
    return str(pd.Period(date, "Q"))


def ready_folders(home: Path, date: str, first_race: str) -> list[Path]:
    """その日の予想に使える、四半期ごとのモデル。古い順。"""
    return [f for f in sorted(home.glob("20*Q*")) if f.name <= quarter_of(date) and (f / "meta.json").exists() and json.loads((f / "meta.json").read_text())["last_race"] < first_race]


def folder_for(date: str, first_race: str) -> Path:
    """その日に使うモデル。その四半期のものがなければ、それより前のいちばん新しいもので続ける。

    四半期の初めは、夜の学習（study.py）が終わるまで1日ほどかかる。1つ前の四半期のモデルは、直近3か月の結果を学んでいないだけで、使える。
    """
    ready = ready_folders(MODELS, date, first_race)
    if not ready:
        raise SystemExit(f"{date} に使えるモデルがない。keiba.fit で学習する")
    if ready[-1].name != quarter_of(date):
        print(f"注意: {quarter_of(date)} のモデルがないので、{ready[-1].name} のモデルを使う", flush=True)
    return ready[-1]


def blend(market: np.ndarray, parts: list[np.ndarray], starts: np.ndarray, share: list[float] | None = None) -> np.ndarray:
    """市場確率に、各予想の市場とのずれを足す。share がなければ、同じ重みで足す。"""
    lm = np.log(market)
    if share is None:
        return model.softmax(lm + sum(np.log(p) - lm for p in parts) / len(parts), starts)
    return model.softmax(lm + sum(w * (np.log(p) - lm) for w, p in zip(share, parts)), starts)


def nets(folder: Path, spec: dict, offset, ids):
    """ニューラルネットの予想を返す関数。numpy 用に直した重みがあれば、それで計算する。なければ、net.py に書いた理由で別の処理で動かす。"""
    if (folder / "nets.npz").exists():
        return light.ready(folder, spec, offset, ids)

    def apart(X) -> np.ndarray:
        with TemporaryDirectory() as tmp:
            given, answer = Path(tmp) / "in.npz", Path(tmp) / "out.npy"
            np.savez(given, folder=str(folder), spec=json.dumps(spec), X=X, offset=offset, ids=ids.astype(str))
            subprocess.run([sys.executable, "-m", "keiba.net", given, answer], check=True, cwd=ROOT)
            return np.load(answer)

    return apart


def ready(frame: pd.DataFrame, folder: Path):
    """特徴量を渡すと予想を返す関数。モデルは1回だけ読み、同じレースを何度も計算できるようにする（why.py）。"""
    meta = json.loads((folder / "meta.json").read_text())
    ids, spec = frame["race_id"].to_numpy(), meta["spec"]
    starts, offset = model.group_index(ids), meta["market_power"] * frame["log_market"].to_numpy()
    market, boosters, net_of = model.softmax(offset, starts), [lgb.Booster(model_file=folder / f"tree_{s}.txt") for s in spec["tree"]["seeds"]], nets(folder, spec["net"], offset, ids)

    def answer(X: np.ndarray) -> dict[str, np.ndarray]:
        trees = [model.softmax(b.predict(X) + offset, starts) for b in boosters]
        tree, net = sum(trees) / len(trees), blend(market, list(net_of(X)), starts)
        p = blend(market, [tree, net], starts, None if spec.get("share") is None else [spec["share"], 1 - spec["share"]])
        return {"p_market": market, "tree": tree, "net": net, "p": p, "edge": np.log(p / market)}

    return answer


def predict(frame: pd.DataFrame, folder) -> pd.DataFrame:
    """tree と net は部品の予想、p は両方を合わせた予想、edge はオッズの評価とのずれ。"""
    meta = json.loads((folder / "meta.json").read_text())
    if meta["last_race"] >= frame["race_id"].min():
        raise ValueError("学習に使ったレースを予想しようとしている")
    missing = set(meta["columns"]) - set(frame)
    if missing:
        raise ValueError(f"学習したときの列がない: {sorted(missing)[:5]}")
    return frame[["race_id", "horse_no", "odds"]].assign(**ready(frame, folder)(frame[meta["columns"]].to_numpy(np.float32)))
