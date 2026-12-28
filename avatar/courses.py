"""実在の10競馬場の形を、公開データから作り、web/course/*.json に書き出す。

- コースの輪郭、スタンド、池、木立、建物: OpenStreetMap（ODbL）。avatar/work/osm に取得済みのもの
- 坂と周りの地形、見える山並み: 国土地理院の標高タイル
- 1周と直線の長さは、JRAが公表しているAコースの値に合わせる（地図の線は数m内外にずれているため）
座標は x=東、y=北（m）。原点はゴール。柵の線は、ゴールから走る向きに4mごと。
使い方: uv run --with opencv-python-headless python avatar/courses.py [競馬場 ...]
"""

import gzip
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree

import dem

HERE = Path(__file__).parent
SRC, OUT = HERE / "work" / "osm", HERE.parent / "web" / "course"
STEP, RES = 4.0, .5
# 名前: 記号, 緯度, 経度, 左回りか, 芝の番号, ダートの番号, {名前: (1周, 直線)}
SITES = {
    "東京": ("tokyo", 35.6635, 139.4850, True, 8080944, 8080945, dict(turf=(2083.1, 525.9), dirt=(1899, 501.6))),
    "中山": ("nakayama", 35.7255, 139.9610, False, 8133147, 8133146, dict(turf=(1667.1, 310), outer=(1839.7, 310), dirt=(1493, 308))),
    "京都": ("kyoto", 34.9055, 135.7240, False, 7595483, 7595484, dict(turf=(1782.8, 328.4), outer=(1894.3, 403.7), dirt=(1607.6, 329.1))),
    "阪神": ("hanshin", 34.7800, 135.3620, False, 5397587, 5397588, dict(turf=(1689, 356.5), outer=(2089, 473.6), dirt=(1517.6, 352.7))),
    "中京": ("chukyo", 35.0665, 136.9870, True, 497422534, 497422533, dict(turf=(1705.9, 412.5), dirt=(1530, 410.7))),
    "新潟": ("niigata", 37.9490, 139.1870, True, 8088115, 8088116, dict(turf=(1623, 358.7), outer=(2223, 658.7), dirt=(1472.5, 353.9))),
    "福島": ("fukushima", 37.7645, 140.4810, False, 7914218, 9690218, dict(turf=(1600, 292), dirt=(1444.6, 295.7))),
    "小倉": ("kokura", 33.8440, 130.8740, False, 8111662, 8111663, dict(turf=(1615.1, 293), dirt=(1445.4, 291.3))),
    "札幌": ("sapporo", 43.0770, 141.3250, False, 8104330, 8104331, dict(turf=(1640.9, 266.1), dirt=(1487, 264.3))),
    "函館": ("hakodate", 41.7825, 140.7770, False, 8085420, 8085421, dict(turf=(1626.6, 262.1), dirt=(1475.8, 260.3))),
}
# スタンドのある直線の中央（建物の大きさと坂の位置で確かめた）
HOME = {"東京": (66, 75), "中山": (11, -60), "京都": (236, 143), "阪神": (28, -39), "中京": (435, 59), "新潟": (-69, -68), "福島": (18, 51), "小倉": (-15, -88), "札幌": (-12, 30), "函館": (-193, -15)}
# 中京の標高は2012年の改修より前のものなので、公表されている坂（残り340〜240mで2.0m上る、全体の高低差3.5m）から作る。（ゴールから走る向きの割合, 高さ）
CHUKYO = [(0, 0), (.22, .5), (.44, 1.1), (.56, .6), (.72, -1.3), (.80, -2.4), (.8593, -.4), (1, 0)]
# 使われる距離と、外回りを使う芝の距離（web/course.js と同じ）
RUN = { "東京": { "芝": [1400, 1600, 1800, 2000, 2300, 2400, 2500, 3400], "ダート": [1300, 1400, 1600, 2100, 2400] }, "中山": { "芝": [1200, 1600, 1800, 2000, 2200, 2500, 3600], "ダート": [1200, 1800, 2400, 2500] }, "京都": { "芝": [1200, 1400, 1600, 1800, 2000, 2200, 2400, 3000, 3200], "ダート": [1200, 1400, 1800, 1900] }, "阪神": { "芝": [1200, 1400, 1600, 1800, 2000, 2200, 2400, 2600, 3000], "ダート": [1200, 1400, 1800, 2000] },
  "中京": { "芝": [1200, 1400, 1600, 2000, 2200], "ダート": [1200, 1400, 1800, 1900] }, "新潟": { "芝": [1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400], "ダート": [1200, 1800, 2500] }, "福島": { "芝": [1200, 1800, 2000, 2600], "ダート": [1150, 1700, 2400] }, "小倉": { "芝": [1200, 1700, 1800, 2000, 2600], "ダート": [1000, 1700, 2400] }, "札幌": { "芝": [1200, 1500, 1800, 2000, 2600], "ダート": [1000, 1700, 2400] }, "函館": { "芝": [1000, 1200, 1800, 2000, 2600], "ダート": [1000, 1700, 2400] } }
OUTER = { "中山": [1200, 1600, 2200, 2500], "京都": [1400, 1600, 1800, 2200, 2400, 3000, 3200], "阪神": [1600, 1800, 2400, 2600], "新潟": [1000, 1600, 1800, 2000] }
RELS = {e["id"]: e for e in json.loads((SRC / "rel.jsn").read_text())["elements"]}


class Site:
    def __init__(self, name):
        self.name, (self.code, self.la, self.lo, self.left, self.turf, self.dirt, self.size) = name, SITES[name]
        self.k = np.array([np.cos(np.radians(self.la)) * 111320, 110940.0])
        self.near = json.loads((SRC / f"{name}-near.json").read_text())["elements"]
        for e in json.loads((SRC / "rel2.jsn").read_text())["elements"]:  # 穴のある池や建物は、外側の輪だけを使う
            if abs(e["bounds"]["minlat"] - self.la) < .012 and abs(e["bounds"]["minlon"] - self.lo) < .014:
                self.near += [{"type": "way", "tags": e["tags"], "geometry": m["geometry"]} for m in e["members"] if m.get("role") == "outer" and len(m.get("geometry") or []) > 3]
        self.base = [w for w in self.rings(self.turf)]
        a = np.vstack([r for _, r in self.base]); self.o = a.min(0) - 60; self.shape = tuple(((a.max(0) - a.min(0) + 120) / RES).astype(int)[::-1])

    def xy(self, geometry):
        return (np.array([(p["lon"], p["lat"]) for p in geometry if p]) - [self.lo, self.la]) * self.k

    def latlon(self, p):
        q = p / self.k + [self.lo, self.la]; return q[..., 1], q[..., 0]

    def rings(self, i):
        e = RELS[i]
        if e["type"] == "way":
            return [("outer", self.xy(e["geometry"]))]
        out, loose = [], []
        for m in e["members"]:
            g = self.xy(m.get("geometry") or [])
            if len(g) > 3 and np.allclose(g[0], g[-1]): out.append((m["role"], g))
            elif len(g) > 1: loose.append((m["role"], g))
        while loose:  # 途中で切れた線をつなぐ
            role, g = loose.pop(0)
            for _ in range(len(loose)):
                j = next((j for j, (_, h) in enumerate(loose) if min(np.linalg.norm(g[-1] - h[0]), np.linalg.norm(g[-1] - h[-1])) < 1), None)
                if j is None: break
                h = loose.pop(j)[1]; g = np.vstack([g, h if np.linalg.norm(g[-1] - h[0]) < 1 else h[::-1]])
            out.append((role, g))
        return out

    def paint(self, polys):
        im = np.zeros(self.shape, np.uint8)
        for p in polys: cv2.fillPoly(im, [np.round((p - self.o) / RES).astype(np.int32)], 1)
        return im

    def loops(self, i):
        """（内側の柵の線, 外回りの柵の線, 外側の縁）"""
        ring = self.rings(i); track = self.paint([g for r, g in ring if r == "outer"]) & ~self.paint([g for r, g in ring if r == "inner"]) & 1
        ball = lambda r: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(2 * r / RES) | 1,) * 2)
        track = cv2.morphologyEx(track, cv2.MORPH_CLOSE, ball(2)); n, lab, st, _ = cv2.connectedComponentsWithStats(1 - track); big = 1 + np.argsort(-st[1:, 4])
        holes = [k for k in big if not (st[k, 0] == 0 or st[k, 1] == 0) and st[k, 4] * RES ** 2 > 2500]
        main = (lab == holes[0]).astype(np.uint8); main = cv2.morphologyEx(cv2.morphologyEx(main, cv2.MORPH_CLOSE, ball(30)), cv2.MORPH_OPEN, ball(30))
        both = main.copy()
        for k in holes[1:]: both |= (lab == k).astype(np.uint8)
        pad = 160; grow = lambda m, r: cv2.morphologyEx(cv2.copyMakeBorder(m, pad, pad, pad, pad, cv2.BORDER_CONSTANT), cv2.MORPH_CLOSE, ball(r))[pad:-pad, pad:-pad]
        both = cv2.morphologyEx(grow(both, 45), cv2.MORPH_OPEN, ball(40))
        line = lambda m: max(cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=cv2.contourArea)[:, 0] * RES + self.o + RES / 2
        return line(main), cv2.convexHull(line(both).astype(np.float32))[:, 0].astype(float), track


def even(p, step):
    p = np.vstack([p, p[:1]]); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]; n = max(8, int(round(s[-1] / step))); t = np.arange(n) * s[-1] / n
    return np.c_[np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])], s[-1] / n


def fair(line, lap):
    """曲がり具合をならし、まっすぐな所を完全な直線にして、1周の長さを公式の値に合わせる。"""
    p, h = even(line, 1.0); p = gaussian_filter1d(p, 5 / h, axis=0, mode="wrap"); p, h = even(p, 1.0)
    turn = lambda q: (lambda d: np.unwrap(np.arctan2(d[:, 1], d[:, 0])))(np.roll(q, -1, 0) - q)
    a = turn(p); total = round((a[-1] - a[0]) / (2 * np.pi)) or np.sign(a[-1] - a[0]); k = np.diff(a, append=a[0] + 2 * np.pi * total) / h
    k = gaussian_filter1d(k, 14 / h, mode="wrap"); k = np.sign(k) * np.maximum(np.abs(k) - .0009, 0); k *= 2 * np.pi * total / (k.sum() * h)
    b = a[0] + np.r_[0, np.cumsum(k * h)[:-1]]; b += (np.unwrap(a) - b).mean(); q = np.cumsum(np.c_[np.cos(b), np.sin(b)] * h, 0); q -= (q[-1] - q[0] + np.array([np.cos(b[0]), np.sin(b[0])]) * h) * (np.arange(len(q)) / len(q))[:, None]
    q += p.mean(0) - q.mean(0); tree = cKDTree(p)
    for _ in range(12):  # もとの線にいちばん重なる位置と向きへ
        m = p[tree.query(q)[1]]; u, _, v = np.linalg.svd((q - q.mean(0)).T @ (m - m.mean(0))); R = v.T @ np.diag([1, np.sign(np.linalg.det(v.T @ u.T))]) @ u.T; q = (q - q.mean(0)) @ R.T + m.mean(0)
    off = np.median(tree.query(q)[0]), tree.query(q)[0].max(); L = np.linalg.norm(np.roll(q, -1, 0) - q, axis=1).sum(); d = (lap - L) / (2 * np.pi)
    t = np.roll(q, -1, 0) - np.roll(q, 1, 0); t /= np.linalg.norm(t, axis=1)[:, None]; q = q + np.c_[t[:, 1], -t[:, 0]] * (d * np.sign(total)); q, h = even(q, 1.0)
    return q, k, L, d, off


def straights(q):
    d = np.roll(q, -1, 0) - q; a = np.unwrap(np.arctan2(d[:, 1], d[:, 0])); k = np.abs(gaussian_filter1d(np.gradient(a), 6, mode="wrap")); flat = k < .00035; n = len(q)
    if flat.all(): return []
    i0 = np.flatnonzero(~flat)[0]; f = np.roll(flat, -i0); e = np.flatnonzero(np.diff(np.r_[0, f.astype(int), 0])); return sorted([((a + i0) % n, b - a) for a, b in zip(e[::2], e[1::2]) if b - a > 80], key=lambda x: -x[1])


def build(name):
    s = Site(name); inner, outer, track = s.loops(s.turf); dirt = s.loops(s.dirt)[0]; ways = {}
    orient = lambda q: q if (cv2.contourArea(q.astype(np.float32), True) > 0) == (not s.left) else q[::-1]  # OpenCV の面積は時計回りが正
    note = []
    for key, line in (("turf", inner), ("outer", outer), ("dirt", dirt)):
        if key in s.size:
            q, _, L, d, off = fair(line, s.size[key][0]); area = .5 * np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]); q = q if (area > 0) == s.left else q[::-1]; ways[key] = q; note.append(f"{key} 地図{L:.0f}m→{s.size[key][0]:.0f}m（{d:+.1f}m広げる、線のずれ 中央{off[0]:.1f} 最大{off[1]:.1f}m）")
    # スタンドのある側の直線を、ホームストレッチとする
    houses = [(s.xy(e["geometry"]), e.get("tags", {})) for e in s.near if e["type"] == "way" and "building" in e.get("tags", {}) and len(e.get("geometry", [])) > 3]
    size = np.array([abs(cv2.contourArea(p.astype(np.float32))) for p, _ in houses]) if houses else np.zeros(0); mid = np.array([p.mean(0) for p, _ in houses]) if houses else np.zeros((0, 2))
    q = ways["turf"]; side = 1 if s.left else -1  # 走る向きに対して、外側は左回りなら右
    normal = lambda q: (lambda t: np.c_[t[:, 1], -t[:, 0]] * side)((lambda t: t / np.linalg.norm(t, axis=1)[:, None])(np.roll(q, -1, 0) - np.roll(q, 1, 0)))
    home = min(straights(q)[:2], key=lambda x: np.linalg.norm(q[(x[0] + x[1] // 2) % len(q)] - HOME[name])); goal = q[(home[0] + int(round(s.size["turf"][1]))) % len(q)]
    loops, along = {}, {}
    for key, w in ways.items():
        t = np.roll(w, -1, 0) - w; t /= np.linalg.norm(t, axis=1)[:, None]; near = np.linalg.norm(w - goal, axis=1) < 90; face = t[cKDTree(w).query(goal)[1]]
        i = int(np.flatnonzero(near)[np.abs((w[near] - goal) @ face).argmin()]); w = np.roll(w, -i, 0); L = s.size[key][0]; n = int(round(L / STEP)); w, _ = even(w, L / n); loops[key] = w; st = straights(even(w, 1.0)[0]); along[key] = [[int(a), int(b)] for a, b in st if b > 100]
    # 標高。柵の少し外の、馬が走る所で測る
    zero, hs = 0.0, {}
    for key, w in loops.items():
        lanes = np.stack([dem.height(*s.latlon(w + normal(w) * y), 15, ("dem5a_png", "dem5b_png")) for y in (4, 9, 14)]); h = np.nanmedian(lanes, 0); bad = np.isnan(h)
        if bad.any(): h[bad] = np.interp(np.flatnonzero(bad), np.flatnonzero(~bad), h[~bad])
        for _ in range(60):  # 標高に残る、くぐり道や古い段差を埋める（コースの坂は3%を超えない）
            for r in (1, -1): h = np.maximum(h, np.roll(h, r) - .030 * STEP)
        if name == "中京": h = np.interp(np.arange(len(w)) / len(w), *np.array(CHUKYO).T)
        hs[key] = gaussian_filter1d(h, (22 if name == "中京" else 14) / STEP, mode="wrap")
    zero = hs["turf"][0]; ring = max(s.rings(s.turf), key=lambda r: abs(cv2.contourArea(r[1].astype(np.float32))))[1]
    # 芝の幅
    wide = {}
    for key, w in loops.items():
        nn = normal(w); grid = s.loops(s.dirt)[2] if key == "dirt" else track; ys = np.arange(1, 48, 1.0); pt = w[:, None] + nn[:, None] * ys[None, :, None]; ij = np.clip(((pt - s.o) / RES).astype(int), 0, np.array(s.shape[::-1]) - 1); on = grid[ij[..., 1], ij[..., 0]] > 0; first = np.argmax(on[:, :14], 1); run = np.where(on.any(1), np.argmax(~np.where(np.arange(len(ys)) < first[:, None], True, on), 1), 0); run = np.where(run < 12, np.median(run[run >= 12]) if (run >= 12).any() else 22, run); wide[key] = gaussian_filter1d(np.minimum(run, 41).astype(float), 5, mode="wrap")
    # まわりの地形。柵の近くはコースの高さに合わせ、離れるほど実際の標高へ移す。Chukyo は改修前の標高なので、コースの高さだけを使う
    chutes = {}  # 引き込み線。発走地点が曲がり角に当たる距離では、次の直線を手前へ延ばす
    for kind, many in RUN[name].items():
        for dist in many:
            key = "dirt" if kind == "ダート" else "outer" if "outer" in loops and dist in OUTER.get(name, []) and not (name == "中山" and dist == 2500) else "turf"; L = s.size[key][0]; s0 = -dist % L
            if any((s0 - a) % L <= n for a, n in along[key]) or (name == "中山" and dist == 2500): continue
            gap, a = min(((a + 12 - s0) % L, a) for a, _ in along[key])
            if gap < 460: chutes[key, a] = max(chutes.get((key, a), 0), gap)
    lanes, tall, strip = [w + normal(w) * y for w in loops.values() for y in (0, 14, 26)], [hs[k] for k in loops for _ in range(3)], {"turf": [], "dirt": []}
    for (key, a), gap in chutes.items():
        w = loops[key]; n = len(w); u = s.size[key][0] / n; i = int((a + 12) / u) % n; j = (i + 2) % n; d = w[j] - w[i]; d /= np.linalg.norm(d); o = np.array([d[1], -d[0]]) * side; back = np.arange(0, gap + 40, STEP); line = w[i] - d * back[:, None]
        h = dem.height(*s.latlon(line + o * 8), 15, ("dem5a_png", "dem5b_png")); h = np.where(np.isnan(h), hs[key][i], h) if name != "中京" else np.full(len(back), hs[key][i]); h = gaussian_filter1d(h, 6, mode="nearest"); h += (hs[key][i] - h[0]) * np.exp(-back / 60); lim = [hs[key][i]]
        for v in h[1:]: lim.append(float(np.clip(v, lim[-1] - .022 * STEP, lim[-1] + .022 * STEP)))
        h = gaussian_filter1d(np.array(lim), 3, mode="nearest"); h += (hs[key][i] - h[0]) * np.exp(-back / 40)
        for y in (0, 10, 20): lanes.append(line + o * y); tall.append(h)
        strip["dirt" if key == "dirt" else "turf"].append(np.vstack([line, (line + o * 20)[::-1]]))
    every = np.vstack(lanes); eh = np.concatenate(tall); tree3 = cKDTree(every)
    def ground(g, z, kinds, near, far, soft):
        h = dem.height(*s.latlon(g), z, kinds); f = np.isnan(h)
        if f.any(): h[f] = zero - 1
        h = cv2.GaussianBlur(h.astype(np.float32), (0, 0), soft); d, j = tree3.query(g.reshape(-1, 2), k=6); wj = 1 / (d + 3) ** 2; e = ((eh[j] * wj).sum(1) / wj.sum(1)).reshape(h.shape); m = np.clip((d[:, 0] - near) / (far - near), 0, 1).reshape(h.shape); m = m * m * (3 - 2 * m)
        return e * (1 - m) + np.clip(h, e - 25, e + 60) * m if name != "中京" else e + np.clip(h - e, -4, 40) * np.clip((d[:, 0].reshape(h.shape) - 420) / 260, 0, 1)
    G, D = 81, 30.0; c = np.vstack(list(loops.values())); c = (c.min(0) + c.max(0)) / 2; gx, gy = np.meshgrid(c[0] + (np.arange(G) - G // 2) * D, c[1] + (np.arange(G) - G // 2) * D); land = ground(np.stack([gx, gy], -1), 14, ("dem_png",), 45, 150, 1.0) - zero
    F = 4.0; lo, hi = ring.min(0) - 90, ring.max(0) + 90; corner = lo.copy(); nx, ny = (np.ceil((hi - lo) / F).astype(int) + 1); fx, fy = np.meshgrid(lo[0] + np.arange(nx) * F, lo[1] + np.arange(ny) * F); fine = ground(np.stack([fx, fy], -1), 15, ("dem5a_png", "dem5b_png", "dem_png"), 26, 60, 2.5) - zero
    # 芝・ダート・スタンド前の舗装の境目。境目からの距離（内側が正、±16m）を、1画素1mの画像にする
    up = int(1 / RES); size1 = (int((hi[0] - lo[0])), int((hi[1] - lo[1]))); shift = np.float32([[RES, 0, (s.o - lo)[0]], [0, RES, (s.o - lo)[1]]]); signed = lambda m: cv2.distanceTransform(m, cv2.DIST_L2, 5) - cv2.distanceTransform(1 - m, cv2.DIST_L2, 5)
    # 走る線（公式の長さに合わせた柵の線）の内側は路面にせず、外側はすき間なく路面にする
    fill = lambda w: s.paint([w]); band = lambda w, y: s.paint([np.vstack([w + normal(w) * y])]) * (1 - fill(w))
    turfs = track | band(loops["turf"], 9) | (band(loops["outer"], 9) if "outer" in loops else 0); turfs = (turfs * (1 - fill(loops["turf"]))) | s.paint(strip["turf"])
    dtrack = (s.loops(s.dirt)[2] | band(loops["dirt"], 12) | s.paint(strip["dirt"])) * (1 - fill(loops["dirt"])) * (1 - turfs); n4, lab4, st4, _ = cv2.connectedComponentsWithStats(dtrack); dtrack = (lab4 == 1 + st4[1:, 4].argmax()).astype(np.uint8); track = turfs
    hw = loops["outer" if "outer" in loops else "turf"]; hn = normal(hw); k = np.r_[np.arange(-int(s.size["turf"][1] * 1.0 / STEP), int(110 / STEP))] % len(hw); ww = wide["outer" if "outer" in loops else "turf"][k][:, None]; pave = s.paint([np.vstack([hw[k] + hn[k] * (ww + 7), (hw[k] + hn[k] * (ww + 95))[::-1]])]) * (1 - cv2.dilate(track, np.ones((5, 5), np.uint8)))
    im = np.dstack([np.clip(128 + cv2.warpAffine(signed(m).astype(np.float32) * RES, shift, size1, borderValue=-16) * 8, 0, 255) for m in (pave, dtrack, track)]).astype(np.uint8)  # OpenCV は B, G, R の順
    cv2.imwrite(str(OUT / f"{s.code}.webp"), im, [cv2.IMWRITE_WEBP_QUALITY, 92]); (OUT / f"{s.code}.bin").write_bytes(gzip.compress(np.round(fine * 100).astype("<i2").tobytes(), 9, mtime=0))
    rail = lambda m: [np.round(q - goal, 1).tolist() for q in (cv2.approxPolyDP(x, .35 / RES, True)[:, 0] * RES + s.o + RES / 2 for x in cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0] if cv2.arcLength(x, True) * RES > 600)]
    # 山並み。方位ごとに、いちばん高く見える角度を、遠さ3段階で求める（地球の丸みと光の曲がりを含む）
    A = 480; az = np.arange(A) * 2 * np.pi / A; sky = []
    for (r0, r1), z, kinds, n in (((1300, 6500), 13, ("dem_png",), 60), ((6500, 26000), 11, ("dem_png",), 70), ((26000, 110000), 9, ("dem_png",), 110)):
        r = np.geomspace(r0, r1, n); la = s.la + np.cos(az)[:, None] * r / 110940; lo = s.lo + np.sin(az)[:, None] * r / (111320 * np.cos(np.radians(la))); h = np.nan_to_num(dem.height(la, lo, z, kinds), nan=0.0); e = np.arctan2(h - zero - 5 - r ** 2 / (2 * 6371000) * .86, r).max(1); sky.append(gaussian_filter1d(np.maximum(e, 0), .6, mode="wrap"))
    rel = lambda p: np.round(np.asarray(p) - goal, 1)
    # 建物。大きいものから、実際の輪郭と階数で。スタンドは直線の外側にある大きな建物
    hk = cKDTree(loops["turf"]); stand, city = [], []; line = loops["turf"]; back = np.arange(len(line)); near_home = np.r_[line[-int(560 / STEP):], line[: int(140 / STEP)]]; ht = cKDTree(near_home)
    for (p, t), a, m in sorted(zip(houses, size, mid), key=lambda x: -x[1]):
        lv = t.get("building:levels", ""); hgt = t.get("height", ""); hgt = float(hgt) if hgt.replace(".", "", 1).isdigit() else float(lv) * 3.4 + 1 if lv.replace(".", "", 1).isdigit() else None; d, i = hk.query(m); out = ((m - line[i]) * normal(line)[i]).sum(); dd = ht.query(p)[0].min()
        if a > 1500 and dd < 130 and out > 20 and "station" not in str(t.get("building")): stand.append({"shape": rel(p[:-1]).tolist(), "tall": hgt, "name": t.get("name", "")})
        elif a > 60 and len(city) < 420 and np.linalg.norm(m - goal) < 1500 and s.paint([ring])[tuple(np.clip(((m - s.o) / RES).astype(int), 0, np.array(s.shape[::-1]) - 1)[::-1])] == 0: city.append([*rel(m).tolist(), *(lambda b: [round(b[1][0], 1), round(b[1][1], 1), round(np.radians(b[2]), 3)])(cv2.minAreaRect(p.astype(np.float32))), round(hgt or (6 + min(a, 2500) ** .5 * .28), 1)])
    area = lambda keep: [rel(cv2.approxPolyDP(s.xy(e["geometry"]).astype(np.float32), 1.5, True)[:, 0]).tolist() for e in s.near if e["type"] == "way" and keep(e.get("tags", {})) and len(e.get("geometry", [])) > 3]
    water = area(lambda t: t.get("natural") == "water"); wood = area(lambda t: t.get("natural") == "wood" or t.get("landuse") == "forest"); garden = area(lambda t: t.get("leisure") in ("garden", "park")); tree = [rel((np.array([e["lon"], e["lat"]]) - [s.lo, s.la]) * s.k).tolist() for e in s.near if e["type"] == "node" and e.get("tags", {}).get("natural") == "tree"]
    data = {"name": name, "lat": s.la, "lon": s.lo, "left": s.left, "step": STEP, "loops": {k: {"lap": s.size[k][0], "straight": s.size[k][1], "line": rel(w).tolist(), "h": np.round(hs[k] - zero, 2).tolist(), "wide": np.round(wide[k], 1).tolist(), "flat": along[k]} for k, w in loops.items()},
            "fine": {"nx": int(nx), "ny": int(ny), "d": F, "at": rel(corner).tolist(), "w": size1[0], "h": size1[1]}, "rails": {"turf": rail(track), "dirt": rail(dtrack)}, "land": {"n": G, "d": D, "at": rel(c).tolist(), "h": np.round(land, 1).ravel().tolist()}, "sky": [np.round(np.degrees(e), 2).tolist() for e in sky], "stand": stand[:5], "city": city, "water": water, "wood": wood, "garden": garden, "tree": tree[:400]}
    (OUT / f"{s.code}.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), default=float))
    h = hs["turf"] - zero; n = len(h); at = lambda left: h[int(round(-left / STEP)) % n]
    print(f"{name} {(OUT / f'{s.code}.json').stat().st_size // 1024}KB  高低差 芝{np.ptp(h):.1f}m " + (f"外{np.ptp(hs['outer']):.1f}m " if "outer" in hs else "") + f"ダート{np.ptp(hs['dirt']):.1f}m  残り500→0m " + " ".join(f"{at(x):+.1f}" for x in (500, 400, 300, 250, 200, 150, 100, 50, 0)) + f"  スタンド{len(stand)}棟 建物{len(city)} 池{len(water)} 林{len(wood)} 木{len(tree)}  山 最大{max(e.max() for e in sky) * 57.3:.1f}度\n    " + "\n    ".join(note), flush=True)


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    for name in sys.argv[1:] or SITES: build(name)
