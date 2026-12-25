"""画面が読むJSONを web/data に書き出す。JRAのデータを含むので、Gitには入れず、合言葉のある人にだけ見せる。

- index.json / day-*.json / horses-*.json: 2025年12月の全レース
- classic.json / classic-horses.json: 映像のある名レース（一覧は classics.json）
- 実績の集計用の record_input.json は手元のデータの置き場に作り、scripts/record.mjs が読む

2026年は最後の確認用に残してあるので、載せない。馬主と生産者は個人名が多いので載せない。
使い方: uv run python -m keiba.export && node scripts/record.mjs
"""

import json

import numpy as np
import pandas as pd

from keiba.backtest import ROOT
from keiba.improve4 import PRED
from keiba.paths import DATA_DIR

WEB_DATA = ROOT / "web" / "data"
MODEL = "more"  # 4回目の改良で選んだ予想
SHOW_FROM, END = "2025-12-01", "2025-12-31"
RUNS = 10
GOING = {"Firm": "良", "Good to Firm": "良", "Good": "稍重", "Yielding": "重", "Soft": "不良",
         "Standard": "良", "Muddy": "重", "Sloppy": "不良"}
SEX = {"C": "牡", "H": "牡", "F": "牝", "M": "牝", "G": "セ"}


def surface(s: str) -> str:
    return "芝" if s == "turf" else "ダート"


def load() -> tuple:
    races = pd.read_parquet(DATA_DIR / "races.parquet")
    races = races[(races["date"] <= END) & ~races["jump"].astype(bool)].set_index("race_id")
    runners = pd.read_parquet(DATA_DIR / "runners.parquet")
    runners = runners[runners["race_id"].isin(races.index) & runners["finish_pos"].notna() & (runners["odds"] > 0)].copy()
    runners["date"] = runners["race_id"].map(races["date"])
    runners["field"] = runners.groupby("race_id")["horse_no"].transform("size")
    runners["best"] = runners.groupby("race_id")["time_s"].transform("min")
    pred = pd.read_parquet(PRED, columns=["race_id", "horse_no", "p_market", MODEL])
    pred = pred[pred[MODEL].notna()]
    # オッズを入れ直しても計算し直せるよう、確率そのものではなく、オッズの評価とのずれを渡す
    pred["edge"] = np.log(pred[MODEL] / pred["p_market"]).round(4)
    runners = runners.merge(pred[["race_id", "horse_no", "edge"]], on=["race_id", "horse_no"], how="left").sort_values(["race_id", "horse_no"])
    payouts = pd.read_parquet(DATA_DIR / "payouts.parquet")
    payouts = payouts[payouts["race_id"].isin(races.index) & (payouts["bet"] != "bracket")]
    return races, runners, payouts


def past_runs(history: pd.DataFrame, races: pd.DataFrame, date: str) -> list:
    """そのレースの前日までに走ったレース。新しい順。"""
    out = []
    for k in history[history["date"] < date].sort_values("date", ascending=False).itertuples():
        race, timed = races.loc[k.race_id], pd.notna(k.time_s)
        corners = [int(x) for x in (k.corner3, k.corner4) if pd.notna(x)] or [int(k.field // 2)]
        out.append([k.date, race["course"], int(race["race_no"]), surface(race["surface"]), int(race["distance"]), GOING[race["going"]], int(k.field),
                    int(k.finish_pos), int(k.popularity), float(k.odds), float(k.time_s) if timed else 0,
                    round(max(0, k.time_s - k.best), 1) if timed else 0, corners, k.jockey, float(k.carried)])
    return out


def horse_info(row, race: pd.Series, runs: list) -> dict:
    kind, wet = surface(race["surface"]), GOING[race["going"]] != "良"

    def record(keep) -> list:
        places = [r[7] for r in runs if keep(r)]
        return [places.count(1), places.count(2), places.count(3), sum(p > 3 for p in places)]

    return {
        "sire": row.sire, "dam": row.dam, "damsire": row.damsire, "trainer": row.trainer, "runs": runs[:RUNS],
        "rec": {"all": record(lambda r: True), "surf": record(lambda r: r[3] == kind),
                "dist": record(lambda r: r[3] == kind and abs(r[4] - race["distance"]) <= 200), "course": record(lambda r: r[1] == race["course"]),
                "going": record(lambda r: (r[5] != "良") == wet), "jockey": record(lambda r: r[13] == row.jockey)},
    }


def card(race_id: str, race: pd.Series, entries: pd.DataFrame, pay: dict) -> dict:
    horses = [{"no": int(r.horse_no), "frame": int(r.frame_no), "name": r.horse_name, "sexAge": f"{SEX[r.sex]}{r.age}", "carried": float(r.carried),
               "jockey": r.jockey, "odds": float(r.odds), "finish": int(r.finish_pos), **({"edge": r.edge} if pd.notna(r.edge) else {})}
              for r in entries.itertuples()]
    return {"id": race_id, "date": race["date"], "course": race["course"], "no": int(race["race_no"]), "time": race["post_time"],
            "distance": int(race["distance"]), "surface": surface(race["surface"]), "going": GOING[race["going"]], "horses": horses, "pay": pay}


def write(name: str, value) -> None:
    (WEB_DATA / f"{name}.json").write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False))


def main() -> None:
    races, runners, payouts = load()
    entries, history = dict(tuple(runners.groupby("race_id"))), dict(tuple(runners.groupby("horse_id")))
    pays: dict = {}
    for race_id, bet, combo, paid in payouts[["race_id", "bet", "combo", "payout"]].itertuples(index=False):
        pays.setdefault(race_id, {}).setdefault(bet, {})[combo] = int(paid)

    def cards(ids) -> tuple[list, dict]:
        found, info = [], {}
        for race_id in ids:
            race = races.loc[race_id]
            found.append(card(race_id, race, entries[race_id], pays[race_id]))
            for r in entries[race_id].itertuples():
                info[f"{race_id}/{r.horse_no}"] = horse_info(r, race, past_runs(history[r.horse_id], races, race["date"]))
        return found, info

    WEB_DATA.mkdir(parents=True, exist_ok=True)
    shown = races[(races["date"] >= SHOW_FROM) & races.index.isin(set(entries))]
    days = sorted(shown["date"].unique(), reverse=True)
    for date in days:
        found, info = cards(sorted(shown.index[shown["date"] == date]))
        write(f"day-{date}", found)
        write(f"horses-{date}", info)
    write("index", {"days": [{"date": d} for d in days]})

    videos = json.loads((ROOT / "keiba" / "classics.json").read_text())
    found, info = cards(videos)
    write("classic", sorted(({**c, "name": videos[c["id"]][0], "video": videos[c["id"]][1]} for c in found), key=lambda c: c["date"], reverse=True))
    write("classic-horses", info)

    scored = runners[runners["edge"].notna()]
    dump = [{"d": g["date"].iloc[0], "no": g["horse_no"].astype(int).tolist(), "odds": g["odds"].tolist(), "edge": g["edge"].tolist(), "pay": pays[race_id]}
            for race_id, g in scored.groupby("race_id")]
    (DATA_DIR / "record_input.json").write_text(json.dumps(dump))
    print(f"{len(days)}開催日 {len(shown)}レース、名レース{len(videos)}、集計用{len(dump)}レース")


if __name__ == "__main__":
    main()
