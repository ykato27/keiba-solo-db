"""質感の画像を OpenCV で作る。どれも上下左右がつながるので、並べても継ぎ目が出ない。

- coat.webp: R=毛並みの筋、G=大きなむら、B=芦毛の斑点、A は使わない
- turf.webp / dirt.webp: 芝と砂の表面
使い方: uv run --no-project --with numpy --with opencv-python-headless python avatar/textures.py
"""

from pathlib import Path

import cv2
import numpy as np

OUT = Path(__file__).parent.parent / "web" / "avatar"
rng = np.random.default_rng(3)


def wrap(img, blur):
    """端が反対側へつながるように、まわりを足してからぼかす。"""
    m = 96
    big = cv2.copyMakeBorder(img, m, m, m, m, cv2.BORDER_WRAP)
    return blur(big)[m:-m, m:-m]


def norm(x, lo=0.0, hi=1.0):
    a, b = np.percentile(x, [1, 99])
    return np.clip((x - a) / (b - a), 0, 1) * (hi - lo) + lo


def cloud(n, sigma):
    return norm(wrap(rng.standard_normal((n, n)).astype(np.float32), lambda b: cv2.GaussianBlur(b, (0, 0), sigma)))


def layered(n, sigmas, weights):
    return norm(sum(w * cloud(n, s) for s, w in zip(sigmas, weights)))


def strokes(n, count, length, angle, spread, width=1):
    """短い線を大量に引く。毛と芝の葉に使う。"""
    img = np.full((n, n), .5, np.float32)
    x, y = rng.uniform(0, n, count), rng.uniform(0, n, count)
    a = angle + rng.normal(0, spread, count)
    l = rng.uniform(.5, 1, count) * length
    for cx, cy, t, k, v in zip(x, y, a, l, rng.uniform(0, 1, count)):
        d = np.array([np.cos(t), np.sin(t)]) * k / 2
        for ox in (-n, 0, n):
            for oy in (-n, 0, n):
                p, q = (cx + ox - d[0], cy + oy - d[1]), (cx + ox + d[0], cy + oy + d[1])
                if max(p[0], q[0]) < 0 or min(p[0], q[0]) > n or max(p[1], q[1]) < 0 or min(p[1], q[1]) > n:
                    continue
                cv2.line(img, tuple(int(c * 16) for c in p), tuple(int(c * 16) for c in q), float(v), width, cv2.LINE_AA, 4)
    return img


def save(name, img, quality=88):
    cv2.imwrite(str(OUT / f"{name}.webp"), np.clip(img * 255, 0, 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, quality])
    print(name, img.shape, (OUT / f"{name}.webp").stat().st_size // 1024, "KB")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    n = 1024
    hair = strokes(n, 42000, 46, 0, .16)
    hair = norm(.65 * hair + .35 * wrap(hair, lambda b: cv2.GaussianBlur(b, (0, 0), 3)))
    patch = layered(n, (90, 40, 16), (1, .6, .3))
    # 芦毛の斑点: 点をまき、いちばん近い点からの距離で丸い模様にする
    dots = np.full((n, n), 255, np.uint8)
    for cx in range(0, n, 64):
        for cy in range(0, n, 64):
            dots[int(cy + rng.uniform(8, 56)), int(cx + rng.uniform(8, 56))] = 0
    dapple = wrap(dots, lambda b: cv2.distanceTransform(b, cv2.DIST_L2, 5))
    dapple = norm(wrap(1 - np.clip(dapple / 34, 0, 1), lambda b: cv2.GaussianBlur(b, (0, 0), 5)))
    save("coat", np.dstack([dapple, patch, hair]))  # OpenCV は B, G, R の順

    blades = strokes(n, 60000, 26, np.pi / 2, .55)
    soft = layered(n, (70, 26, 9), (1, .8, .5))
    light = .62 + .30 * (blades - .5) * 2 * .8 + .22 * (soft - .5)
    dry = np.clip(cloud(n, 34) - .62, 0, 1) * 1.1
    turf = np.dstack([light * (.30 - .02 * dry), light * (.66 + .02 * dry), light * (.36 + .30 * dry)])
    save("turf", turf, 84)

    grain = rng.standard_normal((n, n)).astype(np.float32)
    g = norm(.55 * grain + 2.2 * wrap(grain, lambda b: cv2.GaussianBlur(b, (0, 0), 1.4)) + 6 * wrap(grain, lambda b: cv2.GaussianBlur(b, (0, 0), 4)))
    lump = layered(n, (60, 22, 8), (.8, .8, 1))
    # ひづめの跡: 浅いくぼみを散らす
    mark = np.zeros((n, n), np.float32)
    for _ in range(420):
        c = tuple(int(v) for v in rng.uniform(0, n, 2)); s = int(rng.uniform(9, 17)); v = float(rng.uniform(.4, 1))
        for ox in (-n, 0, n):
            for oy in (-n, 0, n):
                cv2.ellipse(mark, (c[0] + ox, c[1] + oy), (s, int(s * .8)), float(rng.uniform(-25, 25)), 0, 360, v, -1, cv2.LINE_AA)
    mark = wrap(mark, lambda b: cv2.GaussianBlur(b, (0, 0), 3.5))
    rim = wrap(mark, lambda b: cv2.Sobel(b, cv2.CV_32F, 0, 1, ksize=5)) * .02
    light = .66 + .20 * (g - .5) + .22 * (lump - .5) - .10 * mark + rim
    save("dirt", np.dstack([light * .56, light * .78, light * 1.0]), 84)


if __name__ == "__main__":
    main()
