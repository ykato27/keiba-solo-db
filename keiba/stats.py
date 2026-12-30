"""「データ」の画面が読む集計を web/data に書き出す。毎日の更新（cloud.py → export.py）の中で動き、結果が入るたびに自動で作り直す。

- data.json: 週ごとの馬場の傾向、次走で見直したい馬、騎手・厩舎・種牡馬の順位、コースの一覧
- course-<場><t|d><距離>.json: コース別の成績（枠・脚質・人気・騎手・血統・厩舎・前走からの変化）と、クラス別の勝ち時計
- sheet-<開催日>.json: その日の出走馬を見比べるための数字。そのレースより前の結果だけで数える

数え方の決まり:
- 成績は直近5年。1つのまとまりは [出走数, 1着, 3着以内, 人気との比, 偶然と言いにくいか]。最後の1つは、比の差が偶然の幅の2倍以上のときだけ付く
- 人気との比は、3着以内の実際の数 ÷ 同じ人気・頭数の馬の平均から見込まれる数。1より大きいほど、人気以上に走っている
- 2026-01-01〜12-20 は、予想の最後の確認に残してある（experiments/plan.yaml）。人気ごとの成績と「人気との比」には入れず、着順だけを数える
- 脚質は、最初に記録のあるコーナーの位置で分ける。4コーナーの先頭には、途中で動いた馬が混ざる
- 予想のモデルは、この集計を使わない。ここが失敗しても、予想の公開は止めない（export.py）
"""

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
TROUBLE: list[str] = []  # うまくいかなかったこと。見張りに知らせる（cloud.py）
PACE = 1.0  # 前半3F − 後半3F が、コースの普段よりこの秒数以上ちがえば「速い」「遅い」流れ
FLOW, REAR, NEAR = .6, .6, 1.0  # 「前が止まらない中で追い上げた馬」の条件（flags）


def classes(races: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    """クラスと年齢。原本に1勝〜3勝の区別がないので、賞金の合計と、レース名があるか（特別戦か）で分ける。

    1勝の特別戦（1,900万〜2,300万円）と2勝の平場（2,000万〜2,300万円）は額が重なり、レース名のあるなしで分かれる。2勝の特別戦は2,900万〜3,100万円、3勝は3,400万円から。
    """
    c, p, named = races["condition"].fillna(""), races["purse"].fillna(0) / 1e6, races["title"].fillna("").str.strip() != ""
    old = c.str.contains("& Up", regex=False)
    k = np.select([c.str.contains("Newcomer"), c.str.contains("Maiden"), ~c.str.contains("Allowance"), ~old | (p < 18) | (named & (p < 26)), p < 33], ["新馬", "未勝利", "OP", "1勝", "2勝"], "3勝")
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


def others(races: pd.DataFrame, runners: pd.DataFrame) -> pd.DataFrame:
    """平地の着順の表に出てこない出走（障害と、競走中止・失格）。前走と間隔を正しく数えるために使う。原本の表のまま渡す。"""
    r = races.set_index("race_id")
    x = runners[(runners["odds"] > 0) & (runners["finish_pos"].isna() | runners["race_id"].map(r["jump"]).astype(bool))]
    x = x.join(r[["date", "course", "race_no", "jump", "distance"]], on="race_id")
    return x.assign(what=np.where(x["finish_pos"].isna(), "中止", "障害"))[["horse_id", "race_id", "date", "course", "race_no", "jump", "distance", "finish_pos", "what"]]


def prepare(races: pd.DataFrame, runners: pd.DataFrame, gone: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    since = f"{int(races['date'].max()[:4]) - YEARS - 2}-01-01"
    races = races[races["date"] >= since].copy()
    races["key"] = races["course"].map(CODE) + races["surface"].str[0] + races["distance"].astype(str)
    races["klass"], races["ages"] = classes(races)
    u = runners[runners["race_id"].isin(races.index)].copy()
    races, par, cls = clock(races, u)
    tilt = races["first3f"] - races["last3f"]
    tilt -= tilt.groupby(races["key"]).transform("median")
    races["pace"] = np.select([tilt.isna(), tilt <= -PACE, tilt >= PACE], ["", "速い", "遅い"], "ふつう")
    u = u.drop(columns=["edge", "why", "vs"], errors="ignore").join(races[["course", "surface", "distance", "going", "key", "variant", "race_no", "pace"]], on="race_id")
    u["win"], u["in3"] = (u["finish_pos"] == 1).astype(int), (u["finish_pos"] <= 3).astype(int)
    u["exp"] = expected(u)
    pace = u["time_s"] / u["distance"] * 1000 - u["key"].map(par) - u["variant"]
    u["index"] = (BASE - 10 * (pace - u["surface"].map({s: cls.get(f"{s}1勝古馬", 0) for s in KIND}))).round()
    u["index"] = u["index"].where(u["index"] >= BASE - 50)  # 大きく離された馬は、力を表さないので出さない
    u["behind"] = u["time_s"] - u["best"]
    last = u["corner4"].fillna(u["corner3"])
    u["place"] = ((last - 1) / (u["field"] - 1)).clip(0, 1)
    first = u[["corner1", "corner2", "corner3", "corner4"]].bfill(axis=1).iloc[:, 0]
    early = (first - 1) / (u["field"] - 1)
    u["style"] = np.select([first.isna(), first == 1, early <= 1 / 3, early <= 2 / 3], [None, *STYLES[:3]], STYLES[3])
    u["top5"] = (last <= 5).where(last.notna())
    u["low"] = u["frame_no"] <= 4
    u["band"] = np.select([u["distance"] <= 1400, u["distance"] <= 1800, u["distance"] <= 2200], ["〜1400m", "1500〜1800m", "1900〜2200m"], "2300m〜")
    u["wet"] = u["going"].isin(WET)
    u = u.sort_values(["horse_id", "date"], kind="stable")
    by = u.groupby("horse_id")
    every = pd.concat([u[["horse_id", "race_id", "date", "distance"]], gone.loc[gone["date"] >= since, ["horse_id", "race_id", "date", "distance"]].assign(distance=gone["distance"].where(~gone["jump"].astype(bool)))]).sort_values(["horse_id", "date"], kind="stable")
    shifted = every.groupby("horse_id")[["date", "distance"]].shift(1).set_index(pd.MultiIndex.from_frame(every[["horse_id", "race_id"]]))
    shifted = shifted.loc[pd.MultiIndex.from_frame(u[["horse_id", "race_id"]])].set_axis(u.index)
    u["rest"] = rests((pd.to_datetime(u["date"]) - pd.to_datetime(shifted["date"])).dt.days)
    before = shifted["distance"]
    u["trip"] = np.select([before.isna(), before > u["distance"], before == u["distance"]], [None, TRIPS[0], TRIPS[1]], TRIPS[2])
    for c in ("date", "finish_pos", "in3", "exp"):
        u[f"next_{c}"] = by[c].shift(-1)
    u["flag"] = flags(u)
    told = u[u["flag"] & u["next_exp"].notna()]
    return races, u, {"n": len(told), **({"in3": round(float(told["next_in3"].mean()), 3), "exp": round(float(told["next_exp"].mean()), 3)} if len(told) else {})}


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
    u = u.assign(told=u["in3"].where(u["exp"].notna()), var=u["exp"] * (1 - u["exp"]))
    g = u.groupby(by, observed=True)[["win", "in3", "told", "exp", "var"]].sum().assign(n=u.groupby(by, observed=True).size())
    return {k: [int(n), int(w), int(p), round(t / e, 2) if e >= 3 else None, *([1] if e >= 3 and t - e >= 2 * v ** .5 else [])] for k, w, p, t, e, v, n in g.itertuples()}


def ranked(cells: dict, count: int, least: int = 0) -> list:
    return [[k, *v] for k, v in sorted(cells.items(), key=lambda kv: (-kv[1][2], kv[1][0])) if v[0] >= least][:count]


def years_before(date: str, years: int) -> str:
    return f"{int(date[:4]) - years}{date[4:]}"


# ---- コース別 ---------------------------------------------------------------
def course(races: pd.DataFrame, u: pd.DataFrame) -> dict:
    first, seen = races.iloc[0], u[~u["date"].between(*SEALED)]  # 人気ごとの成績は、残してある期間を数えない
    rows = lambda column, names, of=u: [[k, *cells.get(k, [0, 0, 0, None])] for cells in [tally(of, column)] for k in names]
    fav = np.select([seen["popularity"] <= 3, seen["popularity"] <= 6, seen["popularity"] <= 9], [seen["popularity"].fillna(0).astype(int).astype(str) + "番人気", "4〜6番人気", "7〜9番人気"], "10番人気〜")
    good = u[(u["win"] == 1) & ~u["wet"] & u["time_s"].notna()].join(races[["klass", "ages"]], on="race_id")
    times = [[k, len(t), round(float(t.median()), 1), round(float(t.min()), 1)] for k in CLASSES if len(t := good.loc[good["klass"] == k, "time_s"]) >= 3]
    return {"course": first["course"], "surface": KIND[first["surface"]], "distance": int(first["distance"]), "races": len(races), "field": round(float(u.groupby("race_id").size().mean()), 1),
            "pace": [round(float(races[c].median()), 1) for c in ("first3f", "last3f")] if first["distance"] % 200 == 0 and races["first3f"].notna().any() else None, "times": times,
            "all": tally(u, np.zeros(len(u)))[0], "gate": rows("frame_no", range(1, 9)), "style": rows("style", STYLES), "fav": rows(fav, ["1番人気", "2番人気", "3番人気", "4〜6番人気", "7〜9番人気", "10番人気〜"], seen),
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


def usual(u: pd.DataFrame, value: str) -> pd.Series:
    """1〜3着の馬のうち、value に当てはまる割合の、そのコースの普段。レースごと。"""
    top = u[(u["in3"] == 1) & u[value].notna()]
    return top["race_id"].map(top.groupby("race_id")["key"].first()).map(top[value].astype(float).groupby(top["key"]).mean()).groupby(top["race_id"]).first()


def day(date: str, g: pd.DataFrame, h: pd.DataFrame, norms: dict) -> dict:
    """1日・1競馬場・芝かダートの傾向。top5 と low は [当てはまった数, 1〜3着の数, 普段なら当てはまる数]。"""
    top, out = h[h["in3"] == 1], {}
    for name, norm in norms.items():
        x = top[top[name].notna() & top["race_id"].isin(norm.index)]
        out[name] = [int(x[name].sum()), len(x), round(float(x["race_id"].map(norm).sum()), 1)]
    fav = {} if SEALED[0] <= date <= SEALED[1] else {"fav": tally(h[h["popularity"] == 1], "popularity").get(1, [0, 0, 0])[:3]}
    return {"day": date, "races": len(g), "going": list(dict.fromkeys(g["going"].tolist())), "fast": round(-float(g["variant"].iloc[0]), 1) if len(g) >= 2 and pd.notna(g["variant"].iloc[0]) else None, **out, **fav}


def week(days: list[str], races: pd.DataFrame, u: pd.DataFrame, norms: dict, kana: dict) -> dict:
    now, mine = races[races["date"].isin(days)], u[u["date"].isin(days)]
    places = [{"course": place, "surface": KIND[kind], "days": [day(d, x, mine[mine["race_id"].isin(x.index)], norms) for d, x in g.groupby("date")]} for (place, kind), g in now.groupby(["course", "surface"], sort=False)]
    again = mine[mine["flag"]].sort_values(["behind", "finish_pos"])
    return {"from": days[0], "to": days[-1], "places": places, "again": [horse(r, kana) for r in again.head(12).itertuples()]}


def horse(r, kana: dict) -> dict:
    return {"id": r.race_id, "day": r.date, "place": f"{r.course}{r.race_no}R", "trip": f"{KIND[r.surface]}{r.distance}m", "no": int(r.horse_no), "frame": int(r.frame_no), "name": r.horse_name, **({"kana": kana[str(r.horse_id)]} if str(r.horse_id) in kana else {}),
            "finish": int(r.finish_pos), "behind": round(float(r.behind), 1), "corner": int(r.corner4 if pd.notna(r.corner4) else r.corner3), "field": int(r.field), "index": None if pd.isna(r.index_) else int(r.index_)}


# ---- 出走馬の見比べ ------------------------------------------------------------
def sheet(date: str, races: pd.DataFrame, entries: pd.DataFrame, u: pd.DataFrame, by_horse: dict, after: dict, off: dict) -> dict:
    """1日分。date より前の結果だけを使う。by_horse は馬ごとの過去のレース、after はレースごとの、出走した馬の次のレースの日と着順、off は馬ごとの障害と中止。

    runs は近10走の [指数, 追い上げたか, 流れ]、next は前走で一緒に走った馬の次のレースの [出走数, 1着, 3着以内]、off は runs より後の障害・中止、gap は前走からの日数。
    """
    past = u[(u["date"] >= years_before(date, YEARS)) & (u["date"] < date)]
    e = entries.join(races[["course", "surface", "distance"]], on="race_id")
    e["band"] = np.select([e["distance"] <= 1400, e["distance"] <= 1800, e["distance"] <= 2200], ["〜1400m", "1500〜1800m", "1900〜2200m"], "2300m〜")
    e["wet"] = True
    runs = {h: [q for q in by_horse.get(h, []) if q[0] < date][:10] for h in e["horse_id"].unique()}
    other = {h: next((q for q in off.get(h, []) if q["day"] < date), None) for h in runs}
    last = {h: max([q[0][0] for q in (runs[h],) if q] + [q["day"] for q in (other[h],) if q], default=None) for h in runs}
    e["gap"] = [(pd.Timestamp(date) - pd.Timestamp(last[h])).days if last[h] else np.nan for h in e["horse_id"]]
    e["rest"] = rests(e["gap"])
    year = past[past["date"] >= years_before(date, 1)]
    cuts = {"jc": (past, ["jockey", "course", "surface"]), "j1": (year, ["jockey"]), "jt": (past, ["jockey", "trainer"]), "sb": (past, ["sire", "surface", "band"]), "sc": (past, ["sire", "course", "surface"]),
            "sw": (past[past["wet"] == True], ["sire", "surface", "wet"]), "db": (past, ["damsire", "surface", "band"]), "tc": (past, ["trainer", "course", "surface"]), "tr": (past, ["trainer", "rest"])}
    cells = {}
    for name, (frame, by) in cuts.items():
        cells[name] = tally(frame[frame[by[0]].isin(set(e[by[0]]))], by if len(by) > 1 else by[0])
    levels: dict = {}
    for race_id in {v[0][1] for v in runs.values() if v}:
        found = [(h, pos) for h, day, pos in after.get(race_id, []) if day < date]
        levels[race_id] = (dict(found), len(found), sum(p == 1 for _, p in found), sum(p <= 3 for _, p in found))
    out: dict = {}
    for r in e.itertuples():
        row = {}
        for name, (_, by) in cuts.items():
            key = tuple(getattr(r, c) for c in by)
            if found := cells[name].get(key if len(by) > 1 else key[0]):
                row[name] = found
        row["runs"] = [[index, int(flag), pace] for _, _, index, flag, pace in runs[r.horse_id]]
        if runs[r.horse_id]:
            own, n, w, p = levels[runs[r.horse_id][0][1]]
            if (pos := own.get(r.horse_id)) is not None:  # その馬自身の次のレースは数えない
                n, w, p = n - 1, w - (pos == 1), p - (pos <= 3)
            row["next"] = [n, w, p]
        if (q := other[r.horse_id]) and q["day"] == last[r.horse_id]:
            row["off"] = q
        if isinstance(r.rest, str):
            row |= {"rest": r.rest, "gap": int(r.gap)}
        out.setdefault(r.race_id, {})[str(int(r.horse_no))] = row
    return out


def build(races: pd.DataFrame, runners: pd.DataFrame, ahead: pd.DataFrame, horses: pd.DataFrame, days: list[str], kana: dict, gone: pd.DataFrame, write, only: set | None = None) -> None:
    """races・runners は結果の表、ahead・horses はこれから走るレース、gone は others の表。days は画面に載せている開催日で、only があれば、見比べる数字はその日だけを作り直す。"""
    races, u, flow = prepare(races, runners, gone)
    until = races["date"].max()
    recent = u[u["date"] >= years_before(until, YEARS)]
    courses = []
    for key, g in recent.groupby("key"):
        own = races.loc[g["race_id"].unique()]
        if len(own) < 5:
            continue
        write(f"course-{key}", {"from": years_before(until, YEARS), "to": until} | course(own, g))
        courses.append([key, own["course"].iloc[0], KIND[own["surface"].iloc[0]], int(own["distance"].iloc[0]), len(own)])
    norms = {k: usual(recent, k) for k in ("top5", "low")}
    u["index_"] = u["index"]
    weeks = [week(w, races, u, norms, kana) for w in weekends(sorted(races["date"].unique())[-16:])[:4]]
    year = int(until[:4])
    leaders = {str(y): {c: [[k, *v[:3]] for k, v in sorted(tally(g, c).items(), key=lambda kv: (-kv[1][1], -kv[1][2]))[:20]] for c in ("jockey", "trainer", "sire")} for y in (year, year - 1) if len(g := u[u["date"].str[:4] == str(y)])}

    by_horse: dict = {}
    for h, d, race_id, index, flag, pace in u.sort_values("date", ascending=False, kind="stable")[["horse_id", "date", "race_id", "index", "flag", "pace"]].itertuples(index=False):
        by_horse.setdefault(h, []).append((d, race_id, None if pd.isna(index) else int(index), bool(flag), pace))
    off: dict = {}
    for r in gone.sort_values("date", ascending=False, kind="stable").itertuples():
        off.setdefault(r.horse_id, []).append({"day": r.date, "place": f"{r.course}{r.race_no}R", "what": r.what, **({"jump": 1} if r.jump else {}), **({"finish": int(r.finish_pos)} if pd.notna(r.finish_pos) else {})})
    after: dict = {}
    for race_id, h, d, pos in u.loc[u["next_date"].notna(), ["race_id", "horse_id", "next_date", "next_finish_pos"]].itertuples(index=False):
        after.setdefault(race_id, []).append((h, d, int(pos)))
    slim = u[["date", *(names := ["jockey", "trainer", "sire", "damsire", "course", "surface", "band", "wet", "rest"]), "win", "in3", "exp"]].astype(dict.fromkeys(names, "category"))  # 文字のまま何度も数えると遅い
    who, where = ["race_id", "horse_no", "horse_id", "jockey", "sire", "damsire", "trainer", "date"], ["course", "surface", "distance"]
    entries, known = u[who], races[where]
    if len(horses):  # これから走るレースがないときの表には、列がない
        entries, known = pd.concat([entries, horses.assign(date=horses["race_id"].map(ahead["date"]))[who]]), pd.concat([known, ahead[where]])
    for date in sorted(days, reverse=True)[:SHEETS]:
        if only is None or date in only:
            write(f"sheet-{date}", sheet(date, known, entries[entries["date"] == date], slim, by_horse, after, off))
    soon = []  # これから走る馬のうち、前走で「追い上げた」馬
    for r in horses.itertuples():
        last = by_horse.get(r.horse_id)
        if last and last[0][3] and not any(q["day"] > last[0][0] for q in off.get(r.horse_id, [])):
            race = ahead.loc[r.race_id]
            soon.append({"id": r.race_id, "day": race["date"], "place": f"{race['course']}{race['race_no']}R", "time": race["post_time"], "no": int(r.horse_no), "frame": int(r.frame_no), "name": r.horse_name, **({"kana": kana[str(r.horse_id)]} if str(r.horse_id) in kana else {})})
    write("data", {"until": until, "from": years_before(until, YEARS), "weeks": weeks, "soon": sorted(soon, key=lambda v: (v["day"], v["time"].zfill(5))), "flow": flow, "leaders": leaders, "courses": courses})

