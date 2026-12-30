import test from "node:test";
import assert from "node:assert/strict";
import { hoofWave, crowdWave, gateWave, crossed, cheer, groundOf, loudness, LANDING, Sound, UNDER } from "./sound.js";
import { seeded } from "./sim.js";

const peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0), rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
// 音の明るさ（重心の周波数）を、変化の速さから求める
const bright = (x, rate) => { let d = 0, s = 0; for (let i = 1; i < x.length; i++) { d += (x[i] - x[i - 1]) ** 2; s += x[i] ** 2; } return Math.sqrt(d / s) * rate / (2 * Math.PI); };
test("蹄の音は割れず、短く消え、砂と濡れた馬場ほど明るい", () => {
  const tone = {}; for (const k of ["turf", "turfwet", "dirt", "dirtwet"]) { const list = Array.from({ length: 8 }, (_, i) => hoofWave(k, 44100, seeded(i))); for (const x of list) { assert.ok(x.every(Number.isFinite) && peak(x) <= .901); assert.ok(Math.abs(x[0]) < .01 && Math.abs(x[x.length - 1]) < .01); assert.ok(rms(x.slice(-2000)) < rms(x.slice(0, 2000)) * .1); } tone[k] = list.reduce((s, x) => s + bright(x, 44100), 0) / 8; }
  assert.ok(tone.turf < tone.dirt && tone.turf < tone.turfwet && tone.dirt < tone.dirtwet, JSON.stringify(tone));
});
test("蹄の音は、低音の出ない小さなスピーカーでも聞こえる", () => { for (const k of ["turf", "turfwet", "dirt", "dirtwet"]) { const x = hoofWave(k, 44100, seeded(5)), a = 1 / (1 + 2 * Math.PI * 300 / 44100); let y = 0, p = 0, s = 0; for (const v of x) { y = a * (y + v - p); p = v; s += y * y; } const share = s / x.reduce((q, v) => q + v * v, 0); assert.ok(share > .35, `${k} ${share}`); } }); // 300Hzより上に残る割合
test("歓声は、つなぎ目で音が飛ばずに繰り返せる", () => { const x = crowdWave(22050, seeded(3)); let step = 0; for (let i = 1; i < x.length; i++) step = Math.max(step, Math.abs(x[i] - x[i - 1])); assert.ok(peak(x) <= .901 && rms(x) > .08); assert.ok(Math.abs(x[0] - x[x.length - 1]) <= step); const parts = Array.from({ length: 8 }, (_, i) => rms(x.slice(i * 22050, (i + 1) * 22050))); assert.ok(Math.max(...parts) / Math.min(...parts) < 2, parts.map((v) => v.toFixed(2)).join()); });
test("ゲートの音は割れずに消える", () => { const x = gateWave(44100, seeded(1)); assert.ok(peak(x) <= .901 && Math.abs(x[x.length - 1]) < .001); });
test("音量は0で無音、100で元の大きさになり、上げるほど大きくなる", () => { assert.equal(loudness(0), 0); assert.equal(loudness(100), 1); assert.equal(loudness(140), 1); for (let v = 5; v <= 100; v += 5) assert.ok(loudness(v) > loudness(v - 5)); });
test("着地は、こまの刻みを変えても1完歩に4回だけ鳴る", () => { for (const d of [.01, .037, .12, .4]) { let n = 0; for (let p = 0; p < 40 - d / 2; p += d) for (const at of LANDING) { const c = crossed(p, p + d, at); if (c !== null) { n++; assert.ok(c >= 0 && c <= 1); } } assert.ok(Math.abs(n - 160) <= 4, `${d} ${n}`); } assert.equal(crossed(.2, .2, 0), null); });
test("歓声は直線で高まり、ゴールで最大になり、そのあと静まる", () => { const at = (t, left) => cheer({ t, left, total: 150 }); assert.ok(at(60, 1500) < .15 && at(130, 400) > at(120, 600) && at(149.9, 1) > .95 && at(155, 0) < at(150.5, 0)); assert.equal(groundOf("ダート", "不良"), "dirtwet"); assert.equal(groundOf("芝", "稍重"), "turf"); });
test("実況の間だけほかの音を下げ、終わると元へ戻す", () => { const log = [], at = { duck: { gain: { cancelScheduledValues() {}, setTargetAtTime: (...v) => log.push(v) } }, now: () => 2 }; Sound.prototype.under.call(at, true); Sound.prototype.under.call(at, false); assert.equal(log[0][0], UNDER); assert.ok(UNDER > .1 && UNDER < .3 && log[0][1] === 2); assert.equal(log[1][0], 1); assert.ok(log[1][1] > 2); });
