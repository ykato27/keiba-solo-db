"""開催日の予想を1回で更新する。結果の取得、表への変換、予想、画面用の書き出しまでを順に行う。

使い方:
    uv run python -m keiba.update results              # 終わった開催日の結果を取り、表にする
    uv run python -m keiba.update predict 20261227     # 保存済みの発走前のページから予想し、画面用に書き出す

予想の前に、発走前のページを snapshot.py で保存しておく。取得は1件ずつ、3秒以上空ける（jraen.py）。
"""

import argparse
import json
import sys
from datetime import datetime, timedelta

from keiba import download, export, parse, upcoming
from keiba.jraen import FetchBlocked, JraenClient
from keiba.paths import RAW_DIR

CLOSED = timedelta(hours=17, minutes=30)  # 最終レースの払戻が出そろう時刻の目安


def finished(days: list[str], now: datetime) -> list[str]:
    """結果が出そろった開催日。当日は、夕方を過ぎてから取る。途中で取ると、後半のレースが欠けたまま残る。"""
    return [d for d in days if datetime.strptime(d, "%Y%m%d") + CLOSED <= now]


def incomplete(day: str) -> bool:
    index = RAW_DIR / day / "index.json"
    return not index.exists() or len(json.loads(index.read_text())) > len(list((RAW_DIR / day).glob("*.html.gz")))


def results() -> None:
    now = datetime.now()
    client = JraenClient(min_interval=download.MIN_INTERVAL)
    client.session.headers["User-Agent"] = download.USER_AGENT
    days = download.retry(client.fetch_meeting_dates, now.year)
    if not days:
        raise SystemExit("開催日の一覧を取れない")
    failed = 0
    for day in filter(incomplete, finished(days, now)):
        saved, bad = download.fetch_day(client, day)
        failed += bad
        print(f"{day} 保存{saved} 失敗{bad}", flush=True)
    parse.build()
    if failed:
        raise SystemExit(f"取れなかったレースが{failed}件ある。もう一度動かす")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("step", choices=["results", "predict"])
    parser.add_argument("day", nargs="?", help="YYYYMMDD（predict のとき）")
    args = parser.parse_args()
    if args.step == "results":
        try:
            results()
        except FetchBlocked as e:
            print(f"拒否されたため中止: {e}", flush=True)
            return 2
    else:
        if not args.day:
            parser.error("予想する日を YYYYMMDD で渡す")
        upcoming.save(args.day)
        export.main()
    return 0


if __name__ == "__main__":
    sys.exit(main())
