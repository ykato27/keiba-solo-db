"""襲歩（競走中の走り方）の関節の角度を求め、web/avatar/gait.json に書く。

着地の順番は 左後→右後→左前→右前→空中（右手前）。着地している間はひづめが地面で滑らないことを条件に、角度を最適化する。
角度は横から見た回転（正 = 前へ上がる向き）で、親の骨に対する、立った姿勢からの変化。1完歩を48こまで持つ。
使い方: uv run --no-project --with numpy --with scipy python avatar/gait.py
"""

import json
import sys
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares

sys.path.insert(0, str(Path(__file__).parent))
import horse
import rider

OUT = Path(__file__).parent.parent / "web" / "avatar" / "gait.json"
N, STRIDE = 48, 7.1  # こま数、1完歩の長さ（m）
BONES = horse.BONES + rider.BONES
PARENT = {b[0]: b[1] for b in BONES}
HEAD, TAIL = {b[0]: np.array([b[2][0], b[2][2]], float) for b in BONES}, {b[0]: np.array([b[3][0], b[3][2]], float) for b in BONES}
ph = np.arange(N) / N
wave = lambda peak, amp, k=1: amp * np.cos(2 * np.pi * k * (ph - peak))
rad = np.deg2rad

ang = {b[0]: np.zeros(N) for b in BONES}
shift = np.zeros((N, 2)); shift[:, 1] = -.055 + wave(.84, .040)  # 体全体の上下
ang["root"] = rad(wave(.05, 3.2))
ang["croup"] = rad(2 + wave(.93, 11)); ang["loin"] = rad(wave(.93, -3.5)); ang["chest"] = rad(wave(.93, -3.0))
ang["neck1"] = rad(-9 + wave(.02, 4.5)); ang["neck2"] = rad(-7 + wave(.02, 3)); ang["neck3"] = rad(-4 + wave(.05, 2)); ang["head"] = rad(17 + wave(.55, 6))
for i, (base, amp) in enumerate(((26, 7), (22, 8), (20, 9), (14, 10))):
    ang[f"tail{i + 1}"] = rad(-base + wave(.25 + .10 * i, amp))
hips = np.c_[wave(.5, .010), .012 - wave(.80, .034)]  # 騎手の腰は馬の上下を打ち消す


def rot(a):
    c, s = np.cos(a), np.sin(a)
    return np.stack([np.stack([c, -s], -1), np.stack([s, c], -1)], -2)


def world(name, a=None):
    """骨の始点の位置と、積み重ねた角度。"""
    a = a or ang
    if PARENT[name] is None:
        return HEAD[name] + shift, a[name]
    p, t = world(PARENT[name], a)
    q = p + np.einsum("nij,j->ni", rot(t), HEAD[name] - HEAD[PARENT[name]])
    if name == "hips":
        q = q + hips
    return q, t + a[name]


def tip(name, a=None, point=None):
    p, t = world(name, a)
    return p + np.einsum("nij,j->ni", rot(t), (TAIL[name] if point is None else point) - HEAD[name])


def fourier(c):
    k = (len(c) - 1) // 2
    return c[0] + sum(c[2 * i + 1] * np.cos(2 * np.pi * (i + 1) * ph) + c[2 * i + 2] * np.sin(2 * np.pi * (i + 1) * ph) for i in range(k))


def solve(names, side, land, stance, reach, swing, limits, prefer):
    H, joints = 5, [n + side for n in names]
    m = 2 * H + 1
    s = ((ph - land) % 1) / stance
    down = s < 1
    travel = STRIDE * stance
    rest = TAIL[joints[-1]]
    goal = np.c_[rest[0] + reach - travel * s, np.full(N, .008)]
    f = (((ph - land) % 1) - stance) / (1 - stance)  # 遊脚の進み具合
    path = np.array(swing)
    air = np.c_[np.interp(f, path[:, 0], path[:, 1]) + rest[0], np.interp(f, path[:, 0], path[:, 2])]
    lo, hi = np.array(limits).T
    keys = np.array(prefer)

    def unpack(x):
        a = dict(ang)
        for i, n in enumerate(joints):
            a[n] = fourier(x[i * m : (i + 1) * m])
        return a

    def cost(x):
        a = unpack(x); e = tip(joints[-1], a); out = []
        toe = world(joints[-1], a)[1]
        out.append(((e - goal)[down] * 60).ravel()); out.append(((e - air)[~down] * 9).ravel())
        out.append(toe[down] * 6)
        heel = tip(joints[-1], a, HEAD[joints[-1]] + [-.03, -.075])
        out.append(np.minimum(np.minimum(e[:, 1], heel[:, 1]) - .004, 0) * 60)
        for i, n in enumerate(joints):
            v = np.rad2deg(a[n]); out.append((np.minimum(v - lo[i], 0) + np.maximum(v - hi[i], 0)) * .12)
            out.append(np.diff(v, 2, append=v[:2]) * .012)
            out.append((v - np.interp((ph - land) % 1, keys[:, 0], keys[:, i + 1], period=1)) * .012)
        return np.concatenate(out)

    x = least_squares(cost, np.zeros(m * len(joints)), max_nfev=80).x
    a = unpack(x)
    for n in joints:
        ang[n] = a[n]
    e = tip(joints[-1])
    print(side, names[0], "着地中のずれ 平均%.1fcm 最大%.1fcm" % (np.linalg.norm((e - goal)[down], axis=1).mean() * 100, np.linalg.norm((e - goal)[down], axis=1).max() * 100), "遊脚の高さ %.2fm" % e[:, 1].max())


FORE = ["scapula", "arm", "fore", "cannon", "pastern", "hoof"]
HIND = ["thigh", "shin", "hcannon", "hpastern", "hhoof"]
fs = .20
#            進み 前後 高さ
fore_air = [(0, .70 - STRIDE * fs, .01), (.12, -.78, .20), (.30, -.42, .50), (.50, .10, .56), (.68, .62, .50), (.84, .96, .30), (.94, .90, .10), (1, .70, .01)]
hind_air = [(0, .74 - STRIDE * .19, .01), (.12, -.78, .24), (.30, -.62, .48), (.50, -.10, .46), (.70, .52, .34), (.86, .90, .20), (.95, .86, .07), (1, .74, .01)]
fore_lim = [(-14, 16), (-22, 26), (-22, 75), (-112, 2), (-75, 42), (-40, 40)]
hind_lim = [(-34, 46), (-62, 34), (-34, 78), (-75, 42), (-40, 40)]
# 着地からの位相ごとの、だいたいの角度（度）
fore_key = [(0, 12, 14, 8, 0, 0, 0), (.10, 0, 0, -2, 0, 32, -8), (.20, -12, -16, -12, -4, 10, 5), (.36, -8, -10, 25, -80, -50, -15), (.52, 2, 0, 58, -100, -45, -10), (.70, 11, 14, 55, -55, -20, 0), (.88, 14, 20, 22, -4, 0, 0)]
hind_key = [(0, 26, 4, -10, 5, 0), (.10, 4, 0, 0, 32, -8), (.20, -24, 22, -26, 10, 5), (.36, -14, -30, 46, -45, -15), (.52, 14, -52, 66, -45, -10), (.70, 38, -40, 42, -20, 0), (.88, 40, -10, 4, 0, 0)]
for side, land in (("L", 0.0), ("R", .125)):
    solve(HIND, side, land, .19, .74, hind_air, hind_lim, hind_key)
for side, land in (("L", .345), ("R", .49)):
    solve(FORE, side, land, fs, .70, fore_air, fore_lim, fore_key)

# 騎手: 前傾を深くし、手は首の動きについて行き、足は鐙に残す
ang["hips"] = rad(-3 - 3 * np.cos(2 * np.pi * (ph - .3))) - ang["root"] * .7 - ang["loin"] * .7
ang["back"] = rad(-5 + wave(.55, 3)); ang["skull"] = rad(8 + wave(.05, 3))


def reach(upper, lower, target, bend):
    """2本の骨で、目標の点へ届かせる。"""
    for side in "LR":
        u, l = upper + side, lower + side
        p, t = world(PARENT[u])
        base = p + np.einsum("nij,j->ni", rot(t), HEAD[u] - HEAD[PARENT[u]])
        r1, r2 = TAIL[u] - HEAD[u], TAIL[l] - HEAD[l]
        a, b = np.linalg.norm(r1), np.linalg.norm(r2)
        d = target(side) - base; L = np.clip(np.linalg.norm(d, axis=1), abs(a - b) + .01, a + b - .002)
        aim = np.arctan2(d[:, 1], d[:, 0]); k = np.arccos(np.clip((a * a + L * L - b * b) / (2 * a * L), -1, 1))
        w1 = aim + bend * k; e = base + a * np.c_[np.cos(w1), np.sin(w1)]; g = base + d * (L / np.linalg.norm(d, axis=1))[:, None] - e
        w2 = np.arctan2(g[:, 1], g[:, 0])
        wrap = lambda v: (v + np.pi) % (2 * np.pi) - np.pi
        ang[u] = wrap(w1 - np.arctan2(r1[1], r1[0]) - t); ang[l] = wrap(w2 - w1 - np.arctan2(r2[1], r2[0]) + np.arctan2(r1[1], r1[0]))


hand, foot = np.array(rider.HAND)[[0, 2]], np.array(rider.ANKLE)[[0, 2]]
reach("upper", "lower", lambda s: tip("neck1", point=hand + [.02, -.005]), -1)
reach("leg", "calf", lambda s: tip("chest", point=foot + [.0, .0]), 1)
for s in "LR":
    ang["foot" + s] = -(ang["leg" + s] + ang["calf" + s]) * .9
    ang["hand" + s] = -(ang["upper" + s] + ang["lower" + s]) * .5

OUT.parent.mkdir(exist_ok=True)
OUT.write_text(json.dumps({"frames": N, "stride": STRIDE, "bones": [b[0] for b in BONES], "rot": [np.round(ang[b[0]], 4).tolist() for b in BONES], "root": np.round(shift[:, 1], 4).tolist(), "hips": np.round(hips, 4).tolist()}, separators=(",", ":")))
for n in ("upperL", "lowerL", "legL", "calfL"):
    print(n, np.rad2deg(ang[n]).min().round(), np.rad2deg(ang[n]).max().round())
if "--draw" in sys.argv:
    import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
    fig, axes = plt.subplots(2, 6, figsize=(24, 8))
    for ax, k in zip(axes.flat, range(0, N, 4)):
        for b in BONES:
            p, q = world(b[0])[0][k], tip(b[0])[k]; ax.plot([p[0], q[0]], [p[1], q[1]], color="C3" if b[0].endswith("R") else "C0" if b[0].endswith("L") else "k", lw=3)
        ax.axhline(0, color="g"); ax.set_xlim(-1.6, 1.8); ax.set_ylim(-.1, 2.3); ax.set_aspect("equal"); ax.set_title(f"{k / N:.2f}")
    plt.tight_layout(); plt.savefig(sys.argv[-1], dpi=50)
