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
uv run python -m keiba.export && node scripts/record.mjs
```

```bash
npm run deploy
```

載せたあと、ログインしていない状態で `/` と `/data/index.json` を開き、どちらも401になることを確かめます。
前の版に戻すときは `npx wrangler rollback --config server/wrangler.jsonc` を使います。

## 合言葉を決める・変える

```bash
node scripts/set-words.mjs me=自分 friend=友人
```

書かなかった人と、空のまま進めた人は見られなくなります。合言葉そのものは、どこにも保存しません。
