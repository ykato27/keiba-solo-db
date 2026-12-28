import assert from "node:assert/strict";
import { test } from "node:test";
import { base } from "../scripts/forward.mjs";
import { chance, shares } from "../web/pools.js";
import { settled, timing } from "./timing.mjs";

// 5頭のレース。発走前は1番だけをオッズより高く見る。final は確定オッズ、w は勝ち馬
const race = (final, w = 0) => { const odds = [6, 3, 4, 5, 8]; return { id: "a", d: "2027-01-05", no: [1, 2, 3, 4, 5], odds, final, edge: [.6, 0, 0, 0, 0], market: base(odds, 1), won: final.map((o, i) => (i === w ? o : 0)), w }; };
const late = (first) => ({ a: { 1: first, 2: 0, 3: 0, 4: 0, 5: 0 } });

test("オッズも予想も変わらなければ、どちらで選んでも同じ馬になる", () => { const r = timing([race([6, 3, 4, 5, 8])], late(.6), 1); assert.deepEqual([r.before.bets, r.after.bets, r.both], [1, 1, 1]); assert.equal(r.before.roi, 6); assert.equal(r.before.moved, 0); });
test("締切までに売れて割安でなくなった馬は、発走前にだけ選ばれる。精算はどちらも確定の払戻", () => { const r = timing([race([2, 5, 6, 7, 11])], late(0), 1); assert.deepEqual([r.before.bets, r.after.bets, r.both], [1, 0, 0]); assert.equal(r.before.roi, 2); assert.equal(r.before.moved, -66.7); assert.equal(r.after.roi, null); });
test("確定オッズか、それを入れた予想のないレースは使わない", () => { const same = race([6, 3, 4, 5, 8]); assert.equal(timing([{ ...same, final: null }, race([6, 0, 4, 5, 8])], late(.6), 1).races, 0); assert.equal(timing([same], {}, 1).races, 0); });
test("点数が少ない間は範囲を出さず、足りたとも言わない", () => { const r = timing([race([6, 3, 4, 5, 8])], late(.6), 1); assert.equal(r.before.ci, null); assert.equal(r.enough, false); });
test("地方は、全券種の確定オッズから予想を計算し直す。オッズが同じなら、発走前と同じ予想になる", () => {
  const cal = { b: 1, w: [.5, .5, 0, 0, 0, 0] }, no = [1, 2, 3], win = { 1: 2, 2: 4, 3: 8 }, pool = Object.fromEntries(["exacta", "trifecta", "quinella", "wide", "trio"].map((k) => [k, k[0] === "t" ? { "1-2-3": 5 } : { "1-2": 3, "2-1": 9, "3-1": 20 }]));
  const p = chance(no, win, shares(win, pool), cal.w), market = base([2, 4, 8], 1), r = { id: "n", d: "2027-01-05", no, odds: [2, 4, 8], final: null, market, edge: p.map((v, i) => Math.log(v / market[i])), won: [2, 0, 0], w: 0 };
  const [[got], late] = settled([r], { n: { win, pool } }, cal); assert.deepEqual(got.final, [2, 4, 8]); no.forEach((n, i) => assert.ok(Math.abs(late.n[n] - r.edge[i]) < 1e-12));
  assert.equal(settled([r], {}, cal)[0].length, 0); assert.equal(settled([r], { n: { win: { 1: 2, 2: 4 }, pool } }, cal)[0].length, 0);
});
