"""JRA公式チャンネルのレース映像を、YouTubeの公式のAPIで探し、終わったレースに結び付ける。

- 鍵は環境変数 YOUTUBE_API_KEY で渡す（Cloudflareのビルドの秘密の値）。なければ何もしない。ファイルにも記録にも書かない。
- 結び付けは、説明文の「2026年12月27日（日曜）5回中山8日」と「11レース」で行う。題名の似た、過去の参考映像やインタビューは入れない。
- APIで得た内容は30日より長く残せない決まりなので、動くたびに、残している全部を確かめ直す。消えた映像と、埋め込めない映像は外す。
- 1回に使う枠は10件ほどで、1日の上限（10,000件）に届かない。
"""

import os
import re
import unicodedata

import requests

from keiba.parse import COURSES

UPLOADS = "UUj6AKkCWS6FJqf0o5wP45eQ"  # JRA公式チャンネル（@jraofficial）の投稿の一覧
API = "https://www.googleapis.com/youtube/v3/"
PAGES = 6  # 1ページ50件。1回にさかのぼる上限
JO = {name: code for code, name in COURSES.items()}
WHEN = re.compile(r"(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日\s*(?:\([^)]*\))?\s*\d+回\s*(" + "|".join(JO) + r")\s*\d+日")
RACE = re.compile(r"^\s*(\d{1,2})レース\s*$", re.M)
TITLE = re.compile(r"^\d{4}年\s*(.+?)\s*\((G[I123]+|L|OP)\)\s*\|")


def read(snippet: dict) -> tuple[str, dict] | None:
    """（レースの番号, 映像）。レースの本編でなければ None。"""
    title, text = (unicodedata.normalize("NFKC", snippet.get(k, "")) for k in ("title", "description"))
    name, when, race = TITLE.match(title), WHEN.search(text), RACE.search(text)
    if not (name and when and race):
        return None
    year, month, day, course = when.groups()
    return f"{year}{int(month):02d}{int(day):02d}{JO[course]}{int(race[1]):02d}", {"id": snippet["resourceId"]["videoId"], "name": name[1], "grade": name[2].replace("III", "3").replace("II", "2").replace("I", "1")}


def call(path: str, key: str, **query) -> dict:
    response = requests.get(API + path, params=query, headers={"X-goog-api-key": key}, timeout=30)
    if response.status_code != 200:
        raise RuntimeError(f"YouTubeから取れない（{response.status_code}）")  # 応答の本文は鍵の情報を含むことがあるので出さない
    return response.json()


def recent(key: str, known: set, since: str, call=call) -> dict:
    """新しい投稿から順に見て、since（YYYYMMDD）より前の投稿か、知っている映像に着いたら止める。"""
    found, page = {}, {}
    for _ in range(PAGES):
        got = call("playlistItems", key, part="snippet", playlistId=UPLOADS, maxResults=50, **page)
        for item in got.get("items", []):
            if hit := read(item["snippet"]):
                found[hit[0]] = hit[1]
        dates = [i["snippet"]["publishedAt"][:10].replace("-", "") for i in got.get("items", [])]
        if not got.get("nextPageToken") or (dates and min(dates) < since) or {v["id"] for v in found.values()} & known:
            break
        page = {"pageToken": got["nextPageToken"]}
    return found


def alive(key: str, ids: list[str], call=call) -> set:
    """いまも公開されていて、アプリの中に埋め込める映像。"""
    ok = set()
    for i in range(0, len(ids), 50):
        got = call("videos", key, part="status", id=",".join(ids[i:i + 50]), maxResults=50)
        ok |= {v["id"] for v in got["items"] if v["status"].get("embeddable") and v["status"].get("privacyStatus") == "public"}
    return ok


def update(kept: dict, since: str, call=call) -> dict | None:
    """残している映像に新しいものを足して返す。鍵がないときと、取れないときは None（いまのまま続ける）。"""
    key = os.environ.get("YOUTUBE_API_KEY")
    if not key:
        return None
    try:
        merged = kept | recent(key, {v["id"] for v in kept.values()}, since, call)
        ok = alive(key, [v["id"] for v in merged.values()], call)
    except (RuntimeError, requests.RequestException) as e:
        print(f"映像の確認を飛ばす: {type(e).__name__}", flush=True)
        return None
    return {race: v for race, v in sorted(merged.items()) if v["id"] in ok}
