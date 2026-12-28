"""馬の毛色と日本語の馬名、馬主の勝負服を、日本語版Wikipediaの記事から集める。3Dの馬の見た目に使う。

- 毛色: 競走馬の記事の表にある「色」。WikidataのnetkeibaのID（JRAの登録番号と同じ）で馬と結び付ける
- 勝負服: 馬主の記事にある「黒、赤襷、袖赤一本輪」のような服色の文。馬主の日本語名は、その馬主の馬の記事から引く
- 記事のない馬と馬主は空のまま残す。画面は仮の色で描き、仮であることを示す
- 個人の馬主名を含むので、Gitには入れず DATA_DIR/looks.json に置く

使い方: uv run python -m keiba.looks
"""

import csv
import io
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter

import pandas as pd

from keiba.paths import DATA_DIR

OUT, CACHE = DATA_DIR / "looks.json", DATA_DIR / "wiki"
AGENT = "keiba-hobby-script/1.0"
COATS = ["栃栗毛", "栗毛", "黒鹿毛", "青鹿毛", "鹿毛", "青毛", "芦毛", "白毛"]
COLOR = "白|黒|赤|青|黄|緑|桃|橙|紫|水色|水|茶|鼠|海老|薄紫|薄青|濃緑|紺|えび|ピンク"
SILK = re.compile(rf"(?:勝負服|服色)[^。\n]{{0,30}}?((?:{COLOR})(?:地)?[、，,・][^。\n「」<|]{{2,40}})")
PATTERN = "(?:[一二三1-3１-３]本輪|十字襷|襷|たすき|縦縞|菱?山形(?:[一二三]本輪|一文字)?|鋸歯形|格子|元[禄緑]|ダイヤモンド|玉霰|星散|蛇目散|銭形散|一文字|うろこ)"
ENTITIES = "SELECT ?nk ?title WHERE { ?h wdt:P10770 ?nk. ?a schema:about ?h; schema:isPartOf <https://ja.wikipedia.org/>; schema:name ?title. }"


def get(url: str, params: dict, accept: str = "application/json") -> str:
    request = urllib.request.Request(f"{url}?{urllib.parse.urlencode(params)}", headers={"User-Agent": AGENT, "Accept": accept})
    for turn in range(5):
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return response.read().decode()
        except urllib.error.HTTPError as e:  # 混んでいるときは、相手が示した秒数だけ待つ
            if e.code not in (429, 503) or turn == 4:
                raise
            time.sleep(max(30, int(e.headers.get("Retry-After") or 0)))
    raise AssertionError


def articles(titles: list[str], intro: bool) -> dict[str, str]:
    """記事名 → 本文。転送された先の記事は、元の名前で返す。"""
    CACHE.mkdir(exist_ok=True)
    file = CACHE / ("horses.json" if intro else "owners.json")  # 取った記事は残し、次からは足りない分だけ取る
    found = json.loads(file.read_text()) if file.exists() else {}
    titles = [t for t in titles if t not in found]
    for i in range(0, len(titles), 50):
        time.sleep(5)
        query = {"action": "query", "prop": "revisions", "rvprop": "content", "rvslots": "main", "redirects": 1, "format": "json", "formatversion": 2,
                 "titles": "|".join(titles[i : i + 50])}
        body = json.loads(get("https://ja.wikipedia.org/w/api.php", query))["query"]
        text = {p["title"]: p["revisions"][0]["slots"]["main"]["content"] for p in body["pages"] if p.get("revisions")}
        moved = {m["from"]: m["to"] for k in ("normalized", "redirects") for m in body.get(k, [])}
        for t in titles[i : i + 50]:
            to = moved.get(t, t)
            to = moved.get(to, to)
            if to in text:
                found[t] = text[to][:6000] if intro else text[to]
        file.write_text(json.dumps(found, ensure_ascii=False))
    return found


def plain(s: str) -> str:
    s = re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->", "", s, flags=re.S)
    s = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", s)
    return re.sub(r"'''?|\{\{[^{}]*\}\}|<[^>]+>", "", s)


def field(text: str, key: str) -> str:
    m = re.search(rf"^\|\s*{key}\s*=\s*(.*)$", text, re.M)
    return m.group(1) if m else ""


def coat_of(text: str) -> str | None:
    value = plain(field(text, "色"))
    return next((c for c in COATS if c in value), None)


def silk_of(text: str) -> str | None:
    m = SILK.search(plain(text))
    if not m:
        return None
    parts = re.split(r"[、，,・]", m.group(1))
    keep = [k.group() for x in parts if (k := re.match(rf"(?:袖)?(?:{COLOR})(?:袖)?(?:(?:{COLOR})?{PATTERN})?", x))]
    return "、".join(keep) or None


def main() -> None:
    titles = {r["nk"]: r["title"] for r in csv.DictReader(io.StringIO(get("https://query.wikidata.org/sparql", {"query": ENTITIES}, "text/csv")))}
    runners = pd.read_parquet(DATA_DIR / "runners.parquet", columns=["horse_id", "owner"]).dropna()
    latest = runners.drop_duplicates("horse_id", keep="last").set_index("horse_id")["owner"]
    wanted = {k: t for k, t in titles.items() if k in latest.index}
    pages = articles(sorted(set(wanted.values())), intro=True)
    coats = {k: c for k, t in wanted.items() if (c := coat_of(pages.get(t, "")))}
    names: dict[str, Counter] = {}
    for k, t in wanted.items():  # 「馬主A→馬主B」と移った馬は、最後の馬主を採る
        raw = re.split(r"→|<br", field(pages.get(t, ""), "主"))[-1] or field(pages.get(t, ""), "主")
        links = re.findall(r"\[\[([^\]|#]+)", raw)
        name = links[-1] if links else re.sub(r"[（(][有株同][）)]|株式会社|有限会社", "", plain(raw)).strip()
        if name and not re.search(r"[|{}<>\[\]#]", name) and len(name) < 60:
            names.setdefault(latest[k], Counter())[name] += 1
    owners = {en: c.most_common(1)[0][0] for en, c in names.items()}
    about = articles(sorted(set(owners.values())), intro=False)
    silks = {en: s for en, ja in owners.items() if (s := silk_of(about.get(ja, "")))}
    kana = {k: re.sub(r"\s*[（(].*?[）)]$", "", t) for k, t in wanted.items()}  # ゼッケンに書く日本語の馬名
    OUT.write_text(json.dumps({"coat": coats, "silk": silks, "name": kana}, ensure_ascii=False, indent=1))
    share = runners["owner"].isin(silks).mean()
    print(f"毛色{len(coats)}頭（記事{len(wanted)}）、勝負服{len(silks)}馬主（記事のある馬主{len(about)}、延べ出走の{share:.0%}）")
    print(Counter(coats.values()).most_common())


if __name__ == "__main__":
    main()
