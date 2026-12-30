"""馬と騎手の日本語名を集めて、web/names.json に書く。原本（JRAの英語サービス）には英語名しかない。

- 馬: Wikidata（CC0）の netkeiba の番号（JRAの登録番号と同じ）で結び付ける。同じ英語名の馬が2頭いて、
  日本語名が違うときは載せない
- 騎手: 日本語版Wikipediaの記事にある読みをローマ字に直し、英語名と突き合わせる。外国人騎手と、記事のない騎手は
  EXTRA に手で足す（JRAの発表か記事で確かめた人だけ）
- 種牡馬（父・母の父）: Wikidata の、JRAの登録番号と同じ番号を持つ馬の英語名と日本語名。同じ英語名で日本語名が2つあるときは載せない
- 調教師: Wikidata の読みをローマ字に直し、英語名と突き合わせる
- 見つからない名前は載せず、画面には英語名のまま出す

使い方: uv run python -m keiba.names（四半期に1回ほど。Wikipediaの混雑の制限で、10分ほどかかることがある）
"""

import csv
import io
import json
import re
import time
import unicodedata
from collections import defaultdict

import pandas as pd

from keiba.looks import get
from keiba.paths import DATA_DIR, ROOT

OUT = ROOT / "web" / "names.json"
LABELS = 'SELECT ?nk ?ja WHERE { ?h wdt:P10770 ?nk; rdfs:label ?ja. FILTER(LANG(?ja)="ja") }'
SIRES = 'SELECT ?en ?ja WHERE { ?h wdt:P10770 ?nk; rdfs:label ?ja; rdfs:label ?en. FILTER(LANG(?ja)="ja") FILTER(LANG(?en)="en") }'
TRAINERS = 'SELECT DISTINCT ?en ?ja ?kana WHERE { ?h wdt:P27 wd:Q17; wdt:P106 ?o; rdfs:label ?ja. VALUES ?o { wd:Q466640 wd:Q846750 } FILTER(LANG(?ja)="ja") OPTIONAL { ?h rdfs:label ?en. FILTER(LANG(?en)="en") } OPTIONAL { ?h wdt:P1814 ?kana } }'
EXTRA = {
    "Christophe Lemaire": "ルメール", "Mirco Demuro": "M.デムーロ", "Cristian Demuro": "C.デムーロ", "Heart Kameda": "亀田温心", "Tom Marquand": "マーカンド", "Michael Dee": "M.ディー",
    "Damian Lane": "レーン", "Thore Hammer Hansen": "ハマーハンセン", "Rachel King": "R.キング", "Mickaelle Michel": "ミシェル", "Joao Moreira": "モレイラ", "Ryan Moore": "ムーア",
    "Mickael Barzalona": "バルザローナ", "William Buick": "ビュイック", "Christophe Soumillon": "スミヨン", "Marie Velon": "ヴェロン", "Andrasch Starke": "シュタルケ", "Hollie Doyle": "H.ドイル",
    "Luke Morris": "L.モリス", "Rene Piechulek": "ピーヒュレク", "Bauyrzhan Murzabayev": "ムルザバエフ", "Rina Shiotsu": "塩津璃菜", "Kasumi Kamio": "神尾香澄", "Rui Funayama": "舟山瑠泉", "Seiya Morita": "森田誠也",
}
# 調教師のうち、Wikidata の読みや職業の記入がなく、機械では結び付けられない人（表記は Wikidata か JRA の発表で確かめた）
BARN = {
    "Aidan O'Brien": "A.オブライエン", "Akishi Higashida": "東田明士", "Daiki Yajima": "矢嶋大樹", "Daishi Ito": "伊藤大士", "Francis-Henri Graffard": "グラファール", "Fumio Koga": "古賀史生", "Haruki Sugiyama": "杉山晴紀",
    "Hideaki Asari": "浅利英明", "Hidekatsu Shimizu": "清水英克", "Hidekazu Asami": "浅見秀一", "Hiroki Kawashima": "河嶋宏樹", "Hiroki Koga": "古賀博樹", "Hiroyuki Oneda": "大根田裕之", "Hiroyuki Uehara": "上原博之",
    "Hitoshi Kotegawa": "小手川準", "Ikuo Aizawa": "相沢郁", "Inao Okada": "岡田稲男", "Katsunori Tanaka": "田中克典", "Kazuhiro Seishi": "勢司和浩", "Kazutomo Mori": "森一誠", "Kazuya Takahashi": "高橋一哉",
    "Kazuyoshi Kihara": "木原一良", "Kensuke Ogura": "小椋研介", "Kenta Fujino": "藤野健太", "Kiyoshi Hagiwara": "萩原清", "Kiyoshi Tani": "谷潔", "Koichi Ishizaka": "石坂公一", "Koichi Shinkai": "新開幸一",
    "Koji Maki": "牧浩二", "Kota Kato": "加藤公太", "Kunihide Matsuda": "松田国英", "Masaaki Koga": "古賀慎明", "Masahiro Otake": "大竹正博", "Masahiro Takeuchi": "竹内正洋", "Masaki Matsuyama": "松山将樹",
    "Masao Kasuya": "粕谷昌央", "Masashi Okuhira": "奥平雅士", "Masatatsu Kikukawa": "菊川正達", "Michio Minamida": "南田美知雄", "Mitsunori Makiura": "牧浦充徳", "Mitsuru Hashida": "橋田満", "Naohiro Yoshida": "吉田直弘",
    "Naoyuki Morita": "森田直行", "Naru Owada": "大和田成", "Noboru Takagi": "高木登", "Norio Fujisawa": "藤沢則雄", "Noriyuki Hori": "堀宣行", "Ryuji Okubo": "大久保龍志", "Satoru Kobiyama": "小桧山悟",
    "Satoshi Inoue": "井上智史", "Sei Ishizaka": "石坂正", "Shinichi Ito": "伊藤伸一", "Shinobu Homma": "本間忍", "Shinsuke Hashiguchi": "橋口慎介", "Shintaro Suzuki": "鈴木慎太郎", "Shoichi Temma": "天間昭一",
    "Shoichiro Wada": "和田正一郎", "Shota Nishizono": "西園翔太", "Suguru Shibata": "柴田卓", "Tadashige Nakagawa": "中川公成", "Taiki Chaki": "茶木太樹", "Takafumi Aoki": "青木孝文", "Takashi Saito": "斉藤崇史",
    "Takashi Suzuki": "鈴木孝志", "Takatoshi Miyaji": "宮地貴稔", "Takeshi Matsushita": "松下武士", "Tatsuo Fujiwara": "藤原辰雄", "Tetsuhide Tsuji": "辻哲英", "Tetsuya Kimura": "木村哲也", "Tomohiko Hatsuki": "羽月友彦",
    "Tomoyasu Sakaguchi": "坂口智康", "Toru Hayashi": "林徹", "Toru Kurita": "栗田徹", "Toshiaki Tajima": "田島俊明", "Toshihiro Ebina": "蛯名利弘", "Tsutomu Ogata": "緒方努", "Yasuo Tomomichi": "友道康夫",
    "Yasutoshi Matsunaga": "松永康利", "Yasuyuki Tsujino": "辻野泰之", "Yoichiro Asano": "浅野洋一郎", "Yoshiaki Sugiyama": "杉山佳明", "Yoshihiro Hatakeyama": "畠山吉宏", "Yoshihito Kitade": "北出成人",
    "Yoshitada Munakata": "宗像義忠", "Yoshitake Hashida": "橋田宜長", "Yoshiyasu Takahashi": "高橋祥泰", "Yoshiyuki Arakawa": "荒川義之", "Yukihiro Kato": "加藤征弘", "Yukio Inagaki": "稲垣幸雄", "Yutaka Okumura": "奥村豊",
    "Yutaka Takahashi": "高橋裕",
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


def plain(name: str) -> str:
    """つづりの揺れ（大文字、空白、記号、国名のかっこ、長音の印）を消した英語名。"""
    name = unicodedata.normalize("NFKD", re.sub(r"\(.*", "", name))
    return re.sub(r"[^a-z0-9]", "", "".join(c for c in name if not unicodedata.combining(c)).lower())


def sires(rows: list[dict], wanted: list[str]) -> dict:
    label = defaultdict(set)
    for r in rows:
        label[plain(r["en"])].add(re.sub(r"\s*[（(].*", "", r["ja"]))
    return {name: next(iter(ja)) for name in wanted if len(ja := label.get(plain(name), ())) == 1 and re.search(r"[ァ-ヶ]", next(iter(ja)))}


def trainers(rows: list[dict], wanted: list[str]) -> dict:
    label = defaultdict(set)
    for r in rows:
        ja = re.sub(r"[ 　]|[（(].*", "", r["ja"])
        kana = re.split(r"[ 　]+", r["kana"].strip())
        if len(kana) == 2:
            label[plain(f"{roman(kana[1])} {roman(kana[0])}")].add(ja)
        if r["en"]:
            label[plain(r["en"])].add(ja)
    return {name: next(iter(ja)) for name in wanted if len(ja := label.get(plain(name), ())) == 1}


def query(text: str) -> list[dict]:
    return list(csv.DictReader(io.StringIO(get("https://query.wikidata.org/sparql", {"query": text}, "text/csv"))))


def main() -> None:
    runners = pd.read_parquet(DATA_DIR / "runners.parquet", columns=["race_id", "horse_id", "horse_name", "jockey", "trainer", "sire", "damsire"]).astype(str)
    recent = runners[runners["race_id"].str[:4].astype(int) >= 2023]
    known = horses(query(LABELS), recent)
    ride = {k.lower(): v for k, v in riders().items()}
    names = {j: ride[j.lower()] for j in recent["jockey"].unique() if j.lower() in ride} | EXTRA
    stud = sires(query(SIRES), sorted(set(recent["sire"]) | set(recent["damsire"])))
    barn = trainers(query(TRAINERS), sorted(set(recent["trainer"]))) | BARN
    OUT.write_text(json.dumps({"horse": dict(sorted(known.items())), "jockey": dict(sorted(names.items())), "trainer": barn, "sire": stud}, ensure_ascii=False, separators=(",", ":")))
    print(f"馬{len(known)}頭、騎手{len(names)}人、調教師{len(barn)}人、種牡馬{len(stud)}頭")


if __name__ == "__main__":
    main()
