# 3Dの馬と騎手

`web/avatar` の3Dデータを作る。形は数式で定義していて、外から取った3Dデータは使っていない。

- `shape.py`: なめらかに足し引きする形の部品
- `horse.py` / `rider.py`: 馬と騎手の形と骨の位置（単位はメートル）
- `build.py`: 毛・馬具を足し、骨への重みを付け、細かさ3段階で書き出す。重みだけ Blender を使う
- `gait.py`: 襲歩（競走中の走り方）の関節の角度を求める
- `textures.py`: 毛並み・芝・砂の質感の画像を OpenCV で作る
- `look.py`: 形の確認用

```bash
uv run --no-project --with numpy --with scipy --with scikit-image --with trimesh --with networkx --with rtree --with fast-simplification python avatar/build.py
```
