import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { board } from "./plan.js";
import { STEP, choose, clue, dropOld, feel, forget, hasOld, pulls } from "./tune.js";
const cal = JSON.parse(fs.readFileSync(new URL("./cal.json", import.meta.url))), odds = [2.1, 4.5, 6.8, 9.9, 15.2], edge = [0, .3, -.2, 0, .1], none = odds.map(() => null);
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} と ${b}`), total = (a) => a.reduce((x, y) => x + y, 0);
const hs = ["A", "B", "C", "D", "E"].map((name, i) => ({ name, no: i + 1, jockey: i < 2 ? "J" : `K${i}` }));

test("補正がなければ、サイトの予想と同じになる", () => {
  assert.equal(pulls(hs, "中山", {}), null); const b = board(odds, cal, none, {}, edge, pulls(hs, "中山", {})); assert.equal(b.p, b.site); assert.equal(b.own, false);
});
test("得意・苦手は、選んだ馬の、その競馬場だけに効く", () => {
  let all = choose(hs[0], "中山", 1, {}); all = choose(hs[2], "中山", -1, all); assert.deepEqual(pulls(hs, "中山", all), [STEP, 0, -STEP, 0, 0]); assert.equal(pulls(hs, "東京", all), null);
  assert.deepEqual(choose(hs[0], "中山", 0, { course: { "A/中山": 1 } }), { course: {} }); assert.equal(feel({ course: { "A/中山": "x" } }, hs[0], "中山"), 0); assert.equal(feel({ course: { "A/中山": 9 } }, hs[0], "中山"), 1);
});
test("補正すると勝つ確率だけが動き、サイトの予想と配当の見込みは動かない", () => {
  const a = board(odds, cal, none, {}, edge), b = board(odds, cal, none, {}, edge, pulls(hs, "中山", choose(hs[2], "中山", 1, {})));
  near(total(b.p), 1); assert.ok(b.own && !b.typed); near(b.p[2] / b.p[0], a.p[2] / a.p[0] * Math.exp(STEP)); near(b.p[1] / b.p[0], a.p[1] / a.p[0]); assert.deepEqual(b.site, a.p);
  for (const k of a.prob.quinella.keys()) assert.equal(b.pay("quinella", k), a.pay("quinella", k));
});
test("自分の勝率は、補正より優先する", () => { const b = board(odds, cal, [.4, ...none.slice(1)], {}, edge, pulls(hs, "中山", choose(hs[0], "中山", 1, {}))); near(b.p[0], .4); near(total(b.p), 1); });
test("まとめて戻すのは、そのレースの馬の、その競馬場の分だけ", () => { const all = { course: { "A/中山": 1, "A/東京": 1, "Z/中山": -1 } }; assert.deepEqual(forget(hs, "中山", all), { course: { "A/東京": 1, "Z/中山": -1 } }); });
test("前の補正（馬・騎手・相性）は、予想に入れず、本人が消すまで残す", () => {
  const all = { horse: { A: 5 }, jockey: { J: 3 }, pair: { "A/J": 1 } }; assert.equal(pulls(hs, "中山", all), null); assert.ok(hasOld(all)); const next = choose(hs[0], "中山", 1, all); assert.deepEqual(next.jockey, { J: 3 }); assert.deepEqual(dropOld(next), { course: { "A/中山": 1 } }); assert.equal(hasOld(dropOld(next)), false);
});
test("手がかりは、この競馬場と、ほかの競馬場の3着以内の回数", () => { const h = (course, all) => ({ rec: { course, all } }); assert.equal(clue(h([1, 0, 2, 3], [2, 1, 2, 10]), "中山"), "<span>3着以内は中山で6回中3回、</span><span>ほかで9回中2回</span>"); assert.equal(clue(h([0, 0, 0, 0], [0, 0, 0, 0]), "中山"), "中山での記録はなし"); assert.equal(clue({}, "中山"), ""); });
