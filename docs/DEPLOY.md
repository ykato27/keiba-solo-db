# 公開の手順

画面とデータを Cloudflare Workers の無料プランで配ります。毎日の予想の計算もCloudflareの中で行い、モデルの学習だけを Colab で行います。

## URL

公開先は https://kaidoki-keiba.pages.dev です。`server/entry/`（Cloudflare Pages）が通信を受け、合言葉の確認と配信は本体の Worker（`server/worker.js`）が行います。

- 前のURL（`workers.dev`）を開くと、新しいURLへ転送されます。収支・印・着せ替えの記録は端末に残っているので、`web/move.js` が転送のときに引き継ぎます。新しいURLにすでにある記録は上書きしません。細工したリンクから偽の記録を入れられないように、受け取るのは `web/move.js` の `OLD` から来たときだけです。
- 前のURLを使っている人がいる間は、`workers.dev` を止めないでください。止めると、転送も引き継ぎもできなくなります。
- 画面やデータを更新するときは、本体だけを載せます。入口を変えたときだけ `npm run deploy:url` を使います。
- URLを変えるときは、`web/move.js` の `HOME` も直します。`HOME` と違うURLに届いた通信は、すべて `HOME` へ転送されます。

## 守ること

- JRAのデータを含むので、合言葉のある人にだけ見せます。`server/wrangler.jsonc` の `run_worker_first` を外すと、合言葉なしでデータが見えます。
- 公開したあとの版から、Durable Object のクラス（`RaceDay`・`NarDay`・`Paper`）と `server/wrangler.jsonc` の設定を消さない。消した版は公開できず、毎日の更新も止まる。機能をやめるときも、クラスと設定は残す。
- 合言葉が登録されていなければ、`server/worker.js` は何も見せずに503を返します。

## 毎日の更新

Cloudflareの中で動くので、Macの電源は関係ありません。無料プランの範囲で動きます。

| 日本時間 | すること |
|---|---|
| 17:45 | その日の結果を取り込み、画面に載せる |
| 20:15 | 翌日が開催日なら、出馬表と単勝オッズを取り、予想を載せる。17:45に取れなかった結果も取り直す |
| 8:40 | 開催日なら、朝のオッズで予想を出し直す。地方競馬の前日の結果と、その日の出馬表を取り込む |

開催日は、これに加えて、発走の30分前・10分前・5分前の単勝オッズを本体の Worker が自分で取り、画面に反映します（`server/raceday.js`）。8:40の合図で予定を立て、Durable Object の目覚まし（alarm）で動きます。1日分がたまると KV の `odds/<日付>` に置き、17:45の更新が取り込んで採点します（`scripts/forward.mjs`）。地方競馬も同じ時刻の分を残します（`server/narday.js`）。1つのファイルに全場・全券種のオッズが入っているので、2分に1回までの決まりを守って取り、翌朝の更新が採点します。

同じ3回の合図で、G1などの前に載る陣営のコメントの記事を探し、新しいものがあれば、Workers AI に日本語の要点を作らせて KV の `voices` に置きます（`server/voices.js`）。無料枠は1日1万ニューロンで、1レースに使うのは約200です。無料プランでは、超えても止まるだけで料金はかかりません。うまく作れなかったときは残さず、次の合図でやり直します。終わったレースの分も、新しい6レースまで画面で読めます。失敗は、Worker の記録（Logs）に出ます。

1. 時刻になると、本体の Worker が Workers Builds（Cloudflareの中の実行環境）を起こします。時刻は `server/wrangler.jsonc` の `crons` で決めています。
2. `scripts/cloud.sh` が `keiba/cloud.py` を動かします。過去の成績・モデル・予想は、非公開の保存場所（Cloudflare KV の keiba-state）にあります。
3. 載せるものがあるときだけ公開します。開催のない日は、日程を見て終わります。

- 途中で止まったときは、次の回に続きから直します。
- 取得を拒否されたとき（403・429）は、そこで取得をやめ、失敗として記録します。名乗りや経路を変えて続けません。
- 動いた記録は、Cloudflareの画面の Workers & Pages → kaidoki-keiba → Deployments → View build history で見られます。
- `main` に push したときも、同じ処理で公開されます。GitHubの品質チェックに通るまで待つので、公開まで10分ほどかかります。通らない版は公開しません（[`TESTING.md`](TESTING.md)）。
- 終わり方は `/health` に残り、GitHubの見張りが毎日確かめます。

### 最初の1回の設定

1. Cloudflareの Workers & Pages → kaidoki-keiba → Settings → Builds で、GitHubの `ykato27/keiba-solo-db` をつなぎます。ブランチは `main`、Build command は空、Deploy command は `bash scripts/cloud.sh` にします。main 以外のブランチのビルド（プレビュービルド）は切ります。API token には、Workers の公開と KV の編集ができるものを選びます。
   ビルドの変数に `SKIP_DEPENDENCY_INSTALL` = `1` と `PYTHON_VERSION` = `3.14.8` を入れます。入れないと、使わない部品の準備に4分以上かかります。
2. 同じ画面の Deploy Hooks で、`main` を動かすURLを作ります。このURLを知っている人は誰でも更新を始められるので、ほかの場所に書きません。
3. URLを Worker に登録します。聞かれたら、作ったURLを貼り付けます。

```bash
PATH=/opt/homebrew/opt/node@26/bin:$PATH npx wrangler secret put HOOK --config server/wrangler.jsonc
```

### レース映像を自動で付ける

YouTubeの公式のAPIで、JRA公式チャンネルの新しい映像を探し、終わったレースに付けます（`keiba/videos.py`）。鍵がなければ、この処理だけを飛ばします。

1. Google Cloud で YouTube Data API v3 を有効にし、APIキーを作ります。使えるAPIは YouTube Data API v3 だけに限ります。
2. Cloudflareの Settings → Builds → Variables and secrets に、`YOUTUBE_API_KEY` という名前の秘密の値（Secret）として入れます。

### 四半期ごとの学習を自動にする

四半期が変わり、前の四半期の結果がそろうと、Cloudflareが成績の表とコードをKaggleに送り、無料のGPUで学習させます。次の回にできあがったモデルを受け取り、点検に通れば使い始めます（`keiba/learn.py`、`colab/kaggle_run.py`）。鍵がなければ、この処理だけを飛ばします。

1. Kaggle のアカウントを用意し、設定の画面で電話番号の確認を済ませます。済ませないと、GPUとインターネットを使えないことがあります。
2. https://www.kaggle.com/settings/api の「Generate New Token」でトークンを作ります。
3. Cloudflareの Settings → Builds → Variables and secrets に、次の2つを入れます。

| 名前 | 種類 | 値 |
|---|---|---|
| `KAGGLE_USERNAME` | 変数 | Kaggleのユーザー名（プロフィールのURLの最後の部分） |
| `KAGGLE_API_TOKEN` | 秘密の値（Secret） | 作ったトークン |

- 送った表（`kaidoki-tables`）とノートブック（`kaidoki-learn`）は、どちらも非公開です。表は最新の1つだけを残し、古い版は消します。
- 点検では、学習した期間、特徴量の並び、前のモデルとの違いの大きさを見ます。通らなければ、いまのモデルのまま続けます。1つの四半期で頼むのは3回までです。
- 入れたあとの最初の年明けの更新で、2027年1〜3月のモデルを試しに学習し直します。失敗しても、手元で学習したモデルが残ります。

### 自動で直ることと、直らないこと

| いつ | 自動で行うこと |
|---|---|
| 毎日 | 発走前の判定を、直前オッズと実際の払戻で採点する。割安の見込みを縮める大きさと、締切までの下落の見込みを選び直す |
| 差がはっきりしたとき | 改良案（直前にオッズが下がった馬を上げる）と今の予想を入れ替える。逆の結果が出れば元に戻す |
| 四半期ごと | 予想のモデルを、新しい結果を加えて学習し直す（Kaggleの鍵を入れたとき） |
| 自動では行わない | 新しい改良案を作ること、予想の設定や買う決まりを変えること |

決まりは [`experiments/stake.yaml`](../experiments/stake.yaml) にあります。

### 年に1回すること

JRAが翌年の日程を発表したら（9月ごろ）、最初の開催日を `keiba/export.py` の `OPENING` に足します。取得元の日程には年内は翌年の分が載らないので、足さないと、年末の画面に次の開催日が出ません。予想の更新には影響しません。

### 四半期ごとにすること

Kaggleの鍵を入れたあとは、することはありません。手で学習するときは、次の手順にします。次の四半期のモデルを学習したら（`colab/README.md`）、手元のデータを送ります。間に合わなければ、直前の四半期のモデルで続きます。
学習の前に、Cloudflareが取り込んだ原本を手元へ写し、表を作り直します。

```bash
uv run python -m keiba.cloud bring
```

```bash
uv run python -m keiba.update results
```

```bash
uv run python -m keiba.cloud send
```

## 手元から載せる

画面だけを急いで直すときに使います。手元のデータが古いと、画面のデータも古い状態に戻るので、先に上の `bring` と `results` を動かします。

```bash
npm test
```

```bash
npm run deploy
```

載せたあと、ログインしていない状態で、公開先の `/` と `/data/index.json` を開き、どちらも401になることを確かめます。
前の版に戻すときは `npx wrangler rollback --config server/wrangler.jsonc` を使います。ただし、直前オッズの記録（Durable Object）を足した版より前には、この方法では戻せません。そのときは、記録を残したまま機能だけを外した版を新しく公開します。実績の画面の数字も作り直すときは、公開の前に `node scripts/record.mjs` を動かします。

## 合言葉を決める・変える

「毎回1万円」の記録（`server/paper.js`）は、`me=自分` の `me` のような記号ごとに分かれます。合言葉を変えても、記号が同じなら記録は続きます。記号を変えると、新しい記録になります。1つの合言葉を何人かで使うと、記録も一緒になります。

```bash
node scripts/set-words.mjs me=自分 friend=友人
```

書かなかった人と、空のまま進めた人は見られなくなります。合言葉そのものは、どこにも保存しません。
