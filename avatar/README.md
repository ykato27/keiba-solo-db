# 3Dの馬と騎手

`web/avatar` の3Dデータを作る。馬と騎手の形は数式で定義していて、外から取った3Dデータは使っていない。背景の空・ダート・木だけ、[Poly Haven](https://polyhaven.com) の素材（CC0）を加工して使う。

- `shape.py`: なめらかに足し引きする形の部品
- `horse.py` / `rider.py`: 馬と騎手の形と骨の位置（単位はメートル）
- `build.py`: 毛・馬具を足し、骨への重みを付け、細かさ3段階で書き出す。重みだけ Blender を使う
- `gait.py`: 襲歩（競走中の走り方）の関節の角度を求める
- `textures.py`: 毛並み・芝の質感の画像を OpenCV で作る
- `look.py`: 形の確認用
- `fetch.py`: 背景の素材の原本（約450MB）を `avatar/work` に取得する。原本はコミットしない
- `scenery.py`: 原本を、画面で使う大きさに縮める。木は `tree_views.py` を Blender で動かし、横から見た画像8枚にする

```bash
uv run --no-project --with numpy --with scipy --with scikit-image --with trimesh --with networkx --with rtree --with fast-simplification python avatar/build.py
```

背景を作り直すとき:

```bash
uv run --no-project python avatar/fetch.py
uv run --no-project --with numpy --with opencv-python-headless --with OpenEXR python avatar/scenery.py
```

使った素材: 空 `kloofendal_48d_partly_cloudy_puresky`（良）・`kloppenheim_03_puresky`（稍重）・`overcast_soil_puresky`（重・不良）、砂 `dense_sand`、木 `jacaranda_tree`・`tree_small_02`・`island_tree_01`。
