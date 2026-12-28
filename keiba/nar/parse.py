"""取得した月次ZIPを、中央と同じ形の表（races・runners・payouts）と、全券種のオッズの表にする。ばんえいは入れない。

使い方: uv run python -m keiba.nar.parse
"""

import io
import re
import zipfile

import numpy as np
import pandas as pd

from keiba.nar.fetch import RAW
from keiba.paths import DATA_DIR

OUT = DATA_DIR / "nar"
CODE = {"門別": "36", "盛岡": "40", "水沢": "41", "浦和": "42", "船橋": "43", "大井": "44", "川崎": "45", "金沢": "46",
        "笠松": "47", "名古屋": "48", "園田": "50", "姫路": "51", "高知": "54", "佐賀": "55"}  # 中央の01〜10と重ならない、このアプリの中だけの番号
GOING = {"良": "Standard", "稍重": "Good", "重": "Muddy", "不良": "Sloppy"}
SEX = {"牡": "C", "牝": "F", "セン": "G", "セ": "G"}
BETS = {"単勝": "win", "複勝": "place", "枠複": "bracket", "枠単": "bracket_exacta", "馬複": "quinella", "馬単": "exacta", "ワイド": "wide", "３連複": "trio", "３連単": "trifecta"}
PAID = [("win", ["単勝組番"], "単勝払戻金（円）"), *[("place", [f"複勝組番{i}"], f"複勝払戻金{i}（円）") for i in (1, 2, 3)],
        ("quinella", ["馬複組番1", "馬複組番2"], "馬複払戻金（円）"), ("exacta", ["馬単組番1", "馬単組番2"], "馬単払戻金（円）"),
        *[("wide", [f"ワイド組番{i}馬番1", f"ワイド組番{i}馬番2"], f"ワイド払戻金{i}（円）") for i in (1, 2, 3)],
        ("trio", [f"３連複組番馬番{i}" for i in (1, 2, 3)], "３連複払戻金（円）"), ("trifecta", [f"３連単組番馬番{i}" for i in (1, 2, 3)], "３連単払戻金（円）")]


def read(path, part: str) -> pd.DataFrame:
    with zipfile.ZipFile(path) as z:
        names = [n for n in z.namelist() if n.endswith(f"{part}.csv")]
        frames = [pd.read_csv(io.BytesIO(z.read(n)), encoding="utf-8-sig", dtype=str) for n in sorted(names)]
    d = pd.concat(frames, ignore_index=True)
    d = d[d["競馬場"].isin(CODE)]
    return d.assign(race_id=d["競走年月日"] + d["競馬場"].map(CODE) + d["レース番号"].str.zfill(2))


def seconds(v) -> float:
    """1303 → 1分30秒3。"""
    if not isinstance(v, str) or not v.isdigit() or int(v) == 0:
        return np.nan
    n = int(v)
    return n // 1000 * 60 + n % 1000 / 10


def corner(text) -> dict[int, int]:
    """「1,(9,4),12-3」のような通過順を、馬番ごとの順位にする。かっこの中は並んでいたので同じ順位とする。"""
    out: dict[int, int] = {}
    place = 1
    for group in re.findall(r"\([^)]*\)|\d+", text if isinstance(text, str) else ""):
        horses = [int(x) for x in re.findall(r"\d+", group)]
        for h in horses:
            out.setdefault(h, place)
        place += len(horses)
    return out


def races_of(d: pd.DataFrame) -> pd.DataFrame:
    num = lambda c: pd.to_numeric(d[c], errors="coerce")  # noqa: E731
    hhmm = d["発走時刻"].fillna("").str.zfill(4)
    return pd.DataFrame({
        "race_id": d["race_id"], "date": pd.to_datetime(d["競走年月日"]).dt.strftime("%Y-%m-%d"), "course": d["競馬場"], "race_no": num("レース番号"),
        "title": d["レース名"], "distance": num("距離"), "surface": np.where(d["芝ダート区分"] == "芝", "turf", "dirt"), "going": d["馬場"].map(GOING), "weather": d["天候"],
        "post_time": hhmm.str[:2] + ":" + hhmm.str[2:], "condition": d["条件"], "purse": num("1着賞金(円)"), "jump": False, "last3f": num("上がり3F"),
        "first3f": (num("ハロンタイム1") + num("ハロンタイム2") + num("ハロンタイム3")).where((num("距離") % 200 == 0) & (num("ハロンタイム1") > 5)),  # 最初の区間が200mのレースだけ
        "corners": d[[f"コーナー通過順{i}" for i in range(1, 9)]].apply(lambda r: "|".join(x for x in r if isinstance(x, str)), axis=1),
    }).drop_duplicates("race_id")


def runners_of(d: pd.DataFrame, races: pd.DataFrame) -> pd.DataFrame:
    num = lambda c: pd.to_numeric(d[c], errors="coerce")  # noqa: E731
    out = pd.DataFrame({
        "race_id": d["race_id"], "frame_no": num("枠番"), "horse_no": num("馬番"), "horse_id": d["馬名"] + "_" + d["生年月日"].fillna(""), "horse_name": d["馬名"], "sex": d["性"].map(SEX), "age": num("齢"),
        "coat": d["毛色"], "carried": pd.to_numeric(d["負担重量"].str.extract(r"([\d.]+)")[0], errors="coerce"), "light": d["負担重量"].str.contains(r"^\D").fillna(False), "sire": d["父馬名"], "dam": d["母馬名"], "damsire": d["母父馬名"],
        "jockey": d["騎手名"], "jockey_home": d["騎手所属"], "trainer": d["調教師"], "trainer_home": d["調教師所属"], "owner": d["馬主氏名"], "breeder": d["生産牧場名"],
        "weight": num("馬体重").where(lambda v: v > 200), "weight_diff": num("馬体重増減"), "record": d["全成績"], "finish_pos": num("着順"), "time_s": d["タイム"].map(seconds), "last3f": num("上がり3F"), "popularity": num("人気"),
        "scratched": d["着差"].isin(["出走取消", "競走除外"]),
    }).drop_duplicates(["race_id", "horse_no"])
    order = {rid: [corner(t) for t in text.split("|")] for rid, text in races.set_index("race_id")["corners"].items()}
    spots = [[c.get(no) for c in order.get(rid, [])][-4:] for rid, no in zip(out["race_id"], out["horse_no"])]  # 5つ以上あるときは最後の4つ
    for i in range(4):
        out[f"corner{i + 1}"] = pd.array([(([None] * (4 - len(s))) + s)[i] if s else None for s in spots], dtype="Float64")
    return out


def payouts_of(d: pd.DataFrame) -> pd.DataFrame:
    parts = []
    for bet, cols, paid in PAID:
        x = d[d[paid].notna() & d[cols].notna().all(axis=1)]
        nums = x[cols].astype(int).to_numpy()
        if bet not in ("exacta", "trifecta"):
            nums = np.sort(nums, axis=1)
        parts.append(pd.DataFrame({"race_id": x["race_id"].to_numpy(), "bet": bet, "combo": ["-".join(map(str, r)) for r in nums], "payout": x[paid].astype(int).to_numpy()}))
    return pd.concat(parts, ignore_index=True).drop_duplicates()


def odds_of(d: pd.DataFrame) -> pd.DataFrame:
    """組み合わせは、順番の決まりがない券種では小さい順にした 100進の番号（1-12-3 → 011203）にする。"""
    nums = d[["番号1", "番号2", "番号3"]].apply(pd.to_numeric).fillna(0).astype(int).to_numpy()
    bet = d["賭式"].map(BETS)
    free = ~bet.isin(["exacta", "trifecta", "bracket_exacta"]).to_numpy()
    size = (nums > 0).sum(1)
    for k in (2, 3):
        rows = free & (size == k)
        nums[rows, :k] = np.sort(nums[rows, :k], axis=1)
    code = np.where(size == 1, nums[:, 0], np.where(size == 2, nums[:, 0] * 100 + nums[:, 1], nums[:, 0] * 10000 + nums[:, 1] * 100 + nums[:, 2]))
    return pd.DataFrame({"race_id": d["race_id"].astype("category"), "bet": bet.astype("category"), "code": code.astype("int32"), "odds": pd.to_numeric(d["オッズ"], errors="coerce").astype("float32")}).reset_index(drop=True)


def main() -> None:
    races, runners, payouts = [], [], []
    for path in sorted(RAW.glob("*_race.zip")):
        r = races_of(read(path, "racelist"))
        races.append(r)
        runners.append(runners_of(read(path, "horselist"), r))
        payouts.append(payouts_of(read(path, "payback")))
    races, runners, payouts = (pd.concat(x, ignore_index=True) for x in (races, runners, payouts))
    (OUT / "odds").mkdir(exist_ok=True)
    wins = []
    for path in sorted(RAW.glob("*_odds.zip")):
        o = odds_of(read(path, "odds"))
        o.to_parquet(OUT / "odds" / f"{path.name[:6]}.parquet", index=False)
        wins.append(o[o["bet"] == "win"][["race_id", "code", "odds"]].astype({"race_id": str}))
    win = pd.concat(wins).rename(columns={"code": "horse_no"}) if wins else pd.DataFrame(columns=["race_id", "horse_no", "odds"])
    runners = runners.merge(win, on=["race_id", "horse_no"], how="left")
    races.to_parquet(OUT / "races.parquet", index=False)
    runners.to_parquet(OUT / "runners.parquet", index=False)
    payouts.to_parquet(OUT / "payouts.parquet", index=False)
    print(f"{races['date'].min()}〜{races['date'].max()} {len(races)}レース {len(runners)}頭、単勝オッズあり{runners['odds'].notna().sum()}頭")


if __name__ == "__main__":
    main()
