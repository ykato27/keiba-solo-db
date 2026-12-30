"""1つの四半期の予想モデルを学習する。GPUは要らない。Cloudflareの中では study.py が夜に動かし、手元でも同じように動く。

使い方: uv run python -m keiba.fit 2027Q1（先に keiba.table で features.parquet を作っておく）
それより前のレースだけで学習し、models/<四半期>/ に、予想（forecast.py）が読む形で保存する。成績は計算しない。

設定（spec）は model.yaml と同じ形。改良案（rivals.py）は、次の3つも変えられる。なければ、いまの予想と同じ計算になる。
    half_life  何年前のレースの重みを半分にするか
    drop       見ないことにするデータのまとまり（why.py の名前）
    share      木とネットを合わせるときの、木の割合（forecast.py が使う）
"""

import json
import os
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
import yaml

from keiba import model, table
from keiba.paths import DATA_DIR, ROOT

THREADS = int(os.environ.get("KEIBA_WORKERS", 4))


def base() -> dict:
    return yaml.safe_load((ROOT / "keiba" / "model.yaml").read_text())


def columns(frame: pd.DataFrame, spec: dict) -> list[str]:
    from keiba import why  # why は rivals を通してここを読むので、使うときだけ読む

    return [c for c in table.columns(frame) if not spec.get("drop") or c in table.MARKET or why.group_of(c) != spec["drop"]]


def ages(ids: np.ndarray, half_life: float | None) -> np.ndarray | None:
    """レースごとの重みを、馬の行に付けたもの。平均は1。"""
    if not half_life:
        return None
    day = pd.to_datetime(pd.Series(ids).str[:8]).to_numpy()
    w = 0.5 ** ((day.max() - day) / np.timedelta64(1, "D") / 365.25 / half_life)
    return w / w.mean()


def past(frame: pd.DataFrame, spec: dict, quarter: str) -> tuple:
    """学習に使う行だけを取り出したもの。オッズの評価のべき補正は、それより前の全レースから決める。"""
    if (frame["quarter"] >= quarter).any():
        raise ValueError("学習する四半期より後のレースが混ざっている")
    b, names = table.market_power(frame, np.ones(len(frame), bool)), columns(frame, spec)
    rows = frame[frame["quarter"] >= spec["learn_from"]].reset_index(drop=True)
    return b, names, rows, b * rows["log_market"].to_numpy(), ages(rows["race_id"].to_numpy(), spec.get("half_life"))


def tree(frame: pd.DataFrame, spec: dict, quarter: str, out: Path) -> None:
    import lightgbm as lgb  # torch と同じ処理では動かさない（net.py の説明を参照）

    b, names, rows, offset, weight = past(frame, spec, quarter)
    ids = rows["race_id"].to_numpy()
    starts = model.group_index(ids)
    y = (rows["finish_pos"].to_numpy(float) == 1).astype(float)
    w = np.repeat(np.add.reduceat(y, starts), np.diff(np.append(starts, len(y)))) == 1  # 同着で1着が1頭でないレースは学習に使わない
    w = w.astype(float) if weight is None else w * weight

    def objective(score, _):
        p = model.softmax(score + offset, starts)
        return (p - y) * w, np.maximum(p * (1 - p) * w, 1e-6)

    params = {**spec["tree"]["params"], "verbose": -1, "num_threads": THREADS}
    data = lgb.Dataset(rows[names].to_numpy(np.float32), label=y, params=params, free_raw_data=True)
    for seed in spec["tree"]["seeds"]:
        lgb.train({**params, "objective": objective, "seed": seed}, data, spec["tree"]["rounds"]).save_model(out / f"tree_{seed}.txt")
        print(time.strftime("%H:%M:%S"), "木", seed, flush=True)
    (out / "meta.json").write_text(json.dumps({"quarter": quarter, "market_power": b, "last_race": str(ids.max()), "columns": names, "spec": spec}, ensure_ascii=False))


def nets(frame: pd.DataFrame, spec: dict, quarter: str, out: Path) -> None:
    import torch

    from keiba import net

    torch.set_num_threads(THREADS)
    _, names, rows, offset, weight = past(frame, spec, quarter)
    X, ids, when = rows[names].to_numpy(np.float32), rows["race_id"].to_numpy(), rows["quarter"].to_numpy()
    stop = sorted(set(when))[-spec["net"]["stop_quarters"]]
    mean, std, flags = net.scaler(X)
    np.savez(out / "scale.npz", mean=mean, std=std, flags=flags)
    data, _, one = net.pack(net.apply_scale(X, mean, std, flags), offset, rows["finish_pos"].to_numpy(float), ids)
    first = np.unique(ids, return_index=True)[1]
    learn, check = (torch.nonzero(torch.as_tensor(w, device=net.D) & one).squeeze(1) for w in (when[first] < stop, when[first] >= stop))
    heavy = None if weight is None else torch.as_tensor(weight[first], dtype=torch.float32, device=net.D)
    saved = {}
    for kind in spec["net"]["kinds"]:
        for seed in spec["net"]["seeds"]:
            saved |= {f"{kind}_{seed}/{k}": v.cpu().numpy() for k, v in net.train(kind, data, learn, check, seed, heavy).state_dict().items()}
        print(time.strftime("%H:%M:%S"), "ネット", kind, flush=True)
    np.savez(out / "nets.npz", **saved)


def load(folder: Path) -> pd.DataFrame:
    """study.py が四半期ごとに貯めた特徴量。フォルダでなければ、1つの表として読む。"""
    parts = sorted(folder.glob("*.parquet")) if folder.is_dir() else [folder]
    return pd.concat([pd.read_parquet(p) for p in parts], ignore_index=True).sort_values(table.KEYS).reset_index(drop=True)


def run(features: Path, spec: dict, quarter: str, out: Path) -> None:
    """木とネットを、別の処理で順に学習する。"""
    out.mkdir(parents=True, exist_ok=True)
    (out / "spec.json").write_text(json.dumps(spec))
    for part in ("tree", "nets"):
        subprocess.run([sys.executable, "-m", "keiba.fit", part, str(features), quarter, str(out)], cwd=ROOT, check=True)
    (out / "spec.json").unlink()


def main(*args: str) -> None:
    if len(args) == 1:
        return run(table.CACHE, base(), args[0], DATA_DIR / "models" / args[0])
    part, features, quarter, out = args
    frame = load(Path(features))
    {"tree": tree, "nets": nets}[part](frame[frame["quarter"] < quarter].reset_index(drop=True), json.loads((Path(out) / "spec.json").read_text()), quarter, Path(out))


if __name__ == "__main__":
    main(*sys.argv[1:])
