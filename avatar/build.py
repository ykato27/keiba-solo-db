"""馬と騎手の3Dデータを作り、web/avatar に書き出す。

使い方: uv run --with scikit-image --with trimesh --with networkx --with rtree --with fast-simplification python avatar/build.py
先に measure.py（写真から動きを測る）と gait.py（走る動きを作る）を動かしておく。

- near / mid / far.bin: 細かさ3段階の形
- flesh.bin: 走る1完歩を24こまに分け、筋肉が動いた後の表面を、点ごとに「骨で動かした位置からのずれ・表面の向き・陰り」で持つ
"""

import gzip
import hashlib
import json
import pickle
import sys
from pathlib import Path

import fast_simplification
import numpy as np
import trimesh
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

sys.path.insert(0, str(Path(__file__).parent))
import horse
import rider
from shape import Body, Rig, ten

HERE = Path(__file__).parent
OUT, WORK = HERE.parent / "web" / "avatar", HERE / "work"
PART = {k: i for i, k in enumerate(["body", "hair", "eye", "cloth", "leather", "metal", "silk", "sleeve", "pants", "skin", "cap", "goggle", "glove", "boot", "roll", "cup", "rein", "whip"])}
BONES = horse.BONES + rider.BONES
RIG = Rig(BONES)
INDEX = RIG.at
A, B = RIG.head, RIG.tail
FLESH, WIDE = 24, 256  # 表面の動きのこま数、画像の横幅
rng = np.random.default_rng(7)
CALM = {"silk": .024, "sleeve": .016, "pants": .020, "cap": .014, "boot": .010, "skin": .007}


def reduce(p, f, n, faces, focus=None):
    """網目を減らす。focus の部分は一時的に拡大して、細かさを残す。位置と向きは元の細かい網目から取る。"""
    q = p.copy()
    if focus is not None:
        c, r, k = focus
        d = np.linalg.norm((p - c), axis=1)
        q = c + (p - c) * (1 + (k - 1) * np.exp(-((d / r) ** 2)))[:, None]
    if faces >= len(f):
        return p, f, n
    a, t = fast_simplification.simplify(q.astype(np.float32), f.astype(np.int32), target_count=faces, agg=5)
    near = cKDTree(q).query(a)[1]
    grow = 1 if focus is None else 1 + (k - 1) * np.exp(-((d[near] / r) ** 2))[:, None]
    return p[near] + (a - q[near]) / grow, t, n[near]


def calm(p, n, at, wide=.013):
    """布の表面の向き。まわり wide（m）の向きをならし、網目の角が見えないようにする。"""
    t = cKDTree(p); out = np.empty((len(at), 3))
    for i, near in enumerate(t.query_ball_point(at, wide)): v = n[near].sum(0) if near else n[t.query(at[i])[1]]; out[i] = v / (np.linalg.norm(v) + 1e-9)
    return out


def ribbon(line, wide, thick, sides=5, normal=None):
    """線に沿った細い管。毛束・革ひもに使う。wide と thick は場所ごとの半径。"""
    line = np.asarray(line, float)
    m = len(line)
    t = np.gradient(line, axis=0); t /= np.linalg.norm(t, axis=1)[:, None] + 1e-9
    ref = np.tile([0, 1.0, 0.0], (m, 1)) if normal is None else np.asarray(normal, float)
    a = np.cross(t, ref); a /= np.linalg.norm(a, axis=1)[:, None] + 1e-9
    b = np.cross(a, t)
    ang = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    wide, thick = np.broadcast_to(wide, m), np.broadcast_to(thick, m)
    off = a[:, None] * (np.cos(ang)[None, :, None] * wide[:, None, None]) + b[:, None] * (np.sin(ang)[None, :, None] * thick[:, None, None])
    n = a[:, None] * (np.cos(ang)[None, :, None] / np.maximum(wide, 1e-4)[:, None, None]) + b[:, None] * (np.sin(ang)[None, :, None] / np.maximum(thick, 1e-4)[:, None, None])
    n = n / np.linalg.norm(n, axis=2, keepdims=True)
    i, j = np.meshgrid(np.arange(m - 1), np.arange(sides), indexing="ij")
    v = lambda x, y: x * sides + y % sides
    f = np.concatenate([np.stack([v(i, j), v(i + 1, j), v(i + 1, j + 1)], -1).reshape(-1, 3), np.stack([v(i, j), v(i + 1, j + 1), v(i, j + 1)], -1).reshape(-1, 3)])
    return (line[:, None] + off).reshape(-1, 3), f, n.reshape(-1, 3), np.repeat(np.linspace(0, 1, m), sides)


def near_bones(p, names, power=6, keep=3):
    """近い骨ほど強く付く。"""
    ids = np.array([INDEX[n] for n in names])
    a, b = A[ids], B[ids]
    u = b - a
    h = np.clip(((p[:, None] - a) * u).sum(-1) / (u * u).sum(-1), 0, 1)
    d = np.linalg.norm(p[:, None] - (a + u * h[..., None]), axis=2)
    w = 1 / np.maximum(d, .01) ** power
    return pack(ids, w)


def pack(ids, w):
    top = np.argsort(-w, axis=1)[:, :4]
    if top.shape[1] < 4:
        top = np.pad(top, ((0, 0), (0, 4 - top.shape[1])))
        val = np.take_along_axis(w, top, 1); val[:, w.shape[1]:] = 0
    else:
        val = np.take_along_axis(w, top, 1)
    return ids[top], val / val.sum(1, keepdims=True)


class Kit:
    """1頭ぶんの部品を集める。flesh=True の部品は、筋肉の動きに合わせて表面がずれる。"""

    def __init__(self):
        self.rows = []

    def add(self, part, p, f, n, skin, u=0.0, v=0.0, flesh=False):
        c = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
        if (c * n[f[:, 0]]).sum() < 0:
            f = f[:, ::-1]
        self.rows.append((PART[part], np.asarray(p, float), np.asarray(f), np.asarray(n, float), *skin, np.broadcast_to(u, len(p)).astype(float), np.broadcast_to(v, len(p)).astype(float), np.full(len(p), flesh)))

    def write(self, name, start):
        base, out = 0, {k: [] for k in "pnuwbsfm"}
        for part, p, f, n, ids, w, u, v, m in self.rows:
            out["p"].append(p); out["n"].append(n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-9)); out["f"].append(f + base); base += len(p)
            out["b"].append(ids); out["w"].append(w); out["u"].append(np.c_[u, v]); out["s"].append(np.full(len(p), part)); out["m"].append(m)
        p, n, b, w, u, s, m, f = (np.concatenate(out[k]) for k in "pnbwusmf")
        # 描く順に頂点を並べ、転送量を減らす
        seen, first = np.unique(f.reshape(-1), return_index=True)
        order = seen[np.argsort(first)]
        new = np.full(base, 0); new[order] = np.arange(len(order))
        p, n, b, w, u, s, m, f = p[order], n[order], b[order], w[order], u[order], s[order], m[order], new[f]
        k = len(p)
        weight = np.floor(w * 255); weight[:, 0] += 255 - weight.sum(1)
        at = np.where(m, start + np.cumsum(m) - 1, 65535).astype("<u2")
        blob = b"".join(x.tobytes() for x in (
            f.astype("<u4"), np.round(p / 2.4 * 32767).astype("<i2"), np.round(np.clip(u, -1, 1) * 32767).astype("<i2"), at,
            np.pad(np.round(n * 127).astype("i1"), ((0, 0), (0, 1))), b.astype("u1"), weight.astype("u1"), s.astype("u1")))
        data = gzip.compress(np.array([k, len(f)], "<u4").tobytes() + blob, 9, mtime=0); (OUT / f"{name}.bin").write_bytes(data)
        print(f"{name}: 頂点{k:,} 三角形{len(f):,} 動く表面の点{int(m.sum()):,} {len(data) / 1e6:.2f}MB")
        return p[m], n[m], b[m], weight[m] / 255, s[m]


def around(part, p):
    if part == "silk":
        a, b = np.array(rider.fit((-.16, 0, 1.875))), np.array(rider.fit((.36, 0, 1.955)))
        d = (b - a) / np.linalg.norm(b - a); q = p - a
        return (q @ d) / np.linalg.norm(b - a), np.arctan2(p[:, 1], q @ np.array([-d[2], 0, d[0]])) / np.pi
    if part == "sleeve":
        side = np.where(p[:, 1] > 0, 1, -1); q = np.c_[p[:, 0], np.abs(p[:, 1]), p[:, 2]]
        s, e, h = np.array(rider.SHOULDER), np.array(rider.ELBOW), np.array(rider.HAND)
        out = []
        for a, b in ((s, e), (e, h)):
            t = np.clip((q - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1); out.append((t, np.linalg.norm(q - a - t[:, None] * (b - a), axis=1), (b - a) / np.linalg.norm(b - a), a))
        first = out[0][1] < out[1][1]; A, B = np.linalg.norm(e - s), np.linalg.norm(h - e)
        u = np.where(first, out[0][0] * A, A + out[1][0] * B) / (A + B)
        w = np.zeros(len(p))
        for (t, r, d, a), on in zip(out, (first, ~first)):
            o = np.array([0, 1.0, 0]); o = o - d * (o @ d); o /= np.linalg.norm(o); k = np.cross(d, o)
            w = np.where(on, np.arctan2((q - a) @ k, (q - a) @ o) / np.pi, w)
        return u, w * side
    return 0.0, 0.0


def bind(p, body):
    """体の部品に近いほど、その部品の骨に強く付ける。"""
    x, parts, rest = ten(p), body.posed(RIG.rest()), []
    W = np.zeros((len(p), len(BONES))); D = np.zeros((len(p), len(body.parts)))
    for j, (one, a) in enumerate(zip(parts, body.parts)):
        if a["cut"]:
            D[:, j] = 9; continue
        lone = (one[0], one[1], .3, False, one[4], one[5]); D[:, j] = Body.distance(x, [lone]).cpu().numpy(); D[:, j][D[:, j] > .9] = 9
    near = np.exp(-np.maximum(D - D.min(1, keepdims=True), 0) / .012)
    for j, a in enumerate(body.parts):
        if a["cut"]:
            continue
        r, m = a["rows"][:, :3], len(a["rows"]); w = np.zeros((m, len(BONES)))
        for k, b in enumerate(a["bones"]):
            for i, v in (b if isinstance(b, dict) else {b: 1.0}).items(): w[k, i] = v
        seg = r[1:] - r[:-1]; h = np.clip(((p[:, None] - r[:-1]) * seg).sum(-1) / (seg * seg).sum(-1), 0, 1); d = np.linalg.norm(p[:, None] - r[:-1] - h[..., None] * seg, axis=2); s = d.argmin(1); t = h[np.arange(len(p)), s][:, None]
        W += near[:, j:j + 1] * (w[s] * (1 - t) + w[s + 1] * t)
    return W / W.sum(1, keepdims=True)


def blend(T, ids, w, p):
    """骨で動かした位置と、回転 (cos, sin)。"""
    m = (T[ids] * w[..., None]).sum(1)
    return np.c_[m[:, 0] * p[:, 0] - m[:, 1] * p[:, 2] + m[:, 2], p[:, 1], m[:, 1] * p[:, 0] + m[:, 0] * p[:, 2] + m[:, 3]], m[:, :2]


def undo(m, v):
    k = (m ** 2).sum(1)
    return np.c_[(m[:, 0] * v[:, 0] + m[:, 1] * v[:, 2]) / k, v[:, 1], (-m[:, 1] * v[:, 0] + m[:, 0] * v[:, 2]) / k]


def shade(body, parts, p, n):
    """陰り。表面から外へ進んだときに、ほかの部分がどれだけ近いかで決める。地面も含める。"""
    x, dirs, out = ten(p), ten(n), np.zeros(len(p))
    for step, k in ((.025, .30), (.06, .30), (.12, .24), (.22, .16)):
        q = x + dirs * step; d = np.minimum(Body.distance(q, parts).cpu().numpy(), np.maximum(q[:, 2].cpu().numpy(), 0) + .02)
        out += k * np.clip(1 - d / step, 0, 1)
    return 1 - np.clip(out, 0, 1)


def flesh(body, cage, levels):
    """走る姿勢ごとに、筋肉の動いた表面へ点を動かし、骨で動かした位置からのずれを書き出す。"""
    g = json.loads((OUT / "gait.json").read_text()); turn, up = np.array(g["cruise"]["rot"]), np.array(g["root"]); cp, cf, cw = cage
    ids = np.argsort(-cw, 1)[:, :4]; w = np.take_along_axis(cw, ids, 1); w /= w.sum(1, keepdims=True); m = trimesh.Trimesh(cp, cf, process=False); hood = m.vertex_neighbors; deg = np.array([len(x) for x in hood]); flat = np.concatenate([np.asarray(x) for x in hood]); row = np.repeat(np.arange(len(cp)), deg)
    mean = lambda v: np.stack([np.bincount(row, v[flat, k], len(cp)) for k in range(v.shape[1])], 1) / deg[:, None]
    P, N, I, W, S = (np.concatenate([x[k] for x in levels]) for k in range(5)); skin = S == PART["body"]; ctree = cKDTree(cp); far, near = ctree.query(P, k=5); mixw = 1 / (far + .002) ** 2; mixw /= mixw.sum(1, keepdims=True)
    rows = -(-len(P) // WIDE); tex = np.zeros((FLESH, rows * WIDE, 8), np.int8); worst = 0
    for t in range(FLESH):
        k = t * 48 // FLESH; T = RIG.pose(turn[:, k], (0, up[k]), {n: v[k] for n, v in g["limb"].items()}); parts = body.posed(T); x, R = blend(T, ids, w, cp); keep = x.copy()
        way = _turn(R, m.vertex_normals); d = np.zeros_like(x)
        for _ in range(3):  # 表面へ寄せ、点の並びをならす。隣の脚など、別の場所の表面へ飛んだ点は使わない
            x, n = body.settle(x, parts, 2); d = undo(R, x - keep); bad = (np.linalg.norm(d, axis=1) > .075) | ((n * way).sum(1) < .25)
            d[bad] = 0; ok = (~bad).astype(float)[:, None]
            for _ in range(6): d = np.where(bad[:, None], mean(d * ok) / np.maximum(mean(ok), .15), d); ok = np.maximum(ok, (mean(ok) > .15) * .8)
            d = d * .45 + mean(d) * .55; x = keep + _spin(R, d)
        shift = d; y, Q = blend(T, I, W, P); z = y + _spin(Q, np.einsum("ij,ijk->ik", mixw, shift[near])); base = _turn(Q, N)
        s, sn = body.settle(z[skin], parts, 3); good = (np.linalg.norm(s - z[skin], axis=1) < .02) & ((sn * base[skin]).sum(1) > .2); at = np.flatnonzero(skin)[good]; z[at] = s[good]; o = undo(Q, z - y); worst = max(worst, np.abs(o).max())
        nn = N.copy(); full = np.zeros((len(P), 3)); full[at] = sn[good]; q = undo(Q, full); nn[at] = q[at] / (np.linalg.norm(q[at], axis=1, keepdims=True) + 1e-9)
        wn = _turn(Q, nn); ao = shade(body, parts, z + wn * .004, wn)
        tex[t, :len(P)] = np.round(np.c_[np.clip(o / .16, -1, 1) * 127, nn[:, :1] * 127, nn[:, 1:] * 127, ao * 127, np.zeros(len(P))])
    data = gzip.compress(np.array([WIDE, rows, FLESH], "<u4").tobytes() + tex.tobytes(), 9, mtime=0); (OUT / "flesh.bin").write_bytes(data); print(f"flesh: {WIDE}×{rows}×{FLESH}こま {len(data) / 1e6:.2f}MB 最大のずれ {worst * 100:.1f}cm")


def _spin(R, d):
    return np.c_[R[:, 0] * d[:, 0] - R[:, 1] * d[:, 2], d[:, 1], R[:, 1] * d[:, 0] + R[:, 0] * d[:, 2]]


def _turn(Q, v):
    L = np.sqrt((Q ** 2).sum(1)) + 1e-9
    return np.c_[(Q[:, 0] * v[:, 0] - Q[:, 1] * v[:, 2]) / L, v[:, 1], (Q[:, 1] * v[:, 0] + Q[:, 0] * v[:, 2]) / L]


def main():
    OUT.mkdir(parents=True, exist_ok=True); WORK.mkdir(exist_ok=True)
    fine = "--fast" not in sys.argv
    key = hashlib.sha1(b"".join((HERE / x).read_bytes() for x in ("shape.py", "horse.py", "rider.py")) + bytes([fine])).hexdigest()[:12]
    store = WORK / f"shapes-{key}.pkl"  # 形が変わっていなければ、前の計算を使い回す
    body = horse.body(RIG)
    if store.exists():
        bp, bf, bn, cp, cf, cage, jockey = pickle.loads(store.read_bytes())
    else:
        bp, bf, bn = body.surface(RIG.rest(), horse.LO, horse.HI, .0048 if fine else .008, floor=0)
        cp, cf, _ = reduce(bp, bf, bn, 22000)
        cage, jockey = bind(cp, body), {k: v.surface(RIG.rest(), rider.LO, rider.HI, .0048 if fine else .007) for k, v in rider.parts(RIG).items()}
        store.write_bytes(pickle.dumps((bp, bf, bn, cp, cf, cage, jockey)))
    mesh = trimesh.Trimesh(bp, bf, process=False)
    tree = cKDTree(bp)
    ctree = cKDTree(cp)

    def body_skin(p):
        d, i = ctree.query(p, k=6)
        w = 1 / (d + .003) ** 2
        return pack(np.arange(cage.shape[1]), np.einsum("ij,ijk->ik", w / w.sum(1, keepdims=True), cage[i]))

    joints = {"silk": ["hips", "back"], "sleeve": ["back", "upperL", "lowerL", "upperR", "lowerR"], "glove": ["handL", "handR", "lowerL", "lowerR"], "pants": ["hips", "legL", "calfL", "legR", "calfR"],
              "boot": ["calfL", "footL", "calfR", "footR"], "skin": ["skull", "back"], "cap": ["skull"], "goggle": ["skull"]}

    # たてがみの生え際と、尾の付け根
    crest = np.array([[x, 0, bp[(np.abs(bp[:, 0] - x) < .012) & (np.abs(bp[:, 1]) < .02)][:, 2].max()] for x in np.linspace(.50, 1.135, 60)])
    drop = lambda p, k=.004: (lambda i: bp[i] + bn[i] * k)(tree.query(p)[1])  # 体の表面に沿わせる

    def hair(kit, scale, seg, sides):
        count = int(1500 * scale)
        for i in range(count):  # たてがみ。細い毛束を植え、風で後ろへ流す。近くの毛束どうしを少しまとめる
            t = (i + rng.uniform(-.3, .3)) / count; clump = np.sin(t * 61) * .5 + np.sin(t * 143 + 1) * .5
            root = crest[int(np.clip(t, 0, 1) * 59)] + [rng.normal(0, .004), rng.uniform(-.014, .012), -.006]
            long = (.070 + .042 * np.sin(np.pi * min(1, t * 1.1 + .1))) * (1.12 - .5 * rng.random() ** 2) * (1 + .26 * clump); s = np.linspace(0, 1, seg)
            line = root + np.c_[-long * (.82 * s + .10 * s ** 2), -(.030 * np.minimum(1, s * 2.2) + .020 * s) * (1 + .5 * clump) + rng.normal(0, .010) * s, .010 * np.sin(s * np.pi * .8) * (1 + .6 * clump) - long * 1.10 * s ** 1.25 + rng.normal(0, .006) * s]
            p, f, n, u = ribbon(line, (.0028 / scale ** .85) * np.sin(np.pi * np.clip(s * .82 + .18, 0, 1)) ** .7 + .0006, .0022 * (1 - s) + .0006, sides)
            kit.add("hair", p, f, n, near_bones(np.repeat(line[:1], len(p), 0), ["neck1", "neck2", "neck3"], 5), u, rng.random())
        for i in range(int(70 * scale)):  # 前髪
            s = np.linspace(0, 1, seg); y = rng.uniform(-.026, .026)
            line = np.array([1.165, y * .5, 1.990]) + np.c_[-(.03 + .10 * rng.random()) * s, y * 1.4 * s, .050 * np.sin(np.pi * s * .8) * rng.uniform(.6, 1.2) - .012 * s]  # 風で後ろへなびく
            p, f, n, u = ribbon(line, (.0060 / scale ** .7) * np.sin(np.pi * np.clip(s * .8 + .2, 0, 1)) ** .7 + .0008, .003 * (1 - s) + .0008, sides)
            kit.add("hair", p, f, n, pack(np.array([INDEX["head"]]), np.ones((len(p), 1))), u * .5, rng.random())
        bend = np.array([(-.845, 0, 1.445), (-.92, 0, 1.445), (-1.01, 0, 1.37), (-1.08, 0, 1.20), (-1.115, 0, 1.02), (-1.125, 0, .84), (-1.12, 0, .60)])
        at = np.linspace(0, 1, 7)
        for i in range(int(1400 * scale)):  # 尾
            # 毛束ごとに長さと波が違い、先へ行くほど細くまとまる
            a, start, end = rng.uniform(0, 2 * np.pi), rng.uniform(0, .20), 1 - .46 * rng.random() ** 1.6; lock = int(rng.integers(0, 26)); wave, turn = np.sin(lock * 2.4), np.cos(lock * 5.1)
            s = np.linspace(start, end, seg + 2); r = (.018 + .046 * np.sin(np.pi * np.clip(s, 0, 1) ** .80) ** 1.1 + .012 * s) * rng.uniform(.15, 1) ** .5
            line = np.c_[[np.interp(s, at, bend[:, k]) for k in range(3)]].T + np.c_[np.cos(a) * r * .75 + .030 * s ** 1.5 * wave * np.sin(s * 7 + lock), np.sin(a) * r + .034 * s ** 1.5 * turn * np.sin(s * 6 + lock * 1.7), .0 * s]
            q = (s - start) / (end - start)
            p, f, n, u = ribbon(line, (.0034 / scale ** .85) * np.sin(np.pi * np.clip(q * .84 + .16, 0, 1)) ** .7 + .0008, .0028 * (1 - q) + .0008, sides)
            kit.add("hair", p, f, n, near_bones(p, ["tail1", "tail2", "tail3", "tail4"], 4), u, rng.random())
        dock, f, n, u = ribbon(bend[:4] - [[-.02, 0, 0], [0] * 3, [0] * 3, [0] * 3], [.040, .034, .026, .012], [.036, .032, .024, .012], 10)
        kit.add("hair", dock, f, n, near_bones(dock, ["croup", "tail1", "tail2"], 4), u, .5)

    def cloth(kit, nx, nt):
        """ゼッケン。胴の中心から外へ光線を飛ばし、体の表面に沿わせる。u=前後、v=背すじからの長さ"""
        xs, ang = np.linspace(-.275, .315, nx), np.linspace(-1.62, 1.62, nt)
        o = np.stack(np.meshgrid(xs, ang, indexing="ij"), -1).reshape(-1, 2)
        start = np.c_[o[:, 0], np.zeros(len(o)), np.full(len(o), 1.20)]
        ray = np.c_[np.zeros(len(o)), np.sin(o[:, 1]), np.cos(o[:, 1])]
        hit, i, tri = mesh.ray.intersects_location(start, ray, multiple_hits=True)
        far = np.zeros(len(o)); np.maximum.at(far, i, np.linalg.norm(hit - start[i], axis=1))
        far = far.reshape(nx, nt)
        from scipy.ndimage import gaussian_filter
        far = gaussian_filter(far, (1.2, 1.0), mode="nearest") + .011 + .010 * np.abs(np.linspace(-1, 1, nt)) ** 3
        p = start + ray * far.reshape(-1, 1)
        g = p.reshape(nx, nt, 3)
        n = np.cross(np.gradient(g, axis=1), np.gradient(g, axis=0)); n /= np.linalg.norm(n, axis=2, keepdims=True)
        if (n.reshape(-1, 3) * ray).sum() < 0: n = -n
        length = np.concatenate([np.zeros((nx, 1)), np.cumsum(np.linalg.norm(np.diff(g, axis=1), axis=2), 1)], 1)
        length -= length[:, nt // 2][:, None]
        i, j = np.meshgrid(np.arange(nx - 1), np.arange(nt - 1), indexing="ij"); v = lambda a, b: a * nt + b
        f = np.concatenate([np.stack([v(i, j), v(i, j + 1), v(i + 1, j + 1)], -1).reshape(-1, 3), np.stack([v(i, j), v(i + 1, j + 1), v(i + 1, j)], -1).reshape(-1, 3)])
        c = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
        if (c * n.reshape(-1, 3)[f[:, 0]]).sum() < 0: f = f[:, ::-1]
        kit.add("cloth", p, f, n.reshape(-1, 3), body_skin(p), (o[:, 0] + .275) / .59, length.reshape(-1), flesh=True)

    def strap(kit, line, wide, thick, part="leather", lift=.005, seg=24, skin=None, sides=6):
        line = np.array(line, float)
        t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]
        line = np.c_[[np.interp(np.linspace(0, t[-1], seg), t, line[:, k]) for k in range(3)]].T
        i = tree.query(line)[1]
        q = bp[i] + bn[i] * lift
        q = np.r_[q[:1], (q[:-2] + q[1:-1] * 2 + q[2:]) / 4, q[-1:]]
        p, f, n, u = ribbon(q, wide, thick, sides, normal=bn[i])
        kit.add(part, p, f, n, skin or body_skin(p), u, 0, flesh=skin is None)

    head = lambda p: pack(np.array([INDEX["head"]]), np.ones((len(p), 1)))
    H = lambda t, d, y: np.array(horse._head(t, d, y)[:3])

    def tack(kit, seg, sides):
        for k in (1, -1):
            m = lambda *r: [H(t, d, y * k) for t, d, y in r]
            strap(kit, m((-.005, .0, .02), (.02, .05, .07), (.10, .085, .085), (.25, .105, .075), (.38, .095, .05), (.49, .082, .05)), .008, .0025, seg=seg, sides=sides)  # 頬革
            strap(kit, m((.02, .05, .07), (.06, .02, .06), (.075, -.01, .0)), .008, .0025, seg=seg // 2, sides=sides)  # 額革
            strap(kit, m((.01, .06, .06), (.03, .14, .065), (.10, .24, .045), (.12, .28, 0)), .006, .0025, seg=seg // 2, sides=sides)  # のど革
            strap(kit, m((.40, -.01, 0), (.40, .03, .045), (.41, .08, .05), (.415, .13, .03), (.42, .16, 0)), .009, .003, seg=seg // 2, sides=sides)  # 鼻革
            a = np.linspace(0, 2 * np.pi, 14 if seg > 12 else 8)
            c = H(.495, .083, .064 * k)
            p, f, n, u = ribbon(c + np.c_[np.cos(a) * .026, np.zeros(len(a)), np.sin(a) * .026], .0035, .0035, sides)
            kit.add("metal", p, f, n, head(p), u, 0)
            s = np.linspace(0, 1, 10 if seg > 12 else 4)[:, None]
            # 手綱。ハミから拳まで、首の横に沿わせる。途中は首の骨に、両端は頭と拳に付ける
            hand = np.array(rider.fit((.618, .047 * k, 1.722))); m = 26 if seg > 12 else 9; s = np.linspace(0, 1, m)[:, None]
            line = c * (1 - s) + hand * s - np.c_[0 * s, 0 * s, .030 * np.sin(np.pi * s)]; side = np.zeros(m)
            hit, i, _ = mesh.ray.intersects_location(np.c_[line[:, 0], np.full(m, .6 * k), line[:, 2]], np.tile([0, -k, 0], (m, 1)), multiple_hits=True); np.maximum.at(side, i, hit[:, 1] * k)
            out = gaussian_filter(np.maximum(np.abs(line[:, 1]), np.where(side > 0, side + .024, 0)), 1.4 if m > 9 else .6, mode="nearest"); ease = np.minimum(1, np.minimum(s[:, 0] * 5, (1 - s[:, 0]) * 12)); line[:, 1] = k * (np.abs(line[:, 1]) * (1 - ease) + np.maximum(out, np.abs(line[:, 1])) * ease)
            p, f, n, u = ribbon(line, .0105, .003, 4); w = np.zeros((len(p), len(BONES))); near, nw = near_bones(p, ["neck1", "neck2", "neck3"], 5); mid = np.clip(np.minimum((u - .12) / .26, (1 - u) / .22), 0, 1)
            np.put_along_axis(w, near, nw * mid[:, None], 1); w[:, INDEX["head"]] += (1 - mid) * (u < .5); w[:, INDEX["hand" + "LR"[k < 0]]] += (1 - mid) * (u >= .5)
            kit.add("rein", p, f, n, pack(np.arange(len(BONES)), w), u, 0)
            if k > 0:  # 余った手綱。両端を拳で持ち、首の横に輪で垂れる。輪の下は、拳と首の中間の動きで揺れる
                q = np.linspace(0, 1, m); loop = np.c_[hand[0] - .012 + .042 * np.sin(2 * np.pi * q), np.full(m, .0), hand[2] - .012 - .19 * np.sin(np.pi * q) ** .8]; side = np.zeros(m)
                hit, i, _ = mesh.ray.intersects_location(np.c_[loop[:, 0], np.full(m, .6), loop[:, 2]], np.tile([0, -1, 0], (m, 1)), multiple_hits=True); np.maximum.at(side, i, hit[:, 1]); loop[:, 1] = gaussian_filter(np.maximum(side + .026, .05), 1.2, mode="nearest"); loop[[0, -1]] = hand
                p, f, n, u = ribbon(loop, .0095, .003, 4); w = np.zeros((len(p), len(BONES))); near, nw = near_bones(p, ["neck1", "chest"], 5); mid = .55 * np.sin(np.pi * np.clip(u, 0, 1)) ** 2; np.put_along_axis(w, near, nw * mid[:, None], 1); w[:, INDEX["handL"]] += 1 - mid
                kit.add("rein", p, f, n, pack(np.arange(len(BONES)), w), u, 0)
            s = np.linspace(0, 1, 10 if seg > 12 else 4)[:, None]
            # 鐙革と鐙
            top, foot = np.array([.13, .15 * k, 1.520]), np.array(rider.fit((.150, .266 * k, 1.385)))
            line = top * (1 - s) + foot * s + np.c_[0 * s, .04 * k * np.sin(np.pi * s), 0 * s]
            p, f, n, u = ribbon(line, .010, .003, 4)
            kit.add("leather", p, f, n, pack(np.array([INDEX["chest"], INDEX["foot" + "LR"[k < 0]]]), np.c_[1 - u, u]), u, 0)
            a = np.linspace(0, 2 * np.pi, 16 if seg > 12 else 8)
            p, f, n, u = ribbon(np.array(rider.fit((.165, .266 * k, 1.352))) + np.c_[0 * a, np.cos(a) * .052, np.sin(a) * .045], .012, .004, sides, normal=np.c_[0 * a, np.cos(a), np.sin(a)])
            kit.add("metal", p, f, n, pack(np.array([INDEX["foot" + "LR"[k < 0]]]), np.ones((len(p), 1))), u, 0)
            line = np.array(rider.fit((.640, .058 * k, 1.752))) + np.array([-.61, .25 * k, -.05]) * s  # 鞭。使う側だけを画面で見せる（v が左右）
            p, f, n, u = ribbon(line, .0075 - .003 * s[:, 0] + .008 * (s[:, 0] > .9), .0065 - .003 * s[:, 0], sides)
            kit.add("whip", p, f, n, pack(np.array([INDEX["hand" + "LR"[k < 0]]]), np.ones((len(p), 1))), u, k)
        ring = [(.245, .25 * np.sin(a), 1.15 - .34 * np.cos(a)) for a in np.linspace(-2.2, 2.2, 24)]
        strap(kit, ring, .038, .004, lift=.012, seg=seg * 2, sides=sides)  # 腹帯

    def saddle(step):
        f = Body(RIG)  # 競走用の小さな鞍
        f.tube(["loin", "loin", "loin", "chest", "chest", "chest"], [(-.20, 0, 1.532, .010, .065), (-.08, 0, 1.532, .016, .110), (.06, 0, 1.545, .018, .120), (.18, 0, 1.580, .017, .095), (.30, 0, 1.622, .015, .060), (.40, 0, 1.622, .010, .035)], k=.03, fine=20, both=False)
        f.tube("chest", [(.10, .10, 1.525, .085, .016), (.14, .175, 1.450, .080, .013), (.165, .215, 1.370, .055, .012)], k=.03)
        return f.surface(RIG.rest(), (-.30, -.34, 1.25), (.50, .34, 1.75), step)

    sp, sf, sn = saddle(.006)
    levels = {"near": (34000, 17000, 1.0, 6, 3, 60, 72, 24, 6, (18, 24)), "mid": (10000, 5200, .34, 5, 3, 22, 26, 10, 4, (8, 10)), "far": (3000, 1700, .10, 3, 3, 8, 12, 6, 3, (5, 6))}
    total = sum(len(v[1]) for v in jockey.values())
    moving = []
    for name, (faces, man, hairs, seg, side, nx, nt, sseg, ssides, ball) in levels.items():
        kit = Kit()
        p, f, n = reduce(bp, bf, bn, faces, (np.array([1.36, 0, 1.74]), .36, 1.6))
        kit.add("body", p, f, n, body_skin(p), flesh=True)
        for k, (p, f, n) in jockey.items():
            more = {"skin": 2.2, "cap": 1.4, "goggle": 3, "glove": 3}.get(k, .85)
            p, f, n = reduce(p, f, n, int(man * more * len(f) / total))
            if k in CALM: n = calm(*jockey[k][::2], p, CALM[k])
            kit.add(k, p, f, n, near_bones(p, joints[k], 5), *around(k, p))
        for k in (1, -1):
            e = np.array(horse.EYE) * [1, k, 1]
            s = trimesh.creation.uv_sphere(.0305, count=list(ball))
            kit.add("eye", s.vertices + e, s.faces, s.vertices, head(s.vertices), s.vertices[:, 0] / .0305, s.vertices[:, 2] / .0305)
        hair(kit, hairs, seg, side)
        cloth(kit, nx, nt)
        tack(kit, sseg, ssides)
        p, f, n = reduce(sp, sf, sn, man // 8)
        kit.add("leather", p, f, n, near_bones(p, ["loin", "chest"], 3))
        # 付け外しする馬具。シャドーロールとブリンカー
        a = np.linspace(-2.5, 2.5, ball[1] * 2)
        roll = np.array([H(.385, .040, 0) + np.array([.818 * np.cos(x) * .080, np.sin(x) * .064, .575 * np.cos(x) * .080]) * [1, 1, 1] for x in a])
        p, f, n, u = ribbon(roll, .025, .025, max(6, ball[0]))
        kit.add("roll", p, f, n, head(p), u, 0)
        for k in (1, -1):
            u, v = np.meshgrid(np.linspace(-.2, 1.75, ball[0]), np.linspace(-1.3, 1.3, ball[0]), indexing="ij")
            c, back = H(.180, .062, .066 * k), np.array([-.575, 0, .818])
            d = (np.cos(v) * np.cos(u))[..., None] * back + (np.cos(v) * np.sin(u))[..., None] * np.array([0, k, 0]) + np.sin(v)[..., None] * np.array([.818, 0, .575])
            q = (c + d * [.062, .046, .062]).reshape(-1, 3); m = ball[0]
            i, j = np.meshgrid(np.arange(m - 1), np.arange(m - 1), indexing="ij"); w = lambda a, b: a * m + b
            f = np.concatenate([np.stack([w(i, j), w(i + 1, j), w(i + 1, j + 1)], -1).reshape(-1, 3), np.stack([w(i, j), w(i + 1, j + 1), w(i, j + 1)], -1).reshape(-1, 3)])
            kit.add("cup", q, f if k > 0 else f[:, ::-1], d.reshape(-1, 3), head(q))
        moving.append(kit.write(name, sum(len(x[0]) for x in moving)))
    flesh(body, (cp, cf, cage), moving)
    (OUT / "rig.json").write_text(json.dumps({"parts": list(PART), "bones": [[n, INDEX.get(q, -1), *np.round(a, 4).tolist()] for n, q, a, _ in BONES], "eye": np.round(horse.EYE, 4).tolist(), "arm": [np.round(x, 4).tolist() for x in (rider.SHOULDER, rider.ELBOW, rider.HAND)], "tip": {b[0]: np.round(b[3], 4).tolist() for b in BONES if b[0].startswith(("hoof", "hhoof", "cannon", "hcannon"))}}, separators=(",", ":")))


if __name__ == "__main__":
    main()
