import assert from "node:assert/strict";
import { test } from "node:test";
import { RULE, calm, decide, kelly } from "./stake.js";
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
test("1レースに使うのは資金の2%まで。小さな資金でも100円は買う", () => {
  const e = [-.5, 1.4, -.5, -.5], big = decide({ odds, market, edge: e }, 1e6).picks; assert.equal(big[0].stake, 20000); assert.equal(decide({ odds, market, edge: e }, 5000).picks[0].stake, 100);
});
test("締切までの下落を大きく見込むほど、買う条件は厳しくなる", () => { const x = { odds, market, edge: [-.3, .7, -.3, -.3] }; assert.ok(decide(x, 1e5, { ...RULE, a: 0 }).ev[1] > decide(x, 1e5, { ...RULE, a: .8 }).ev[1]); });
test("50倍を超える馬と、1.5倍未満の馬は買わない", () => { const m = [.79, .2, .01], o = [1.1, 4, 80]; assert.deepEqual(decide({ odds: o, market: m, edge: [1, -1, 3] }, 1e5).picks.filter((q) => q.i !== 1), []); });
test("縮めるのは高く見た馬だけで、確率の合計は1のまま", () => { const p = calm(market, [.5, -.5, 0, 0], 0); near(p.reduce((a, b) => a + b), 1); assert.ok(p[0] / p[2] - market[0] / market[2] < 1e-9 && p[1] < market[1]); });
