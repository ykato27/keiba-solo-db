"""地方競馬の公式サイトの「データダウンロード機能」から、月ごとのZIPを取る。

守ること（説明書 https://www.keiba.go.jp/pdf/manual/data_pdf_manual.pdf の Q1・Q2、2026-11-16版）:
- プログラムでの取得が認められているのは、この機能だけ。ほかの画面からは取らない。
- 同じ月次ファイルは1日1回まで、当日ファイルは2分に1回まで。
- robots.txt はこの場所への自動アクセスを一律に断っていて、説明書と食い違う。この機能を名指しした説明書の方に従う（2026-12-28に確認）。
- 1件ずつ、30秒以上空ける。403 / 429 なら、そこで止める。

使い方: uv run python -m keiba.nar.fetch 202201 202612   # 成績。オッズがある2026年3月以降は、オッズも取る
"""

import argparse
import io
import sys
import time
import zipfile
from datetime import datetime

import requests

from keiba.download import USER_AGENT
from keiba.paths import DATA_DIR

RAW = DATA_DIR / "nar" / "raw"
URL = "https://www.keiba.go.jp/KeibaWeb/DataDownload/"
KIND = {"race": "RaceDataDownload", "odds": "OddsDataDownload"}
GAP, ODDS_FROM = 30, "202603"


class Refused(Exception):
    """403 / 429。取得元に断られた"""


def months(first: str, last: str) -> list[str]:
    a, b = (int(m[:4]) * 12 + int(m[4:]) - 1 for m in (first, last))
    return [f"{m // 12}{m % 12 + 1:02d}" for m in range(a, b + 1)]


def get(kind: str, **query) -> bytes:
    response = requests.get(URL + KIND[kind], params=query, headers={"User-Agent": USER_AGENT}, timeout=(10, 180))
    if response.status_code in (403, 429):
        raise Refused(str(response.status_code))
    response.raise_for_status()
    with zipfile.ZipFile(io.BytesIO(response.content)) as z:  # ZIPでないものや壊れたものは、保存する前に止める
        if z.testzip() or not z.namelist():
            raise ValueError("ZIPの中身が壊れている")
    return response.content


def wanted(kind: str, month: str, now: datetime) -> bool:
    """終わった月は1回だけ、今月は1日1回だけ取る。"""
    path = RAW / f"{month}_{kind}.zip"
    if not path.exists():
        return True
    taken = datetime.fromtimestamp(path.stat().st_mtime)
    return taken.strftime("%Y%m") <= month and taken.date() < now.date()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("first")
    parser.add_argument("last")
    args = parser.parse_args()
    RAW.mkdir(parents=True, exist_ok=True)
    todo = [(k, m) for m in reversed(months(args.first, args.last)) for k in KIND if (k == "race" or m >= ODDS_FROM) and wanted(k, m, datetime.now())]
    for i, (kind, month) in enumerate(todo):
        if i:
            time.sleep(GAP)
        try:
            body = get(kind, type="monthly", k_year=month[:4], k_month=month[4:])
        except Refused as e:
            print(f"断られたため止める（{e}）: {month} {kind}", flush=True)
            return 2
        except (requests.RequestException, ValueError, zipfile.BadZipFile) as e:
            print(f"失敗 {month} {kind}: {type(e).__name__}", flush=True)
            continue
        part = RAW / f"{month}_{kind}.part"
        part.write_bytes(body)
        part.rename(RAW / f"{month}_{kind}.zip")
        print(f"{i + 1}/{len(todo)} {month} {kind} {len(body) / 1e6:.1f}MB", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
