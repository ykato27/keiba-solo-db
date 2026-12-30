"""画面が読むJSONを web/data に書き出す。JRAのデータを含むので、Gitには入れず、合言葉のある人にだけ見せる。

- index.json / day-*.json / horses-*.json: 2025年12月から今日までの全レース。発走前の予想（upcoming.py）があれば、それを優先する
- classic.json / classic-horses.json: 映像のある名レース（一覧は classics.json）
- data.json / course-*.json / sheet-*.json: 「データ」の画面が読む集計（stats.py）。失敗しても、ほかの書き出しは続ける
- 実績の集計用の record_input.json は手元のデータの置き場に作り、scripts/record.mjs が読む

2026年1月1日〜12月20日は、最後の確認に1回だけ使うために残してある。1レースずつの予想と結果は載せるが、まとめた成績は計算しない
（record_input.json に入れない）。馬主と生産者は個人名が多いので載せない。
使い方: uv run python -m keiba.export && node scripts/record.mjs
"""

import hashlib
import hmac
import json
import re
import secrets

import numpy as np
import pandas as pd

from keiba import graded, quiz, stats, table, why
from keiba.paths import DATA_DIR, ROOT
from keiba.upcoming import OUT as FORECASTS

WEB_DATA = ROOT / "web" / "data"
PRED, MODEL = DATA_DIR / "improve4_dev.parquet", "more"  # 検証した期間の予想（experiments/improve4.py）
SHOW_FROM, END = "2025-12-01", "2025-12-31"
PAST = DATA_DIR / "predictions_past.parquet"  # 終わったレースの予想（keiba/backfill.py）
CLASSICS = ("SATSUKI SHO", "OKA SHO", "YUSHUN HIMBA", "KIKUKA SHO")
RUNS = 10
CALENDAR = DATA_DIR / "calendar.json"  # 中央の開催日の一覧（YYYYMMDD）。更新のたびに取り直す
OPENING = ["2027-01-04"]  # 翌年の最初の開催日（JRAの発表）。取得元の日程には年内は翌年の分が載らないので、年末の「次の開催日」に使う。毎年1つ足す
LOOKS = DATA_DIR / "looks.json"  # 毛色と勝負服（keiba/looks.py）
FILMS = DATA_DIR / "films.json"  # 公式の映像（keiba/videos.py）
KEY = DATA_DIR / "stable.key"  # 馬主の番号を作る鍵。なくすと、仮の勝負服の色が変わるだけ
GOING = {"Firm": "良", "Good to Firm": "良", "Good": "稍重", "Yielding": "重", "Soft": "不良",
         "Standard": "良", "Muddy": "重", "Sloppy": "不良"}
SEX = {"C": "牡", "H": "牡", "F": "牝", "M": "牝", "G": "セ"}


def surface(s: str) -> str:
    return "芝" if s == "turf" else "ダート"


def forecasts() -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """レースごとに、発走より前に出した最後の予想と、そのときの出馬表。発走後に出した予想は使わない。"""
    races, runners, pred = [], [], []
    for path in sorted(FORECASTS.glob("2*/*.json"), reverse=True):
        card = json.loads(path.read_text())
        r = pd.DataFrame(card["races"])
        done = {i for x in races for i in x["race_id"]}
        r = r[(pd.to_datetime(r["date"] + " " + r["post_time"]) > pd.to_datetime(path.stem, format="%Y%m%d%H%M")) & ~r["race_id"].isin(done)]
        races.append(r)
        for out, frame in ((runners, pd.DataFrame(card["runners"])), (pred, pd.read_parquet(path.with_suffix(".parquet")))):
            out.append(frame[frame["race_id"].isin(set(r["race_id"]))])
    if not races:
        return pd.DataFrame(columns=["race_id", "date"]), pd.DataFrame(columns=["race_id", "horse_no"]), pd.DataFrame(columns=["race_id", "horse_no", "edge"])
    return tuple(pd.concat(x, ignore_index=True) for x in (races, runners, pred))


def reasons(pred: pd.DataFrame) -> list:
    """予想の理由（why.py）。まとまりごとのずれを、千分の一の単位の整数で並べる。付いていない予想は None。"""
    values = pred.reindex(columns=why.COLUMNS).to_numpy(float) * 1000
    return [None if np.isnan(v).any() else v.round().astype(int).tolist() for v in values]


def versions(pred: pd.DataFrame) -> list:
    """発走前に出した、案ごとの予想のずれ（rivals.py）。毎日の採点（scripts/forward.mjs）が比べるのに使う。改良案のない予想は None。"""
    names = [c for c in pred if c.startswith("e_")]
    rows = pred[names].to_numpy(float) if names else np.empty((len(pred), 0))
    return [{n[2:]: round(v, 4) for n, v in zip(names, row) if not np.isnan(v)} or None for row in rows]


def films() -> dict:
    return json.loads(FILMS.read_text()) if FILMS.exists() else {}


def load() -> tuple:
    races = pd.read_parquet(DATA_DIR / "races.parquet")
    races = races[~races["jump"].astype(bool)].set_index("race_id")
    runners = pd.read_parquet(DATA_DIR / "runners.parquet")
    races["out"] = runners[runners["odds"].isna()].groupby("race_id")["horse_no"].apply(lambda v: sorted(int(n) for n in v.dropna()))  # 取消・除外の馬。買った分が戻るので、途中でやめた馬と分ける
    runners = runners[runners["race_id"].isin(races.index) & runners["finish_pos"].notna() & (runners["odds"] > 0)].copy()
    runners["date"] = runners["race_id"].map(races["date"])
    runners["field"] = runners.groupby("race_id")["horse_no"].transform("size")
    runners["best"] = runners.groupby("race_id")["time_s"].transform("min")
    pred = pd.read_parquet(PRED, columns=["race_id", "horse_no", "p_market", MODEL])
    pred = pred[pred[MODEL].notna()]
    # オッズを入れ直しても計算し直せるよう、確率そのものではなく、オッズの評価とのずれを渡す
    pred["edge"] = np.log(pred[MODEL] / pred["p_market"])
    ahead, horses, fresh = forecasts()
    if races.loc[races.index.isin(set(pred["race_id"])), "date"].max() > END:
        raise SystemExit("集計に使う期間の外の予想が混ざっている")
    early = set(ahead["race_id"])  # 発走より前に予想を出したレース
    past = pd.read_parquet(PAST) if PAST.exists() else pred.iloc[:0]
    pred = pd.concat([p for p in (pred, past[~past["race_id"].isin(early)], fresh) if len(p)])
    pred["vs"] = versions(pred)
    if "mix" in pred:  # 画面に出すのは、改良案を混ぜた予想（rivals.py）。もとの予想は vs に残る
        pred["edge"] = pred["mix"].fillna(pred["edge"])
    pred["edge"] = pred["edge"].round(4)
    pred["why"] = reasons(pred)
    runners = runners.merge(pred[["race_id", "horse_no", "edge", "why", "vs"]], on=table.KEYS, how="left").sort_values(table.KEYS)
    ahead = ahead[~ahead["race_id"].isin(races.index)].set_index("race_id")  # 結果が出たレースは、結果の表の方を使う
    horses = horses[horses["race_id"].isin(ahead.index)].merge(pred[["race_id", "horse_no", "edge", "why", "vs"]], on=table.KEYS, how="left")
    payouts = pd.read_parquet(DATA_DIR / "payouts.parquet")
    payouts = payouts[payouts["race_id"].isin(races.index) & (payouts["bet"] != "bracket")]
    races["early"] = races.index.isin(early)
    races["film"] = races.index.map({k: v["id"] for k, v in films().items()})
    return races, runners, payouts, ahead, horses


def past_runs(history: pd.DataFrame, races: pd.DataFrame, date: str) -> list:
    """そのレースの前日までに走ったレース。新しい順。"""
    out = []
    for k in history[history["date"] < date].sort_values("date", ascending=False).itertuples():
        race, timed = races.loc[k.race_id], pd.notna(k.time_s)
        corners = [int(x) for x in (getattr(k, f"corner{i}", None) for i in (1, 2, 3, 4)) if pd.notna(x)] or [int(k.field // 2)]
        out.append([k.date, race["course"], int(race["race_no"]), surface(race["surface"]), int(race["distance"]), GOING[race["going"]], int(k.field),
                    int(k.finish_pos), int(k.popularity), float(k.odds), float(k.time_s) if timed else 0,
                    round(max(0, k.time_s - k.best), 1) if timed else 0, corners, k.jockey, float(k.carried)])
    return out


def stable_key() -> bytes:
    if not KEY.exists():
        KEY.touch(mode=0o600)
        KEY.write_bytes(secrets.token_bytes(32))
    return KEY.read_bytes()


def appearance(row, looks: dict, key: bytes) -> dict:
    """3Dの馬の見た目。馬主の名前は出さず、同じ馬主の馬に同じ仮の勝負服を着せるための番号だけを渡す。

    番号は手元の鍵がないと計算できないので、馬主の名簿と突き合わせても名前には戻せない。勝負服が分かる馬には付けない。
    """
    coat, silk = looks["coat"].get(str(row.horse_id)), looks["silk"].get(row.owner)
    kana = looks.get("name", {}).get(str(row.horse_id))
    return {**({"coat": coat} if coat else {}), **({"kana": kana} if kana else {}), **({"silk": silk} if silk else {"stable": hmac.new(key, str(row.owner).encode(), hashlib.sha256).hexdigest()[:8]})}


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


def cloth(title, condition="") -> str:
    """ゼッケンの色を決める、レースの格。重賞ではないオープン競走（リステッドを含む）は、文字が黄色になる。"""
    title = str(title or "").upper()
    if "(G1)" in title:
        return "ダービー" if "TOKYO YUSHUN" in title and "HIMBA" not in title else "クラシック" if any(k in title for k in CLASSICS) else "G1"
    return "G2" if "(G2)" in title else "G3" if "(G3)" in title else "一般" if not title.strip() else "OP" if "(L)" in title or not re.search("Allowance|Maiden|Newcomer", str(condition or "Allowance")) else "特別"


def card(race_id: str, race: pd.Series, entries: pd.DataFrame, pay: dict) -> dict:
    horses = [{"no": int(r.horse_no), "frame": int(r.frame_no), "name": r.horse_name, "sexAge": f"{SEX[r.sex]}{r.age}", "carried": float(r.carried),
               "jockey": r.jockey, "odds": float(r.odds), **({"finish": int(r.finish_pos)} if pd.notna(getattr(r, "finish_pos", None)) else {}), **({"edge": r.edge} if pd.notna(r.edge) else {}), **({"why": r.why} if isinstance(r.why, list) else {}), **({"vs": r.vs} if isinstance(r.vs, dict) else {})}
              for r in entries.itertuples()]
    ahead = {"asOf": race["as_of"], "asOfDay": race["as_of_day"], "goingFrom": race["going_from"] if isinstance(race["going_from"], str) else None} if "as_of" in race else {}
    return {"id": race_id, "date": race["date"], "course": race["course"], "no": int(race["race_no"]), "time": race["post_time"],
            "distance": int(race["distance"]), "surface": surface(race["surface"]), "going": GOING[race["going"]], "horses": horses, "pay": pay, "cloth": cloth(race["title"], race.get("condition")), **(dict(zip(("title", "grade"), named)) if (named := graded.japanese(race["title"])) else {}), **({"song": own} if (own := graded.song(race["title"])) else {}), **({"early": True} if race.get("early") else {}), **({"out": out} if isinstance(out := race.get("out"), list) and out else {}), **({"film": race["film"]} if isinstance(race.get("film"), str) else {}), **ahead}


def write(name: str, value) -> None:
    (WEB_DATA / f"{name}.json").write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False))


def coming(dates: list[str], last: str) -> list[str]:
    """画面に載せた最後の日より先の開催日。取得元の日程が翌年に届いたら、OPENING は使わない。"""
    return sorted(d for d in [*dates, *(d for d in OPENING if d > max(dates, default=""))] if d > last)[:12]


def numbers(races, runners, ahead, horses, days: list[str], looks: dict, only: set | None) -> None:
    """「データ」の集計。ここで失敗しても予想の公開は止めず、前に作った数字のまま続ける。"""
    stats.TROUBLE.clear()
    try:
        made: dict = {}
        if only is not None:  # 前に作れなかった日と、この集計を足す前の日も、一緒に作る
            only = only | {d for d in sorted(days, reverse=True)[:stats.SHEETS] if not (WEB_DATA / f"sheet-{d}.json").exists()}
        gone = stats.others(pd.read_parquet(DATA_DIR / "races.parquet", columns=["race_id", "date", "course", "race_no", "jump", "distance"]), pd.read_parquet(DATA_DIR / "runners.parquet", columns=["race_id", "horse_id", "finish_pos", "odds"]))
        stats.build(races, runners, ahead, horses, days, looks.get("name", {}), gone, made.__setitem__, only)
        for name, value in made.items():  # 途中で失敗したときに、新旧が混ざらないよう、最後にまとめて書く
            write(name, value)
    except Exception as e:
        stats.TROUBLE.append("データの集計に失敗した")
        print(f"データの集計に失敗した: {type(e).__name__}: {e}", flush=True)


def main(only: set | None = None) -> None:
    """only に開催日（YYYY-MM-DD）を渡すと、その日だけを書き直し、ほかの日と名レースは、いまあるものを残す。"""
    races, runners, payouts, ahead, horses = load()
    entries, history = dict(tuple(runners.groupby("race_id"))), dict(tuple(runners.groupby("horse_id")))
    entries |= dict(tuple(horses.groupby("race_id")))
    looks = json.loads(LOOKS.read_text()) if LOOKS.exists() else {"coat": {}, "silk": {}}
    key = stable_key()
    none = runners.iloc[:0]
    pays: dict = {}
    for race_id, bet, combo, paid in payouts[["race_id", "bet", "combo", "payout"]].itertuples(index=False):
        pays.setdefault(race_id, {}).setdefault(bet, {})[combo] = int(paid)

    def cards(ids) -> tuple[list, dict]:
        found, info = [], {}
        for race_id in ids:
            race = (ahead if race_id in ahead.index else races).loc[race_id]
            found.append(card(race_id, race, entries[race_id], pays.get(race_id, {})))
            for r in entries[race_id].itertuples():
                info[f"{race_id}/{r.horse_no}"] = horse_info(r, race, past_runs(history.get(r.horse_id, none), races, race["date"])) | appearance(r, looks, key)
        return found, info

    WEB_DATA.mkdir(parents=True, exist_ok=True)
    kept = set(runners.loc[runners["edge"].notna() & (runners["date"] > END), "race_id"]) | set(ahead.index)  # 予想があるレース
    known = pd.concat([races["date"], ahead["date"]])
    shown = known[(known.between(SHOW_FROM, END) | known.index.isin(kept)) & known.index.isin(set(entries))]
    days = sorted(shown.unique(), reverse=True)
    for date in days if only is None else [d for d in days if d in only]:
        found, info = cards(sorted(shown.index[shown == date]))
        write(f"day-{date}", found)
        write(f"horses-{date}", info)
    for old in WEB_DATA.glob("*-2*.json"):  # 載せなくなった日を残さない
        if old.stem.split("-", 1)[1] not in days:
            old.unlink()
    sets = quiz.pick(runners, races["title"], END)
    dates = [f"{d[:4]}-{d[4:6]}-{d[6:]}" for d in json.loads(CALENDAR.read_text())] if CALENDAR.exists() else []
    write("index", {"quiz": len(sets), "next": coming(dates, max(days)), "days": [{"date": d, **({"ahead": True} if d in set(ahead["date"]) else {})} for d in days]})
    numbers(races, runners, ahead, horses, days, looks, only)
    if only is not None:
        return print(f"{sorted(only)} を書き直した。全{len(days)}開催日")

    videos = json.loads((ROOT / "keiba" / "classics.json").read_text())
    videos |= {k: [v["name"], v["id"]] for k, v in films().items() if v["grade"] == "G1" and k in races.index and k not in videos}  # 新しいG1は自動で加わる
    found, info = cards(videos)
    write("classic", sorted(({**c, "name": videos[c["id"]][0], "video": videos[c["id"]][1]} for c in found), key=lambda c: c["date"], reverse=True))
    write("classic-horses", info)

    for k, ids in enumerate(sets):
        write(f"quiz{k}", quiz.slim(*cards(ids)))

    scored = runners[runners["edge"].notna() & (runners["date"] <= END)]
    dump = [{"d": g["date"].iloc[0], "no": g["horse_no"].astype(int).tolist(), "odds": g["odds"].tolist(), "edge": g["edge"].tolist(), "pay": pays[race_id]}
            for race_id, g in scored.groupby("race_id")]
    (DATA_DIR / "record_input.json").write_text(json.dumps(dump))
    print(f"{len(days)}開催日 {len(shown)}レース、名レース{len(videos)}、集計用{len(dump)}レース")


if __name__ == "__main__":
    main()
