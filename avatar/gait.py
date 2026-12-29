"""襲歩（競走中の走り方）の関節の角度を求め、web/avatar/gait.json に書く。

もとは、連続写真から測った角度（measured.json、measure.py が作る）。それを競走の速さに合わせて時間を詰め、
着地している間はひづめが地面で滑らないことを条件に、角度を解き直す。
着地の順番は 左後→右後→左前→右前→空中（右手前）。右左を入れ替えれば左手前になる。
角度は横から見た回転（正 = 前へ上がる向き）で、親の骨に対する、立った姿勢からの変化。1完歩を48こまで持つ。
騎手は、持ったまま・押す・鞭（左右）・上体を起こす、の5種類を作る。
左右の動き（腰と胸のねじれ、頭の安定、脚の開き閉じ）は、横から見た動きの上に重ねる小さな回転として、別に持つ（side）。
最後に、足すべり・関節の限界・飛び・ループのつなぎ目を検査し、外れていれば書き出さずに止まる（check）。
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
# 関節の限界（度）。立った姿勢からの変化で、正 = 前が上がる向き。解くときの範囲と、できあがりの検査の両方に使う
FORE_LIMIT, HIND_LIMIT = [(-26, 26), (-36, 42), (-34, 95), (-125, 5), (-95, 45), (-45, 45)], [(-46, 54), (-75, 46), (-48, 90), (-95, 45), (-50, 45)]
ELBOW, WRIST, KNEE = (12, 145), (-70, 45), (35, 150)  # 騎手のひじの曲げ（0=伸びきり）、手首、ひざの曲げ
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
    ang[f"tail{i + 1}"] = -rad(base + (8, 14, 12, 8)[i] + wave(.25 + .10 * i, amp)) - (ang["croup"] * .75 if i == 0 else 0)


def pose(a=None, up=None, extra=None):
    """全こまの骨の動き (N, 骨, 4)"""
    a, up = a or ang, lift if up is None else up
    extra = {**{n + s: shift(n + s) for n in ("scapula", "thigh") for s in "LR"}, **(extra or {})}
    return np.stack([RIG.pose([a[n][k] for n in RIG.names], (0, up[k]), {b: v[k] for b, v in extra.items()}) for k in range(N)])


# ---- 左右の動き ----
# 骨ごとの、前後の軸まわりの傾き（roll、正 = 左が上がる）と、上下の軸まわりの向き（yaw、正 = 鼻先が左へ向く）。右手前の1完歩。
# 腰は左後→右後の順に支え、胸は左前→右前の順に支えるので、腰と胸は逆にねじれる。首で打ち消し、頭は揺らさない
_p, _y = lambda peak, amp: rad(wave(peak, amp)), lambda base, peak, amp: rad(base + wave(peak, amp))
TWIST = {"root": (_p(.10, 1.6), _y(.8, .02, 1.0)), "croup": (_p(.06, 3.6), _y(1.8, .02, 2.4)), "loin": (_p(.30, .9), _y(.6, .30, .5)), "chest": (_p(.42, 2.6), _y(1.0, .46, 1.6)),
         "neck1": (_p(.44, 1.6), _y(.4, .50, 1.0)), "neck2": (_p(.46, .8), _y(0, .54, .6)), "neck3": (_p(.48, .4), _y(0, .56, .3)), "head": (0 * ph, 0 * ph),
         "tail1": (_p(.10, 2.0), _y(0, .16, 3.0)), "tail2": (_p(.10, 1.0), _y(0, .26, 5.0)), "tail3": (0 * ph, _y(0, .36, 7.0)), "tail4": (0 * ph, _y(0, .46, 9.0)),
         "hips": (_p(.36, .9), _y(.2, .36, .5)), "back": (_p(.40, .6), _y(0, .42, -.6)), "skull": (0 * ph, 0 * ph)}
SWAY = wave(.12, .012)  # 体の左右の揺れ（m）
INSIDE, CLEAR = .050, .062  # 着地した足は、立ったときより内側に来る。振り戻す脚は、支えている脚に当たらないように外を通す
APART = .034  # 拳を、立ったときより左右へ開く幅。追うときに拳が首の中へ入らない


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
    if name[:-1] in ("scapula", "thigh"): p = p + shift(name)
    return (p + hips if name == "hips" else p), t + a[name]


def shift(name):
    """腰と胸がねじれた分だけ、脚の付け根が前後・上下に動く。"""
    r, y = TWIST[RIG.names[RIG.parent[AT[name]]]]; out = RIG.head[AT[name], 1]
    return np.c_[-y * out, r * out]


def tip(name, a=None, point=None):
    p, t = world(name, a)
    return p + np.einsum("nij,j->ni", rot(t), (T2[AT[name]] if point is None else np.asarray(point)) - H2[AT[name]])


K = 8
jump = lambda v, k: np.diff(v, k, append=v[:k])  # 1こまごとの変化。最後から最初へのつなぎ目も含む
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
        out = [((e - goal)[down] * 60).ravel(), (toe * np.interp(f, [0, .1, .75, 1], [1, 1, 1, .15]))[down] * 6, np.minimum(np.minimum(e[:, 1], heel[:, 1]) - .004, 0) * 60, np.minimum(e[:, 1] - .05, 0)[~down & (s * stay > stay + .06) & (s * stay < .95)] * 30]
        if names is HIND: out.append(np.minimum(np.rad2deg(world("shin" + side, a)[1]) + 24, 0) * .16)  # 後ろへ伸びきったときも、すねは水平まで上げない
        for i, n in enumerate(joints):
            v = np.rad2deg(a[n]); out += [(np.minimum(v - lo[i], 0) + np.maximum(v - hi[i], 0)) * .10, jump(v, 2) * .012, np.maximum(np.abs(jump(v, 2)) - 7, 0) * .15, np.maximum(np.abs(jump(v, 1)) - 14, 0) * .10, (v - np.rad2deg(want[i])) * (.030 if i < 4 else .015)]
        return np.concatenate(out)

    a = unpack(least_squares(cost, x0, max_nfev=120).x)
    for n in joints: ang[n] = a[n]
    e = tip(joints[-1]); d = np.linalg.norm((e - goal)[down], axis=1) * 100
    print(side, names[0], f"着地中のずれ 平均{d.mean():.1f}cm 最大{d.max():.1f}cm  遊脚の高さ {e[:, 1].max():.2f}m  写真との角度差 平均{np.mean([np.abs(np.rad2deg(ang[n] - seen[n])).mean() for n in joints[:4]]):.1f}度")


hips = np.zeros((N, 2))
for side in "LR": solve(HIND, side, LAND["hind" + side], STAY["hind"], .70, HIND_LIMIT)
for side in "LR": solve(FORE, side, LAND["fore" + side], STAY["fore"], .74, FORE_LIMIT)


def reach(a, upper, lower, target, bend, least=0):
    """2本の骨で、目標の点へ届かせる。least は残しておく曲げ（度）。届かないときは、伸びきる手前でなめらかに止める。"""
    for side in "LR":
        u, l = upper + side, lower + side; base, t = world(u, a); t = t - a[u]
        r1, r2 = T2[AT[u]] - H2[AT[u]], T2[AT[l]] - H2[AT[l]]; p, q = np.linalg.norm(r1), np.linalg.norm(r2); most = np.sqrt(p * p + q * q + 2 * p * q * np.cos(rad(least)))
        d = target(side) - base; far = np.linalg.norm(d, axis=1); L = np.maximum(most - .02 * np.logaddexp(0, (most - far) / .02), abs(p - q) + .01); aim = np.arctan2(d[:, 1], d[:, 0])
        w1 = aim + bend * np.arccos(np.clip((p * p + L * L - q * q) / (2 * p * L), -1, 1)); e = base + p * np.c_[np.cos(w1), np.sin(w1)]; g = base + d * (L / far)[:, None] - e; w2 = np.arctan2(g[:, 1], g[:, 0])
        wrap = lambda v: (v + np.pi) % (2 * np.pi) - np.pi
        a[u] = wrap(w1 - np.arctan2(r1[1], r1[0]) - t); a[l] = wrap(w2 - w1 - np.arctan2(r2[1], r2[0]) + np.arctan2(r1[1], r1[0]))


def bent(a, upper, lower):
    """2本の骨の間の曲げ（度）。0 が伸びきり、正 = 下の骨が前上へ曲がる。"""
    r1, r2 = T2[AT[upper]] - H2[AT[upper]], T2[AT[lower]] - H2[AT[lower]]
    v = a[lower] + np.arctan2(r2[1], r2[0]) - np.arctan2(r1[1], r1[0]); return np.rad2deg((v + np.pi) % (2 * np.pi) - np.pi)


def stroke(late):
    """鞭の1振り。1 = 振り上げた所、0 = 打つ所。late だけ遅らせて、肩→ひじ→手首の順に動かす。"""
    from scipy.interpolate import CubicSpline
    f = np.array([0, .16, .34, .44, .54, .62, .70, .82, 1]); v = np.array([.22, .55, .94, 1, .62, .10, 0, .06, .22]); return np.clip(CubicSpline(f, v, bc_type="periodic")((ph - late) % 1), -.05, 1.05)


MODES = ("cruise", "drive", "whipL", "whipR", "up")


def ride(a, mode):
    """騎手の姿勢。腰は馬の上下を膝で吸収し、手は首の動きについて行く。
    cruise=持ったまま、drive=首が伸びるのに合わせて手と体を前へ押す、whipL/R=片手で押しながら反対の手で鞭を振る、up=上体を起こして抑える（発走直後とゴール後）"""
    global hips
    up, push_on = mode == "up", mode not in ("cruise", "up"); hit = mode[-1] if mode.startswith("whip") else ""
    seat = world("loin", a)[0]; bob = seat - seat.mean(0); push = np.sin(2 * np.pi * (ph - .52))  # 前脚が着くころ、首が前へ伸びる
    hips = np.c_[-bob[:, 0] * .9 + (.050 * push if push_on else .008 * push) + (-.03 if up else 0), -bob[:, 1] * .62 - (.045 if push_on else 0) + (.020 * np.cos(2 * np.pi * (ph - .1)) if push_on else 0) + (.055 if up else 0)]
    base = -(world("loin", a)[1]); lean = rad(-6 + 5 * push) if push_on else rad((26 if up else 0) + 1.5 * push)
    a["hips"] = base * .85 + lean; a["back"] = base * .15 + (rad(-6 - 4 * push) if push_on else rad((10 if up else 0) - 1.0 * push)); a["skull"] = rad(10 + 2 * push) if push_on else rad((-24 if up else 0) + .5 * push)
    hand = np.array(rider.HAND)[[0, 2]]; foot = np.array(rider.ANKLE)[[0, 2]]
    ahead = np.c_[.045 + .115 * push, .025 - .030 * push] if push_on else np.c_[(-.10 if up else 0) + .012 * push, (.035 if up else 0) + 0 * push]
    reach(a, "upper", "lower", lambda s: tip("neck1", a, hand) + ahead, -1, ELBOW[0] + 6)
    reach(a, "leg", "calf", lambda s: tip("chest", a, foot), 1, KNEE[0])
    for s in "LR":
        a["foot" + s] = -(world("calf" + s, a)[1]) + rad(-4); a["hand" + s] = np.roll(-(world("lower" + s, a)[1]) * .6, 1) + rad(4)  # 手首は、ひじより少し遅れて動く
    if hit:  # 鞭を持つ腕。ひじを後ろへ引いて振り上げ、ひじ→手首の順に打ち下ろす
        r1, r2 = (T2[AT[n + hit]] - H2[AT[n + hit]] for n in ("upper", "lower")); u, l, h = "upper" + hit, "lower" + hit, "hand" + hit; k1, k2, k3 = stroke(0), stroke(.025), stroke(.055)
        a[u] = rad(-138 - 34 * k1) - np.arctan2(r1[1], r1[0]) - (world(u, a)[1] - a[u])
        a[l] = rad(108 + 34 * k2) - np.arctan2(r2[1], r2[0]) + np.arctan2(r1[1], r1[0])
        a[h] = rad(38 - 84 * k3)
    return a, hips.copy()


def carriage(a, mode):
    """騎手に合わせた馬の首。追うときは低く前へ、抑えるときは高く。"""
    a = dict(a); a["head"] = a["head"] + rad(8 + wave(.38, 7))  # 競走馬は、体が伸びるのに合わせて鼻先を前へ出す（写真で、顔の線は垂直から30〜50度）
    if mode == "up": a["neck1"] = a["neck1"] + rad(8); a["neck2"] = a["neck2"] + rad(5); a["head"] = a["head"] - rad(3)
    elif mode != "cruise": a["neck1"] = a["neck1"] - rad(5 + wave(.52, 2.5)); a["neck2"] = a["neck2"] - rad(3); a["head"] = a["head"] + rad(7)
    return a


made = {m: ride(carriage(ang, m), m) for m in MODES}
cruise = made["cruise"][0]


def sideways(a):
    """骨ごとの左右の動き [roll, yaw, y, k]。点 (x, y, z) を y へ y + yaw·x − roll·z、k=1 の骨（胴・首・騎手）は z へ roll·y、x へ −yaw·y だけ動かす。"""
    out = {}
    for n in ("root", "croup", "tail1", "tail2", "tail3", "tail4", "loin", "chest", "neck1", "neck2", "neck3", "head", "hips", "back", "skull"):  # 関節でずれないように、親の骨からつなぐ
        r, y = TWIST[n]; i = AT[n]; q = RIG.names[RIG.parent[i]] if RIG.parent[i] >= 0 else None; at = world(n, a)[0]
        out[n] = np.c_[r, y, SWAY if q is None else out[q][:, 2] + (out[q][:, 1] - y) * at[:, 0] - (out[q][:, 0] - r) * at[:, 1], np.ones(N)]
    move = lambda v, at: v[:, 2] + v[:, 1] * at[:, 0] - v[:, 0] * at[:, 1]
    for s, k in (("L", 1), ("R", -1)):
        for names, top, limb in ((FORE, "chest", "fore"), (HIND, "croup", "hind")):  # 脚は付け根から倒し、着地している間、足の左右の位置を地面で動かさない
            f = ((ph - LAND[limb + s]) % 1 - STAY[limb]) / (1 - STAY[limb]); goal = k * (-INSIDE + CLEAR * np.where(f > 0, np.sin(np.pi * np.clip(f, 0, 1)) ** 2, 0)); up, low = world(names[0] + s, a)[0], tip(names[-1] + s, a)
            r = (goal - move(out[top], up)) / (up[:, 1] - low[:, 1])
            for n in names: out[n + s] = np.c_[r, 0 * r, goal + r * low[:, 1], 0 * r]
        out["upper" + s] = out["back"]; x1, x2 = (world(n + s, a)[0][:, 0] for n in ("lower", "hand")); w = k * APART / (x2 - x1); o = 0 * w  # 拳は首をはさんで持つ。ひじから先だけを外へ開く
        out["lower" + s] = out["back"] + np.c_[o, w, -w * x1, o]; out["hand" + s] = out["back"] + np.c_[o, o, o + k * APART, o]
        for n in ("leg", "calf", "foot"): out[n + s] = out["chest"]  # あぶみは馬と一緒に動く
    return out


def swung(a, base, s):
    """鞭を振る腕の左右の動き。わきを開け、手を体の外へ出し、鞭の先はトモの横を通す。"""
    k = 1 if s == "L" else -1; x = [world(n + s, a)[0][:, 0] for n in ("upper", "lower", "hand")]; b = base["back"][:, 2] + base["back"][:, 1] * x[0] - base["back"][:, 0] * world("upper" + s, a)[0][:, 1]
    y1, y2 = k * .045, k * .185; u, l = y1 / (x[1] - x[0]), (y2 - y1) / (x[2] - x[1]); h = np.full(N, k * .26); o = 0 * u
    return {"upper" + s: np.c_[o, u, b - u * x[0], o], "lower" + s: np.c_[o, l, b + y1 - l * x[1], o], "hand" + s: np.c_[o, h, b + y2 - h * x[2], o]}


side = sideways(cruise)


def check():
    """動きの検査。1つでも外れたら止める。角度は度、長さは cm。"""
    bad = []; say = lambda ok, text: ok or bad.append(text); deg = np.rad2deg; loop = lambda v, k: np.abs(jump(v, k)).max()
    for limb, land in LAND.items():  # 足すべり: 着地している間に、足先が地面の上で動いた幅
        kind, s = limb[:4], limb[4]; e = tip(("hoof" if kind == "fore" else "hhoof") + s); f = (ph - land) % 1; on = (f > .01) & (f < STAY[kind] - .01); x = (e[:, 0] + STRIDE * f)[on]; z = e[on, 1]; v = side[("hoof" if kind == "fore" else "hhoof") + s]; y = (v[:, 2] - v[:, 0] * e[:, 1])[on]
        print(f"{limb} 着地中のすべり 前後{np.ptp(x) * 100:.1f} 左右{np.ptp(y) * 100:.1f} 高さ{z.min() * 100:.1f}〜{z.max() * 100:.1f}  もぐり{e[:, 1].min() * 100:.1f}")
        say(np.ptp(x) < .025, f"{limb} が前後に{np.ptp(x) * 100:.1f}すべる"); say(np.ptp(y) < .005, f"{limb} が左右に{np.ptp(y) * 100:.1f}すべる"); say(z.max() < .03 and e[:, 1].min() > -.012, f"{limb} の高さ {z.max() * 100:.1f} / {e[:, 1].min() * 100:.1f}")
        for n, (lo, hi) in zip(FORE if kind == "fore" else HIND, FORE_LIMIT if kind == "fore" else HIND_LIMIT): v = deg(cruise[n + s]); say(v.min() > lo - 3 and v.max() < hi + 3, f"{n}{s} が限界の外 {v.min():.0f}〜{v.max():.0f}")
    for m, (a, _) in made.items():
        for n in RIG.names: v = deg(a[n]); say(loop(v, 1) < 20 and loop(v, 2) < 10, f"{m} の {n} が飛ぶ（1こま{loop(v, 1):.1f}度、変化の変化{loop(v, 2):.1f}度）")  # つなぎ目（最後→最初）も含む
        for s in "LR":
            e, k, w = bent(a, "upper" + s, "lower" + s), -bent(a, "leg" + s, "calf" + s), deg(a["hand" + s]); print(f"{m:6s}{s} ひじ{e.min():.0f}〜{e.max():.0f} 手首{w.min():.0f}〜{w.max():.0f} ひざ{k.min():.0f}〜{k.max():.0f}")
            say(ELBOW[0] <= e.min() and e.max() <= ELBOW[1], f"{m} の{s}ひじ {e.min():.0f}〜{e.max():.0f}"); say(WRIST[0] <= w.min() and w.max() <= WRIST[1], f"{m} の{s}手首 {w.min():.0f}〜{w.max():.0f}"); say(KNEE[0] <= k.min() and k.max() <= KNEE[1], f"{m} の{s}ひざ {k.min():.0f}〜{k.max():.0f}")
    for n in side: say(loop(side[n][:, 0], 2) < rad(1.6) and loop(side[n][:, 1], 2) < rad(1.6), f"{n} の左右の動きが飛ぶ")
    global hips
    hips = made["cruise"][1]; top = tip("skull", cruise); neck = tip("head", cruise); print(f"騎手の頭の上下 {np.ptp(top[:, 1]) * 100:.1f}  馬の胴の上下 {np.ptp(world('loin', cruise)[0][:, 1]) * 100:.1f}  馬の鼻先の上下 {np.ptp(neck[:, 1]) * 100:.1f}")
    say(np.ptp(top[:, 1]) < .09, f"騎手の頭が上下に{np.ptp(top[:, 1]) * 100:.1f}動く")  # 実測の中央値は、競走の速さで 7cm
    if bad: sys.exit("動きの検査に通りません:\n  " + "\n  ".join(bad))


check()


def sheet(a, h): return dict(rot=[np.round(a[n], 4).tolist() for n in RIG.names], hips=np.round(h, 4).tolist())


rows = lambda d: {n: np.round(v, 4).tolist() for n, v in d.items()}
OUT = HERE.parent / "web" / "avatar" / "gait.json"
OUT.write_text(json.dumps({"frames": N, "stride": STRIDE, "land": LAND, "stay": STAY, "bones": RIG.names, "root": np.round(lift, 4).tolist(), **{m: sheet(*made[m]) for m in MODES},
                           "limb": {n + s: np.round(shift(n + s), 4).tolist() for n in ("scapula", "thigh") for s in "LR"}, "side": rows(side), "sideWhip": {s: rows(swung(made["whip" + s][0], side, s)) for s in "LR"}}, separators=(",", ":")))
for n in ("scapulaL", "armL", "foreL", "cannonL", "pasternL", "thighL", "shinL", "hcannonL", "hpasternL", "neck1", "neck2", "neck3", "head", "legL", "calfL", "upperL", "lowerL"):
    v = np.rad2deg(cruise[n]); j = np.abs(np.diff(v, append=v[0])).max(); print(f"{n:10s} {v.min():6.0f}〜{v.max():4.0f}度  1こまの最大変化 {j:4.1f}度")
if "--draw" in sys.argv:
    import cv2
    rows = []
    for a, h in made.values():
        T = pose(a, extra={"hips": h}); row = []
        for k in range(0, N, 6):
            im = np.full((330, 430, 3), 235, np.uint8); P = lambda p: (int(200 + p[0] * 125), int(300 - p[1] * 125)); cv2.line(im, (0, 300), (430, 300), (90, 150, 90), 1)
            for i, n in enumerate(RIG.names):
                q = [(T[k, i, 0] * p[0] - T[k, i, 1] * p[1] + T[k, i, 2], T[k, i, 1] * p[0] + T[k, i, 0] * p[1] + T[k, i, 3]) for p in (H2[i], T2[i])]; cv2.line(im, P(q[0]), P(q[1]), (60, 60, 220) if n.endswith("R") else (220, 90, 30) if n.endswith("L") else (30, 30, 30), 3, cv2.LINE_AA)
            row.append(im)
        rows += [np.hstack(row[:4]), np.hstack(row[4:])]
    cv2.imwrite(sys.argv[sys.argv.index("--draw") + 1], np.vstack(rows), [1, 88])
