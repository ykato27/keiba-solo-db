// 一覧に出す予想の1番手は、レースの画面の計算（plan.js の board）と同じでなければならない
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { firstOf } = await import("./context.js"), { board } = await import("./plan.js"), cal = JSON.parse(fs.readFileSync(new URL("cal.json", import.meta.url)));
const race = (odds, edge = []) => ({ horses: odds.map((o, i) => ({ no: i + 1, odds: o, finish: i + 1, ...(edge[i] == null ? {} : { edge: edge[i] }) })) });

test("予想のずれで1番人気と入れ替わっても、レースの画面と同じ馬と確率になる", () => {
  const odds = [2.4, 2.8, 6.5, 12, 30, 55], edge = [-.3, .25, .1, 0, .2, -.1], b = board(odds, cal, null, {}, edge), v = firstOf(race(odds, edge), cal);
  assert.equal(v.h.no, 2); assert.equal(v.h.no, b.rank[0] + 1); assert.ok(Math.abs(v.p - b.p[b.rank[0]]) < 1e-9);
});
test("予想のない馬が1頭でもいれば、オッズだけで決める。5頭より少なければ出さない", () => {
  const odds = [2.4, 2.8, 6.5, 12, 30]; assert.equal(firstOf(race(odds, [-.9, .9, 0, 0]), cal).h.no, 1); assert.equal(firstOf(race(odds.slice(1)), cal), null);
});
test("オッズの残っていない地方のレースは、出さない", () => { const r = { ...race([2, 3, 4, 5, 6]), nar: true }; assert.equal(firstOf(r, cal), null); });
