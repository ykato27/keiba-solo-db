"""Poly Haven（CC0）から、背景の素材の原本を取得する。原本は avatar/work/polyhaven に置き、公開しない。

使い方: uv run --no-project python avatar/fetch.py
"""

import hashlib
import json
import urllib.request
from pathlib import Path

OUT = Path(__file__).parent / "work" / "polyhaven"
SKIES = ["kloofendal_48d_partly_cloudy_puresky", "kloppenheim_03_puresky", "overcast_soil_puresky"]
TREES = ["island_tree_01", "jacaranda_tree", "tree_small_02"]
SAND = "dense_sand"


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "asset-fetch/1.0"}), timeout=300)


def save(info, path):
    """取得済みなら飛ばす。配布元の MD5 と違えば止める。"""
    path = path.resolve()
    if OUT.resolve() not in path.parents:
        raise ValueError(f"保存先が範囲の外です: {path}")
    if path.exists() and hashlib.md5(path.read_bytes()).hexdigest() == info["md5"]:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with get(info["url"]) as r:
        data = r.read()
    if hashlib.md5(data).hexdigest() != info["md5"]:
        raise ValueError(f"MD5 が合いません: {path.name}")
    path.write_bytes(data)
    print(path.relative_to(OUT.resolve()), f"{len(data) / 1e6:.1f}MB", flush=True)


def files(name):
    with get(f"https://api.polyhaven.com/files/{name}") as r:
        return json.load(r)


def main():
    for name in SKIES:
        save(files(name)["hdri"]["4k"]["hdr"], OUT / f"{name}.hdr")
    f = files(SAND)
    for kind in ("Diffuse", "nor_gl", "AO"):
        save(f[kind]["2k"]["jpg"], OUT / SAND / f"{kind}.jpg")
    for name in TREES:
        g = files(name)["gltf"]["1k"]["gltf"]
        save(g, OUT / name / f"{name}.gltf")
        for path, info in g["include"].items():
            save(info, OUT / name / path)


if __name__ == "__main__":
    main()
