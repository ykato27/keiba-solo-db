"""発走前の出馬表と単勝オッズを、時刻を決めて保存する。

確定オッズは買う時点では分からない。買う時点の値で選んで勝てるかは、これから走る
レースの記録でしか確かめられないので、前夜・朝・30分前・5分前の4回を残す。

- 取得元と守ること（直列・3秒以上の間隔・自動取得の名乗り・403/429で全体停止）は download.py と同じ。
- 決めた時刻を過ぎた分は取り直さない。遅れて取った値を「5分前」と呼ぶと、検証が甘くなるため。

使い方: uv run python -u -m keiba.snapshot --days 20261226,20261227
"""

import argparse
import gzip
import re
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

from lxml import html as LH

from keiba.download import MIN_INTERVAL, USER_AGENT
from keiba.parse import COURSES, number, text
from keiba.paths import DATA_DIR
from keiba.jraen import FetchBlocked, FetchError, JraenClient

ODDS_DIR = DATA_DIR / "odds"
EVE_HOUR = 20
MORNING = (8, 45)
CARD_RE = re.compile(r"([A-Z][a-z]+ \d{1,2}, \d{4}),\s*(\d{3,4})m,\s*(Turf|Dirt|Jump)\b(.*?)Post time\s*(\d{1,2}:\d{2})")


def parse_card(page: str, ymd: str, jo: str, race_no: int) -> dict:
    """発走前のページを、レースと出走馬にする。結果が出た後のページは受け付けない。"""
    doc = LH.fromstring(re.sub(r"(?s)<!--.*?-->|<script.*?</script>", "", page))
    body = text(doc)
    header, shown = CARD_RE.search(body), re.search(r"As of (\d{1,2}:\d{2})", body)
    if not header or not shown or "PAY-OFF" in body:
        raise ValueError("発走前のページではない")
    purse = re.search(r"Value of race:\s*([\d,]+)", body)
    title = body[: header.start()].rsplit(f" {race_no}R ", 1)[-1].strip()
    condition = body[header.end(): header.end() + 260].split("1st 2nd 3rd")[0].strip().split(", Value of race")[0]
    runners = []
    for link in doc.xpath("//a[@horseno]"):
        cells = [[re.sub(r"\s+", " ", t).strip() for t in c.itertext() if t.strip()] for c in next(link.iterancestors("tr")).xpath("./td|./th")]
        if len(cells) != 11:
            continue
        one = [" ".join(c) for c in cells]
        sex_age = re.match(r"^([A-Z]+)(\d+)$", one[3].replace(" ", ""))
        pair = lambda i: (cells[i] + [None, None])[:2]  # noqa: E731
        runners.append({
            "frame_no": number(one[0], int), "horse_no": number(one[1], int), "horse_id": link.get("horseno"),
            "horse_name": re.sub(r"\([A-Z]{2,3}\)$", "", link.get("bamei") or one[2]).strip(),
            "sex": sex_age.group(1) if sex_age else None, "age": int(sex_age.group(2)) if sex_age else None,
            "carried": number(one[4]), "sire": pair(5)[0], "dam": pair(5)[1], "damsire": pair(6)[0], "damdam": pair(6)[1],
            "jockey": pair(7)[0], "trainer": pair(7)[1], "owner": pair(8)[0], "breeder": pair(8)[1], "popularity": number(one[9], int), "odds": number(one[10]),
        })
    if not runners:
        raise ValueError("出走馬を読めない")
    return {
        "race": {"race_id": f"{ymd}{jo}{race_no:02d}", "date": f"{ymd[:4]}-{ymd[4:6]}-{ymd[6:]}", "course": COURSES[jo], "race_no": race_no, "title": title[-80:], "condition": condition, "jump": header.group(3) == "Jump",
                 "distance": int(header.group(2)), "surface": header.group(3).lower(), "going": header.group(4).strip(" ,"),
                 "post_time": header.group(5), "purse": number(purse.group(1), int) if purse else None, "as_of": shown.group(1)},
        "runners": runners,
    }


def slots(ymd: str, post: datetime | None) -> dict[str, tuple[datetime, datetime]]:
    """記録する時刻と、その名前で保存してよい期限。"""
    day = datetime.strptime(ymd, "%Y%m%d")
    out = {"eve": (day - timedelta(hours=24 - EVE_HOUR), day),
           "morning": (day.replace(hour=MORNING[0], minute=MORNING[1]), day.replace(hour=9, minute=15))}
    if post:
        out["t30"] = (post - timedelta(minutes=30), post - timedelta(minutes=20))
        out["t05"] = (post - timedelta(minutes=5), post - timedelta(minutes=2))
    return out


class Recorder:
    def __init__(self, client, folder: Path = ODDS_DIR, now=datetime.now, sleep=time.sleep):
        self.client, self.folder, self.now, self.sleep = client, folder, now, sleep
        self.saved = self.missed = 0

    def fetch(self, ref: dict, slot: str) -> datetime | None:
        """1件を保存し、発走時刻を返す。一時的な失敗は、接続をやり直して1回だけ取り直す。"""
        ymd, jo, no = ref["race_ymd"], ref["jo_cd"], ref["race_no"]
        for attempt in range(2):
            try:
                if attempt:
                    self.client.fetch_meeting_dates(int(ymd[:4]))
                page = self.client.fetch_race_result_html(ref)
                card = parse_card(page, ymd, jo, no)
            except (FetchError, ValueError) as e:
                print(f"  失敗 {ymd} {jo} {no}R {slot}: {str(e)[:100]}", flush=True)
                continue
            path = self.folder / ymd / f"{jo}{no:02d}_{slot}_{self.now():%Y%m%d%H%M%S}.html.gz"
            path.parent.mkdir(parents=True, exist_ok=True)
            part = path.with_suffix(".part")
            part.write_bytes(gzip.compress(page.encode("utf-8")))
            part.rename(path)
            self.saved += 1
            return datetime.strptime(f"{ymd} {card['race']['post_time']}", "%Y%m%d %H:%M")
        return None

    def run_day(self, ymd: str) -> None:
        day = datetime.strptime(ymd, "%Y%m%d")
        self.wait(slots(ymd, None)["eve"][0])
        refs = self.refs(ymd)
        print(f"{ymd}: {len(refs)}レース", flush=True)
        post, done = {}, set()
        for i, ref in enumerate(refs):  # 発走時刻を知るために、まず全レースを1回ずつ取る
            slot = "eve" if self.now() < day else "morning" if self.now() <= slots(ymd, None)["morning"][1] else "late"
            post[i] = self.fetch(ref, slot)
            done.add((i, slot))
            if post[i] is None:
                print(f"  発走時刻が不明 {ymd} {ref['jo_cd']} {ref['race_no']}R", flush=True)
        print(f"{self.now():%H:%M} 1回目を保存 {self.saved}件", flush=True)
        while True:
            todo = sorted((start, end, i, name) for i in post for name, (start, end) in slots(ymd, post[i]).items()
                          if name != "eve" and (i, name) not in done)
            if not todo:
                break
            start, end, i, name = todo[0]
            done.add((i, name))
            self.wait(start)
            if self.now() > end:
                self.missed += 1
                print(f"  間に合わず {ymd} {refs[i]['jo_cd']} {refs[i]['race_no']}R {name}", flush=True)
                continue
            post[i] = self.fetch(refs[i], name) or post[i]
            print(f"{self.now():%H:%M} {refs[i]['jo_cd']} {refs[i]['race_no']}R {name}", flush=True)
        print(f"{ymd}: 終了 保存{self.saved} 間に合わず{self.missed}", flush=True)

    def refs(self, ymd: str) -> list[dict]:
        for _ in range(4):
            try:
                self.client.fetch_meeting_dates(int(ymd[:4]))
                if found := self.client.fetch_race_refs(ymd):
                    return found
            except FetchError as e:
                print(f"  一覧の取得に失敗 {ymd}: {str(e)[:100]}", flush=True)
            self.sleep(60)
        return []

    def wait(self, until: datetime) -> None:
        while (left := (until - self.now()).total_seconds()) > 0:
            self.sleep(min(left, 30))  # スリープから戻った後も、時計を見直して遅れを小さくする


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--days", required=True, help="YYYYMMDD をカンマ区切りで")
    days = sorted(parser.parse_args().days.split(","))
    client = JraenClient(min_interval=MIN_INTERVAL)
    client.session.headers["User-Agent"] = USER_AGENT
    recorder = Recorder(client)
    try:
        for ymd in days:
            recorder.run_day(ymd)
    except FetchBlocked as e:
        print(f"拒否されたため中止: {e}", flush=True)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
