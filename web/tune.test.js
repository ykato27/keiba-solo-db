import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { board } from "./plan.js";
import { MOST, STEP, forget, pulls, shift, stepOf } from "./tune.js";
const cal = JSON.parse(fs.readFileSync(new URL("./cal.json", import.meta.url))), odds = [2.1, 4.5, 6.8, 9.9, 15.2], edge = [0, .3, -.2, 0, .1], none = odds.map(() => null);
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} と ${b}`), total = (a) => a.reduce((x, y) => x + y, 0);
const hs = ["A", "B", "C", "D", "E"].map((name, i) => ({ name, no: i + 1, jockey: i < 2 ? "J" : `K${i}` }));

test("補正がなければ、サイトの予想と同じになる", () => {
  assert.equal(pulls(hs, {}), null); const b = board(odds, cal, none, {}, edge, pulls(hs, {})); assert.equal(b.p, b.site); assert.equal(b.own, false);
});
test("騎手の補正はその騎手の全頭に、馬と相性の補正は1頭だけに効く", () => {
  let all = shift("jockey", hs[0], 2, {}); assert.deepEqual(pulls(hs, all).map((v) => Math.round(v / STEP)), [2, 2, 0, 0, 0]);
  all = shift("horse", hs[1], -1, all); all = shift("pair", hs[2], 3, all); assert.deepEqual(pulls(hs, all).map((v) => Math.round(v / STEP)), [2, 1, 3, 0, 0]);
  assert.equal(stepOf(all, "pair", { ...hs[2], jockey: "ほかの騎手" }), 0);
});
test("補正すると勝つ確率だけが動き、サイトの予想と配当の見込みは動かない", () => {
  const a = board(odds, cal, none, {}, edge), b = board(odds, cal, none, {}, edge, pulls(hs, shift("horse", hs[2], 3, {})));
  near(total(b.p), 1); assert.ok(b.own && !b.typed); near(b.p[2] / b.p[0], a.p[2] / a.p[0] * Math.exp(3 * STEP)); near(b.p[1] / b.p[0], a.p[1] / a.p[0]); assert.deepEqual(b.site, a.p);
  for (const k of a.prob.quinella.keys()) assert.equal(b.pay("quinella", k), a.pay("quinella", k));
});
test("自分の勝率は、補正より優先する", () => { const b = board(odds, cal, [.4, ...none.slice(1)], {}, edge, pulls(hs, shift("horse", hs[0], 5, {}))); near(b.p[0], .4); near(total(b.p), 1); });
test("段階は上限で止まり、0に戻すと記録ごと消える。壊れた値は0とみなす", () => {
  let all = {}; for (let i = 0; i < 9; i++) all = shift("horse", hs[0], 1, all); assert.equal(stepOf(all, "horse", hs[0]), MOST);
  assert.deepEqual(shift("horse", hs[0], -1, { horse: { A: 1 } }), { horse: {} }); assert.equal(stepOf({ horse: { A: "x" } }, "horse", hs[0]), 0);
});
test("まとめて消すのは、そのレースの馬と騎手の分だけ", () => { const all = { horse: { A: 1, Z: 2 }, jockey: { J: 1, Q: -1 }, pair: { "A/J": 1, "Z/Q": 1 } }; assert.deepEqual(forget(hs, all), { horse: { Z: 2 }, jockey: { Q: -1 }, pair: { "Z/Q": 1 } }); });
