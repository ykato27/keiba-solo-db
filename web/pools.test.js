import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { chance, shares } from "./pools.js";
const f = JSON.parse(fs.readFileSync(new URL("../tests/fixtures/nar_race.json", import.meta.url), "utf8")), nos = Object.keys(f.win).map(Number);
test("画面の計算が、係数を決めたPythonの計算と一致する", () => { const p = chance(nos, f.win, shares(f.win, f.pool), f.w); p.forEach((v, i) => assert.ok(Math.abs(v - f.p[i]) < 2e-5, `${v} ${f.p[i]}`)); });
test("取り消した馬を含む組み合わせは数えず、券種が欠けていれば計算しない", () => {
  const { 6: gone, ...win } = f.win, p = chance(nos.slice(0, 5), win, shares(win, f.pool), f.w); assert.equal(p.length, 5); assert.ok(Math.abs(p.reduce((a, b) => a + b) - 1) < 1e-9);
  const { trio, ...rest } = f.pool; assert.equal(shares(f.win, rest), null); assert.equal(chance(nos, f.win, null, f.w), null);
});
