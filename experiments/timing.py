"""発走前のオッズで選んだ場合と、確定オッズで選んだ場合を比べる（issue #23）。決まりは timing.yaml、計算は timing.mjs。

使い方: uv run python -m experiments.timing
先に keiba.update results で結果と画面用データを、keiba.nar.fetch でその月のオッズを新しくする。
"""

import json
import subprocess

import pandas as pd

from keiba import backfill
from keiba.nar import fetch, parse
from keiba.paths import DATA_DIR, ROOT

LIVE = DATA_DIR / "nar" / "live"
POOLS = {"exacta": 2, "trifecta": 3, "quinella": 2, "wide": 2, "trio": 3}  # 券種ごとの馬の数
SINCE = "20261226"  # これより前の2026年は、最後の確認まで集計しない（plan.yaml）


def edges(past: pd.DataFrame) -> dict[str, dict[str, float]]:
    """確定オッズを入れて計算した予想のずれ。{レースの番号: {馬番: ずれ}}"""
    past = past[past["race_id"].str[:8] >= SINCE]
    return {rid: dict(zip(g["horse_no"].astype(int).astype(str), g["edge"].astype(float))) for rid, g in past.groupby("race_id")}


def finals(odds: pd.DataFrame) -> dict[str, dict]:
    """地方の確定オッズ。{レースの番号: {win: {馬番: オッズ}, pool: {券種: {"1-2": オッズ}}}}"""
    out: dict = {}
    for rid, bet, code, value in odds[odds["odds"] > 0][["race_id", "bet", "code", "odds"]].itertuples(index=False):
        race = out.setdefault(rid, {"win": {}, "pool": {}})
        if bet == "win":
            race["win"][str(code)] = round(float(value), 1)
        elif bet in POOLS:
            combo = "-".join(str(code // 100**k % 100) for k in reversed(range(POOLS[bet])))
            race["pool"].setdefault(bet, {})[combo] = round(float(value), 1)
    return out


def local(days: list[str]) -> dict[str, dict]:
    """直前オッズの記録がある日の分だけを、月次のオッズファイルから読む。"""
    out: dict = {}
    for month in sorted({d[:6] for d in days}):
        path = fetch.RAW / f"{month}_odds.zip"
        if path.exists():
            odds = parse.odds_of(parse.read(path, "odds"))
            out |= finals(odds[odds["race_id"].astype(str).str[:8].isin(days)])
    return out


if __name__ == "__main__":
    days = [p.stem.replace("-", "") for p in LIVE.glob("2*-*.json")]
    given = {"edge": edges(pd.read_parquet(backfill.OUT)), "nar": local(days)}
    subprocess.run(["node", "experiments/timing.mjs"], cwd=ROOT, input=json.dumps(given), text=True, check=True)
