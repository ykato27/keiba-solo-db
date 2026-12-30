"""予想がどのデータに、どれだけ動かされているかを測る。画面の「AIは何を見ているか」に載せる数字を作る。

いまの設定（keiba/model.yaml）を変えずに、2024-04〜2025-12を四半期ごとに、それより前のレースだけで学習し直し、
学習に使っていないレースで keiba/why.py の計算をする。予想の設定を選ぶためには使わない。2026年は読まない。
勝った馬の「ずれ」の平均は、オッズだけの予想に比べた対数尤度の上積みと同じなので、上積みもデータのまとまりごとに分けられる。

使い方: uv run python -m experiments.influence tree / net / explain / report（この順に。四半期ごとに保存し、途中から続けられる）
"""

import json
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pandas as pd
import yaml

from keiba import forecast, light, model, table, why
from keiba.paths import DATA_DIR, ROOT

FIRST, END = "2024Q2", "2025-12-31"
SPEC = yaml.safe_load((ROOT / "keiba" / "model.yaml").read_text())
OUT, SAMPLE = DATA_DIR / "influence", 250  # 四半期ごとに、無作為に選ぶレースの数
WEB = ROOT / "web" / "influence.json"


def load() -> pd.DataFrame:
    frame = pd.read_parquet(table.CACHE)
    return frame[frame["date"] <= END].reset_index(drop=True)


def cut(frame: pd.DataFrame, q: str) -> tuple:
    quarter, b = frame["quarter"].to_numpy(), table.market_power(frame, (frame["quarter"] < q).to_numpy())
    d = frame[(quarter >= SPEC["learn_from"]) & (quarter < q)]
    return d, d[table.columns(frame)].to_numpy(np.float32), d["finish_pos"].to_numpy(float), d["race_id"].to_numpy(), b * d["log_market"].to_numpy(), b


def tree(frame: pd.DataFrame, q: str) -> None:
    import lightgbm as lgb  # torch と同じ処理では動かさない（net.py の説明を参照）

    d, X, fin, ids, offset, b = cut(frame, q)
    starts = model.group_index(ids)
    y = model.win_target(fin, starts)

    def objective(score, _):
        p = model.softmax(score + offset, starts)
        return p - y, np.maximum(p * (1 - p), 1e-6)

    params = {**SPEC["tree"]["params"], "verbose": -1, "num_threads": 4}
    data = lgb.Dataset(X, label=y, params=params, free_raw_data=False)
    for seed in SPEC["tree"]["seeds"]:
        lgb.train({**params, "objective": objective, "seed": seed}, data, SPEC["tree"]["rounds"]).save_model(OUT / q / f"tree_{seed}.txt")
    (OUT / q / "meta.json").write_text(json.dumps({"quarter": q, "market_power": b, "last_race": str(ids.max()), "columns": table.columns(frame), "spec": SPEC}))


def net(frame: pd.DataFrame, q: str) -> None:
    import torch

    from keiba import net as nets

    d, X, fin, ids, offset, _ = cut(frame, q)
    quarter = d["quarter"].to_numpy()
    stop = sorted(set(quarter))[-SPEC["net"]["stop_quarters"]]
    mean, std, flags = nets.scaler(X)
    np.savez(OUT / q / "scale.npz", mean=mean, std=std, flags=flags)
    data, (race, _), one = nets.pack(nets.apply_scale(X, mean, std, flags), offset, fin, ids)
    when = quarter[np.unique(race, return_index=True)[1]]
    learn, check = (torch.nonzero(torch.as_tensor(w, device=nets.D) & one).squeeze(1) for w in (when < stop, when >= stop))
    torch.save({f"{k}_{s}": nets.train(k, data, learn, check, s).state_dict() for k in SPEC["net"]["kinds"] for s in SPEC["net"]["seeds"]}, OUT / q / "nets.pt")
    light.convert(OUT / q)


def one(job: tuple) -> pd.DataFrame:
    return why.explain(*job)


def explain(frame: pd.DataFrame, q: str) -> None:
    d = frame[frame["quarter"] == q].reset_index(drop=True)
    forecast.predict(d, OUT / q)[[*table.KEYS, "p_market", "p", "edge"]].to_parquet(OUT / q / "pred.parquet", index=False)
    ids = np.sort(np.random.default_rng(7).choice(d["race_id"].unique(), SAMPLE, replace=False))
    with ProcessPoolExecutor(4) as pool:
        pd.concat(pool.map(one, [(d[d["race_id"].isin(p)], OUT / q) for p in np.array_split(ids, 8)])).to_parquet(OUT / q / "why.parquet", index=False)


def spread(values: np.ndarray, days: np.ndarray, times: int = 4000) -> list[float]:
    """開催日ごとに選び直した、平均の95%の範囲。"""
    _, code = np.unique(days, return_inverse=True)
    total, n = np.bincount(code, values), np.bincount(code)
    pick = np.random.default_rng(7).integers(0, len(n), (times, len(n)))
    return np.percentile(total[pick].sum(1) / n[pick].sum(1), [2.5, 97.5]).tolist()


def report(frame: pd.DataFrame, quarters: list[str]) -> None:
    pred = pd.concat([pd.read_parquet(OUT / q / "pred.parquet") for q in quarters]).merge(frame[[*table.KEYS, "date", "finish_pos"]], on=table.KEYS)
    made = pred.merge(pd.concat([pd.read_parquet(OUT / q / "why.parquet") for q in quarters]), on=table.KEYS)
    parts, won, sure = made[why.COLUMNS].to_numpy(), (made["finish_pos"] == 1).to_numpy(), (pred["finish_pos"] == 1).to_numpy()
    top = made[(made["p"] >= .05).to_numpy()]  # 勝つ見込みのほとんどない馬の比は大きく揺れるので、5%以上の馬で見る
    out = {
        "races": int(pred["race_id"].nunique()), "sample": int(made["race_id"].nunique()), "horses": int(len(made)), "period": [str(pred["date"].min()), str(pred["date"].max())],
        "shift": np.round(np.percentile(np.abs(np.expm1(top["edge"])), [50, 90]), 4).tolist(),
        "same_favorite": round(float((pred.loc[pred.groupby("race_id")["p"].idxmax()].index == pred.loc[pred.groupby("race_id")["p_market"].idxmax()].index).mean()), 4) if pred.index.is_unique else None,
        "gain": round(float(pred.loc[sure, "edge"].mean()), 5), "gain_ci": np.round(spread(pred.loc[sure, "edge"].to_numpy(), pred.loc[sure, "date"].to_numpy()), 5).tolist(),
        "sample_gain": round(float(made.loc[won, "edge"].mean()), 5),
        "hit": {"model": round(float((pred.loc[pred.groupby("race_id")["p"].idxmax(), "finish_pos"] == 1).mean()), 4), "market": round(float((pred.loc[pred.groupby("race_id")["p_market"].idxmax(), "finish_pos"] == 1).mean()), 4)},
        "groups": {g: {"move": round(float(np.expm1(np.abs(parts[:, i])).mean()), 4), "big": round(float(np.expm1(np.percentile(np.abs(parts[:, i]), 90))), 4), "first": round(float((np.abs(parts).argmax(1) == i).mean()), 4),
                       "gain": round(float(parts[won, i].mean()), 5), "ci": np.round(spread(parts[won, i], made.loc[won, "date"].to_numpy()), 5).tolist(),
                       "columns": sum(why.group_of(c) == g for c in table.columns(frame))} for i, g in enumerate(why.GROUPS)},
    }
    WEB.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print(WEB.read_text())


def main(step: str) -> None:
    frame = load()
    quarters = sorted(q for q in set(frame["quarter"]) if q >= FIRST)
    if step == "report":
        return report(frame, quarters)
    done = {"tree": "meta.json", "net": "nets.npz", "explain": "why.parquet"}[step]
    for q in quarters:
        (OUT / q).mkdir(parents=True, exist_ok=True)
        if not (OUT / q / done).exists():
            {"tree": tree, "net": net, "explain": explain}[step](frame, q)
            print(step, q, flush=True)


if __name__ == "__main__":
    main(sys.argv[1])
