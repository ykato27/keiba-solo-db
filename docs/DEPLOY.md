# 公開の手順

画面とデータを Cloudflare Workers の無料プランで配ります。学習は行わず、書き出したファイルだけを載せます。

## URL

公開先は https://kaidoki-keiba.pages.dev です。`server/entry/`（Cloudflare Pages）が通信を受け、合言葉の確認と配信は本体の Worker（`server/worker.js`）が行います。

- 前のURL（`workers.dev`）を開くと、新しいURLへ転送されます。収支・印・着せ替えの記録は端末に残っているので、`web/move.js` が転送のときに引き継ぎます。新しいURLにすでにある記録は上書きしません。細工したリンクから偽の記録を入れられないように、受け取るのは `web/move.js` の `OLD` から来たときだけです。
- 前のURLを使っている人がいる間は、`workers.dev` を止めないでください。止めると、転送も引き継ぎもできなくなります。
- 画面やデータを更新するときは、本体だけを載せます。入口を変えたときだけ `npm run deploy:url` を使います。
- URLを変えるときは、`web/move.js` の `HOME` も直します。`HOME` と違うURLに届いた通信は、すべて `HOME` へ転送されます。

## 守ること

- JRAのデータを含むので、合言葉のある人にだけ見せます。`server/wrangler.jsonc` の `run_worker_first` を外すと、合言葉なしでデータが見えます。
- 合言葉が登録されていなければ、`server/worker.js` は何も見せずに503を返します。

## 載せる

```bash
npm test
```

```bash
uv run python -m keiba.update predict 20261227
```

実績の画面の数字も作り直すときは、続けて `node scripts/record.mjs` を動かします。

```bash
npm run deploy
```

載せたあと、ログインしていない状態で、公開先の `/` と `/data/index.json` を開き、どちらも401になることを確かめます。
前の版に戻すときは `npx wrangler rollback --config server/wrangler.jsonc` を使います。

## 毎晩、自動で更新する

```bash
sed "s|REPO|$PWD|; s|HOME/data|$HOME/data|g" scripts/raceday.plist > ~/Library/LaunchAgents/local.keiba.raceday.plist && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.keiba.raceday.plist
```

毎晩19時に動きます。

1. 終わった開催日の結果を取り込み、その時点のモデルで予想を付けて、画面に載せます（約6分）。新しい結果がない日は何もしません。
2. 明日が開催日なら、発走前オッズの記録、予想、画面の公開を、翌日の最終レースまで続けます。予想は前夜20時15分と当日の朝8時55分に出します。

途中で止まったときは、次の晩に続きから直します。四半期が変わる前に、次の四半期のモデルを学習しておきます（`colab/README.md`）。間に合わなければ、直前の四半期のモデルで続けます。
Macのふたを閉じている間と電源が切れている間は動きません。止めるときは `launchctl bootout gui/$(id -u)/local.keiba.raceday` を使います。

## 合言葉を決める・変える

```bash
node scripts/set-words.mjs me=自分 friend=友人
```

書かなかった人と、空のまま進めた人は見られなくなります。合言葉そのものは、どこにも保存しません。
