"""襲歩（競走中の走り方）の関節の角度を求め、web/avatar/gait.json に書く。

もとは、連続写真から測った角度（measured.json、measure.py が作る）。それを競走の速さに合わせて時間を詰め、
着地している間はひづめが地面で滑らないことを条件に、角度を解き直す。
着地の順番は 左後→右後→左前→右前→空中（右手前）。右左を入れ替えれば左手前になる。
角度は横から見た回転（正 = 前へ上がる向き）で、親の骨に対する、立った姿勢からの変化。1完歩を48こまで持つ。
騎手は、道中（折り合い）と直線（追う）の2種類を作る。
使い方: uv run --with opencv-python-headless python avatar/gait.py [--draw 絵の出力先]
"""

import json
import sys
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares

sys.path.insert(0, str(Path(__file__).parent))
import horse
import rider
from shape import Rig

HERE = Path(__file__).parent
N, STRIDE = 48, 7.3  # こま数、1完歩の長さ（m）
LAND = {"hindL": 0.0, "hindR": .125, "foreL": .345, "foreR": .49}  # 着地の時刻（1完歩を1とする）
STAY = {"hind": .19, "fore": .20}  # 着地している長さ
BONES = horse.BONES + rider.BONES
RIG = Rig(BONES)
AT = RIG.at
ph = np.arange(N) / N
wave = lambda peak, amp, k=1: amp * np.cos(2 * np.pi * k * (ph - peak))
rad = np.deg2rad
FORE, HIND = ["scapula", "arm", "fore", "cannon", "pastern", "hoof"], ["thigh", "shin", "hcannon", "hpastern", "hhoof"]


def measured():
    d = json.loads((HERE / "measured.json").read_text()); n = d["frames"]; land = d["land"]; A = np.array(d["angle"]); t = np.arange(n) / n; out = {}
    stay = {"hindL": .25, "hindR": .2875, "foreL": .25, "foreR": .3125}
    ring = lambda v, x: np.interp(x % 1, np.r_[t, 1], np.r_[v, v[:1]])
    smooth = lambda v: np.real(np.fft.ifft(np.fft.fft(v) * (np.abs(np.fft.fftfreq(N, 1 / N)) <= 6)))
    for i, name in enumerate(d["bones"]):
        limb = ("fore" if name[:-1] in FORE else "hind" if name[:-1] in HIND else "") + name[-1:]
        if limb[:-1]:
            s = (ph - LAND[limb]) % 1; k = STAY[limb[:-1]]
            x = land[limb] + np.where(s < k, s / k * stay[limb], stay[limb] + (s - k) / (1 - k) * (1 - stay[limb]))
        else:  # 胴と首は、4本の脚の着地の時刻を合わせる
            x = land["hindL"] + np.interp(ph, [0, .125, .345, .49, .69, 1], [0, land["hindR"] - land["hindL"], land["foreL"] - land["hindL"], land["foreR"] - land["hindL"], .75, 1])
        out[name] = smooth(ring(A[:, i], x))
    M = np.array(d["move"]); return out, smooth(ring(M[:, 1], land["hindL"] + np.interp(ph, [0, .125, .345, .49, .69, 1], [0, .1375, .25, .4375, .75, 1])))


ang = {n: np.zeros(N) for n in RIG.names}
seen, rise = measured()
for n in ("root", "croup", "loin", "chest", "neck1", "neck2", "neck3", "head"):
    ang[n] = seen[n].copy()
lift = -.075 + (rise - rise.mean()) * .8
for i, (base, amp) in enumerate(((8, 3), (6, 4), (6, 5), (6, 6))):  # 尾は後ろへ流れる
    ang[f"tail{i + 1}"] = -rad(base + (18, 22, 20, 14)[i] + wave(.25 + .10 * i, amp)) - (ang["croup"] * .75 if i == 0 else 0)


def pose(a=None, up=None, extra=None):
    """全こまの骨の動き (N, 骨, 4)"""
    a, up = a or ang, lift if up is None else up
    return np.stack([RIG.pose([a[n][k] for n in RIG.names], (0, up[k]), extra and {b: v[k] for b, v in extra.items()}) for k in range(N)])


def rot(a):
    c, s = np.cos(a), np.sin(a)
    return np.stack([np.stack([c, -s], -1), np.stack([s, c], -1)], -2)


H2, T2 = RIG.head[:, [0, 2]], RIG.tail[:, [0, 2]]


def world(name, a=None):
    """骨の始点の位置と、積み重ねた角度。"""
    a = a or ang; i = AT[name]; q = RIG.parent[i]
    if q < 0:
        return H2[i] + np.c_[np.zeros(N), lift], a[name]
    p, t = world(RIG.names[q], a)
    p = p + np.einsum("nij,j->ni", rot(t), H2[i] - H2[q])
    return (p + hips if name == "hips" else p), t + a[name]


def tip(name, a=None, point=None):
    p, t = world(name, a)
    return p + np.einsum("nij,j->ni", rot(t), (T2[AT[name]] if point is None else np.asarray(point)) - H2[AT[name]])


K = 6
wrap_phase = 2 * np.pi * np.outer(np.arange(1, K + 1), ph)
BASIS = np.concatenate([np.ones((1, N)), np.cos(wrap_phase), np.sin(wrap_phase)])


def solve(names, side, land, stay, reach, limits):
    joints = [n + side for n in names]; m = len(BASIS); s = ((ph - land) % 1) / stay; down = s < 1
    rest = T2[AT[joints[-1]]]; goal = np.c_[rest[0] + reach - STRIDE * stay * s, np.full(N, .008)]
    lo, hi = np.array(limits, float).T; want = np.stack([seen[n] for n in joints])
    x0 = np.linalg.lstsq(BASIS.T, want.T, rcond=None)[0].T.ravel()

    def unpack(x):
        a = dict(ang)
        for i, n in enumerate(joints): a[n] = x[i * m:(i + 1) * m] @ BASIS
        return a

    def cost(x):
        a = unpack(x); e = tip(joints[-1], a); toe = world(joints[-1], a)[1]; heel = tip(joints[-1], a, H2[AT[joints[-1]]] + [-.03, -.075]); f = np.clip(s, 0, 1)
        out = [((e - goal)[down] * 60).ravel(), (toe * np.interp(f, [0, .1, .75, 1], [1, 1, 1, .15]))[down] * 6, np.minimum(np.minimum(e[:, 1], heel[:, 1]) - .004, 0) * 60]
        for i, n in enumerate(joints):
            v = np.rad2deg(a[n]); out += [(np.minimum(v - lo[i], 0) + np.maximum(v - hi[i], 0)) * .10, np.diff(v, 2, append=v[:2]) * .012, (v - np.rad2deg(want[i])) * (.030 if i < 4 else .015)]
        return np.concatenate(out)

    a = unpack(least_squares(cost, x0, max_nfev=60).x)
    for n in joints: ang[n] = a[n]
    e = tip(joints[-1]); d = np.linalg.norm((e - goal)[down], axis=1) * 100
    print(side, names[0], f"着地中のずれ 平均{d.mean():.1f}cm 最大{d.max():.1f}cm  遊脚の高さ {e[:, 1].max():.2f}m  写真との角度差 平均{np.mean([np.abs(np.rad2deg(ang[n] - seen[n])).mean() for n in joints[:4]]):.1f}度")


hips = np.zeros((N, 2))
fore_lim, hind_lim = [(-26, 26), (-36, 36), (-34, 95), (-125, 3), (-95, 45), (-45, 45)], [(-46, 54), (-75, 46), (-48, 90), (-95, 45), (-45, 45)]
for side in "LR": solve(HIND, side, LAND["hind" + side], STAY["hind"], .70, hind_lim)
for side in "LR": solve(FORE, side, LAND["fore" + side], STAY["fore"], .74, fore_lim)


def reach(a, upper, lower, target, bend):
    """2本の骨で、目標の点へ届かせる。"""
    for side in "LR":
        u, l = upper + side, lower + side; base, t = world(u, a); t = t - a[u]
        r1, r2 = T2[AT[u]] - H2[AT[u]], T2[AT[l]] - H2[AT[l]]; p, q = np.linalg.norm(r1), np.linalg.norm(r2)
        d = target(side) - base; L = np.clip(np.linalg.norm(d, axis=1), abs(p - q) + .01, p + q - .002); aim = np.arctan2(d[:, 1], d[:, 0])
        w1 = aim + bend * np.arccos(np.clip((p * p + L * L - q * q) / (2 * p * L), -1, 1)); e = base + p * np.c_[np.cos(w1), np.sin(w1)]; g = base + d * (L / np.linalg.norm(d, axis=1))[:, None] - e; w2 = np.arctan2(g[:, 1], g[:, 0])
        wrap = lambda v: (v + np.pi) % (2 * np.pi) - np.pi
        a[u] = wrap(w1 - np.arctan2(r1[1], r1[0]) - t); a[l] = wrap(w2 - w1 - np.arctan2(r2[1], r2[0]) + np.arctan2(r1[1], r1[0]))


def ride(a, drive):
    """騎手の姿勢。腰は馬の上下を膝で吸収し、手は首の動きについて行く。追うときは、首が伸びるのに合わせて手と体を前へ押す。"""
    global hips
    seat = world("loin", a)[0]; bob = seat - seat.mean(0); push = np.sin(2 * np.pi * (ph - .52))  # 前脚が着くころ、首が前へ伸びる
    hips = np.c_[-bob[:, 0] + (.045 * push if drive else .008 * push), -bob[:, 1] * .62 - (.035 if drive else 0) + (.018 * np.cos(2 * np.pi * (ph - .1)) if drive else 0)]
    base = -(world("loin", a)[1])
    a["hips"] = base * .85 + rad((-4 + 5 * push) if drive else (0 + 1.5 * push)); a["back"] = base * .15 + rad((-5 - 4 * push) if drive else (0 - 1.0 * push)); a["skull"] = rad((8 + 2 * push) if drive else (0 + .5 * push))
    hand = np.array(rider.HAND)[[0, 2]]; foot = np.array(rider.ANKLE)[[0, 2]]
    ahead = np.c_[(.05 + .075 * push) if drive else .012 * push, (.015 - .02 * push) if drive else 0 * push]
    reach(a, "upper", "lower", lambda s: tip("neck1", a, hand + [.0, .0]) + ahead, -1)
    reach(a, "leg", "calf", lambda s: tip("chest", a, foot), 1)
    for s in "LR":
        a["foot" + s] = -(world("calf" + s, a)[1]) + rad(-4); a["hand" + s] = -(world("lower" + s, a)[1]) * .6 + rad(4)
    return a, hips.copy()


def stretch(a):
    """追っているときの馬。首を低く前へ伸ばす。"""
    a = dict(a); a["neck1"] = a["neck1"] - rad(4 + wave(.52, 2.0)); a["neck2"] = a["neck2"] - rad(3); a["head"] = a["head"] + rad(6); return a


cruise, h1 = ride(dict(ang), False)
drive, h2 = ride(stretch(ang), True)


def sheet(a, h): return dict(rot=[np.round(a[n], 4).tolist() for n in RIG.names], hips=np.round(h, 4).tolist())


OUT = HERE.parent / "web" / "avatar" / "gait.json"
OUT.write_text(json.dumps({"frames": N, "stride": STRIDE, "land": LAND, "stay": STAY, "bones": RIG.names, "root": np.round(lift, 4).tolist(), "cruise": sheet(cruise, h1), "drive": sheet(drive, h2)}, separators=(",", ":")))
for n in ("scapulaL", "armL", "foreL", "cannonL", "pasternL", "thighL", "shinL", "hcannonL", "hpasternL", "neck1", "neck2", "neck3", "head", "legL", "calfL", "upperL", "lowerL"):
    v = np.rad2deg(cruise[n]); j = np.abs(np.diff(v, append=v[0])).max(); print(f"{n:10s} {v.min():6.0f}〜{v.max():4.0f}度  1こまの最大変化 {j:4.1f}度")
if "--draw" in sys.argv:
    import cv2
    rows = []
    for a, h in ((cruise, h1), (drive, h2)):
        T = pose(a, extra={"hips": h}); row = []
        for k in range(0, N, 6):
            im = np.full((330, 430, 3), 235, np.uint8); P = lambda p: (int(200 + p[0] * 125), int(300 - p[1] * 125)); cv2.line(im, (0, 300), (430, 300), (90, 150, 90), 1)
            for i, n in enumerate(RIG.names):
                q = [(T[k, i, 0] * p[0] - T[k, i, 1] * p[1] + T[k, i, 2], T[k, i, 1] * p[0] + T[k, i, 0] * p[1] + T[k, i, 3]) for p in (H2[i], T2[i])]; cv2.line(im, P(q[0]), P(q[1]), (60, 60, 220) if n.endswith("R") else (220, 90, 30) if n.endswith("L") else (30, 30, 30), 3, cv2.LINE_AA)
            row.append(im)
        rows += [np.hstack(row[:4]), np.hstack(row[4:])]
    cv2.imwrite(sys.argv[sys.argv.index("--draw") + 1], np.vstack(rows), [1, 88])
