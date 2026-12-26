"""JRA公式の英語データサービス（JRAEN）からレース結果ページの原本を保存する。

- 1件ずつ順番に取得し、間隔は3秒を下回らせない（並列化もしない）。
- 自動取得であることを User-Agent で名乗る。
- 403 / 429 が返ったら拒否とみなして全体を止める。名乗りや経路を変えて続けない。
- 取得済みは飛ばすので、止まっても再実行すれば続きから進む。
- 年は指定した順に取る。封印期間（2026年）は開発用の年より後に取り、
  途中経過を見て条件を調整してしまうことを手順の上で防ぐ。

使い方: uv run python -m keiba.download --years 2025,2024,2023,2026
"""

import argparse
import gzip
import json
import sys
import time

from keiba.paths import RAW_DIR
from keiba.jraen import FetchBlocked, FetchError, JraenClient

USER_AGENT = "horse-racing-results-research/1.0 (automated; sequential; 3s interval)"
MIN_INTERVAL = 3.0


def retry(func, *args, attempts: int = 4):
    for attempt in range(attempts):
        try:
            return func(*args)
        except FetchError as e:
            print(f"  再試行 {attempt + 1}/{attempts}: {str(e)[:120]}", flush=True)
            time.sleep(15 * (attempt + 1))
    return None


def valid(html: str) -> bool:
    return "Win" in html and "PAY-OFF" in html


def fetch_day(client: JraenClient, ymd: str) -> tuple[int, int]:
    folder = RAW_DIR / ymd
    index = folder / "index.json"
    if index.exists():
        refs = json.loads(index.read_text())
    else:
        refs = retry(client.fetch_race_refs, ymd)
        if not refs and not (refs == [] and retry(client.all_cancelled, ymd)):
            return 0, 1  # 全レースが中止の日は、空の一覧を残して次から取りに行かない
        folder.mkdir(parents=True, exist_ok=True)
        index.write_text(json.dumps(refs))
    saved = failed = 0
    for ref in refs:
        path = folder / f"{ref['jo_cd']}{ref['race_no']:02d}.html.gz"
        if path.exists():
            continue
        html = retry(client.fetch_race_result_html, ref)
        if html is None or not valid(html):
            failed += 1
            print(f"  保存できず {ymd} {ref['jo_cd']} {ref['race_no']}R", flush=True)
            continue
        tmp = path.with_suffix(".part")
        tmp.write_bytes(gzip.compress(html.encode("utf-8")))
        tmp.rename(path)
        saved += 1
    return saved, failed


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--years", default="2025,2024,2023,2026,2022,2021,2020,2019,2018,2017")
    parser.add_argument("--interval", type=float, default=MIN_INTERVAL)
    args = parser.parse_args()
    client = JraenClient(min_interval=max(args.interval, MIN_INTERVAL))
    client.session.headers["User-Agent"] = USER_AGENT
    try:
        for year in map(int, args.years.split(",")):
            days = retry(client.fetch_meeting_dates, year) or []
            print(f"{year}: 開催{len(days)}日", flush=True)
            today = time.strftime("%Y%m%d")
            for ymd in sorted((d for d in days if d < today), reverse=True):  # まだ走っていない日は飛ばす
                saved, failed = fetch_day(client, ymd)
                print(f"{ymd} 保存{saved} 失敗{failed}", flush=True)
    except FetchBlocked as e:
        print(f"拒否されたため中止: {e}", flush=True)
        return 2
    print("終了", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
