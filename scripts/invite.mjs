// 友人を1人ずつ招待する。合言葉を作って Cloudflare に登録し、友人にそのまま送れる文を出す。
// ほかの人の合言葉とログインには触れない。合言葉はファイルに残さないので、出た文はその場で送る。
import { randomBytes, randomInt } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { HOME } from "../web/move.js";
import { OWNER, sign } from "../server/worker.js";

const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"; // 見間違えやすい i l o 0 1 は使わない
export const makeWord = () => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join("")).join("-");
export async function seal(word, key = randomBytes(32).toString("hex")) { return `${key}.${await sign(key, `word:${word}`)}`; }
// openExternalBrowser は、LINEで開いたときに、LINEの中ではなく Safari や Chrome で開かせる印
export const letter = (word) => `競馬の予想と3Dレースで遊べるサイトを作りました。よかったら試してみてください。\n${HOME}/?openExternalBrowser=1\n合言葉: ${word}\n\n合言葉はあなた専用です。サイトを開いた日だけ、私に分かるように数えています。どのページを見たかは記録しません。`;

const file = (p) => fileURLToPath(new URL(p, import.meta.url)), USE = "使い方\n  招待する:     npm run invite -- hana taro\n  作り直す:     npm run invite -- --again hana\n  招待をやめる: npm run invite -- --stop hana\n  招待した人:   npm run invite -- --list\n記号は英小文字だけです。記録はこの記号ごとに分かれます。";
const wrangler = (args, input) => spawnSync(process.execPath, [file("../node_modules/.bin/wrangler"), ...args, "--config", file("../server/wrangler.jsonc")], { input, encoding: "utf8", stdio: ["pipe", "pipe", "inherit"] });
export function invited() { // 招待した人の記号。読めなければ null。一覧の前に注意書きが付くことがあるので、そこは飛ばす
  const r = wrangler(["secret", "list", "--format", "json"]); try { return r.status ? null : JSON.parse(/\[\s*[{\]][\s\S]*$/.exec(r.stdout)[0]).map((v) => /^WORD_([a-z]+)$/.exec(v.name)?.[1]).filter(Boolean); } catch { return null; }
}
async function main(args) {
  const mode = args[0]?.startsWith("--") ? args[0] : "", ids = mode ? args.slice(1) : args, stop = (text) => { console.log(text); return 1; };
  if (!["", "--again", "--stop", "--list"].includes(mode) || (mode === "--list") !== !ids.length || new Set(ids).size !== ids.length || ids.some((id) => !/^[a-z]+$/.test(id))) return stop(USE);
  if (ids.includes(OWNER)) return stop(`${OWNER} は自分の記号なので、友人には使えません。`);
  const had = invited(); if (!had) return stop("招待した人を確かめられないので、何も変えていません。上の内容を Claude に伝えてください。");
  if (mode === "--list") { console.log(had.length ? had.join("\n") : "招待した人はいません。"); return 0; }
  const wrong = ids.filter((id) => had.includes(id) === !mode); if (wrong.length) return stop(`${wrong.join("、")} は${mode ? "招待していません" : "招待済みです。作り直すときは --again を付けてください"}。何も変えていません。`);
  if (mode === "--stop") { if (wrangler(["secret", "bulk"], JSON.stringify(Object.fromEntries(ids.map((id) => [`WORD_${id}`, null])))).status) return stop("招待をやめられませんでした。上の内容を Claude に伝えてください。"); console.log(`${ids.join("、")} は、もう入れません。`); return 0; }
  const words = ids.map((id) => [id, makeWord()]), body = Object.fromEntries(await Promise.all(words.map(async ([id, w]) => [`WORD_${id}`, await seal(w)])));
  if (wrangler(["secret", "bulk"], JSON.stringify(body)).status) return stop("登録できませんでした。上の内容を Claude に伝えてください。");
  for (const [id, w] of words) console.log(`\n──── ${id} に送る文 ────\n${letter(w)}`); console.log("\n合言葉はどこにも保存していません。この画面を閉じる前に送ってください。"); return 0;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = await main(process.argv.slice(2));
