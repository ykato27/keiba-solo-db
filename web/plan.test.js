import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { analyse, board } from "./plan.js";
const cal = JSON.parse(fs.readFileSync(new URL("./cal.json", import.meta.url))), odds = [2.1, 4.5, 6.8, 9.9, 15.2, 30.1, 48.0, 77.7], edge = [0, .3, -.2, 0, .1, 0, -.4, 0], none = odds.map(() => null);
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} と ${b}`), total = (a) => a.reduce((x, y) => x + y, 0);

test("予想を足すと当たる確率は動くが、配当の見込みは動かない（混ぜると、自分の予想で配当まで良く見えてしまう）", () => {
  const a = board(odds, cal), b = board(odds, cal, none, {}, edge);
  near(total(b.p), 1); assert.ok(b.p[1] > a.p[1] && b.p[2] < a.p[2]); near(b.p[1] / b.p[0], a.p[1] / a.p[0] * Math.exp(.3));
  for (const t of ["quinella", "wide", "trio"]) for (const k of a.prob[t].keys()) assert.equal(b.pay(t, k), a.pay(t, k));
});
test("ずれが0なら、オッズだけの計算と同じになる", () => { const a = board(odds, cal), b = board(odds, cal, none, {}, odds.map(() => 0)); a.p.forEach((v, i) => near(v, b.p[i])); });
test("自分の勝率は予想より優先し、残りの馬は予想の比のまま分ける", () => {
  const b = board(odds, cal, none, {}, edge), c = board(odds, cal, [.5, ...none.slice(1)], {}, edge);
  assert.ok(c.own); near(c.p[0], .5); near(total(c.p), 1); near(c.p[1] / c.p[2], b.p[1] / b.p[2]);
});
test("単勝の期待値は、当たる確率×オッズになる", () => { const b = board(odds, cal, none, {}, edge), m = analyse(b, [{ t: "win", key: "1", stake: 100 }]); near(m.mean / 100, b.p[1] * 4.5, 1e-9); });
