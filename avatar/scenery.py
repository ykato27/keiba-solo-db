"""Poly Haven の原本（fetch.py で取得）を、画面で使う大きさの画像に加工して web/avatar に置く。

- sky-*.webp: 空の上半分。太陽が横の中央に来るように回し、画面にそのまま出せる明るさにする
- sand.webp / sand-normal.webp: ダートの色と凹凸
- trees.webp / trees-normal.webp / trees.json: 木を横から見た画像12枚と、それぞれの面の向き。上から、葉の茂った木8枚、冬の落葉樹2枚、桜2枚（下の4枚は、枝分かれを計算して OpenCV で描く）
使い方: uv run --no-project --with numpy --with opencv-python-headless --with OpenEXR python avatar/scenery.py [sky] [sand] [trees] [bare]
"""

import json
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).parent
RAW = HERE / "work" / "polyhaven"
VIEWS = HERE / "work" / "trees"
OUT = HERE.parent / "web" / "avatar"
BLENDER = "/Applications/Blender.app/Contents/MacOS/Blender"
# 名前: 原本、画面での明るさ（空の中ほどの値。0〜1）
SKIES = {"fine": ("kloofendal_48d_partly_cloudy_puresky", .60), "cloudy": ("kloppenheim_03_puresky", .62), "rain": ("overcast_soil_puresky", .56)}
# 原本、描き出す向き（度）
TREES = [("jacaranda_tree", "0,60,120,180,240"), ("tree_small_02", "0,150"), ("island_tree_01", "240")]
CELL = 512
DIRT = np.float32([0.11, 0.222, 0.381])  # ダートの色の平均（B, G, R）。原本の砂は灰色なので、日本のダートの色に合わせる
LEAF = np.float32([.040, .125, .066])  # 葉の明るさと色みの目標（B, G, R）。原本は木ごとに暗さがばらばらなので、そろえる


def save(name, img, quality):
    path = OUT / f"{name}.webp"
    cv2.imwrite(str(path), np.clip(img * 255 + .5, 0, 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, quality])
    print(name, img.shape, path.stat().st_size // 1024, "KB")


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= .0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - .055)


def linear(x):
    return np.where(x <= .04045, x / 12.92, np.power((x + .055) / 1.055, 2.4))


def film(x):
    """明るい雲が白く飛ばないように、上の方をなだらかに抑える。"""
    return x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14)


def sky(name, raw, level):
    hdr = cv2.imread(str(RAW / f"{raw}.hdr"), cv2.IMREAD_UNCHANGED).astype(np.float32)
    h, w = hdr.shape[:2]
    top = hdr[: h // 2]
    light = cv2.GaussianBlur(top @ np.float32([.0722, .7152, .2126]), (0, 0), 6)
    sy, sx = np.unravel_index(light.argmax(), light.shape)
    top = np.roll(top, w // 2 - sx, axis=1)
    middle = np.median(top[int(h * .28): int(h * .47)] @ np.float32([.0722, .7152, .2126]))
    grid = np.linspace(.001, 4, 20000)
    gain = grid[np.searchsorted(srgb(film(grid)), level)] / middle
    img = srgb(film(top * gain * np.float32([.99, 1.02, .95])))  # 地平線のもやの紫みを抑える
    edge = img[int(h * .462): int(h * .495)].mean((0, 1))[::-1]
    print(f"  太陽の高さ {90 - sy / h * 180:.0f}度、地平線の色 #{''.join(f'{int(v * 255):02x}' for v in edge)}")
    save(f"sky-{name}", img, 92)


def hoofs(n):
    """ひづめの跡のくぼみ。上下左右がつながる高さの図（0が平ら、-1が底）。"""
    rng, m, pad = np.random.default_rng(3), np.zeros((n, n), np.float32), 64
    for _ in range(300):
        x, y, size, tilt, deep = *rng.uniform(0, n, 2), rng.uniform(16, 25), rng.uniform(-25, 25), rng.uniform(.35, 1)
        for ox in (-n, 0, n):
            for oy in (-n, 0, n):
                cv2.ellipse(m, (int(x + ox), int(y + oy)), (int(size), int(size * .8)), tilt, 0, 360, float(-deep), -1, cv2.LINE_AA)
    return cv2.GaussianBlur(cv2.copyMakeBorder(m, pad, pad, pad, pad, cv2.BORDER_WRAP), (0, 0), 4)[pad:-pad, pad:-pad]


def sand():
    read = lambda k: cv2.resize(cv2.imread(str(RAW / "dense_sand" / f"{k}.jpg")).astype(np.float32) / 255, (1024, 1024), interpolation=cv2.INTER_AREA)
    color, shade, bump, dent = linear(read("Diffuse")), read("AO")[..., :1], read("nor_gl") * 2 - 1, hoofs(1024)
    around = cv2.copyMakeBorder(dent, 1, 1, 1, 1, cv2.BORDER_WRAP)
    bump[..., 2] -= cv2.Sobel(around, cv2.CV_32F, 1, 0, ksize=3)[1:-1, 1:-1] * 1.6  # OpenCV は B, G, R の順なので、2 が横、1 が縦
    bump[..., 1] += cv2.Sobel(around, cv2.CV_32F, 0, 1, ksize=3)[1:-1, 1:-1] * 1.6
    bump /= np.linalg.norm(bump, axis=2, keepdims=True)
    tone = (color * shade).mean(2, keepdims=True)
    tone = np.clip(1 + (tone / tone.mean() - 1) * 1.7, .3, 1.9) * (1 + dent[..., None] * .22)
    save("sand", srgb(tone / tone.mean() * DIRT), 82)
    save("sand-normal", bump * .5 + .5, 86)


def tree_layers(folder, view):
    import OpenEXR

    ch = {k: v for part in OpenEXR.File(str(folder / view["file"]), separate_channels=True).parts for k, v in part.channels.items()}
    pick = lambda name, axes: np.dstack([next(v.pixels for k, v in ch.items() if k.endswith(f"{name}.{a}")) for a in axes]).astype(np.float32)
    alpha = pick("Combined", "A")[..., 0]
    solid = np.maximum(alpha, 1e-3)[..., None]
    color, shade, normal = pick("Diffuse Color", "BGR") / solid, pick("Ambient Occlusion", "R") / solid, pick("Normal", "XYZ") / solid
    normal = np.dstack([normal @ np.float32(view[k]) for k in ("right", "up", "back")])
    return alpha, color, np.clip(shade, 0, 1), normal


def rounded(alpha, normal):
    """葉1枚ずつの向きはばらばらなので、樹冠を1つの球とみなした向きを混ぜ、日なたと日かげを分ける。"""
    y, x = np.nonzero(alpha > .5)
    crown = y < np.percentile(y, 85)
    mx, my = np.median(x[crown]), np.median(y[crown])
    r = np.percentile(np.hypot(x[crown] - mx, y[crown] - my), 97)
    gy, gx = np.mgrid[: alpha.shape[0], : alpha.shape[1]].astype(np.float32)
    dx, dy = (gx - mx) / r, (my - gy) / r
    ball = np.dstack([dx, dy, np.sqrt(np.clip(1 - dx * dx - dy * dy, .05, 1))])
    ball /= np.linalg.norm(ball, axis=2, keepdims=True)
    n = normal * .45 + ball * .55
    return n / np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-4)


def spread(img, alpha):
    """透明な所へ葉の色を広げ、縮めたときに縁が黒くならないようにする。"""
    out, known = img * alpha[..., None], alpha.copy()
    full, weight = out.copy(), known.copy()
    for s in (2, 6, 18, 60):
        k = cv2.GaussianBlur(known, (0, 0), s)
        c = cv2.GaussianBlur(out, (0, 0), s)
        gap = np.clip(1 - weight, 0, 1)
        full += c / np.maximum(k, 1e-5)[..., None] * (gap * np.clip(k * 40, 0, 1))[..., None]
        weight += gap * np.clip(k * 40, 0, 1)
    return full / np.maximum(weight, 1e-4)[..., None]


def branches(seed, bloom):
    """枝分かれを計算して、葉のない木を描く。bloom=True なら、枝先に桜の花を付ける。"""
    r, n = np.random.default_rng(seed), CELL * 3
    wood, tips = np.zeros((n, n), np.float32), []
    tone = np.zeros((n, n), np.float32)

    def grow(x, y, turn, long, thick, depth):
        steps = 5
        for _ in range(steps):  # 少しずつ曲がりながら伸びる。上へ向かう力も加える
            turn += r.normal(0, .10) + (np.pi / 2 - turn) * .035; q = x + np.cos(turn) * long / steps, y - np.sin(turn) * long / steps; w = max(1, int(round(thick)))
            cv2.line(wood, (int(x * 8), int(y * 8)), (int(q[0] * 8), int(q[1] * 8)), 1.0, w, cv2.LINE_AA, 3); cv2.line(tone, (int((x - w * .2) * 8), int(y * 8)), (int((q[0] - w * .2) * 8), int(q[1] * 8)), 1.0, max(1, w // 2), cv2.LINE_AA, 3); x, y = q; thick *= .965
            if depth >= 3 and r.random() < .5: tips.append((x, y, depth))
            if 1 <= depth < 8 and r.random() < .42: grow(x, y, turn + r.choice([-1, 1]) * r.uniform(.5, 1.0), long * r.uniform(.45, .7), thick * .5, depth + 2)
        if depth >= 8 or long < 9: tips.append((x, y, depth)); return
        for k in range(2 if r.random() < .75 else 3): grow(x, y, turn + (k - .5) * r.uniform(.45, .85) + r.normal(0, .12), long * r.uniform(.72, .88), thick * r.uniform(.62, .74), depth + 1)

    grow(n / 2, n * .995, np.pi / 2 + r.normal(0, .05), n * .172, n * .030, 0)
    color = np.dstack([.070 + .05 * tone, .085 + .06 * tone, .105 + .075 * tone]) * (.8 + .4 * cv2.GaussianBlur(r.random((n, n)).astype(np.float32), (0, 0), 1.5)[..., None]); alpha = wood
    if bloom:
        for x, y, _ in [tips[i] for i in r.permutation(len(tips))[:2600]]:
            v = r.uniform(.62, 1.0) * (.72 + .28 * np.clip(1 - y / (n * .75), 0, 1))
            for _ in range(7): c = (int(x + r.normal(0, 13)), int(y + r.normal(0, 11))); s = int(r.integers(3, 8)); cv2.circle(alpha, c, s, 1.0, -1, cv2.LINE_AA); cv2.circle(color, c, s, tuple(float(k) for k in np.array([.76, .68, .84]) * v * r.uniform(.85, 1.08)), -1, cv2.LINE_AA)
    flat = np.zeros((n, n, 3), np.float32); flat[..., 2] = 1; flat[..., 0] = -tone * .5
    return np.clip(alpha, 0, 1), color.astype(np.float32), rounded(alpha, flat) if bloom else flat


def trees():
    cells, colors, normals = [], [], []
    for raw, turns in TREES:
        folder = VIEWS / raw
        if not (folder / "views.json").exists() or [v["file"][:-4] for v in json.loads((folder / "views.json").read_text())["views"]] != turns.split(","):
            subprocess.run([BLENDER, "-b", "--factory-startup", "--python-exit-code", "1", "--python", str(HERE / "tree_views.py"), "--", str(RAW / raw / f"{raw}.gltf"), str(folder), turns], check=True, stdout=subprocess.DEVNULL)
        info = json.loads((folder / "views.json").read_text())
        for view in info["views"]:
            alpha, color, shade, normal = tree_layers(folder, view)
            normal = rounded(alpha, normal)
            small = lambda a: cv2.resize(a, (CELL, CELL), interpolation=cv2.INTER_AREA)
            a = small(alpha)
            leaf = (alpha > .5) & (color[..., 1] > color[..., 2] * 1.02)  # 緑の画素だけを葉とみなす
            gain = LEAF / np.median(color[leaf], axis=0)
            color = color * np.where(leaf[..., None], gain, gain.mean() * .7)
            lit = srgb(spread(small(color * (.45 + .55 * shade)), a))
            colors.append(np.dstack([lit, a]))
            normals.append(spread(small(normal), a)[..., ::-1] * .5 + .5)  # OpenCV は B, G, R の順
            cells.append(round(info["cell"] / info["height"], 3))  # 木の高さに対する、画像1枚の大きさ
            print(f"  {raw} 高さ{info['height']:.1f}m 葉と幹の面積 {(a > .5).mean():.0%}")
    sheet = lambda xs: np.vstack([np.hstack(xs[:4]), np.hstack(xs[4:])])
    save("trees", sheet(colors), 90)
    save("trees-normal", cv2.resize(sheet(normals).astype(np.float32), (CELL * 2, CELL), interpolation=cv2.INTER_AREA), 90)
    (OUT / "trees.json").write_text(json.dumps(cells) + "\n")
    bare()


def bare():
    """いまの画像の3段目に、冬の落葉樹と桜を足す（すでにあれば描き直す）。"""
    cells, colors, normals = json.loads((OUT / "trees.json").read_text())[:8], [], []
    for seed, bloom in ((11, False), (13, False), (21, True), (34, True)):
        alpha, color, normal = branches(seed, bloom); y, x = np.nonzero(alpha > .3); tall = len(alpha) - y.min(); a = cv2.resize(alpha, (CELL, CELL), interpolation=cv2.INTER_AREA)
        colors.append(np.dstack([srgb(spread(cv2.resize(color, (CELL, CELL), interpolation=cv2.INTER_AREA), a)), np.clip(a * (1.0 if bloom else 1.25), 0, 1)])); normals.append(spread(cv2.resize(normal, (CELL, CELL), interpolation=cv2.INTER_AREA), a)[..., ::-1] * .5 + .5); cells.append(round(len(alpha) / tall, 3))
    for name, row, h in (("trees", colors, CELL * 2), ("trees-normal", [cv2.resize(x.astype(np.float32), (CELL // 2, CELL // 2), interpolation=cv2.INTER_AREA) for x in normals], CELL)):
        save(name, np.vstack([cv2.imread(str(OUT / f"{name}.webp"), cv2.IMREAD_UNCHANGED)[:h].astype(np.float32) / 255, np.hstack(row)]), 88)
    (OUT / "trees.json").write_text(json.dumps(cells) + "\n")


if __name__ == "__main__":
    want = sys.argv[1:] or ["sky", "sand", "trees"]
    if "sky" in want:
        for name, (raw, level) in SKIES.items():
            sky(name, raw, level)
    if "sand" in want:
        sand()
    if "trees" in want:
        trees()
    if "bare" in want:
        bare()
