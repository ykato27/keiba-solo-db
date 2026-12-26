"""形を数式（距離の場）で作るための部品。座標は x=前、y=左右、z=上、単位はメートル。"""

import numpy as np
from scipy.interpolate import PchipInterpolator


class Field:
    """なめらかに足し引きできる距離の場。左右対称なので y>=0 の半分だけを計算する。"""

    def __init__(self, lo, hi, step, mirror=True):
        self.step, self.mirror = step, mirror
        self.axes = [np.arange(a, b + step, step, dtype=np.float32) for a, b in zip(lo, hi)]
        if mirror:
            self.axes[1] = np.arange(0, hi[1] + step, step, dtype=np.float32)
        self.v = np.full([len(a) for a in self.axes], 1.0, np.float32)

    def box(self, lo, hi):
        cut = [slice(max(0, np.searchsorted(a, l)), np.searchsorted(a, h)) for a, l, h in zip(self.axes, lo, hi)]
        grid = np.meshgrid(*[a[c] for a, c in zip(self.axes, cut)], indexing="ij", copy=False)
        return tuple(cut), grid

    def join(self, cut, d, k):
        """なめらかな和。k はつなぎ目の丸みの大きさ。"""
        old = self.v[cut]
        h = np.maximum(k - np.abs(old - d), 0) / k if k else 0
        self.v[cut] = np.minimum(old, d) - h * h * k / 4

    def carve(self, cut, d, k):
        """なめらかな差。くぼみを作る。"""
        old = self.v[cut]
        h = np.maximum(k - np.abs(old + d), 0) / k
        self.v[cut] = np.maximum(old, -d) + h * h * k / 4

    def ball(self, c, r, k=0.03, turn=0.0, cut=False, lean=0.0):
        """楕円体。turn は横から見た傾き、lean は前から見た傾き（ラジアン）。"""
        c, r = np.array(c, float), np.array(np.broadcast_to(r, 3), float)
        m = r.max() + k + 0.02
        where, (x, y, z) = self.box(c - m, c + m)
        x, y, z = x - c[0], y - c[1], z - c[2]
        x, z = x * np.cos(turn) + z * np.sin(turn), -x * np.sin(turn) + z * np.cos(turn)
        y, z = y * np.cos(lean) + z * np.sin(lean), -y * np.sin(lean) + z * np.cos(lean)
        q = np.sqrt((x / r[0]) ** 2 + (y / r[1]) ** 2 + (z / r[2]) ** 2)
        g = np.sqrt((x / r[0] ** 2) ** 2 + (y / r[1] ** 2) ** 2 + (z / r[2] ** 2) ** 2) + 1e-6
        d = np.where(q < 1e-3, -r.min(), q * (q - 1) / g)
        (self.carve if cut else self.join)(where, d.astype(np.float32), k)

    def tube(self, rows, k=0.03, fine=24, cut=False, power=2.0):
        """曲線に沿った管。rows は (x, y, z, 前後の半径, 左右の半径)。前後の半径は進行方向に直交する、横から見た太さ。"""
        rows = np.array(rows, float)
        t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(rows[:, :3], axis=0), axis=1))]
        s = np.linspace(0, t[-1], fine + 1)
        p = PchipInterpolator(t, rows)(s)
        m = max(rows[:, 3].max(), rows[:, 4].max()) + k + 0.02
        where, (x, y, z) = self.box(p[:, :3].min(0) - m, p[:, :3].max(0) + m)
        best = np.full(x.shape, 9.0, np.float32)
        for a, b in zip(p[:-1], p[1:]):
            u = b[:3] - a[:3]
            n = np.linalg.norm(u)
            u = u / n
            w = np.cross(u, [0, 1, 0]); w /= np.linalg.norm(w) + 1e-9
            q = np.cross(w, u)
            dx, dy, dz = x - a[0], y - a[1], z - a[2]
            h = np.clip((dx * u[0] + dy * u[1] + dz * u[2]) / n, 0, 1)
            ra, rb = a[3] + (b[3] - a[3]) * h, a[4] + (b[4] - a[4]) * h
            along = (dx * u[0] + dy * u[1] + dz * u[2]) - h * n
            da, db = dx * w[0] + dy * w[1] + dz * w[2], dx * q[0] + dy * q[1] + dz * q[2]
            e = ((np.abs(da) / ra) ** power + (np.abs(db) / rb) ** power + (np.abs(along) / np.minimum(ra, rb)) ** power) ** (1 / power)
            best = np.minimum(best, (e - 1) * np.minimum(ra, rb))
        (self.carve if cut else self.join)(where, best.astype(np.float32), k)

    def slab(self, rows, k=0.03, power=2.3):
        """胴。rows は (x, 上端z, 下端z, 半幅, 上のしぼり)。x ごとに断面を決める。"""
        rows = np.array(rows, float)
        f = PchipInterpolator(rows[:, 0], rows[:, 1:])
        where, (x, y, z) = self.box((rows[0, 0], -1, rows[:, 2].min() - .05), (rows[-1, 0], rows[:, 3].max() + .05, rows[:, 1].max() + .05))
        q = f(x[:, 0, 0])[:, :, None, None]
        top, low, w, taper = q[:, 0], q[:, 1], q[:, 2], q[:, 3]
        c, h = (top + low) / 2, (top - low) / 2
        v = (z - c) / h
        w = w * (1 - taper * np.clip(v, 0, 1) ** 1.6)
        e = ((np.abs(y) / w) ** power + np.abs(v) ** power) ** (1 / power)
        self.join(where, ((e - 1) * np.minimum(w, h)).astype(np.float32), k)

    def mesh(self):
        from scipy.ndimage import gaussian_filter
        from skimage.measure import marching_cubes
        v = self.v
        if self.mirror:
            v = np.concatenate([v[:, :0:-1], v], axis=1)
        v = gaussian_filter(v, 0.8)
        p, f, n, _ = marching_cubes(v, 0, gradient_direction="ascent")
        lo = [self.axes[0][0], -self.axes[1][-1] if self.mirror else self.axes[1][0], self.axes[2][0]]
        c = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
        if (p[f[:, 0]] * c).sum() < 0:  # 面の表が外を向くようにそろえる
            f, c = f[:, ::-1], -c
        if (n[f[:, 0]] * c).sum() < 0:
            n = -n
        return p * self.step + np.array(lo), f, n
