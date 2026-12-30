// 自分の合言葉を決めて Cloudflare に登録する。合言葉そのものは、画面にもファイルにも残さない。友人を足すときは invite.mjs を使う。
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { sign } from "../server/worker.js";
import { known } from "./invite.mjs";

const PEOPLE = process.argv.slice(2).map((v) => v.split("=")); // 見せる人の名前はファイルに書かず、実行するときに渡す
if (!PEOPLE.length || PEOPLE.some(([id, name]) => !/^[a-z]+$/.test(id) || !name)) { console.log("使い方: node scripts/set-words.mjs me=自分 friend=友人（英小文字の記号=表示名。ここに書かなかった人は、招待した人を除いて見られなくなります）"); process.exit(1); }
const ask = (label) => new Promise((done) => {
  process.stdout.write(label); let text = ""; const input = process.stdin; input.setRawMode(true); input.resume(); input.setEncoding("utf8");
  const on = (chunk) => { for (const ch of chunk) { if (ch === "\u0003") { console.log("\n中止しました。何も変えていません。"); process.exit(1); } if (ch === "\r" || ch === "\n") { input.setRawMode(false); input.pause(); input.off("data", on); process.stdout.write("\n"); return done(text.normalize("NFKC").trim()); } if (ch === "\u007f") text = [...text].slice(0, -1).join(""); else text += ch; } };
  input.on("data", on);
});
if (!process.stdin.isTTY) { console.log("ターミナルで直接実行してください。"); process.exit(1); }
const had = known(); if (!had) { console.log("登録の状態を確かめられないので、何も変えていません。上の内容を Claude に伝えてください。"); process.exit(1); }
const both = PEOPLE.filter(([id]) => [...had.on, ...had.off].includes(id)); if (both.length) { console.log(`${both.map(([id]) => id).join("、")} は、招待したか止めた記号です。npm run invite を使ってください。何も変えていません。`); process.exit(1); } // 前の合言葉でも入れる状態を作らない
console.log(`${PEOPLE.length}人分の合言葉を決めます。12文字以上で、人ごとに違うものにしてください。入力中の文字は表示されません。\n使わない人は、何も入れずに Enter を押してください。\n`);
const secret = randomBytes(32).toString("hex"), words = {};
for (const [id, name] of PEOPLE) for (;;) {
  const word = await ask(`${name}の合言葉: `); if (!word) { console.log("  登録しません"); break; }
  if ([...word].length < 12) { console.log("  短すぎます。12文字以上にしてください。"); continue; }
  if (new Set(word).size < 7) { console.log("  同じ文字が多く、当てられやすい合言葉です。別のものにしてください。"); continue; }
  const mark = await sign(secret, `word:${word}`); if (Object.values(words).includes(mark)) { console.log("  ほかの人と同じです。別のものにしてください。"); continue; }
  if ((await ask("  もう一度: ")) !== word) { console.log("  一致しません。入れ直してください。"); continue; }
  words[id] = mark; console.log("  OK"); break;
}
if (!Object.keys(words).length) { console.log("1人も登録していないので、何も変えていません。"); process.exit(1); }
const bin = fileURLToPath(new URL("../node_modules/.bin/wrangler", import.meta.url)), conf = fileURLToPath(new URL("../server/wrangler.jsonc", import.meta.url));
const r = spawnSync(process.execPath, [bin, "secret", "bulk", "--config", conf], { input: JSON.stringify({ SECRET: secret, WORDS: JSON.stringify(words) }), stdio: ["pipe", "ignore", "inherit"] });
console.log(r.status === 0 ? `\n${Object.keys(words).length}人分の合言葉を登録しました。` : "\n登録できませんでした。上の内容を Claude に伝えてください。"); process.exit(r.status ?? 1);
