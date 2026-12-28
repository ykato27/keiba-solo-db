"""3Dを作るための原本を取得し、avatar/work に置く。原本は公開しない。

- 背景の素材: Poly Haven（CC0）
- コースの地図: OpenStreetMap（ODbL）。標高は courses.py が必要な分だけ取る
- 走る馬の連続写真: マイブリッジ『動物の運動』626図（1887年、著作権は消滅）

使い方: uv run --no-project python avatar/fetch.py
"""

import hashlib
import json
import time
import urllib.parse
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


MAPS = Path(__file__).parent / "work" / "osm"
SITES = {"東京": (35.6635, 139.4850), "中山": (35.7255, 139.9610), "京都": (34.9055, 135.7240), "阪神": (34.7800, 135.3620), "中京": (35.0665, 136.9870),
         "新潟": (37.9490, 139.1870), "福島": (37.7645, 140.4810), "小倉": (33.8440, 130.8740), "札幌": (43.0770, 141.3250), "函館": (41.7825, 140.7770)}
COURSES = "8080944,8080945,8133146,8133147,7595483,7595484,5397587,5397588,8088115,8088116,7914218,9690218,8111662,8111663,8104330,8104331,8085420,8085421"  # 芝とダートの輪郭
PHOTO = "https://commons.wikimedia.org/wiki/Special:FilePath/" + urllib.parse.quote("Animal locomotion. Plate 626 (Boston Public Library).jpg")


def ask(path, query):
    """地図の検索。取得済みなら飛ばし、続けて投げるときは間隔を空ける。"""
    if path.exists():
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    body = urllib.parse.urlencode({"data": f"[out:json][timeout:90];({query});out tags geom;" if "rel(" not in query else f"[out:json][timeout:90];({query});out geom;"}).encode()
    with urllib.request.urlopen(urllib.request.Request("https://overpass-api.de/api/interpreter", data=body, headers={"User-Agent": "course-shape-research/1.0 (automated)"}), timeout=120) as r:
        path.write_bytes(r.read())
    print(path.name, flush=True)
    time.sleep(3)


def maps():
    ask(MAPS / "rel.jsn", f"rel(id:{COURSES});way(id:497422533,497422534);")
    ask(MAPS / "rel2.jsn", "".join(f'rel(around:650,{a},{b})[natural~"water|wood"];rel(around:650,{a},{b})[building];' for a, b in SITES.values()))
    for name, (a, b) in SITES.items():
        near = f"(around:900,{a},{b})"
        ask(MAPS / f"{name}-near.json", f'way{near}[building];way{near}[natural~"water|wood|tree_row"];way{near}[landuse~"forest|grass"];way{near}[leisure~"garden|park|playground"];node{near}[natural=tree];node{near}[man_made~"tower|mast"];')
    photo = MAPS.parent / "ref" / "muy626L.jpg"
    if not photo.exists():
        photo.parent.mkdir(parents=True, exist_ok=True)
        photo.write_bytes(get(PHOTO).read())


def main():
    maps()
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
