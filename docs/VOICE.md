# 実況の声の作り方

3Dレースの実況は、先に作った音をつないで話します。決まり文句と馬の名前を1つずつ音にし、`web/voice/` に置いています。言葉での説明からAIが作った声で、実在の人の声ではありません。

- **話す文**: `web/talk.js` が、その回の位置とタイムから、言葉の並びを作る
- **言葉の一覧と、つなぎ方**: `web/caller.js`。名前の音がない馬は、馬番で呼ぶ
- **読み込めないとき**: 端末に入っている声で読む

## 作り直すとき

実況の言葉（`caller.js` の `PHRASES`）を変えたときと、`web/names.json` に馬を足したときに動かします。前に作った音は `道具の場所/work` に残るので、足りない分だけを作ります。1語に約2秒（4コア）かかります。馬の名前だけを足すときも、`work` がなければ全部を作り直します。

1. 次のものを1つのフォルダ（例: `~/voice-tools`）に置く。ffmpeg も要る

| 置く名前 | 中身 |
|---|---|
| `speech` と付属のファイル | [speech.cpp](https://github.com/nyosegawa/speech.cpp) 0.20.3（MIT） |
| `model.gguf` | [Irodori-TTS v5 Small PDD-4step、Q4_K](https://huggingface.co/sakasegawa/Irodori-TTS-v5-Small-PDD-4step-GGUF)（MIT、約1.2GB） |
| `node_modules/chibi-runtime` | `npm i chibi-runtime@0.4.0`（Apache-2.0）。読み違いを確かめるために使う |
| `models/chibi-asr`、`models/chibi-yomi` | 上の部品が読むモデル。置き方は、その README の `base` の説明にある |

2. 動かす

```bash
node scripts/voice.mjs ~/voice-tools
```

3. 終わりに「聞き取りにくいもの」が出る。耳で聞いて、おかしければ `work` のその音を消し、`scripts/voice.mjs` の `spoken` に読みを足して、もう一度動かす

声の元は `scripts/voice/announcer.voice.gguf` です。「張りのある声の、落ち着いた40代の男性アナウンサー」という説明から作りました。変えると、全部の音を作り直すことになります。
