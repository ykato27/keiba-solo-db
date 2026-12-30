import test from "node:test";
import assert from "node:assert/strict";
import { dailyLine, dailyView, stops, total } from "./daily.js";
const day = (i, gap, over = {}) => ({ d: `2027-04-${String(i + 1).padStart(2, "0")}`, ran: 12, told: 12, n: 12, ours: 4, crowd: 3, like: [-24 + gap, -24], ...over }), text = (h) => h.replace(/<[^>]+>/g, "");
test("差が偶然の範囲なら、どちらが上とも書かない。はっきりすれば、負けていても書く", () => {
  assert.equal(total(Array.from({ length: 9 }, (_, i) => day(i, 1))).better, 0, "日が少ない"); assert.equal(total(Array.from({ length: 20 }, (_, i) => day(i, i % 2 ? 1 : -.8))).better, 0); assert.equal(total(Array.from({ length: 20 }, (_, i) => day(i, .5))).better, 1); assert.equal(total(Array.from({ length: 20 }, (_, i) => day(i, -.5))).better, -1);
  assert.match(text(dailyView({ daily: Array.from({ length: 20 }, (_, i) => day(i, -.5)) })), /オッズだけの予想の方が正確/);
});
test("予想が載らなかった日を、月ごとに数える。中央か地方の片方でも数える", () => {
  const F = { daily: [day(0, 0), day(1, 0, { told: 0, n: 0 })], nar: { daily: [day(0, 0), day(2, 0, { told: 0, n: 0 }), { ...day(0, 0, { told: 0 }), d: "2027-05-01" }] } }; assert.deepEqual(stops(F, "2027-04"), { days: 3, missed: ["2027-04-02", "2027-04-03"] }); assert.deepEqual(stops(null, "2027-04"), { days: 0, missed: [] });
});
test("記録がまだなくても、画面は壊れない", () => { for (const F of [null, {}, { daily: [], nar: {} }]) { assert.equal(dailyView(F), ""); assert.equal(dailyLine(F), ""); } assert.doesNotMatch(dailyView({ daily: [day(0, 0, { told: 0, n: 0, ours: 0, crowd: 0, like: [0, 0] })] }), /NaN|undefined/); });
