import assert from "node:assert/strict";
import { test } from "node:test";
import { RULE, calm, decide, flat, flowOf, kelly, within } from "./stake.js";
const near = (a, b, d = 1e-9) => assert.ok(Math.abs(a - b) < d, `${a} ${b}`);
const market = [.4, .3, .2, .1], odds = market.map((v) => .8 / v);

test("1点だけなら、よく知られたケリー基準の式と同じになる", () => { const [f] = kelly([.5], [2.4]); near(f, (.5 * 2.4 - 1) / 1.4); });
test("2点を同時に買うとき、割合を少し動かしても資金の増え方は良くならない", () => {
  const p = [.45, .3, .25], o = [2.6, 3.9, 2.5], f = kelly(p, o), grow = (g) => p.reduce((s, v, i) => s + v * Math.log(1 - g[0] - g[1] - g[2] + g[i] * o[i]), 0), best = grow(f);
  assert.ok(f[0] > 0 && f[1] > 0); for (let i = 0; i < 3; i++) for (const d of [-.01, .01]) { const g = [...f]; g[i] += d; if (g[i] >= 0) assert.ok(grow(g) <= best + 1e-12); }
});
test("予想がオッズどおりなら、必ず見送る", () => assert.deepEqual(decide({ odds, market, edge: [0, 0, 0, 0] }, 1e5).picks, []));
test("割安に見えても、縮めた期待値が1.05に届かなければ見送る", () => {
  assert.equal(decide({ odds, market, edge: [0, .3, 0, 0] }, 1e5).picks.length, 0); const hit = decide({ odds, market, edge: [-.3, .7, -.3, -.3] }, 1e5).picks; assert.equal(hit.length, 1); assert.equal(hit[0].i, 1); assert.ok(hit[0].ev >= RULE.need);
});
test("1点は資金の1%まで、1レースは2%まで。1%が100円に届かない資金では買わない", () => {
  const e = [-.5, 1.4, -.5, -.5], stakes = (bank, edge = e) => decide({ odds, market, edge }, bank).picks.map((q) => q.stake); assert.deepEqual(stakes(1e6), [10000]); assert.deepEqual(stakes(10000), [100]); assert.deepEqual(stakes(9000), [0]);
  const many = decide({ odds: [12, 12, 12, 12, 1.6], market: [.07, .07, .07, .07, .72], edge: [1.2, 1.2, 1.2, 1.2, -1.5] }, 1e6).picks; assert.ok(many.length >= 3); assert.ok(many.reduce((t, q) => t + q.stake, 0) <= 20000);
});
test("オッズの下落は、使うと決めたときだけ確率を動かす", () => { const flow = flowOf([4, 4, 5, 9], odds), x = { odds, market, edge: [0, 0, 0, 0], flow }; assert.deepEqual(calm(market, x.edge, 1, flow, 0), calm(market, x.edge, 1)); const p = calm(market, x.edge, 1, flow, .5); assert.ok(p[0] > market[0]); near(p.reduce((a, b) => a + b), 1); });
test("締切までの下落を大きく見込むほど、買う条件は厳しくなる", () => { const x = { odds, market, edge: [-.3, .7, -.3, -.3] }; assert.ok(decide(x, 1e5, { ...RULE, a: 0 }).ev[1] > decide(x, 1e5, { ...RULE, a: .8 }).ev[1]); });
test("50倍を超える馬と、1.5倍未満の馬は買わない", () => { const m = [.79, .2, .01], o = [1.1, 4, 80]; assert.deepEqual(decide({ odds: o, market: m, edge: [1, -1, 3] }, 1e5).picks.filter((q) => q.i !== 1), []); });
test("縮めるのは高く見た馬だけで、確率の合計は1のまま", () => { const p = calm(market, [.5, -.5, 0, 0], 0); near(p.reduce((a, b) => a + b), 1); assert.ok(p[0] / p[2] - market[0] / market[2] < 1e-9 && p[1] < market[1]); });
test("今月の残りを超える金額は出さず、残りに合わせて減らす", () => { const q = [{ i: 0, stake: 300 }, { i: 1, stake: 200 }], cut = (room) => within(q, room).map((v) => v.stake); assert.deepEqual(cut(Infinity), [300, 200]); assert.deepEqual(cut(450), [300, 100]); assert.deepEqual(cut(250), [200]); assert.deepEqual(cut(99), []); });
test("毎回1万円では、判定と同じ馬に、合計がちょうど1万円になるように分ける。見送りなら買わない", () => {
  const x = { odds: [12, 12, 12, 12, 1.6], market: [.07, .07, .07, .07, .72], edge: [1.2, 1.3, 1.2, 1.25, -1.5] }, got = flat(x); assert.deepEqual(got.map((q) => q.i), decide(x, 1e5).picks.map((q) => q.i)); assert.ok(got.length >= 3);
  assert.equal(got.reduce((a, q) => a + q.stake, 0), 10000); assert.ok(got.every((q) => q.stake >= 100 && q.stake % 100 === 0)); assert.deepEqual(flat({ odds, market, edge: [0, 0, 0, 0] }), []);
});
