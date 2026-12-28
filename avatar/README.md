# 3Dの馬・騎手・競馬場

`web/avatar` と `web/course` のデータを作ります。馬と騎手の形は自作で、外から取った3Dデータは使っていません。

## 馬と騎手

1. `measure.py`: マイブリッジの連続写真（『動物の運動』626図、1887年）から OpenCV で輪郭を取り出し、骨格を重ねて、16コマの関節の角度を求める（`measured.json`、約1分）
2. `gait.py`: その角度を競走の速さ（1完歩7.3m）に合わせ、着地中の蹄が地面で滑らない条件で解き直す。騎手の動きは、持ったまま・押す・鞭（左右）・上体を起こす、の5種類
3. `build.py`: 形を3段階の細かさで書き出し、24こま分の筋肉の動き（`flesh.bin`）を計算する（約3分）

形の部品は `shape.py`、体は `horse.py`、騎手は `rider.py` にあります。骨の長さと騎手の姿勢は、真横から写した競走馬の写真を測って決めました。`look.py` で形を確かめられます。

```bash
uv run --with opencv-python-headless --with scikit-image python avatar/measure.py
uv run --with opencv-python-headless python avatar/gait.py
uv run --with scikit-image --with trimesh --with networkx --with rtree --with fast-simplification python avatar/build.py
```

## 競馬場

`courses.py` が、10場のコースの形・坂・スタンド・池・木立・建物・見える山並みを作ります。1周と直線の長さは、JRAが公表しているAコースの値に合わせます。高低差は公表値と0.7m以内で合います（`web/course.test.js` で検査）。中京だけは標高データが2012年の改修前のものなので、公表されている坂の数値から作っています。

```bash
uv run --no-project python avatar/fetch.py                                   # 地図・連続写真・背景の素材を avatar/work に取る
uv run --with opencv-python-headless python avatar/courses.py                 # 10場で約2分。競馬場の名前を渡すと、その場だけ作る
```

地図は OpenStreetMap（ODbL）、標高は国土地理院の標高タイルです。

## 背景の素材

- `textures.py`: 毛並みと芝の質感の画像を OpenCV で作る
- `scenery.py`: [Poly Haven](https://polyhaven.com) の素材（CC0）を、画面で使う大きさに縮める。木は `tree_views.py` を Blender で動かし、横から見た画像8枚にする。冬の落葉樹と桜は、枝分かれを計算して OpenCV で描く（`scenery.py bare`）

```bash
uv run --no-project --with numpy --with opencv-python-headless --with OpenEXR python avatar/scenery.py
```

使った素材: 空 `kloofendal_48d_partly_cloudy_puresky`（良）・`kloppenheim_03_puresky`（稍重）・`overcast_soil_puresky`（重・不良）、砂 `dense_sand`、木 `jacaranda_tree`・`tree_small_02`・`island_tree_01`。
