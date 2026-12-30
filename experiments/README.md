# 予想と買い方を選ぶまでに行った比較

いまの予想を動かすのに、このフォルダは要りません。何を比べ、なぜいまの設定を選んだかの記録です。

- `plan.yaml`・`confirm.yaml`・`extra.yaml`・`discount.yaml`: 結果を見る前に書いた決まりと、そのあとの経過
- `jockey.yaml`・`jockey_features.py`・`improve5.py`: 騎手と馬の相性、騎手の調子を足した比較
- `comments.yaml`・`comments.py`: G1の前の陣営のコメントをAIに読ませて、オッズへの上積みがあるかの比較。効いたとは言えず、使っていない
- `backtest.py`・`confirm.py`・`improve*.py`・`tickets.py`: 採点のコード。結果は `reports/` にある
- `colab/`: 比較のときに使った学習のコード
- `timing.yaml`・`timing.py`・`timing.mjs`: 発走前のオッズで選んだ場合と、確定オッズで選んだ場合の比較。開催日の記録がたまるたびに動かす
- `tune.yaml`: 自分の補正で直した予想を、サイトの予想と比べる決まり。記録と採点は端末の中で行う（`web/ledger.js`）。補正の幅を決めた集計は `course_feel.py`
- `discount.py`: 「割安」と見た馬の見込みを控えめにする比較。これから走るレースで判定する。地方の途中経過は `uv run python -m experiments.discount local` で見られる

当時の手順をそのまま動かすときは、タグ `v2.0.0` を使ってください。特徴量の表をまとめる前のコードがそろっています。
