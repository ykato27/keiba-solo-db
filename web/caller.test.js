import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
import { PHRASES, Caller, pack, unpack, fileOf, wordsOf, gapWord, secondWord, timeWords } from "./caller.js"; import { margin } from "./sim.js";
const bytes = (...v) => Uint8Array.from(v), dir = new URL("voice/", import.meta.url), open = (f) => { const b = fs.readFileSync(new URL(f, dir)); return unpack(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
test("束にした音は、同じ中身で取り出せる", () => { const { clips, names } = unpack(pack({ "先頭は、": bytes(1, 2, 3), "ウマ！": bytes(9) }, { names: ["ウマ"] }).buffer); assert.deepEqual(names, ["ウマ"]); assert.deepEqual([...new Uint8Array(clips["先頭は、"])], [1, 2, 3]); assert.deepEqual([...new Uint8Array(clips["ウマ！"])], [9]); });
test("載せてある音が、言葉の一覧と、名前の一覧にそろっている", () => {
  const { clips, names } = open("words.bin"); assert.deepEqual(PHRASES.filter((k) => !(clips[k]?.byteLength > 1000)), []); assert.ok(names.length > 500); assert.equal(new Set(names.map(fileOf)).size, names.length);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith(".bin")).sort(), [...names.map((k) => `${fileOf(k)}.bin`), "words.bin"].sort()); for (const k of names.filter((_, i) => i % 50 === 0)) { const v = open(`${fileOf(k)}.bin`).clips; assert.ok(v[`${k}。`].byteLength > 1000 && v[`${k}！`].byteLength > 1000, k); }
});
test("着差・間隔・タイムの言い方", () => {
  for (let s = 0; s < 3; s += .01) assert.ok(PHRASES.includes(secondWord(margin(s))), margin(s)); for (let m = 0; m < 40; m += .1) assert.ok(PHRASES.includes(gapWord(m))); for (let t = 50; t < 239; t += .1) assert.ok(timeWords(t).every((w) => PHRASES.includes(w)), `${t}`);
  assert.deepEqual(timeWords(119.97), ["2分", "0秒", "0。"]); assert.deepEqual(timeWords(57.3), ["57秒", "3。"]); assert.equal(secondWord("2 1/2馬身"), "2馬身半差の2着に、"); assert.equal(secondWord("1/2馬身"), "半馬身差の2着に、");
});
test("名前の音がない馬は、馬番で呼ぶ", () => assert.deepEqual(wordsOf(["先頭は、", { kana: "ウマ", no: 3 }, { kana: "Horse", no: 12, hot: 1 }], (k) => k === "ウマ。"), ["先頭は、", "ウマ。", "12番！"]));
const stage = (fail) => { const log = [], ctx = { state: "running", currentTime: 10, destination: {}, createGain: () => ({ gain: {}, connect() {} }), decodeAudioData: async (b) => ({ duration: b.byteLength }), createBufferSource: () => { const s = { connect() {}, start: (at) => log.push([s.buffer.duration, at]), stop: () => { s.stopped = true; log.push("止める"); } }; return s; }, resume: async () => {} }, asked = [];
  const c = new Caller(() => ctx, async (f) => { asked.push(f); if (fail?.(f)) throw new Error("読めない"); return f === "words" ? { names: ["ウマ"], clips: { "先頭は、": new ArrayBuffer(2), "3番。": new ArrayBuffer(3), "行け！": new ArrayBuffer(4) } } : { clips: { "ウマ。": new ArrayBuffer(1) } }; }); return { c, ctx, log, asked }; };
test("言葉を続けて鳴らし、次の文は終わるまで待ち、叫ぶ文は前の文を切る", async () => {
  const { c, log, asked } = stage(); c.wake(); await c.load(["ウマ", "シラナイ"]); await c.load(["ウマ"]); assert.deepEqual(asked, ["words", fileOf("ウマ")]);
  const first = await c.say({ parts: ["先頭は、", { kana: "ウマ", no: 3 }], hot: 0 }); assert.ok(first > 3); assert.deepEqual(log.map((v) => v[0]), [2, 1]); assert.ok(log[1][1] >= log[0][1] + 2); await c.say({ parts: ["先頭は、"], hot: 0 }); assert.ok(log[2][1] >= 10 + first - .01);
  const cut = c.say({ parts: ["先頭は、"], hot: 0 }), hot = c.say({ parts: ["行け！"], hot: 1 }); assert.equal(await cut, 0); assert.ok(await hot > 4); assert.equal(log.filter((v) => v === "止める").length, 3); assert.ok(log.at(-1)[1] < 10.1);
});
test("名前だけ読めなければ馬番で話し、決まり文句も読めなければ failed になり、次は読み直す", async () => {
  const a = stage((f) => f !== "words"); a.c.wake(); await a.c.load(["ウマ"]); assert.equal(a.c.state, "ready"); await a.c.say({ parts: [{ kana: "ウマ", no: 3 }] }); assert.deepEqual(a.log.map((v) => v[0]), [3]);
  let down = true; const b = stage(() => down); b.c.wake(); await b.c.load(); assert.equal(b.c.able, false); const again = b.c.load(); assert.equal(b.c.able, false, "読み直す間も端末の声にまかせる"); await again; down = false; await b.c.load(); assert.equal(b.c.able, true); b.ctx.state = "suspended"; assert.equal(await b.c.say({ parts: ["行け！"], hot: 1 }), 0); b.ctx.resume = async () => { b.ctx.state = "running"; }; assert.ok(await b.c.say({ parts: ["行け！"], hot: 1 }) > 4, "止まっていた音を動かして話す");
  const none = new Caller(() => { throw new Error("音を出せない"); }, async () => ({ names: [], clips: {} })); none.wake(); await none.load(); assert.equal(none.able, false);
});
test("音に戻している間に止めたら、鳴らさない", async () => { const { c, log } = stage(); c.wake(); await c.load(); const was = c.say({ parts: ["行け！"], hot: 1 }); await Promise.resolve(); await Promise.resolve(); c.stop(); assert.equal(await was, 0); assert.deepEqual(log, []); });
