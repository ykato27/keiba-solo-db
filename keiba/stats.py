"""「データ」の画面が読む集計を web/data に書き出す。毎日の更新（cloud.py → export.py）の中で動き、結果が入るたびに自動で作り直す。

- data.json: 週ごとの馬場の傾向、次走で見直したい馬、騎手・厩舎・種牡馬の順位、コースの一覧
- course-<場><t|d><距離>.json: コース別の成績（枠・脚質・人気・騎手・血統・厩舎・前走からの変化）と、クラス別の勝ち時計
- sheet-<開催日>.json: その日の出走馬を見比べるための数字。そのレースより前の結果だけで数える

数え方の決まり:
- 成績は直近5年。1つのまとまりは [出走数, 1着, 3着以内, 人気との比]
- 人気との比は、3着以内の実際の数 ÷ 同じ人気・頭数の馬の平均から見込まれる数。1より大きいほど、人気以上に走っている
- 2026-01-01〜12-20 は、予想の最後の確認に残してある（experiments/plan.yaml）。オッズや人気と比べる「人気との比」には入れず、着順だけを数える
- 予想のモデルは、この集計を使わない。ここが失敗しても、予想の公開は止めない（export.py）
"""

import json

import numpy as np
import pandas as pd

from keiba.parse import COURSES

YEARS, SEALED = 5, ("2026-01-01", "2026-12-20")
CODE = {v: k for k, v in COURSES.items()}
KIND = {"turf": "芝", "dirt": "ダート"}
WET = {"Yielding", "Soft", "Muddy", "Sloppy", "Good"}
STYLES, RESTS = ["逃げ", "先行", "差し", "追込"], ["中2週以内", "中3〜8週", "中9週以上"]
TRIPS = ["距離短縮", "同じ距離", "距離延長"]
CLASSES = ["新馬", "未勝利", "1勝", "2勝", "3勝", "OP"]
SHEETS = 40  # 見比べる数字を作る開催日の数。新しい日から
BASE = 80  # 古馬1勝クラスの、1〜3着の平均にあたる指数
FLOW, REAR, NEAR = .6, .6, 1.0  # 「前が止まらない中で追い上げた馬」の条件（flags）


def classes(races: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    """クラスと年齢。原本に条件の名前がないので、賞金の合計で分ける（1勝・2勝・3勝クラスの額は重ならない）。"""
    c, p = races["condition"].fillna(""), races["purse"].fillna(0) / 1e6
    old = c.str.contains("& Up", regex=False)
    k = np.select([c.str.contains("Newcomer"), c.str.contains("Maiden"), p < 18, ~old, p < 26, p < 33], ["新馬", "未勝利", "1勝", "OP", "2勝", "3勝"], "OP")
    return k, np.select([old, c.str.contains("2-Year")], ["古馬", "2歳"], "3歳")


def clock(races: pd.DataFrame, runners: pd.DataFrame) -> tuple[pd.DataFrame, pd.Series, pd.Series]:
    """1〜3着の平均タイム（1000mあたりの秒）を、コースの標準・クラスの差・その日の馬場の差に分ける。"""
    lead = runners[runners["finish_pos"] <= 3].groupby("race_id")["time_s"].mean()
    r = races.assign(lead=lead.reindex(races.index) / races["distance"] * 1000)
    r["level"], r["track"] = r["surface"] + r["klass"] + r["ages"], r["date"] + r["course"] + r["surface"]
    x = r.dropna(subset=["lead"])
    cls, day = pd.Series(0.0, x["level"].unique()), pd.Series(0.0, x["track"].unique())
    for _ in range(12):
        par = (x["lead"] - x["level"].map(cls) - x["track"].map(day)).groupby(x["key"]).median()
        cls = (x["lead"] - x["key"].map(par) - x["track"].map(day)).groupby(x["level"]).median()
        left = (x["lead"] - x["key"].map(par) - x["level"].map(cls)).groupby(x["track"])
        day = left.median() * left.size() / (left.size() + 1.5)  # レースの少ない日は、控えめに見る
    r["variant"] = r["track"].map(day)
    return r, par, cls


def expected(runners: pd.DataFrame) -> pd.Series:
    """同じ人気・同じくらいの頭数の馬が、3着以内に入る割合。残してある期間は使わず、値も付けない。"""
    size, open_ = pd.cut(runners["field"], [0, 7, 10, 13, 20], labels=False), ~runners["date"].between(*SEALED)
    rate = runners["in3"].where(open_).groupby([runners["popularity"], size]).transform("mean")
    return rate.where(open_)


def prepare(races: pd.DataFrame, runners: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    since = f"{int(races['date'].max()[:4]) - YEARS - 2}-01-01"
    races = races[races["date"] >= since].copy()
    races["key"] = races["course"].map(CODE) + races["surface"].str[0] + races["distance"].astype(str)
    races["klass"], races["ages"] = classes(races)
    u = runners[runners["race_id"].isin(races.index)].copy()
    races, par, cls = clock(races, u)
    u = u.drop(columns=["edge", "why", "vs"], errors="ignore").join(races[["course", "surface", "distance", "going", "key", "variant", "race_no"]], on="race_id")
    u["win"], u["in3"] = (u["finish_pos"] == 1).astype(int), (u["finish_pos"] <= 3).astype(int)
    u["exp"] = expected(u)
    pace = u["time_s"] / u["distance"] * 1000 - u["key"].map(par) - u["variant"]
    u["index"] = (BASE - 10 * (pace - u["surface"].map({s: cls.get(f"{s}1勝古馬", 0) for s in KIND}))).round()
    u["index"] = u["index"].where(u["index"] >= BASE - 50)  # 大きく離された馬は、力を表さないので出さない
    u["behind"] = u["time_s"] - u["best"]
    last = u["corner4"].fillna(u["corner3"])
    u["place"] = ((last - 1) / (u["field"] - 1)).clip(0, 1)
    u["gate"] = ((u["horse_no"] - 1) / (u["field"] - 1)).clip(0, 1)
    u["style"] = np.select([last.isna(), last == 1, u["place"] <= 1 / 3, u["place"] <= 2 / 3], [None, *STYLES[:3]], STYLES[3])
    u["band"] = np.select([u["distance"] <= 1400, u["distance"] <= 1800, u["distance"] <= 2200], ["〜1400m", "1500〜1800m", "1900〜2200m"], "2300m〜")
    u["wet"] = u["going"].isin(WET)
    u = u.sort_values(["horse_id", "date"], kind="stable")
    by = u.groupby("horse_id")
    u["rest"] = rests((pd.to_datetime(u["date"]) - pd.to_datetime(by["date"].shift(1))).dt.days)
    before = by["distance"].shift(1)
    u["trip"] = np.select([before.isna(), before > u["distance"], before == u["distance"]], [None, TRIPS[0], TRIPS[1]], TRIPS[2])
    for c in ("date", "finish_pos", "in3", "exp"):
        u[f"next_{c}"] = by[c].shift(-1)
    u["flag"] = flags(u)
    told = u[u["flag"] & u["next_exp"].notna()]
    return races, u, {"n": len(told), "in3": round(float(told["next_in3"].mean()), 3), "exp": round(float(told["next_exp"].mean()), 3), "par": par, "cls": cls}


def rests(days: pd.Series) -> np.ndarray:
    return np.select([days.isna(), days <= 21, days <= 63], [None, *RESTS[:2]], RESTS[2])


def flags(u: pd.DataFrame) -> pd.Series:
    """前にいた馬がそのまま上位に残ったレースで、後ろから1秒差以内の、上位半分まで来た、勝っていない馬。"""
    x = u[u["place"].notna() & (u["field"] >= 8)]
    a, b = x.groupby("race_id")["place"].rank(), x["finish_pos"]
    m = pd.DataFrame({"r": x["race_id"], "a": a, "b": b, "ab": a * b, "aa": a * a, "bb": b * b}).groupby("r").mean()
    flow = (m["ab"] - m["a"] * m["b"]) / np.sqrt((m["aa"] - m["a"] ** 2) * (m["bb"] - m["b"] ** 2))  # 4コーナーの位置と着順の相関
    return (u["race_id"].map(flow) >= FLOW) & (u["place"] >= REAR) & (u["behind"] <= NEAR) & (u["finish_pos"] > 1) & (u["finish_pos"] <= u["field"] / 2)


def tally(u: pd.DataFrame, by) -> dict:
    """[出走数, 1着, 3着以内, 人気との比]。見込みが3回に満たないときの比は、偶然が大きいので出さない。"""
    u = u.assign(told=u["in3"].where(u["exp"].notna()))
    g = u.groupby(by, observed=True)[["win", "in3", "told", "exp"]].sum().assign(n=u.groupby(by, observed=True).size())
    return {k: [int(n), int(w), int(p), round(t / e, 2) if e >= 3 else None] for k, w, p, t, e, n in g.itertuples()}


def ranked(cells: dict, count: int, least: int = 0) -> list:
    return [[k, *v] for k, v in sorted(cells.items(), key=lambda kv: (-kv[1][2], kv[1][0])) if v[0] >= least][:count]


def years_before(date: str, years: int) -> str:
    return f"{int(date[:4]) - years}{date[4:]}"


# ---- コース別 ---------------------------------------------------------------
def course(races: pd.DataFrame, u: pd.DataFrame, par: float, cls: pd.Series) -> dict:
    first = races.iloc[0]
    rows = lambda column, names: [[k, *cells.get(k, [0, 0, 0, None])] for cells in [tally(u, column)] for k in names]
    fav = np.select([u["popularity"] <= 3, u["popularity"] <= 6, u["popularity"] <= 9], [u["popularity"].fillna(0).astype(int).astype(str) + "番人気", "4〜6番人気", "7〜9番人気"], "10番人気〜")
    good = u[(u["win"] == 1) & ~u["wet"] & u["time_s"].notna()].join(races[["klass", "ages"]], on="race_id")
    times = [[k, len(t), round(float(t.median()), 1), round(float(t.min()), 1)] for k in CLASSES if len(t := good.loc[good["klass"] == k, "time_s"]) >= 3]
    return {"course": first["course"], "surface": KIND[first["surface"]], "distance": int(first["distance"]), "races": len(races), "field": round(float(u.groupby("race_id").size().mean()), 1),
            "pace": [round(float(races[c].median()), 1) if races[c].notna().any() else None for c in ("first3f", "last3f")], "times": times,
            "all": tally(u, np.zeros(len(u)))[0], "gate": rows("frame_no", range(1, 9)), "style": rows("style", STYLES), "fav": rows(fav, ["1番人気", "2番人気", "3番人気", "4〜6番人気", "7〜9番人気", "10番人気〜"]),
            "rest": rows("rest", RESTS), "trip": rows("trip", TRIPS), **{name: ranked(tally(u, c), 15) for name, c in (("jockey", "jockey"), ("sire", "sire"), ("damsire", "damsire"), ("trainer", "trainer"))}}


# ---- 週ごと -----------------------------------------------------------------
def weekends(dates: list[str]) -> list[list[str]]:
    """続いた開催（間が3日以内）を1つにまとめる。新しい順。"""
    out: list[list[str]] = []
    for d in sorted(dates, reverse=True):
        if out and (pd.Timestamp(out[-1][-1]) - pd.Timestamp(d)).days <= 2:
            out[-1].append(d)
        else:
            out.append([d])
    return [sorted(w) for w in out]


def lean(u: pd.DataFrame, value: str) -> pd.Series:
    """1〜3着の馬の位置（0が先頭・最内）の平均が、そのコースの普段とどれだけ違うか。レースごと。"""
    top = u[(u["in3"] == 1) & u[value].notna()]
    mean = top.groupby("race_id")[value].mean()
    key = top.groupby("race_id")["key"].first()
    return mean - mean.groupby(key).transform("mean")


def week(days: list[str], races: pd.DataFrame, u: pd.DataFrame, leans: dict, kana: dict) -> dict:
    now, mine = races[races["date"].isin(days)], u[u["date"].isin(days)]
    places = []
    for (place, kind), g in now.groupby(["course", "surface"], sort=False):
        ids, h = g.index, mine[mine["race_id"].isin(g.index)]
        sure = {k: v.reindex(ids).dropna() for k, v in leans.items()}
        z = {k: round(float(v.mean() / (leans[k].std() / np.sqrt(len(v)))), 1) if len(v) >= 4 else None for k, v in sure.items()}
        fast = [round(-float(v), 2) for v in g.groupby("date")["variant"].first()]
        places.append({"course": place, "surface": KIND[kind], "races": len(g), "going": [list(dict.fromkeys(x["going"].tolist())) for _, x in g.groupby("date")], "days": sorted(g["date"].unique()),
                       "fast": fast, "front": z["place"], "inner": z["gate"], "fav": tally(h[h["popularity"] == 1], "popularity").get(1, [0, 0, 0, None])[:3]})
    hot = [[k, *v[:3]] for k, v in sorted(tally(mine, "jockey").items(), key=lambda kv: (-kv[1][1], -kv[1][2], kv[1][0]))[:5]]
    again = mine[mine["flag"]].sort_values(["behind", "finish_pos"])
    return {"from": days[0], "to": days[-1], "places": places, "jockey": hot, "again": [horse(r, kana) for r in again.head(12).itertuples()]}


def horse(r, kana: dict) -> dict:
    return {"id": r.race_id, "day": r.date, "place": f"{r.course}{r.race_no}R", "trip": f"{KIND[r.surface]}{r.distance}m", "no": int(r.horse_no), "frame": int(r.frame_no), "name": r.horse_name, **({"kana": kana[str(r.horse_id)]} if str(r.horse_id) in kana else {}),
            "finish": int(r.finish_pos), "behind": round(float(r.behind), 1), "corner": int(r.corner4 if pd.notna(r.corner4) else r.corner3), "field": int(r.field), "index": None if pd.isna(r.index_) else int(r.index_)}


# ---- 出走馬の見比べ ------------------------------------------------------------
def sheet(date: str, races: pd.DataFrame, entries: pd.DataFrame, u: pd.DataFrame, by_horse: dict, after: dict) -> dict:
    """1日分。date より前の結果だけを使う。by_horse は馬ごとの過去のレース、after はレースごとの、出走した馬の次のレースの日と着順。"""
    past = u[(u["date"] >= years_before(date, YEARS)) & (u["date"] < date)]
    e = entries.join(races[["course", "surface", "distance"]], on="race_id")
    e["band"] = np.select([e["distance"] <= 1400, e["distance"] <= 1800, e["distance"] <= 2200], ["〜1400m", "1500〜1800m", "1900〜2200m"], "2300m〜")
    e["wet"] = True
    runs = {h: [q for q in by_horse.get(h, []) if q[0] < date][:5] for h in e["horse_id"].unique()}
    e["rest"] = rests(pd.Series([(pd.Timestamp(date) - pd.Timestamp(runs[h][0][0])).days if runs[h] else np.nan for h in e["horse_id"]], index=e.index))
    year = past[past["date"] >= years_before(date, 1)]
    cuts = {"jc": (past, ["jockey", "course", "surface"]), "j1": (year, ["jockey"]), "jt": (past, ["jockey", "trainer"]), "sb": (past, ["sire", "surface", "band"]), "sc": (past, ["sire", "course", "surface"]),
            "sw": (past[past["wet"] == True], ["sire", "surface", "wet"]), "db": (past, ["damsire", "surface", "band"]), "tc": (past, ["trainer", "course", "surface"]), "tr": (past, ["trainer", "rest"])}
    cells = {}
    for name, (frame, by) in cuts.items():
        cells[name] = tally(frame[frame[by[0]].isin(set(e[by[0]]))], by if len(by) > 1 else by[0])
    levels: dict = {}
    for race_id in {q[1] for v in runs.values() for q in v}:
        found = [(h, pos) for h, day, pos in after.get(race_id, []) if day < date]
        levels[race_id] = (dict(found), len(found), sum(p == 1 for _, p in found), sum(p <= 3 for _, p in found))
    out: dict = {}
    for r in e.itertuples():
        row = {}
        for name, (_, by) in cuts.items():
            key = tuple(getattr(r, c) for c in by)
            if found := cells[name].get(key if len(by) > 1 else key[0]):
                row[name] = found
        told = []
        for d, race_id, index, flag in runs[r.horse_id]:
            own, n, w, p = levels[race_id]
            if (pos := own.get(r.horse_id)) is not None:  # その馬自身の次のレースは数えない
                n, w, p = n - 1, w - (pos == 1), p - (pos <= 3)
            told.append([index, int(flag), n, w, p])
        out.setdefault(r.race_id, {})[str(int(r.horse_no))] = row | {"runs": told, **({"rest": r.rest} if isinstance(r.rest, str) else {})}
    return out


def build(races: pd.DataFrame, runners: pd.DataFrame, ahead: pd.DataFrame, horses: pd.DataFrame, days: list[str], kana: dict, write, only: set | None = None) -> None:
    """races・runners は結果の表、ahead・horses はこれから走るレース。days は画面に載せている開催日で、only があれば、見比べる数字はその日だけを作り直す。"""
    races, u, flow = prepare(races, runners)
    par, cls = flow.pop("par"), flow.pop("cls")
    until = races["date"].max()
    recent = u[u["date"] >= years_before(until, YEARS)]
    courses = []
    for key, g in recent.groupby("key"):
        own = races.loc[g["race_id"].unique()]
        if len(own) < 5:
            continue
        write(f"course-{key}", {"from": years_before(until, YEARS), "to": until} | course(own, g, par.get(key), cls))
        courses.append([key, own["course"].iloc[0], KIND[own["surface"].iloc[0]], int(own["distance"].iloc[0]), len(own)])
    leans = {k: lean(recent, k) for k in ("place", "gate")}
    u["index_"] = u["index"]
    weeks = [week(w, races, u, leans, kana) for w in weekends(sorted(races["date"].unique())[-16:])[:4]]
    year = int(until[:4])
    leaders = {str(y): {c: [[k, *v[:3]] for k, v in sorted(tally(g, c).items(), key=lambda kv: (-kv[1][1], -kv[1][2]))[:20]] for c in ("jockey", "trainer", "sire")} for y in (year, year - 1) if len(g := u[u["date"].str[:4] == str(y)])}

    by_horse: dict = {}
    for h, d, race_id, index, flag in u.sort_values("date", ascending=False, kind="stable")[["horse_id", "date", "race_id", "index", "flag"]].itertuples(index=False):
        by_horse.setdefault(h, []).append((d, race_id, None if pd.isna(index) else int(index), bool(flag)))
    after: dict = {}
    for race_id, h, d, pos in u.loc[u["next_date"].notna(), ["race_id", "horse_id", "next_date", "next_finish_pos"]].itertuples(index=False):
        after.setdefault(race_id, []).append((h, d, int(pos)))
    slim = u[["date", *(names := ["jockey", "trainer", "sire", "damsire", "course", "surface", "band", "wet", "rest"]), "win", "in3", "exp"]].astype(dict.fromkeys(names, "category"))  # 文字のまま何度も数えると遅い
    entries = pd.concat([u[["race_id", "horse_no", "horse_id", "jockey", "sire", "damsire", "trainer", "date"]], horses.assign(date=horses["race_id"].map(ahead["date"]))[["race_id", "horse_no", "horse_id", "jockey", "sire", "damsire", "trainer", "date"]]])
    known = pd.concat([races[["course", "surface", "distance"]], ahead[["course", "surface", "distance"]]])
    for date in sorted(days, reverse=True)[:SHEETS]:
        if only is None or date in only:
            write(f"sheet-{date}", sheet(date, known, entries[entries["date"] == date], slim, by_horse, after))
    soon = []  # これから走る馬のうち、前走で「追い上げた」馬
    for r in horses.itertuples():
        last = by_horse.get(r.horse_id)
        if last and last[0][3]:
            race = ahead.loc[r.race_id]
            soon.append({"id": r.race_id, "day": race["date"], "place": f"{race['course']}{race['race_no']}R", "time": race["post_time"], "no": int(r.horse_no), "frame": int(r.frame_no), "name": r.horse_name, **({"kana": kana[str(r.horse_id)]} if str(r.horse_id) in kana else {})})
    write("data", {"until": until, "from": years_before(until, YEARS), "weeks": weeks, "soon": sorted(soon, key=lambda v: (v["day"], v["time"].zfill(5))), "flow": flow, "leaders": leaders, "courses": courses})


def dump(folder):
    return lambda name, value: (folder / f"{name}.json").write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False, default=int))
