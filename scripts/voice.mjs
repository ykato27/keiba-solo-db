// 実況の声（web/voice/）を作る。決まり文句（web/caller.js の PHRASES）と馬の名前を1つずつ音にし、読み違いを文字起こしで確かめて、束にする。
// 途中で止めても続きから動く。言葉か、馬の名前（web/names.json）を足したときに動かす。手順は docs/VOICE.md
//   node scripts/voice.mjs 道具の場所 [ほかの馬の名前の一覧.json]　　PART=3/20 を付けると、20に分けた3つ目だけを作り、束にはしない。AGAIN=5 を付けると、聞き取りにくかったものを、あと5回まで作り直す
import { spawn, execFileSync } from "node:child_process"; import fs from "node:fs"; import path from "node:path"; import { createHash } from "node:crypto"; import { createInterface } from "node:readline"; import { pathToFileURL } from "node:url";
import { PHRASES, fileOf, pack } from "../web/caller.js";

const [tools, extra] = process.argv.slice(2), T = path.resolve(tools ?? "voice-tools"), HERE = import.meta.dirname, OUT = path.join(HERE, "..", "web", "voice"), WORK = path.join(T, "work"), RATE = 48000, GOOD = .34, POOR = .5, TRIES = 3, AGAIN = +(process.env.AGAIN ?? 0);
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8")), had = path.join(OUT, "names.json");
const names = [...new Set([...Object.values(read(path.join(HERE, "../web/names.json")).horse), ...(fs.existsSync(had) ? read(had) : []), ...(extra ? read(extra) : [])])].filter((k) => /^[ァ-ヶー]{2,}$/.test(k));
const DIGIT = ["れい", "いち", "に", "さん", "よん", "ご", "ろく", "なな", "はち", "きゅう"], spoken = (k) => (/^\d。$/.test(k) ? `${DIGIT[+k[0]]}。` : k); // 小数点の下は、数字1つでは読みが揺れるので、かなで渡す
const STYLE = [["[clear live sports commentary, brisk]", "競馬の実況。放送席から、歯切れよく、少し早口で伝える。"], ["[shouting with excitement, live horse racing commentary, climax]", "競馬の実況の、ゴール前の絶叫。興奮して、声を張り上げて、早口で叫ぶ。"]];
fs.mkdirSync(WORK, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });

// ---- 声を作る（speech.cpp） ----
const child = spawn(path.join(T, "speech"), ["worker", path.join(T, "model.gguf"), "--add-voice", `v=${path.join(HERE, "voice/announcer.voice.gguf")}`, "--no-warmup"], { stdio: ["pipe", "pipe", "ignore"] }); let take = null, up; const ready = new Promise((ok) => (up = ok)); child.on("exit", (c) => { if (!done) { console.error("声の部品が止まった", c); process.exit(1); } }); let done = false;
createInterface({ input: child.stdout }).on("line", (l) => { const m = JSON.parse(l); if (m.type === "ready") up(); else if (m.type === "fatal") { console.error(l); process.exit(1); } else if (m.type === "chunk") take.pcm.push(Buffer.from(m.pcm, "base64")); else if (m.type === "end") take.ok(Buffer.concat(take.pcm)); else if (m.type === "error") take.ng(new Error(l)); });
const make = (word, seed) => new Promise((ok, ng) => { const [tag, instructions] = STYLE[+word.endsWith("！")]; take = { pcm: [], ok, ng }; child.stdin.write(`${JSON.stringify({ type: "synthesize", id: "v", text: tag + spoken(word), voice: "v", instructions, codec_decoder: "w768-48k", seed })}\n`); });

// ---- 前後の無音を切り、大きさをそろえる ----
function tidy(pcm, hot) {
  const x = Float32Array.from(new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length >> 1), (v) => v / 32768), C = 480, e = []; for (let i = 0; i + C <= x.length; i += C) { let s = 0; for (let k = i; k < i + C; k++) s += x[k] ** 2; e.push(Math.sqrt(s / C)); }
  const line = Math.max(.006, Math.max(...e) * .03), on = e.flatMap((v, i) => (v > line ? [i] : [])); if (!on.length) return null; const a = Math.max(0, on[0] * C - .02 * RATE), b = Math.min(x.length, (on.at(-1) + 1) * C + .05 * RATE), y = x.slice(a, b);
  let s = 0, n = 0; for (const v of y) if (Math.abs(v) > .01) { s += v * v; n++; } const gain = (hot ? .2 : .15) / Math.sqrt(s / n), F = .012 * RATE; return y.map((v, i) => .97 * Math.tanh(v * gain) * Math.min(1, i / F, (y.length - 1 - i) / F));
}
// ---- 文字起こしに聞かせて、読みと比べる ----
const kit = (n) => import(pathToFileURL(path.join(T, `node_modules/chibi-runtime/js/${n}.mjs`)).href), base = pathToFileURL(path.join(T, "models") + "/").href, ear = await (await kit("asr")).load("chibi-asr", { base, cache: false }), eye = await (await kit("yomi")).load("chibi-yomi", { base, cache: false });
const plain = (k) => k.replace(/[^ァ-ヶー]/g, "").replace(/ヴァ/g, "バ").replace(/ヴィ/g, "ビ").replace(/ヴェ/g, "ベ").replace(/ヴォ/g, "ボ").replace(/ヴ/g, "ブ").replace(/ヲ/g, "オ").replace(/ヂ/g, "ジ").replace(/ヅ/g, "ズ").replace(/([オコソトノホモヨロゴゾドボポョ])ウ/g, "$1ー").replace(/([エケセテネヘメレゲゼデベペ])イ/g, "$1ー").replace(/ー/g, "");
const want = (word) => plain(/^[ァ-ヶー]+[。！]$/.test(word) ? word : (word.match(/[^。！]+[。！、]?/g) ?? []).map((v) => JSON.parse(eye.read(v.trim())).reading).join(""));
const off = (a, b) => { let row = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1])); row = next; } return row[b.length] / a.length; };
function hear(y) { const pad = 4800, z = new Int16Array(Math.floor(y.length / 3) + pad * 2); for (let i = 0; i < Math.floor(y.length / 3); i++) z[i + pad] = Math.round((y[3 * i] + y[3 * i + 1] + y[3 * i + 2]) / 3 * 32767); return JSON.parse(ear.recognize(z)).kana ?? ""; }

const mark = createHash("sha1").update(JSON.stringify(STYLE)).update(fs.readFileSync(path.join(HERE, "voice/announcer.voice.gguf"))).digest("hex").slice(0, 6), at = (word) => path.join(WORK, `${createHash("sha1").update(spoken(word)).digest("hex").slice(0, 12)}-${mark}`);
async function clip(word) { // いちばん正しく聞こえた1回を残す
  const file = at(word), was = fs.existsSync(`${file}.mp3`) ? read(`${file}.json`) : null; if (was && !(AGAIN && was.miss > POOR)) return; const goal = want(word), first = was ? 5 + TRIES : 5; let best = null;
  for (let seed = first; seed < first + (was ? AGAIN : TRIES); seed++) { const y = tidy(await make(word, seed), word.endsWith("！")); if (!y) continue; const heard = hear(y), miss = off(goal, plain(heard)); if (!best || miss < best.miss) best = { y, miss, heard, seed }; if (miss <= GOOD) break; }
  if (was && !(best?.miss < was.miss)) return; if (!best) throw new Error(`音にならない: ${word}`); execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "f32le", "-ar", RATE, "-ac", "1", "-i", "-", "-ar", "24000", "-b:a", "48k", "-map_metadata", "-1", "-write_xing", "0", "-f", "mp3", `${file}.part`], { input: Buffer.from(best.y.buffer) });
  fs.writeFileSync(`${file}.json`, JSON.stringify({ word, miss: best.miss, heard: best.heard, seed: best.seed, sec: best.y.length / RATE })); fs.renameSync(`${file}.part`, `${file}.mp3`);
}
const bundle = (list) => Object.fromEntries(list.map((k) => [k, fs.readFileSync(`${at(k)}.mp3`)])), whole = (k) => ["。", "！"].every((e) => fs.existsSync(`${at(k + e)}.mp3`));
function save() { // できた分を束にする
  const have = names.filter(whole).sort(), seen = new Map(); for (const k of have) { const f = fileOf(k); if (seen.has(f)) throw new Error(`番号が重なった: ${k} ${seen.get(f)}`); seen.set(f, k); fs.writeFileSync(path.join(OUT, `${f}.bin`), pack(bundle([`${k}。`, `${k}！`]))); }
  fs.writeFileSync(path.join(OUT, "words.bin"), pack(bundle(PHRASES), { names: have })); fs.writeFileSync(had, JSON.stringify(have)); return have.length;
}
await ready; const [part, parts] = (process.env.PART ?? "1/1").split("/").map(Number), jobs = [...PHRASES, ...names.flatMap((k) => [`${k}。`, `${k}！`])].filter((_, i) => i % parts === part - 1), began = Date.now(); let n = 0;
for (const word of jobs) { const fresh = !fs.existsSync(`${at(word)}.mp3`); await clip(word); n++; if (fresh && n % 20 === 0) console.log(`${n}/${jobs.length} ${Math.round((Date.now() - began) / 1000)}秒`); }
done = true; child.kill(); if (parts > 1) process.exit(0); console.log(`名前 ${save()}頭、言葉 ${PHRASES.length}。聞き取りにくいもの:`); for (const k of jobs) { const v = read(`${at(k)}.json`); if (v.miss > POOR) console.log(`  ${k} → ${v.heard}`); }
