"""毎朝1回、地方競馬の月次ファイル（成績と、これから走るレースの出馬表）を取り、画面用のデータにする。cloud.py の朝の更新が動かす。

- 取るのは、その月の成績ファイル1つだけ（月の初めの日は、前の月の分も1回）。オッズは server/narday.js が直前に取る。
- 断られたら（403 / 429）、その日はやめる。2日続けて断られたら、人が確かめるまで取りにいかない。
- 画面に載せるのは直近30日分。成績は、近走を見せるために18か月分だけ持つ。
"""

import io
import json
import subprocess
import time
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

from keiba import export
from keiba.nar import fetch, parse
from keiba.paths import DATA_DIR

TABLES, LIVE, WEB = DATA_DIR / "nar" / "site", DATA_DIR / "nar" / "live", DATA_DIR / "nar" / "web"  # 保存場所に置くもの
SHOWN, KEPT, REFUSALS = 30, 550, 2  # 画面に載せる日数、成績を持つ日数、続けて断られたら止まる回数
NAMES = ("races", "runners", "payouts")


def due(manifest: dict, now: datetime) -> bool:
    state = manifest.get("nar")
    return state is not None and 6 <= now.hour < 12 and state.get("day") != f"{now:%Y-%m-%d}" and state.get("refused", 0) < REFUSALS


def months(now: datetime) -> list[str]:
    this = f"{now:%Y%m}"
    return [f"{now - timedelta(days=1):%Y%m}", this] if now.day == 1 else [this]


def take(month: str) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    body = fetch.get("race", type="monthly", k_year=month[:4], k_month=month[4:])
    races = parse.races_of(parse.read(io.BytesIO(body), "racelist"))
    return races, parse.runners_of(parse.read(io.BytesIO(body), "horselist"), races), parse.payouts_of(parse.read(io.BytesIO(body), "payback"))


def merge(new: tuple, month: str, since: str) -> None:
    """その月の分を、取り直したもので置き換える。古い分は捨てる。"""
    TABLES.mkdir(parents=True, exist_ok=True)
    for name, fresh in zip(NAMES, new):
        path = TABLES / f"{name}.parquet"
        old = pd.read_parquet(path) if path.exists() else fresh.iloc[:0]
        old = old[(old["race_id"].str[:6] != month) & (old["race_id"].str[:8] >= since)]
        parts = [d for d in (old, fresh.reindex(columns=old.columns) if len(old) else fresh) if len(d)]
        (pd.concat(parts, ignore_index=True) if parts else fresh).to_parquet(path, index=False)  # 月の初めは、払戻が1件もないことがある


def take_live(store, now: datetime) -> list[str]:
    """直前オッズの記録のうち、まだ持っていない日の分。"""
    LIVE.mkdir(parents=True, exist_ok=True)
    got = []
    for back in range(1, 8):
        day = f"{now - timedelta(days=back):%Y-%m-%d}"
        if (LIVE / f"{day}.json").exists():
            continue
        try:
            kept = json.loads(store.get(f"nar-odds/{day}"))
        except subprocess.CalledProcessError:
            continue
        for shots in kept["log"].values():  # 採点に使うのは単勝と、券種ごとの売れ方だけ。全部の組み合わせは大きいので残さない
            for shot in shots:
                shot.pop("pool", None)
        (LIVE / f"{day}.json").write_text(json.dumps(kept, separators=(",", ":")))
        got.append(day)
    return got


def last_odds(day: str) -> dict:
    """発走前の最後に取ったオッズ。{レースの番号: {win, share, asOf}}"""
    path = LIVE / f"{day}.json"
    if not path.exists():
        return {}
    return {rid: shots[-1] for rid, shots in json.loads(path.read_text())["log"].items() if shots}


def cards(day: str, races: pd.DataFrame, runners: pd.DataFrame, payouts: pd.DataFrame, history: dict) -> tuple[list, dict]:
    """1日分の出馬表（終わっていれば着順と払戻も）と、馬ごとの近走。形は中央（keiba/export.py）と同じ。"""
    found, info = [], {}
    pays: dict = {}
    seen = last_odds(day)
    ids = races.index[races["date"] == day]
    for rid, bet, combo, paid in payouts[payouts["race_id"].isin(ids)][["race_id", "bet", "combo", "payout"]].itertuples(index=False):
        pays.setdefault(rid, {}).setdefault(bet, {})[combo] = int(paid)
    for rid in sorted(ids):
        race, entries = races.loc[rid], runners[(runners["race_id"] == rid) & ~runners["scratched"]]
        out = sorted(int(n) for n in runners.loc[(runners["race_id"] == rid) & runners["scratched"], "horse_no"].dropna())  # 取消・除外の馬
        if len(entries) < 2:
            continue
        horses = [{"no": int(r.horse_no), "frame": int(r.frame_no), "name": r.horse_name, "sexAge": f"{export.SEX.get(r.sex, '')}{int(r.age)}", "carried": float(r.carried), "jockey": r.jockey,
                   **({"finish": int(r.finish_pos)} if pd.notna(r.finish_pos) else {})} for r in entries.itertuples()]
        found.append({"id": rid, "date": day, "course": race["course"], "no": int(race["race_no"]), "time": race["post_time"], "distance": int(race["distance"]), "surface": export.surface(race["surface"]),
                      "going": export.GOING[race["going"]], "title": race["title"] if isinstance(race["title"], str) else "", "horses": horses, "pay": pays.get(rid, {}), "nar": True, **({"out": out} if out else {}),
                      **({"last": {"asOf": f"{datetime.fromtimestamp(seen[rid]['at'] / 1000):%H:%M}", "odds": seen[rid]["win"], "share": seen[rid].get("share")}} if rid in seen else {})})
        for r in entries.itertuples():
            past = history.get(r.horse_id)
            info[f"{rid}/{r.horse_no}"] = export.horse_info(r, race, export.past_runs(past, races, day) if past is not None else [])
    return found, info


def write(days: list[str]) -> None:
    races, runners, payouts = (pd.read_parquet(TABLES / f"{n}.parquet") for n in NAMES)
    races["going"] = races["going"].fillna("Standard")
    races = races.drop_duplicates("race_id").set_index("race_id")
    done = runners[runners["finish_pos"].notna()].copy()
    done["date"], done["field"], done["best"] = done["race_id"].map(races["date"]), done.groupby("race_id")["horse_no"].transform("size"), done.groupby("race_id")["time_s"].transform("min")
    done["odds"], done["popularity"] = done.get("odds", pd.Series(np.nan, index=done.index)).astype(float).round(1).fillna(0), done["popularity"].fillna(0)
    WEB.mkdir(parents=True, exist_ok=True)
    today = set(races.index[races["date"].isin(days)])
    names = set(runners.loc[runners["race_id"].isin(today), "horse_id"])
    history = dict(tuple(done[done["horse_id"].isin(names)].groupby("horse_id")))
    for day in days:
        found, info = cards(day, races, runners, payouts, history)
        if found:
            (WEB / f"nar-{day}.json").write_text(json.dumps(found, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
            (WEB / f"nar-horses-{day}.json").write_text(json.dumps(info, ensure_ascii=False, separators=(",", ":"), allow_nan=False))


def index(now: datetime) -> list[str]:
    """古い日を消し、載せる日の一覧を書く。"""
    oldest, today, days = f"{now - timedelta(days=SHOWN):%Y-%m-%d}", f"{now:%Y-%m-%d}", []
    for path in sorted(WEB.glob("nar-2*.json"), reverse=True):
        day = path.stem[4:]
        if day < oldest:
            path.unlink()
            (WEB / f"nar-horses-{day}.json").unlink(missing_ok=True)
        else:
            days.append(day)
    (WEB / "nar-index.json").write_text(json.dumps({"days": [{"date": d, **({"ahead": True} if d >= today else {})} for d in days]}))
    return days


def update(store, manifest: dict, now: datetime, take=take, wait=time.sleep) -> bool:
    """取り込んで、画面用のデータを書いたら True。"""
    state, today = manifest["nar"], f"{now:%Y-%m-%d}"
    since = f"{now - timedelta(days=KEPT):%Y%m%d}"
    try:
        for i, month in enumerate(months(now)):
            if i:
                wait(fetch.GAP)
            merge(take(month), month, since)
    except fetch.Refused as e:
        state |= {"day": today, "refused": state.get("refused", 0) + 1}
        print(f"地方の取得を断られた（{e}）。{state['refused']}日続いた", flush=True)
        return False
    got = take_live(store, now)
    recent = [f"{now - timedelta(days=k):%Y-%m-%d}" for k in range(3)]  # 前の日の結果と、発走後の訂正
    write(sorted({*recent, *got}))
    days = index(now)
    state |= {"day": today, "refused": 0}
    print(f"地方 {today}: 画面に{len(days)}日分、直前オッズ {got or 'なし'}", flush=True)
    return True


def seed(base: Path, now: datetime) -> None:
    """手元の全部の表から、保存場所に置く分だけを作る（最初の1回）。"""
    global TABLES, LIVE, WEB
    since = f"{now - timedelta(days=KEPT):%Y%m%d}"
    TABLES, LIVE, WEB = (base / "nar" / n for n in ("site", "live", "web"))
    TABLES.mkdir(parents=True, exist_ok=True)
    for name in NAMES:
        d = pd.read_parquet(parse.OUT / f"{name}.parquet")
        d[d["race_id"].str[:8] >= since].to_parquet(TABLES / f"{name}.parquet", index=False)
    LIVE.mkdir(exist_ok=True)
    write([f"{now - timedelta(days=k):%Y-%m-%d}" for k in range(SHOWN)])
    print("載せる日", len(index(now)))
