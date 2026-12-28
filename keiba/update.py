"""開催日の予想を1回で更新する。結果の取得、表への変換、予想、画面用の書き出しまでを順に行う。

使い方:
    uv run python -m keiba.update results              # 終わった開催日の結果を取り、予想を付けて画面用に書き出す
    uv run python -m keiba.update predict 20261227     # 保存済みの発走前のページから予想し、画面用に書き出す
    uv run python -m keiba.update auto --deploy        # 明日が開催日なら、上の2つと記録、画面の公開までを翌日の最終レースまで続ける

予想の前に、発走前のページを snapshot.py で保存しておく。取得は1件ずつ、3秒以上空ける（jraen.py）。
"""

import argparse
import json
import subprocess
import sys
import time
from datetime import datetime, timedelta

from keiba import backfill, download, export, parse, table, upcoming
from keiba.jraen import FetchBlocked, JraenClient
from keiba.paths import RAW_DIR, ROOT

READY = ((-1, 20, 15), (0, 8, 55))  # 予想を出す時刻（前日か当日, 時, 分）。前夜と朝の記録（snapshot.py）が終わったあと
CLOSED = timedelta(hours=17, minutes=30)  # 最終レースの払戻が出そろう時刻の目安


def finished(days: list[str], now: datetime) -> list[str]:
    """結果が出そろった開催日。当日は、夕方を過ぎてから取る。途中で取ると、後半のレースが欠けたまま残る。"""
    return [d for d in days if datetime.strptime(d, "%Y%m%d") + CLOSED <= now]


def incomplete(day: str) -> bool:
    index = RAW_DIR / day / "index.json"
    return not index.exists() or len(json.loads(index.read_text())) > len(list((RAW_DIR / day).glob("*.html.gz")))


def connect(years: set[int]) -> tuple[JraenClient, list[str]]:
    client = JraenClient(min_interval=download.MIN_INTERVAL)
    client.session.headers["User-Agent"] = download.USER_AGENT
    days: list[str] = []
    for year in sorted(years):
        found = download.retry(client.fetch_meeting_dates, year)
        if not found and year == max(years) and len(years) > 1:
            continue  # 年明けの日程がまだ載っていない
        if not found:
            raise SystemExit(f"{year}年の開催日の一覧を取れない")
        days += found
    return client, days


def years(now: datetime) -> set[int]:
    """年明けに、前の年の最後の開催日を取りこぼさない。明日が翌年のこともある。"""
    return {(now - timedelta(days=31)).year, now.year, (now + timedelta(days=1)).year}


def results(client: JraenClient, days: list[str], now: datetime) -> bool:
    """新しい結果を取り込んだら True"""
    wanted, failed = [d for d in finished(days, now) if incomplete(d)], 0
    if not wanted:
        print("新しい結果はない")
        return False
    for day in wanted:
        saved, bad = download.fetch_day(client, day)
        failed += bad
        print(f"{day} 保存{saved} 失敗{bad}", flush=True)
    parse.build()
    if failed:
        raise SystemExit(f"取れなかったレースが{failed}件ある。もう一度動かす")
    return True


def publish(deploy: bool) -> None:
    export.main()
    if deploy:
        subprocess.run(["npm", "run", "deploy"], cwd=ROOT, check=True)


def refresh(deploy: bool) -> None:
    """取り込んだ結果を表と予想に反映し、画面に載せる。予想のない終わったレースには、その時点のモデルの予想を付ける。

    表の作り直しはメモリを多く使うので、別の処理で動かし、終わったら手放す。
    """
    for step in (table, backfill):
        subprocess.run([sys.executable, "-m", step.__name__], cwd=ROOT, check=True)
    publish(deploy)


def web_is_fresh() -> bool:
    """最後に取り込んだ結果が、画面用のデータに入っているか。前回が途中で止まっていたら、続きから直す。"""
    index = export.WEB_DATA / "index.json"
    shown = json.loads(index.read_text())["days"] if index.exists() else []
    held = sorted(p.parent.name for p in RAW_DIR.glob("2*/*.html.gz"))
    return bool(shown and held) and max(d["date"] for d in shown if not d.get("ahead")) >= upcoming.dashed(held[-1])


def times(day: str) -> list[datetime]:
    base = datetime.strptime(day, "%Y%m%d")
    return [base + timedelta(days=d, hours=h, minutes=m) for d, h, m in READY]


def auto(deploy: bool) -> None:
    now = datetime.now()
    client, days = connect(years(now))
    if results(client, days, now) or not web_is_fresh():
        refresh(deploy)  # 明日が開催日でなくても、今日までの結果を画面に載せる
    day = f"{now + timedelta(days=1):%Y%m%d}"
    if day not in days:
        return print(f"{day} は開催がない")
    recorder = subprocess.Popen([sys.executable, "-u", "-m", "keiba.snapshot", "--days", day], cwd=ROOT)
    for at in times(day):
        while (left := (at - datetime.now()).total_seconds()) > 0:
            time.sleep(min(left, 30))
        if recorder.poll() is not None:
            raise SystemExit("発走前のページの記録が止まっている")
        upcoming.save(day)
        publish(deploy)
    recorder.wait()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("step", choices=["results", "predict", "auto"])
    parser.add_argument("day", nargs="?", help="YYYYMMDD（predict のとき）")
    parser.add_argument("--deploy", action="store_true", help="画面も公開する")
    args = parser.parse_args()
    if args.step != "predict":
        try:
            if args.step == "auto":
                auto(args.deploy)
            else:
                now = datetime.now()
                if results(*connect(years(now)), now) or not web_is_fresh():
                    refresh(args.deploy)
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
