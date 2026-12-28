"""保存済みの結果ページ（HTML原本）を、レース・出走馬・払戻の3つの表にする。

方針:
- 完走しなかった馬も捨てない。競走中止・失格は「負け」、取消・除外は「返還」として
  区別できるように、着順欄の原文を status_raw に残す。
- 馬は登録番号（horseno 属性）で同定する。英語名は同名馬があるため鍵にしない。
- 騎手・調教師・血統は、着順ではなく馬名で結び付ける（同着で取り違えないため）。

使い方: uv run python -m keiba.parse
"""

import gzip
import json
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import pandas as pd
from lxml import html as LH

from keiba.paths import DATA_DIR, RAW_DIR

COURSES = {
    "01": "札幌", "02": "函館", "03": "福島", "04": "新潟", "05": "東京",
    "06": "中山", "07": "中京", "08": "京都", "09": "阪神", "10": "小倉",
}
BET_TYPES = ["win", "place", "bracket", "quinella", "wide", "exacta", "trio", "trifecta"]
HEADER_RE = re.compile(
    r"([A-Z][a-z]+ \d{1,2}, \d{4}),\s*(\d{3,4})m,\s*(Turf|Dirt|Jump)\s*([A-Za-z ]*?)\s*,\s*([A-Za-z ]+?)\s*,\s*Post time\s*(\d{1,2}:\d{2})"
)
ORDINAL_RE = re.compile(r"^(\d+)(?:st|nd|rd|th)$")


def text(el) -> str:
    return re.sub(r"\s+", " ", el.text_content().replace("\xa0", " ")).strip()


def number(value: str, cast=float):
    try:
        return cast(value.replace(",", ""))
    except ValueError:
        return None


def seconds(value: str) -> float | None:
    m = re.match(r"^(?:(\d+):)?(\d+\.\d)$", value)
    return int(m.group(1) or 0) * 60 + float(m.group(2)) if m else None


def leaf_tables(doc, needle: str):
    """needle を含む表のうち、最も内側のものを返す。"""
    for table in doc.iter("table"):
        if needle in table.text_content() and not any(
            needle in t.text_content() for t in table.iterdescendants("table")
        ):
            return table
    return None


def parse_runners(doc) -> list[dict]:
    runners = []
    for link in doc.xpath("//a[@horseno]"):
        row = next(link.iterancestors("tr"))
        cells = [text(c) for c in row.xpath("./td|./th")]
        if len(cells) != 14:
            continue
        m = ORDINAL_RE.match(cells[0])
        sex_age = re.match(r"^([A-Z]+)(\d+)$", cells[4].replace(" ", ""))
        corners = [number(re.sub(r"\D", "", c) or "x", int) for c in cells[6:10]]
        runners.append(
            {
                "finish_pos": int(m.group(1)) if m else None,
                "status_raw": cells[0],
                "frame_no": number(cells[1], int),
                "horse_no": number(cells[2], int),
                "horse_id": link.get("horseno"),
                "horse_name": re.sub(r"\([A-Z]{2,3}\)$", "", link.get("bamei") or cells[3]).strip(),
                "sex": sex_age.group(1) if sex_age else None,
                "age": int(sex_age.group(2)) if sex_age else None,
                "carried": number(cells[5]),
                "corner1": corners[0], "corner2": corners[1],
                "corner3": corners[2], "corner4": corners[3],
                "time_s": seconds(cells[10]),
                "margin": cells[11] or None,
                "popularity": number(cells[12], int),
                "odds": number(cells[13]),
            }
        )
    return runners


def attach_people(doc, runners: list[dict]) -> None:
    """血統・騎手・調教師の表を馬名で結び付ける。"""
    names = {r["horse_name"]: r for r in runners}
    for row in doc.iter("tr"):
        cells = row.xpath("./td|./th")
        if len(cells) not in (5, 6, 7):
            continue
        lines = [[re.sub(r"\s+", " ", t).strip() for t in c.itertext() if t.strip()] for c in cells]
        name = re.sub(r"\([A-Z]{2,3}\)$", "", " ".join(lines[1])).strip() if lines[1] else ""
        runner = names.get(name)
        flat = [x for cell in lines[2:] for x in cell]
        if runner is None or len(flat) < 8:
            continue
        keys = ["sire", "dam", "damsire", "damdam", "jockey", "trainer", "owner", "breeder"]
        runner.update(dict(zip(keys, flat)))


def parse_payouts(doc) -> tuple[list[dict], dict]:
    table = None
    for t in doc.iter("table"):
        first = t.xpath("./tr[1]|./tbody/tr[1]")
        if first and text(first[0]).startswith("Win Show") and "PAY-OFF" in t.text_content():
            table = t
    if table is None:
        return [], {}
    payouts, sold = [], {}
    for row in table.xpath("./tr|./tbody/tr"):
        cells = row.xpath("./td|./th")
        values = [text(c) for c in cells]
        if values and values[0].startswith("Sold"):
            sold = {f"sold_{b}": number(v, int) for b, v in zip(BET_TYPES, values[1:])}
            continue
        if values and values[0].startswith("PAY-OFF"):
            values = values[1:]
        if len(values) != 16:
            continue
        for i, bet in enumerate(BET_TYPES):
            combo = re.sub(r"\s+", "", values[2 * i])
            amount = number(values[2 * i + 1], int)
            if re.match(r"^\d+(-\d+)*$", combo) and amount:
                payouts.append({"bet": bet, "combo": combo, "payout": amount})
    return payouts, sold


def parse_page(page: str, ymd: str, jo: str, race_no: int) -> dict:
    # lxml はコメントで閉じる表記の崩れに弱いので、先にコメントを落とす
    doc = LH.fromstring(re.sub(r"(?s)<!--.*?-->|<script.*?</script>", "", page))
    body = text(doc)
    header = HEADER_RE.search(body)
    if not header:
        raise ValueError("見出しを読めない")
    race_id = f"{ymd}{jo}{race_no:02d}"
    after = body[header.end(): header.end() + 260]
    cond = after.split("1st 2nd 3rd")[0].strip()
    runners = parse_runners(doc)
    if not runners:
        raise ValueError("出走馬を読めない")
    attach_people(doc, runners)
    payouts, sold = parse_payouts(doc)
    purse = re.search(r"Value of race:\s*([\d,]+)", cond)
    title = body[: header.start()].rsplit(f" {race_no}R ", 1)[-1].strip()
    lap = re.search(r"Lap tm\(1/10s\.\)\s*([\d.\- ]+)", body)
    laps = [float(x) for x in re.findall(r"\d+\.\d", lap.group(1))] if lap else []
    race = {
        "race_id": race_id,
        "date": f"{ymd[:4]}-{ymd[4:6]}-{ymd[6:]}",
        "course": COURSES[jo],
        "race_no": race_no,
        "title": title[-80:],
        "distance": int(header.group(2)),
        "surface": header.group(3).lower(),
        "going": header.group(4).strip(),
        "weather": header.group(5).strip(),
        "post_time": header.group(6),
        "condition": cond.split(", Value of race")[0],
        "purse": number(purse.group(1), int) if purse else None,
        "jump": header.group(3) == "Jump",
        "last3f": round(sum(laps[-3:]), 1) if len(laps) >= 4 else None,
        "first3f": round(sum(laps[:3]), 1) if len(laps) >= 4 else None,
        **sold,
    }
    return {
        "race": race,
        "runners": [{"race_id": race_id, **r} for r in runners],
        "payouts": [{"race_id": race_id, **p} for p in payouts],
    }


def parse_file(path: Path) -> dict:
    ymd, stem = path.parent.name, path.name.split(".")[0]
    try:
        page = gzip.decompress(path.read_bytes()).decode("utf-8")
        return parse_page(page, ymd, stem[:2], int(stem[2:]))
    except Exception as e:  # 1件の不良で全体を止めず、件数を必ず報告する
        return {"error": f"{ymd}/{stem}: {type(e).__name__}: {e}"}


def read(paths: list[Path]) -> tuple[dict[str, pd.DataFrame], list[str]]:
    """原本を、レース・出走馬・払戻の3つの表にする。読めなかった原本は、理由を返す。"""
    with ProcessPoolExecutor() as pool:
        results = list(pool.map(parse_file, paths, chunksize=32))
    good = [r for r in results if "error" not in r]
    return {
        "races": pd.DataFrame([r["race"] for r in good]),
        "runners": pd.DataFrame([x for r in good for x in r["runners"]]),
        "payouts": pd.DataFrame([x for r in good for x in r["payouts"]]),
    }, [r["error"] for r in results if "error" in r]


def add(paths: list[Path]) -> None:
    """保存済みの表に、新しい原本の分だけを足す。過去の原本が手元になくても使える。"""
    fresh, errors = read(paths)
    if errors:
        raise ValueError(f"読めない原本がある: {errors[:5]}")
    ids = set(fresh["races"]["race_id"])
    for name, frame in fresh.items():
        old = pd.read_parquet(DATA_DIR / f"{name}.parquet")
        both = pd.concat([old[~old["race_id"].isin(ids)], frame[old.columns].astype(old.dtypes)], ignore_index=True)
        both.to_parquet(DATA_DIR / f"{name}.parquet", index=False)


def build() -> dict[str, pd.DataFrame]:
    paths = sorted(RAW_DIR.glob("*/*.html.gz"))
    tables, errors = read(paths)
    for name, frame in tables.items():
        frame.to_parquet(DATA_DIR / f"{name}.parquet", index=False)
    (DATA_DIR / "parse_errors.json").write_text(json.dumps(errors, ensure_ascii=False, indent=1))
    print(f"原本{len(paths)}件 解析{len(tables["races"])}件 失敗{len(errors)}件 {errors[:5]}")
    return tables


if __name__ == "__main__":
    build()
    sys.exit(0)
