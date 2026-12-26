# 公開の手順

画面とデータを Cloudflare Workers の無料プランで配ります。学習は行わず、書き出したファイルだけを載せます。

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

載せたあと、ログインしていない状態で `/` と `/data/index.json` を開き、どちらも401になることを確かめます。
前の版に戻すときは `npx wrangler rollback --config server/wrangler.jsonc` を使います。

## 開催日に自動で動かす

```bash
sed "s|REPO|$PWD|; s|HOME/data|$HOME/data|g" scripts/raceday.plist > ~/Library/LaunchAgents/local.keiba.raceday.plist && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.keiba.raceday.plist
```

毎晩19時に動き、明日が開催日なら、結果の取得、発走前オッズの記録、予想、画面の公開までを、翌日の最終レースまで行います。予想は前夜20時15分と当日の朝8時55分に出します。
四半期が変わる前に、次の四半期のモデルを学習しておきます（`colab/README.md`）。モデルがないと予想は出ません。
Macのふたを閉じている間と電源が切れている間は動きません。止めるときは `launchctl bootout gui/$(id -u)/local.keiba.raceday` を使います。

## 合言葉を決める・変える

```bash
node scripts/set-words.mjs me=自分 friend=友人
```

書かなかった人と、空のまま進めた人は見られなくなります。合言葉そのものは、どこにも保存しません。
