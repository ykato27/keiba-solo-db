# データの扱い

取得元は、JRAの公式英語サービス「[JRA Race Card & Results](https://jra.jp/JRAEN/AP/common/main)」です。着順、確定オッズ、コーナー順位、ラップ、払戻が載っています。

- 個人の研究にだけ使い、原本も加工したデータも公開しません。置き場はリポジトリの外（既定は `~/data/keiba-solo-db`、`KEIBA_DATA_DIR` で変更できます）で、`web/data` もGitに入れません。
- 1件ずつ間隔を空けて取ります。403か429が返ったら、そこで全体を止めます。
- 画面を見せるのは、合言葉を渡した人だけです。一般公開するには、JRAにデータと映像の扱いを確認する必要があります。
- 名レースの映像は、JRA公式チャンネルをYouTubeの公式の埋め込みで再生します。動画の写しは置きません。
- 毛色と勝負服は、日本語版Wikipedia（CC BY-SA 4.0）の記事から事実だけを取ります。個人の馬主名を含む一覧はリポジトリに入れず、画面にも馬主の名前は渡しません。
- コースの形、スタンド、池、木立、建物は [OpenStreetMap](https://www.openstreetmap.org/copyright)（© OpenStreetMap contributors、ODbL）、坂と山並みは[国土地理院の標高タイル](https://maps.gsi.go.jp/development/ichiran.html)を加工しています。`web/course/` のデータを使うときは、同じ表示が必要です。
- 動きの測定には、著作権の切れたマイブリッジの連続写真（1887年）だけを使います。体格の測定に使った写真（ダノンプラチナ、CC BY-SA 3.0）は、寸法を読み取っただけで、画像も輪郭もリポジトリに入れません。
- 3Dの馬と騎手は自作です。描画には three.js（MITライセンス、`web/vendor/three-LICENSE.txt`）を使います。
- 書体は LINE Seed JP と Barlow Condensed（どちらも SIL Open Font License 1.1）です。
