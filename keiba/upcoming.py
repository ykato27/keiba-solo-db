"""これから走るレースを予想する。発走前のページ（snapshot.py が保存したもの）を使い、新しい取得はしない。

使い方: uv run python -m keiba.upcoming 20261227

- 前の開催日までの結果がそろっていなければ止まる。欠けたまま計算すると、直近の成績が抜けた予想になるため。
- 発走前のページには馬場と天気が載らない。馬場は、同じ競馬場・同じ芝ダートの2日以内のレースから借り、なければ良とする。天気は晴れとする。
- 予想は時刻つきで残し、上書きしない。あとで「買う時点で何と予想していたか」を確かめるため。
"""

import argparse
import gzip
import json
from datetime import date, datetime, timedelta

import pandas as pd

from keiba import forecast, table
from keiba.paths import DATA_DIR, RAW_DIR
from keiba.snapshot import ODDS_DIR, parse_card

OUT = DATA_DIR / "predictions"
DRY = {"turf": "Firm", "dirt": "Standard"}


def dashed(ymd: str) -> str:
    return f"{ymd[:4]}-{ymd[4:6]}-{ymd[6:]}"


def latest_cards(ymd: str, until: str | None = None) -> list[dict]:
    """レースごとに、最後に保存した発走前のページ。until（HHMM）を渡すと、その時刻までのもの。"""
    found: dict = {}
    limit = f"{ymd}{until}99" if until else "9" * 14
    for path in sorted((ODDS_DIR / ymd).glob("*.html.gz"), key=lambda p: p.name.split("_")[2]):
        if path.name.split("_")[2][:14] <= limit:
            found[path.name[:4]] = path
    cards = []
    for key, path in sorted(found.items()):
        card = parse_card(gzip.decompress(path.read_bytes()).decode(), ymd, key[:2], int(key[2:]))
        card["race"]["as_of_day"] = dashed(path.name.split("_")[2][:8])  # 前夜のオッズか当日のオッズかを、画面で見分けるため
        cards.append(card)
    return cards


def missing_days(last_result: str, day: str) -> list[str]:
    """最後に結果がある日と予想する日の間に、開催があったのに結果がない日。"""
    cancelled = {p.parent.name for p in RAW_DIR.glob("2*/index.json") if p.read_text() == "[]"}  # 全レース中止の日
    known = {p.name for folder in (RAW_DIR, ODDS_DIR) for p in folder.glob("2*")} - cancelled
    return sorted(d for d in map(dashed, known) if last_result < d < day)


def borrow_going(races: pd.DataFrame, race: dict) -> tuple[str, str | None]:
    """（馬場, 借りた元の日付）。"""
    since = (date.fromisoformat(race["date"]) - timedelta(days=2)).isoformat()
    near = races[(races["date"] >= since) & (races["date"] < race["date"]) & (races["course"] == race["course"]) & (races["surface"] == race["surface"])]
    return (near.iloc[-1]["going"], near.iloc[-1]["date"]) if len(near) else (DRY[race["surface"]], None)


def entries(cards: list[dict], races: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """出馬表を、結果の表と同じ形にする。障害と、オッズの付いていない馬（取消など）は除く。"""
    rows, horses = [], []
    for card in cards:
        race, live = card["race"], [r for r in card["runners"] if r["odds"]]
        if race["jump"] or len(live) < 2:
            continue
        going, source = borrow_going(races, race)
        total = sum(1 / r["odds"] for r in live)
        rows.append({**race, "going": going, "going_from": source, "weather": "Fine"})
        horses += [{"race_id": race["race_id"], **r, "market_p": 1 / r["odds"] / total} for r in live]
    return pd.DataFrame(rows), pd.DataFrame(horses)


def predict(ymd: str, until: str | None = None) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    past = table.load()
    if gap := missing_days(past[0]["date"].max(), dashed(ymd)):
        raise SystemExit(f"結果のない開催日がある: {gap}。先に結果を取得する")
    races, runners = entries(latest_cards(ymd, until), past[0])
    if races.empty:
        raise SystemExit(f"{ymd} の発走前のページがない")
    frame = table.build(*past, (races, runners))
    quarter = forecast.quarter_of(dashed(ymd))
    folder = forecast.MODELS / quarter
    if not (folder / "meta.json").exists():
        raise SystemExit(f"{quarter} のモデルがない。colab/run.py で学習する")
    frame = frame[frame["race_id"].isin(set(races["race_id"]))].reset_index(drop=True)
    return races, runners, forecast.predict(frame, folder)


def save(day: str, until: str | None = None) -> None:
    races, runners, pred = predict(day, until)
    folder = OUT / day
    folder.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d%H%M")
    pred.merge(races[["race_id", "as_of", "as_of_day"]], on="race_id").to_parquet(folder / f"{stamp}.parquet", index=False)
    (folder / f"{stamp}.json").write_text(json.dumps({"races": races.to_dict("records"), "runners": runners.to_dict("records")}, ensure_ascii=False))
    print(f"{day} {len(races)}レース {len(pred)}頭を予想した → {folder / stamp}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("day", help="YYYYMMDD")
    parser.add_argument("--until", help="HHMM。この時刻までに保存したページだけを使う（当日の試し用）")
    args = parser.parse_args()
    save(args.day, args.until)
