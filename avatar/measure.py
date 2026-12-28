"""全力で走る馬の連続写真（マイブリッジ『動物の運動』626図、1887年、著作権は消滅）から、関節の角度を測る。

1. OpenCV で16コマの輪郭を取り出す（騎手と尾の部分は使わない）
2. horse.py の骨と筋肉を横から見た影を重ね、一致する角度を求める
3. 一致率（重なった面積 ÷ 合わせた面積）と角度を avatar/measured.json に書く
写真は avatar/work/ref/muy626L.jpg（取り方は fetch.py）。使い方: python avatar/measure.py
"""

import json
import sys
from pathlib import Path

import cv2
import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).parent))
import horse
from shape import DEV, Body, Rig, ten

HERE = Path(__file__).parent
ROWS, COLS, UP = [(222, 336), (350, 458), (472, 578), (592, 698)], [(332, 481), (483, 638), (640, 796), (798, 950)], 4
GROUND = [500, 468, 462, 463]  # 拡大した絵の中の、地面の高さ
LAND = {"hindL": 4 / 16, "hindR": 6.2 / 16, "foreL": 8 / 16, "foreR": 11 / 16}  # 着地したこま
STAY = {"hindL": 4 / 16, "hindR": 4.6 / 16, "foreL": 4 / 16, "foreR": 5 / 16}


def silhouettes():
    im = cv2.imread(str(HERE / "work/ref/muy626L.jpg"), 0); s = im.shape[1] / 1280; out = []
    for r, (r0, r1) in enumerate(ROWS):
        for c0, c1 in COLS:
            g = cv2.resize(im[int(r0 * s):int(r1 * s), int(c0 * s):int(c1 * s)], None, fx=UP, fy=UP, interpolation=cv2.INTER_CUBIC)
            b = cv2.GaussianBlur(g, (0, 0), 2.2); d = np.clip(cv2.medianBlur(cv2.dilate(b, np.ones((41, 41))), 61).astype(int) - b, 0, 255).astype(np.uint8)
            t, _ = cv2.threshold(d, 0, 255, cv2.THRESH_OTSU); m = (d > t * .86).astype(np.uint8); m[GROUND[r] - 3:] = 0; m[:30] = 0
            thin = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 9), np.uint8)); n, lab, st, _ = cv2.connectedComponentsWithStats(cv2.dilate(thin, np.ones((5, 5), np.uint8)) & m); m = (lab == 1 + st[1:, 4].argmax()).astype(np.uint8)
            hole, h = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
            for c, q in zip(hole, h[0]):
                if q[3] >= 0:  # 穴のうち、背景より暗い所は体の影なので埋める
                    inside = cv2.drawContours(np.zeros_like(m), [c], -1, 1, -1) > 0; back = np.median(b[60:200, 230:300])
                    if np.median(b[inside]) < back * .82 or cv2.contourArea(c) < 60: m[inside] = 1
            use = np.ones_like(m); use[:335, 305:530] = 0; use[:310, :205] = 0; use[GROUND[r] - 3:] = 0
            out.append((g, m, use, GROUND[r]))
    return out


class Shadow:
    """体を横から見た影。角度から、微分できる形で計算する。"""

    def __init__(self, rig, body):
        self.rig, seg = rig, []
        for a in body.parts:
            if a["cut"]: continue
            r, w = a["rows"], np.zeros((len(a["rows"]), len(rig.names)))
            for k, b in enumerate(a["bones"]):
                for i, v in (b if isinstance(b, dict) else {b: 1.0}).items(): w[k, i] = v
            for i in range(len(r) - 1):
                for j in range(2):
                    f = lambda t: (r[i] * (1 - t) + r[i + 1] * t, w[i] * (1 - t) + w[i + 1] * t)
                    seg.append((*f(j / 2), *f((j + 1) / 2)))
        self.a, self.wa, self.b, self.wb = (ten(np.stack([s[k] for s in seg])) for k in range(4))

    def pose(self, ang, move):  # ang (T,B), move (T,2)
        head, turn, pos, out = self.rig.head, {}, {}, []
        for i, q in enumerate(self.rig.parent):
            if q < 0: X, Z, A = head[i, 0] + move[:, 0], head[i, 2] + move[:, 1], ang[:, i]
            else:
                c, s = torch.cos(turn[q]), torch.sin(turn[q]); dx, dz = head[i, 0] - head[q, 0], head[i, 2] - head[q, 2]
                X, Z, A = pos[q][0] + c * dx - s * dz, pos[q][1] + s * dx + c * dz, turn[q] + ang[:, i]
            turn[i], pos[i] = A, (X, Z); c, s = torch.cos(A), torch.sin(A)
            out.append(torch.stack([c, s, X - c * head[i, 0] + s * head[i, 2], Z - s * head[i, 0] - c * head[i, 2]], -1))
        return torch.stack(out, 1)

    def carry(self, T, p, w):  # p (S,5) w (S,B) → (T,S,2)
        M = torch.einsum("tbk,sb->tsk", T, w); x, z = p[:, 0], p[:, 2]
        return torch.stack([M[..., 0] * x - M[..., 1] * z + M[..., 2], M[..., 1] * x + M[..., 0] * z + M[..., 3]], -1)

    def distance(self, T, pts):  # pts (T,N,2)
        a, b = self.carry(T, self.a, self.wa), self.carry(T, self.b, self.wb); u = b - a; L = (u * u).sum(-1).clamp_min(1e-8)
        v = pts[:, :, None] - a[:, None]; h = ((v * u[:, None]).sum(-1) / L[:, None]).clamp(0, 1); r = self.a[:, 3] + (self.b[:, 3] - self.a[:, 3]) * h
        d = ((v - h[..., None] * u[:, None]).pow(2).sum(-1) + 1e-9).sqrt() - r
        return -torch.logsumexp(-d * 90, -1) / 90


def tip(T, rig, name, point=None):
    i = rig.at[name]; p = rig.tail[i] if point is None else point
    return torch.stack([T[:, i, 0] * p[0] - T[:, i, 1] * p[2] + T[:, i, 2], T[:, i, 1] * p[0] + T[:, i, 0] * p[2] + T[:, i, 3]], -1)


def main():
    rig = Rig(horse.BONES); shade = Shadow(rig, horse.body(rig)); sil = silhouettes(); N = len(sil); step = 9
    old = json.loads((HERE / "work/gait_old.json").read_text()); at = {n: i for i, n in enumerate(old["bones"])}; ph = np.arange(N) / N
    shift = lambda n: {"foreL": .345, "foreR": .49, "hindL": 0, "hindR": .125}.get(leg(n), None)
    def leg(n):
        k = n[:-1]; return ("fore" + n[-1]) if k in ("scapula", "arm", "fore", "cannon", "pastern", "hoof") else ("hind" + n[-1]) if k in ("thigh", "shin", "hcannon", "hpastern", "hhoof") else ""
    first = np.stack([np.interp(((ph - (LAND[leg(n)] if leg(n) else .25) + (shift(n) or 0)) % 1) * 48, np.arange(49), old["rot"][at[n]] + old["rot"][at[n]][:1]) for n in rig.names], 1)
    ang = ten(first).requires_grad_(); move = ten(np.c_[np.zeros(N), np.full(N, -.06)]).requires_grad_(); scale = torch.tensor(float(np.log(187.0)), device=DEV, requires_grad=True); place = ten(np.full(N, 345.0)).requires_grad_()
    H, W = min(m.shape[0] for _, m, _, _ in sil), min(m.shape[1] for _, m, _, _ in sil); yy, xx = np.meshgrid(np.arange(30, H, step), np.arange(0, W, step), indexing="ij")
    truth, use = (ten(np.stack([s[k][yy, xx].reshape(-1) for s in sil])) for k in (1, 2)); px = ten(np.stack([xx, yy], -1).reshape(-1, 2)); floor = ten(np.array([s[3] for s in sil]))
    lim = {"scapula": (-22, 24), "arm": (-34, 34), "fore": (-34, 95), "cannon": (-125, 3), "pastern": (-95, 48), "hoof": (-50, 45), "thigh": (-42, 52), "shin": (-75, 42), "hcannon": (-45, 90), "hpastern": (-95, 48), "hhoof": (-50, 45), "neck": (-22, 16), "head": (-20, 40), "croup": (-22, 26), "loin": (-10, 10), "chest": (-10, 10), "root": (-10, 10), "tail": (-60, 60)}
    lo, hi = (ten(np.deg2rad([next(v for k, v in lim.items() if n.rstrip("LR").startswith(k) and (k != "hoof" or True))[j] for n in rig.names])) for j in (0, 1)); prior = ten(first); legs = torch.tensor([bool(leg(n)) for n in rig.names], device=DEV)
    opt = torch.optim.Adam([{"params": [ang], "lr": .02}, {"params": [move], "lr": .004}, {"params": [scale], "lr": .002}, {"params": [place], "lr": 1.0}]); total = 520
    for it in range(total):
        for g, base in zip(opt.param_groups, (.02, .004, .002, 1.0)): g["lr"] = base * (1 if it < total * .6 else .25)
        T = shade.pose(ang, move); s = scale.exp(); pts = torch.stack([(px[None, :, 0] - place[:, None]) / s, (floor[:, None] - px[None, :, 1]) / s], -1)
        d = shade.distance(T, pts); soft = .030 if it < 180 else .014; o = torch.sigmoid(-d / soft).clamp(1e-5, 1 - 1e-5); bce = -(truth * o.log() + (1 - truth) * (1 - o).log()); loss = (bce * use).sum() / use.sum() * 60
        near = lambda a: a - torch.roll(a, 1, 0); loss = loss + near(near(ang)).pow(2).mean() * 60 + near(near(move)).pow(2).mean() * 900 + (torch.relu(lo - ang) + torch.relu(ang - hi)).pow(2).mean() * 300 + ((ang - prior) * (1 + 6 * ~legs)).pow(2).mean() * (.6 if it < 180 else .12)
        for name, foot in (("hindL", "hhoofL"), ("hindR", "hhoofR"), ("foreL", "hoofL"), ("foreR", "hoofR")):
            p = tip(T, rig, foot); f = ten(np.minimum(((ph - LAND[name] + .03) % 1) / STAY[name], 9)); down = (f < .9).float(); loss = loss + (p[:, 1].pow(2) * down).sum() * 14 + torch.relu(.0 - p[:, 1]).pow(2).sum() * 60
        opt.zero_grad(); loss.backward(); opt.step()
        if it % 130 == 0 or it == total - 1:
            with torch.no_grad(): hit = (d < 0).float() * use; iou = (hit * truth).sum(1) / (((hit + truth * use) > 0).float().sum(1)); print(it, f"損失{loss.item():.3f} 一致率 平均{iou.mean():.3f} 最低{iou.min():.3f} 1m={scale.exp().item():.0f}画素", flush=True)
    A, M, S, P = ang.detach().cpu().numpy(), move.detach().cpu().numpy(), float(scale.exp().detach()), place.detach().cpu().numpy()
    json.dump({"frames": N, "land": LAND, "iou": np.round(iou.cpu().numpy(), 3).tolist(), "bones": rig.names, "angle": np.round(A, 4).tolist(), "move": np.round(M, 4).tolist()}, open(HERE / "measured.json", "w"))
    tiles = []; full = np.stack(np.meshgrid(np.arange(W), np.arange(H)), -1).reshape(-1, 2)[None]
    for k, (g, m, u, fl) in enumerate(sil):
        with torch.no_grad(): dd = torch.cat([shade.distance(T[k:k + 1], ten((np.c_[(q[:, 0] - P[k]) / S, (fl - q[:, 1]) / S])[None])) for q in np.array_split(full[0], 8)], 1).cpu().numpy().reshape(H, W)
        c = cv2.cvtColor(g[:H, :W], cv2.COLOR_GRAY2BGR); ours = (dd < 0).astype(np.uint8); cv2.drawContours(c, cv2.findContours(m[:H, :W], cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)[0], -1, (0, 0, 255), 2); cv2.drawContours(c, cv2.findContours(ours, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)[0], -1, (0, 230, 60), 2); cv2.putText(c, f"{k + 1} {iou[k]:.2f}", (8, 26), 0, .8, (255, 80, 0), 2); tiles.append(c)
    cv2.imwrite(str(HERE / "work/measured.jpg"), cv2.resize(np.vstack([np.hstack(tiles[i:i + 4]) for i in range(0, N, 4)]), None, fx=.62, fy=.62, interpolation=cv2.INTER_AREA), [1, 88])


if __name__ == "__main__":
    main()
