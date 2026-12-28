"""形の確認用。姿勢を付けた体を OpenCV で描く。使い方: python avatar/look.py 出力先.jpg [こま番号 ...]"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import horse
from shape import Rig


def draw(p, f, n, view="side", size=900, light=(-.35, .75, .55), box=((-1.35, 1.75), (-.05, 2.35))):
    """細かい三角形の中心を点として打つ、簡単な陰影つきの絵。"""
    c, m = p[f].mean(1), n[f].mean(1); m /= np.linalg.norm(m, axis=1, keepdims=True) + 1e-9
    if view == "side": u, v, d, light = c[:, 0], c[:, 2], c[:, 1], np.array(light)
    if view == "front": u, v, d, light = c[:, 1] + .2, c[:, 2], c[:, 0], np.array([.75, .3, .55])
    if view == "back": u, v, d, light = -c[:, 1] + .2, c[:, 2], -c[:, 0], np.array([-.75, .3, .55])
    if view == "top": u, v, d, light = c[:, 0], c[:, 1] + 1.1, c[:, 2], np.array([-.2, .4, .85])
    s = size / (box[1][1] - box[1][0]); W = int(s * (box[0][1] - box[0][0])); im = np.full((size, W, 3), 214, np.uint8)
    x, y = ((u - box[0][0]) * s).astype(int), size - 1 - ((v - box[1][0]) * s).astype(int); ok = (x > 0) & (x < W - 2) & (y > 0) & (y < size - 2); o = np.argsort(d[ok]); x, y, m = x[ok][o], y[ok][o], m[ok][o]
    k = .22 + .70 * np.clip(m @ (light / np.linalg.norm(light)), 0, 1) + .22 * np.clip(m[:, 2] * .5 + .5, 0, 1); col = np.clip(k[:, None] * np.array([70, 105, 165]), 0, 255)
    for dx in (0, 1, 2):
        for dy in (0, 1, 2): im[y + dy, x + dx] = col
    return im


if __name__ == "__main__":
    rig = Rig(horse.BONES); b = horse.body(rig); out = sys.argv[1]; ks = [int(k) for k in sys.argv[2:] if k.isdigit()]
    if ks:
        import rider
        full = Rig(horse.BONES + rider.BONES); b = horse.body(full); man = rider.parts(full); g = json.loads((Path(__file__).parent.parent / "web/avatar/gait.json").read_text()); way = g["drive" if "--drive" in sys.argv else "cruise"]; row = []
        for k in ks:
            T = full.pose([r[k] for r in way["rot"]], (0, g["root"][k]), {"hips": way["hips"][k]}); ms = [b.surface(T, (-1.7, -.45, -.1), (2.0, .45, 2.2), .010)] + [m.surface(T, (-.6, -.5, 1.0), (1.2, .5, 2.4), .010) for m in man.values()]
            o = np.cumsum([0] + [len(m[0]) for m in ms[:-1]]); row.append(draw(np.vstack([m[0] for m in ms]), np.vstack([m[1] + q for m, q in zip(ms, o)]), np.vstack([m[2] for m in ms]), size=620))
        im = np.vstack([np.hstack(row[i:i + 3] + [np.zeros_like(row[0])] * (3 - len(row[i:i + 3]))) for i in range(0, len(row), 3)])
    else:
        m = b.surface(rig.rest(), horse.LO, horse.HI, .0065, floor=0); print(len(m[0]), "点"); im = np.vstack([np.hstack([draw(*m), draw(*m, "top")]), np.hstack([draw(*m, "front"), draw(*m, "back")])])
    cv2.imwrite(out, im, [1, 90])
