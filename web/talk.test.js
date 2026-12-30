import test from "node:test"; import assert from "node:assert/strict";
import { prepare, run } from "./sim.js"; import { script, speak, hush, onVoice, lasts } from "./talk.js";
const pace = { front: .2, early: [.1, .55, -.04, .27], late: [-.03, .8, -.03, .15], edge: Object.fromEntries(["芝", "ダート"].flatMap((s) => ["短", "中", "長"].flatMap((d) => ["良", "稍重", "重"].map((g) => [`${s}/${d}/${g}`, -2])))), crowd: { 芝: 1.6, ダート: 2.1 }, par: {}, laps: {} };
const race = (distance, n) => { const w = Array.from({ length: n }, (_, i) => 1 / (i + 1)), S = w.reduce((a, b) => a + b, 0); return { course: "中山", surface: "芝", going: "良", distance, horses: w.map((v, i) => ({ no: i + 1, frame: 1, name: `Horse${i + 1}`, kana: `ウマ${i + 1}`, p: v / S, lean: (i * 5 % n) / n })) }; };
test("実況は時刻の順に並び、ゴールの前に結果を言わず、最後に実際の1着と2着を言う", () => {
  for (const [distance, n] of [[1000, 5], [1200, 18], [2000, 16], [2500, 7], [3600, 14]]) { const r = race(distance, n), ready = prepare(r, pace);
    for (let seed = 0; seed < 12; seed++) for (const mine of [null, 0, n - 1]) { const g = run(ready, seed), out = script(g, r, { straight: 310, mine }), end = out.findIndex((l) => l.text.includes("1着でゴール"));
      assert.ok(end > 2); assert.ok(out[end].text.startsWith(`ウマ${g.order[0] + 1}、`) && out[end].text.includes(`ウマ${g.order[1] + 1}。`)); assert.ok(out[end].t >= g.total && out[end].t < g.total + 1);
      out.forEach((l, i) => { assert.doesNotMatch(l.text, /undefined|NaN|null/); if (i) assert.ok(l.t >= out[i - 1].t, `${distance}m ${l.text}`); if (i < end) assert.ok(l.t < g.total + .15, `${distance}m ${l.text}`); }); } }
});
test("途中から見るときは、その時点の先頭から話し始める", () => { const r = race(2000, 16), g = run(prepare(r, pace), 5), out = script(g, r, { mine: 2, from: 80 }), k = 800; assert.equal(out[0].t, 80); const lead = g.x.map((x, i) => [x[k], i]).sort((a, b) => b[0] - a[0])[0][1]; assert.ok(out[0].text.includes(`先頭はウマ${lead + 1}`)); assert.ok(out.slice(1).every((l) => l.t > 83)); });
test("応援する馬がいないときは、応援の言葉を出さない", () => { const r = race(2000, 12), g = run(prepare(r, pace), 3); assert.ok(script(g, r).every((l) => !l.own && !l.text.includes("応援"))); });
test("話している間だけ知らせ、割り込んだ前の文の終わりでは戻さず、終わりの知らせが来なくても戻る", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] }); const said = [], heard = []; globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } }; globalThis.speechSynthesis = { getVoices: () => [], speak: (u) => { said.push(u); u.onstart?.(); }, cancel: () => {} }; onVoice((on) => heard.push(on));
  try {
    speak({ text: "スタートしました！", hot: 1 }, 80); assert.equal(heard.at(-1), true); assert.equal(said[0].volume, 1); speak({ text: "前へ行くのはウマ1。", hot: 0 }, 80); said[0].onend(); assert.equal(heard.at(-1), true); said[1].onend(); assert.equal(heard.at(-1), false);
    speak({ text: "残り200！", hot: 1 }, 80); t.mock.timers.tick(lasts("残り200！", 1) - 10); assert.equal(heard.at(-1), true); t.mock.timers.tick(20); assert.equal(heard.at(-1), false);
    const n = said.length; speak({ text: "聞こえない", hot: 0 }, 0); assert.equal(said.length, n); speak({ text: "途中で消す", hot: 0 }, 20); assert.equal(said.at(-1).volume, .4); hush(); assert.equal(heard.at(-1), false);
    globalThis.speechSynthesis.speak = (u) => said.push(u); const before = heard.length; speak({ text: "声が出ない", hot: 0 }, 80); assert.ok(!heard.slice(before).includes(true)); hush(); said.at(-1).onstart(); assert.equal(heard.at(-1), false);
  } finally { onVoice(() => {}); delete globalThis.speechSynthesis; delete globalThis.SpeechSynthesisUtterance; }
});
