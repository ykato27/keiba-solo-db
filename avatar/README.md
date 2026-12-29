# 3Dの馬・騎手・競馬場

`web/avatar` と `web/course` のデータを作ります。馬と騎手の形は自作で、外から取った3Dデータは使っていません。

## 馬と騎手

1. `measure.py`: マイブリッジの連続写真（『動物の運動』626図、1887年）から OpenCV で輪郭を取り出し、骨格を重ねて、16コマの関節の角度を求める（`measured.json`、約1分）
2. `gait.py`: その角度を競走の速さ（1完歩7.3m）に合わせ、着地中の蹄が地面で滑らない条件で解き直す。騎手の動きは、持ったまま・押す・鞭（左右）・上体を起こす、の5種類。下の決まりを外れると、書き出さずに止まる
3. `build.py`: 形を3段階の細かさで書き出し、24こま分の筋肉の動き（`flesh.bin`）を計算する（約3分）

### 動きの決まり

| 決まり | 値 | もと |
|---|---|---|
| 1完歩の長さ | 毎秒9.5mで4.8m、12.5mで5.9m、16.7mで7.3m | [Parsons ら 2008](https://cob.silverchair.com/jeb/article/211/6/935/18075/High-speed-gallop-locomotion-in-the-Thoroughbred) の完歩数（毎秒2.01回と2.10回） |
| 着地中の足 | 前後のずれ2.5cm未満、左右0.5cm未満 | 着地中は地面に固定して角度を解き、振り戻しは写真の角度に従う |
| 関節の範囲 | `gait.py` の `FORE_LIMIT`・`HIND_LIMIT`・`ELBOW`・`WRIST`・`KNEE` | 馬は写真から測った範囲、騎手は人の関節の範囲 |
| 腰と胸のねじれ | 腰±3.6度、胸±2.6度。逆向きで、頭は0度 | 向きは脚を着く順番から決めた。大きさは目で合わせた値 |
| 騎手の頭の上下 | 9cm未満（いまは7.2cm） | [競走の速さでの実測の中央値は約7cm](https://pmc.ncbi.nlm.nih.gov/articles/PMC12033360) |
| 拳の幅 | 立ったときより左右へ3.4cmずつ開く（`APART`） | 追うときに首へめり込まない幅。目で合わせた値 |
| 腕の時間差 | 肩→ひじ→手首の順に、1完歩の2.5%と5.5%遅らせる | 目で合わせた値 |

画面で使う計算での足すべり・飛び・つなぎ目は、`web/gait.test.js`（`npm test`）で検査します。

### 光り方の決まり

`web/avatar.js` の描画の式で決めています。追加の3Dデータや画像は使いません。

| 所 | 描き方 | もと |
|---|---|---|
| 毛のつや | 毛の向きと直角に伸びる帯。白い光と、毛の色が付いた光の2つを重ねる | 髪の毛の描き方（Kajiya-Kay）。毛の向きは部位ごとに決めた（背は後ろ、首と肩はななめ下、脚は下、顔は鼻先） |
| 勝負服・ズボン・ゼッケン | 光が裏へ回り込み、輪郭の毛羽が光る | [Filament の布の式](https://google.github.io/filament/Filament.html) |
| 血管と肋骨 | 形は変えず、光の当たり方だけにおうとつを付ける。鞍の下とお尻の上には出さない | 目で合わせた値 |
| 雨の日（重・不良） | 毛の色を暗くし、空の映り込みを強くする | 目で合わせた値 |
| すき間の暗がり | 脚の付け根、鞍の下、馬どうしの間を暗くする（`web/film.js`）。描画が追いつかない端末では止める | 画面の深さから求める方法（Alchemy AO） |

描画の式の誤りは `npm test` では見つからず、馬が消えます。直したら、必ず画面に描いて確かめます。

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
