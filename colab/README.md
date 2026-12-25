# 学習をGoogle Colabで行う手順

手元のMacではメモリが足りないので、学習と券種の比較はColab（無料枠のT4）で行う。

1. 手元で特徴量を作る: `uv run python -m keiba.improve2 features`
2. `keiba/` のコード、特徴量（馬名などの不要な列は外す。2025年まで）、払戻を `put.py` で送る。接続用のトークンは環境変数 `CT` で渡し、ファイルに書かない
3. Colabで `pip install lightgbm==4.7.0` と `echo libnvidia-opencl.so.1 > /etc/OpenCL/vendors/nvidia.icd` を行い、`KEIBA_DATA_DIR` を指定して `fit.py` を動かす。四半期ごとに保存するので、止まっても続きから進む
4. 四半期ごとの予測を1つの表にまとめ、`python -m keiba.improve2 compare` と `python -m keiba.tickets` で採点する
5. 予測と `reports/` の結果を手元に戻す

上は2回目の改良の手順です。いま画面で使っている予想は、`extra_features.parquet` も送り、`python round4.py tree` と `python round4.py net` を動かして作ります。できた `round4/*.parquet` を手元のデータの置き場に戻し、`uv run python -m keiba.improve4` で採点します。

環境は放置すると数十分で消えることがある（2026-12-25に、採点前の予測を失った）。学習中は接続を保ち、終わった四半期の予測から順に手元へ保存する。

`gpu.py` の計算は `improve2.fit` と同じ。60回の学習で、CPUとの予測の差は 1e-9 未満だった（2026-12-25）。
