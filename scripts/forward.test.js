import assert from "node:assert/strict";
import { test } from "node:test";
import { base, counts, daily, fitFlow, heldOn, pair, score, since } from "./forward.mjs";
import { calm, flowOf } from "../web/stake.js";
import { rng } from "./score.mjs";
const prior = () => ({ grid: [0, .5, .75, 1], like: [-3, -1, 0, -.5] });

// 本当の勝ちやすさが分かっている、作りもののレース。edge は予想のずれ、g は下落の本当の効き方、cut は控除率
function made(n, { edge = 0, g = 0, cut = .2, seed = 7 } = {}) {
  const next = rng(seed), gauss = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  return Array.from({ length: n }, (_, k) => {
    const raw = Array.from({ length: 12 }, () => Math.exp(gauss())), all = raw.reduce((a, b) => a + b), market = raw.map((v) => v / all), odds = market.map((v) => (1 - cut) / v), ed = market.map(() => edge * gauss()), flow = flowOf(odds.map((o) => o * Math.exp(.25 * gauss())), odds);
    const p = calm(market, ed, 1, flow, g); let u = next(), w = 0; while (w < 11 && (u -= p[w]) > 0) w++;
    return { id: `r${k}`, d: `2027-${String(1 + Math.floor(k / 700)).padStart(2, "0")}-${String(1 + Math.floor(k / 25) % 28).padStart(2, "0")}`, no: odds.map((_, i) => i + 1), odds, final: odds, edge: ed, market, flow, won: odds.map((o, i) => (i === w ? o : 0)), w };
  });
}
test("下落の効き方を、記録から正しく求める。効いていなければ0の近くになる", () => { assert.ok(Math.abs(fitFlow(made(4000, { g: .8 }), 1) - .8) < .12); assert.ok(Math.abs(fitFlow(made(4000), 1)) < .12); });
test("下落が本当に効くなら、自動で改良案に入れ替わる", () => { const r = score(made(3000, { g: 1 }), prior()); assert.equal(r.trial.using, true); assert.equal(r.turns.length, 1); assert.ok(r.rule.g > .5); });
test("効かないなら、ほとんど入れ替わらない（20通りのうち3回以下）", () => { let n = 0; for (let i = 1; i <= 20; i++) n += score(made(800, { seed: i * 97 }), prior()).turns.length > 0; assert.ok(n <= 3, `${n}回`); });
test("予想に力がなければ『勝てる見込み』とは出ない（20通りのうち3回以下）", () => { let n = 0; for (let i = 1; i <= 20; i++) n += score(made(800, { edge: 0, seed: i * 31 }).map((r) => ({ ...r, edge: r.edge.map((_, k) => (k % 3 ? -.2 : .8)) })), prior()).ready; assert.ok(n <= 3, `${n}回`); });
test("その日の結果は、その日の買い目に影響しない", () => { const a = made(75, { edge: .5, seed: 3 }), b = a.map((r, i) => (i < 50 ? r : { ...r, won: r.won.map(() => 0).fill(9, 0, 1), w: 0 })), old = (r) => r.picks.filter((p) => +p.id.slice(1) >= 50).map((p) => p.id + p.no); assert.deepEqual(old(score(a, prior())), old(score(b, prior()))); });
test("記録・発走前の予想・払戻がそろったレースだけを採点する", () => {
  const horses = [1, 2, 3, 4, 5].map((no) => ({ no, odds: no + 1, edge: 0 })), card = { id: "a", date: "2027-01-05", early: true, horses, pay: { win: { 2: 300 } } }, odds = { 1: 2, 2: 3, 3: 4, 4: 5, 5: 6 }, live = { log: { a: [{ slot: "t30", odds }, { slot: "t10", odds }] } };
  const [r] = pair([card], live, 1); assert.equal(r.w, 1); assert.equal(r.won[1], 3); assert.ok(r.flow.every((v) => Math.abs(v) < 1e-12)); assert.ok(Math.abs(base([2, 4], 1)[0] - 2 / 3) < 1e-12);
  assert.equal(pair([{ ...card, early: false }], live, 1).length, 0); assert.equal(pair([card], { log: { a: [{ slot: "t30", odds }] } }, 1).length, 0); assert.equal(pair([{ ...card, pay: {} }], live, 1).length, 0);
});
test("毎回1万円の成績は、買いと出たレースだけを1万円ずつ数える", () => {
  const odds = [2.4, 4, 6.4, 8, 9.6], market = base(odds, 1), race = (id, edge, w) => ({ id, d: "2027-01-05", no: [1, 2, 3, 4, 5], odds, final: null, edge, market, flow: null, won: odds.map((o, i) => (i === w ? o : 0)), w });
  const up = [-.5, 1.2, -.5, -.5, -.5], r = score([race("a", up, 1), race("b", up, 0), race("c", [0, 0, 0, 0, 0], 0)], prior()); assert.deepEqual(r.even, { races: 2, hits: 1, stake: 20000, back: 40000 });
});
test("日ごとの記録は、サイトの予想とオッズだけの予想を同じレースで比べ、載らなかった日も残す", () => {
  const race = (d, edge, w) => ({ d, market: [.5, .3, .2], edge, w }), up = [-1, 1, 0], days = daily([race("2027-01-05", up, 1), race("2027-01-05", up, 0), race("2027-01-05", [0, 0, 0], 0)], { "2027-01-05": [4, 3], "2027-01-06": [12, 0] });
  assert.deepEqual(days.map(({ like, ...v }) => v), [{ d: "2027-01-06", ran: 12, told: 0, n: 0, ours: 0, crowd: 0 }, { d: "2027-01-05", ran: 4, told: 3, n: 3, ours: 2, crowd: 2 }]);
  const p = .3 * Math.E / (.5 / Math.E + .3 * Math.E + .2), q = .5 / Math.E / (.5 / Math.E + .3 * Math.E + .2); assert.ok(Math.abs(days[1].like[0] - Math.log(p * q * .5)) < 1e-3); assert.ok(Math.abs(days[1].like[1] - Math.log(.3 * .5 * .5)) < 1e-3);
});
test("日ごとの記録は、2026-12-20までの成績を読まない", () => { assert.deepEqual(["2026-12-19.json", "2026-12-20.json", "2026-12-21.json", "2027-01-04.json", "x.json"].map(counts), [false, false, true, true, false]); });
test("行われたレースだけを数え、予想を始める前の日は数えない", () => {
  const card = (n, early, ran = true) => ({ early, horses: Array.from({ length: n }, (_, i) => ({ no: i + 1, ...(ran ? { finish: i + 1 } : {}) })) }), told = (r) => r.early;
  assert.deepEqual(heldOn([card(8, true), card(8, false), card(4, false), card(9, false, false)], told), [2, 1]); assert.equal(heldOn([card(9, true, false)], told), null);
  assert.deepEqual(since({ "2026-12-25": [24, 0], "2026-12-26": [24, 24], "2027-01-04": [24, 0] }), { "2026-12-26": [24, 24], "2027-01-04": [24, 0] }); assert.deepEqual(since({ "2026-12-25": [24, 0] }), {});
});
