"""骨に付いた部品（筋肉・骨・皮膚の張り）から、体の表面までの距離を計算する。

座標は x=前、y=左、z=上、単位はメートル。部品の制御点は、それぞれ骨に付いて動く。
姿勢を渡すと、筋肉が伸び縮みした後の形になる。縮んだ筋肉は、体積が変わらないように太くなる。
"""

import numpy as np
import torch
from scipy.interpolate import PchipInterpolator

DEV = "mps" if torch.backends.mps.is_available() else "cpu"
ten = lambda a: torch.as_tensor(np.ascontiguousarray(a, np.float32), device=DEV)


class Rig:
    """横から見た面の中だけで回る骨組み。bones: (名前, 親, 始点, 終点)"""

    def __init__(self, bones):
        self.names = [b[0] for b in bones]
        self.at = {n: i for i, n in enumerate(self.names)}
        self.parent = [-1 if b[1] is None else self.at[b[1]] for b in bones]
        self.head, self.tail = np.array([b[2] for b in bones], float), np.array([b[3] for b in bones], float)

    def pose(self, angle, move=(0, 0), extra=None):
        """angle は親に対する角度（正 = 前が上がる）。各骨の (cos, sin, x, z) を返す。q = R p + t"""
        out, turn, pos = np.zeros((len(self.names), 4)), {}, {}
        for i, q in enumerate(self.parent):
            x, z = self.head[i, 0], self.head[i, 2]
            if q < 0:
                X, Z, A = x + move[0], z + move[1], angle[i]
            else:
                c, s = np.cos(turn[q]), np.sin(turn[q])
                dx, dz = x - self.head[q, 0], z - self.head[q, 2]
                X, Z, A = pos[q][0] + c * dx - s * dz, pos[q][1] + s * dx + c * dz, turn[q] + angle[i]
            if extra and self.names[i] in extra:
                X, Z = X + extra[self.names[i]][0], Z + extra[self.names[i]][1]
            turn[i], pos[i] = A, (X, Z)
            c, s = np.cos(A), np.sin(A)
            out[i] = c, s, X - c * x + s * z, Z - s * x - c * z
        return out

    def rest(self):
        return np.tile([1.0, 0, 0, 0], (len(self.names), 1))


def carry(T, bones, p):
    """骨に付いた点 p を動かす。bones は骨の番号か、{番号: 重み}"""
    q = np.empty_like(p)
    for k, b in enumerate(bones):
        b = b if isinstance(b, dict) else {b: 1.0}
        x = z = 0.0
        for i, w in b.items():
            c, s, tx, tz = T[i]
            x += w * (c * p[k, 0] - s * p[k, 2] + tx)
            z += w * (s * p[k, 0] + c * p[k, 2] + tz)
        q[k] = x, p[k, 1], z
    return q


class Body:
    """部品の集まり。左右対称の部品は both=True（y の符号を変えた写しを足す）。"""

    def __init__(self, rig):
        self.rig, self.parts = rig, []

    def _bones(self, names, n, side):
        names = [names] * n if isinstance(names, (str, dict)) else names
        fix = lambda s: self.rig.at[s.replace("*", side)]
        return [{fix(k): w for k, w in b.items()} if isinstance(b, dict) else fix(b) for b in names]

    def tube(self, bone, rows, k=.03, cut=False, both=True, power=2.0, fine=None, bulge=0.0, lean=0.0):
        """曲線に沿った管。rows: (x, y, z, 横から見た半径, 左右の半径)。bulge は縮んだときに太くなる割合"""
        rows = np.array(rows, float)
        assert isinstance(bone, (str, dict)) or len(bone) == len(rows), (len(bone), len(rows))
        for side, sign in (("L", 1), ("R", -1)) if both else (("L", 1),):
            r = rows.copy(); r[:, 1] *= sign
            self.parts.append(dict(rows=r, bones=self._bones(bone, len(r), side), k=k, cut=cut, power=power, fine=fine or max(4, 4 * (len(r) - 1)), bulge=bulge, lean=lean * sign))

    def ball(self, bone, c, r, k=.03, turn=0.0, cut=False, both=True):
        """だ円体。turn は横から見た傾き。"""
        rx, ry, rz = np.broadcast_to(r, 3)
        u = np.array([np.cos(turn), 0, np.sin(turn)])
        c = np.array(c, float)
        long, short = (rx, rz)
        if short > long:
            u, long, short = np.array([-np.sin(turn), 0, np.cos(turn)]), rz, rx
        h = max(long - short, 1e-4)
        rows = [(*(c - u * h * s), short * w, ry * w) for s, w in ((-1, .62), (-.55, .88), (0, 1.0), (.55, .88), (1, .62))]
        self.tube(bone, np.array([rows[0], rows[1], rows[2], rows[3], rows[4]]), k=k, cut=cut, both=both, fine=8)

    def posed(self, T):
        """姿勢を付けた部品を、線分の束にして返す。"""
        out = []
        for a in self.parts:
            p = carry(T, a["bones"], a["rows"][:, :3])
            r = a["rows"][:, 3:].copy()
            if a["bulge"]:
                L0, L = (np.linalg.norm(np.diff(q, axis=0), axis=1).sum() for q in (a["rows"][:, :3], p))
                belly = np.sin(np.linspace(.12, np.pi - .12, len(r)))[:, None]
                r *= 1 + belly * a["bulge"] * np.clip((L0 / L) ** .5 - 1, -.10, .13)
            t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1) + 1e-6)]
            q = PchipInterpolator(t, np.c_[p, r])(np.linspace(0, t[-1], a["fine"] + 1))
            out.append((ten(q[:-1]), ten(q[1:]), a["k"], a["cut"], a["power"], a["lean"]))
        return out

    @staticmethod
    def distance(x, parts, floor=None):
        """点 x (N,3) から表面までの距離。内側が負。"""
        d = torch.full((len(x),), 1.0, device=x.device)
        for a, b, k, cut, power, lean in parts:
            lo = torch.minimum(a[:, :3] - a[:, 3:].amax(1, keepdim=True), b[:, :3] - b[:, 3:].amax(1, keepdim=True)).amin(0) - k - .03
            hi = torch.maximum(a[:, :3] + a[:, 3:].amax(1, keepdim=True), b[:, :3] + b[:, 3:].amax(1, keepdim=True)).amax(0) + k + .03
            near = ((x > lo) & (x < hi)).all(1).nonzero().squeeze(1)
            if not len(near):
                continue
            p = x[near]
            u = b[:, :3] - a[:, :3]
            n = u.norm(dim=1).clamp_min(1e-6)
            u = u / n[:, None]
            w = torch.stack([-u[:, 2], torch.zeros_like(n), u[:, 0]], 1)
            w = w / w.norm(dim=1, keepdim=True).clamp_min(1e-6)
            q = torch.linalg.cross(w, u)
            if lean:
                w, q = w * np.cos(lean) + q * np.sin(lean), q * np.cos(lean) - w * np.sin(lean)
            v = p[:, None] - a[None, :, :3]
            along = (v * u).sum(-1)
            h = (along / n).clamp(0, 1)
            ra, rb = a[:, 3] + (b[:, 3] - a[:, 3]) * h, a[:, 4] + (b[:, 4] - a[:, 4]) * h
            over = along - h * n
            m = torch.minimum(ra, rb)
            e = (((v * w).sum(-1).abs() / ra) ** power + ((v * q).sum(-1).abs() / rb) ** power + (over.abs() / m) ** power + 1e-9) ** (1 / power)
            f = ((e - 1) * m).amin(1)
            old = d[near]
            if cut:
                g = (k - (old + f).abs()).clamp_min(0) / k
                d[near] = torch.maximum(old, -f) + g * g * k / 4
            else:
                g = (k - (old - f).abs()).clamp_min(0) / k
                d[near] = torch.minimum(old, f) - g * g * k / 4
        return d if floor is None else torch.maximum(d, floor - x[:, 2])

    def surface(self, T, lo, hi, step, floor=None, chunk=1 << 19):
        """表面を三角形にする。粗い格子で表面の近くだけを見つけ、そこだけを細かく計算する。"""
        from scipy.ndimage import binary_dilation, gaussian_filter
        from skimage.measure import marching_cubes
        parts, big = self.posed(T), step * 4
        run = lambda g: torch.cat([self.distance(g[i:i + chunk], parts, floor) for i in range(0, len(g), chunk)]).cpu().numpy()
        axes = [np.arange(a, b, big) for a, b in zip(lo, hi)]
        rough = run(ten(np.stack(np.meshgrid(*axes, indexing="ij"), -1).reshape(-1, 3))).reshape([len(a) for a in axes])
        fine = [np.arange(len(a) * 4) * step + a[0] for a in axes]
        full = np.repeat(np.repeat(np.repeat(rough, 4, 0), 4, 1), 4, 2).astype(np.float32)
        mask = binary_dilation(np.abs(rough) < big * 1.9, iterations=1)
        idx = np.argwhere(np.repeat(np.repeat(np.repeat(mask, 4, 0), 4, 1), 4, 2))
        pts = np.stack([fine[k][idx[:, k]] for k in range(3)], 1)
        full[tuple(idx.T)] = run(ten(pts))
        p, f, n, _ = marching_cubes(gaussian_filter(full, .7), 0, gradient_direction="ascent")
        p = p * step + [a[0] for a in fine]
        c = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
        if ((p[f[:, 0]] - p.mean(0)) * c).sum() < 0:  # 面の表が外を向くようにそろえる
            f, c = f[:, ::-1], -c
        return p, f, n if (n[f[:, 0]] * c).sum() > 0 else -n

    def settle(self, x, parts, times=6, reach=.03):
        """点を表面まで動かし、表面の向きも返す。"""
        x = ten(x)
        e = torch.eye(3, device=x.device) * .0015
        for _ in range(times + 1):
            g = torch.stack([self.distance(x + e[i], parts) - self.distance(x - e[i], parts) for i in range(3)], 1)
            n = g / g.norm(dim=1, keepdim=True).clamp_min(1e-6)
            if _ < times:
                x = x - n * self.distance(x, parts).clamp(-reach, reach)[:, None] * .8
        return x.cpu().numpy().astype(float), n.cpu().numpy().astype(float)
