"""3Dのレース再現に使う、展開の実測値を web/data/pace.json に書き出す。2019〜2025年の結果だけを使い、2026年は使わない。

- par / laps: 競馬場・芝ダート・距離・馬場ごとの勝ちタイムと、200mごとのラップの中央値
- edge: 勝つ見込み（単勝オッズ）が同じ馬どうしで、4コーナーの位置が勝ちやすさをどれだけ変えたか。負なら前が有利
- crowd: 前に行く馬の割合が増えたときに、前の有利がどれだけ弱まるか
- place: 近走の位置取りから、序盤と4コーナーの位置を見積もる式とばらつき

使い方: uv run python -m keiba.pace
"""

import json

import numpy as np
import pandas as pd
from scipy.optimize import minimize

from keiba.export import GOING, WEB_DATA, surface
from keiba.paths import DATA_DIR

SPAN = ("2019-01-01", "2025-12-31")
FRONT = .25  # 近走の平均がこれより前なら「前に行く馬」


def band(distance: int) -> str:
    return "短" if distance <= 1400 else "中" if distance <= 1800 else "長"


def rate(position, field):
    return ((position - 1) / (field - 1)).clip(0, 1)


def fit(d: pd.DataFrame, columns: list[str]) -> tuple[np.ndarray, np.ndarray]:
    """レースごとの条件付きロジット。勝ち馬が選ばれる確率を最大にする。"""
    race, won, x = pd.factorize(d["race_id"])[0], (d["finish_pos"] == 1).to_numpy(), d[columns].to_numpy()

    def loss(b):
        z = x @ b
        top = np.full(race.max() + 1, -np.inf)
        np.maximum.at(top, race, z)
        e = np.exp(z - top[race])
        p = e / np.bincount(race, e)[race]
        return -np.log(p[won]).sum(), -(x[won].sum(0) - (x * p[:, None]).sum(0))

    found = minimize(loss, np.zeros(len(columns)), jac=True, method="BFGS")
    return found.x, np.sqrt(np.diag(found.hess_inv))


def table() -> tuple[pd.DataFrame, pd.DataFrame]:
    races = pd.read_parquet(DATA_DIR / "races.parquet")
    races = races[~races["jump"].astype(bool) & (races["date"] <= SPAN[1])].set_index("race_id")
    u = pd.read_parquet(DATA_DIR / "runners.parquet", columns=["race_id", "horse_no", "horse_id", "finish_pos", "odds", "corner1", "corner2", "corner3", "corner4", "time_s"])
    u = u[u["race_id"].isin(races.index) & u["finish_pos"].notna() & (u["odds"] > 0)]
    u = u.join(races[["date", "surface", "going", "distance", "course"]], on="race_id")
    u["field"] = u.groupby("race_id")["horse_no"].transform("size")
    u = u[u["field"] > 1].sort_values(["date", "race_id"])
    third = rate(u["corner3"].fillna(u["corner4"]).fillna(u["field"] // 2), u["field"])
    u["style"] = third.groupby(u["horse_id"]).transform(lambda v: v.shift().rolling(5, min_periods=1).mean())
    return races, u[(u["date"] >= SPAN[0]) & (u["field"] >= 8)].copy()


def main() -> None:
    races, u = table()
    u["early"] = rate(u[["corner1", "corner2", "corner3", "corner4"]].bfill(axis=1).iloc[:, 0], u["field"])
    u["late"] = rate(u["corner4"], u["field"])
    u = u[u["late"].notna()].copy()
    u["style"] = u["style"].fillna(.5)
    p = 1 / u["odds"]
    u["lp"] = np.log(p / p.groupby(u["race_id"]).transform("sum"))

    def line(y, columns):
        x = np.c_[np.ones(len(u)), u[columns]]
        b = np.linalg.lstsq(x, u[y], rcond=None)[0]
        return [*np.round(b, 4).tolist(), round(float((u[y] - x @ b).std()), 4)], x @ b

    early, _ = line("early", ["style", "lp"])
    late, _ = line("late", ["early", "lp"])
    _, expected = line("late", ["style", "lp"])
    u["surprise"] = u["late"] - expected  # 近走から見込んだ位置とのずれ
    front = (u["style"] < FRONT).groupby(u["race_id"]).transform("mean")
    u["kind"], u["going"], u["band"] = u["surface"].map(surface), u["going"].map(GOING), u["distance"].map(band)
    edge, crowd, note = {}, {}, {}
    for kind, d in u.groupby("kind"):
        d = d.assign(crowd=d["surprise"] * (front.loc[d.index] - front.mean()))
        b, _ = fit(d, ["lp", "surprise", "crowd"])
        crowd[kind] = round(float(b[2]), 2)
        for (length, wet), q in d.groupby(["band", d["going"].map({"良": "良", "稍重": "稍重", "重": "重", "不良": "重"})]):
            (_, got), (_, se) = fit(q, ["lp", "surprise"])
            # レースの少ない条件は、芝・ダート全体の値へ寄せる
            w = 1 / se**2 / (1 / se**2 + 1 / .3**2)
            edge[f"{kind}/{length}/{wet}"] = round(float(w * got + (1 - w) * b[1]), 2)
            note[f"{kind}/{length}/{wet}"] = [int(q["race_id"].nunique()), round(float(got), 2), round(float(se), 2)]
    won = u[u["finish_pos"] == 1].drop_duplicates("race_id").set_index("race_id")
    laps = pd.read_parquet(DATA_DIR / "laps.parquet").set_index("race_id")["laps"]
    par, shape = {}, {}
    for (course, kind, distance), d in won.groupby(["course", "kind", "distance"]):
        key = f"{course}/{kind}/{distance}"
        par[key] = {g: round(float(v), 1) for g, v in d.groupby("going")["time_s"].median().items()}
        rows = [x for x in laps.reindex(d.index).dropna() if len(x) == int(np.ceil(distance / 200))]
        if len(rows) >= 5:
            shape[key] = np.round(np.median(np.array(rows, float), axis=0), 2).tolist()
    WEB_DATA.mkdir(parents=True, exist_ok=True)
    (WEB_DATA / "pace.json").write_text(json.dumps({"front": round(float(front.mean()), 3), "early": early, "late": late, "edge": edge, "crowd": crowd, "par": par, "laps": shape}, ensure_ascii=False, separators=(",", ":")))
    print("early", early, "late", late, "crowd", crowd, "front", round(front.mean(), 3))
    for k, v in note.items():
        print(k, f"{v[0]}レース 実測{v[1]}±{v[2]} 採用{edge[k]}")
    print(len(par), "コース", list(par.items())[:2], list(shape.items())[:2])


if __name__ == "__main__":
    main()
