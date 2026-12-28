"""馬と騎手の日本語名を集めて、web/names.json に書く。原本（JRAの英語サービス）には英語名しかない。

- 馬: Wikidata（CC0）の netkeiba の番号（JRAの登録番号と同じ）で結び付ける。同じ英語名の馬が2頭いて、
  日本語名が違うときは載せない
- 騎手: 日本語版Wikipediaの記事にある読みをローマ字に直し、英語名と突き合わせる。外国人騎手と、記事のない騎手は
  EXTRA に手で足す（JRAの発表か記事で確かめた人だけ）
- 見つからない名前は載せず、画面には英語名のまま出す

使い方: uv run python -m keiba.names（四半期に1回ほど。Wikipediaの混雑の制限で、10分ほどかかることがある）
"""

import csv
import io
import json
import re
import time

import pandas as pd

from keiba.looks import get
from keiba.paths import DATA_DIR, ROOT

OUT = ROOT / "web" / "names.json"
LABELS = 'SELECT ?nk ?ja WHERE { ?h wdt:P10770 ?nk; rdfs:label ?ja. FILTER(LANG(?ja)="ja") }'
EXTRA = {
    "Christophe Lemaire": "ルメール", "Mirco Demuro": "M.デムーロ", "Cristian Demuro": "C.デムーロ", "Heart Kameda": "亀田温心", "Tom Marquand": "マーカンド", "Michael Dee": "M.ディー",
    "Damian Lane": "レーン", "Thore Hammer Hansen": "ハマーハンセン", "Rachel King": "R.キング", "Mickaelle Michel": "ミシェル", "Joao Moreira": "モレイラ", "Ryan Moore": "ムーア",
    "Mickael Barzalona": "バルザローナ", "William Buick": "ビュイック", "Christophe Soumillon": "スミヨン", "Marie Velon": "ヴェロン", "Andrasch Starke": "シュタルケ", "Hollie Doyle": "H.ドイル",
    "Luke Morris": "L.モリス", "Rene Piechulek": "ピーヒュレク", "Bauyrzhan Murzabayev": "ムルザバエフ", "Rina Shiotsu": "塩津璃菜", "Kasumi Kamio": "神尾香澄", "Rui Funayama": "舟山瑠泉", "Seiya Morita": "森田誠也",
}
KANA = dict(zip("あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんがぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽ",
                "a i u e o ka ki ku ke ko sa shi su se so ta chi tsu te to na ni nu ne no ha hi fu he ho ma mi mu me mo ya yu yo ra ri ru re ro wa o n ga gi gu ge go za ji zu ze zo da ji zu de do ba bi bu be bo pa pi pu pe po".split()))


def roman(kana: str) -> str:
    """JRAの英語表記に合わせたローマ字。長音は書かない（ゆうが → yuga、おおの → ono）。"""
    out, i = "", 0
    while i < len(kana):
        c, n = kana[i], kana[i + 1 : i + 2]
        if n and n in "ゃゅょ" and c in KANA:
            base = KANA[c]
            out += (base[:-1] if base in ("shi", "chi", "ji") else base[:-1] + "y") + {"ゃ": "a", "ゅ": "u", "ょ": "o"}[n]
            i += 2
            continue
        out += (KANA.get(n, "").replace("ch", "t")[:1] if c == "っ" else KANA.get(c, ""))
        i += 1
    return re.sub(r"ou|oo", "o", re.sub(r"uu", "u", out))


def reading(text: str) -> tuple[str, str] | None:
    """記事の書き出し「'''川田 将雅'''（かわだ ゆうが、」→ ("Yuga Kawada", "川田将雅")"""
    m = re.search(r"'''([^'（(]+)'''\s*[（(]\s*([ぁ-ん]+)[ 　・]+([ぁ-ん]+)", text)
    return (f"{roman(m[3])} {roman(m[2])}".title(), re.sub(r"[ 　]", "", m[1])) if m else None


def horses(rows: list[dict], runners: pd.DataFrame) -> dict:
    label = {r["nk"]: re.sub(r"\s*[（(].*", "", r["ja"]) for r in rows}
    found = {}
    for name, ids in runners.groupby("horse_name")["horse_id"].unique().items():
        ja = {label[i] for i in ids if i in label}
        if len(ids) == 1 and len(ja) == 1 and re.fullmatch(r"[ァ-ヶー]{2,9}", kana := ja.pop()):
            found[name] = kana
    return found


def riders() -> dict:
    query = {"action": "query", "generator": "categorymembers", "gcmtitle": "Category:日本の騎手", "gcmnamespace": 0, "gcmlimit": 50, "prop": "revisions", "rvprop": "content", "rvslots": "main",
             "format": "json", "formatversion": 2}
    found, more = {}, {}
    while True:
        body = json.loads(get("https://ja.wikipedia.org/w/api.php", query | more))
        for page in body.get("query", {}).get("pages", []):
            if pair := reading(page.get("revisions", [{}])[0].get("slots", {}).get("main", {}).get("content", "")):
                found[pair[0]] = pair[1]
        if not (more := body.get("continue")):
            return found
        time.sleep(5)


def main() -> None:
    runners = pd.read_parquet(DATA_DIR / "runners.parquet", columns=["race_id", "horse_id", "horse_name", "jockey"]).astype(str)
    recent = runners[runners["race_id"].str[:4].astype(int) >= 2023]
    known = horses(list(csv.DictReader(io.StringIO(get("https://query.wikidata.org/sparql", {"query": LABELS}, "text/csv")))), recent)
    ride = {k.lower(): v for k, v in riders().items()}
    names = {j: ride[j.lower()] for j in recent["jockey"].unique() if j.lower() in ride} | EXTRA
    OUT.write_text(json.dumps({"horse": dict(sorted(known.items())), "jockey": dict(sorted(names.items()))}, ensure_ascii=False, separators=(",", ":")))
    print(f"馬{len(known)}頭、騎手{len(names)}人")


if __name__ == "__main__":
    main()
