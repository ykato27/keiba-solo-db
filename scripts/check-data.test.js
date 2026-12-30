import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { check } from "./check-data.mjs";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), TODAY = "day-2026-12-29", DONE = "day-2026-12-28";
const made = fs.mkdtempSync(path.join(os.tmpdir(), "keiba-")); execFileSync(process.execPath, [path.join(ROOT, "e2e", "data.mjs"), path.join(ROOT, "web"), made]); test.after(() => fs.rmSync(made, { recursive: true }));
// 1つのファイルだけを壊して点検し、元に戻す
const broken = (name, change) => { const f = path.join(made, `${name}.json`), was = fs.readFileSync(f, "utf8"), v = JSON.parse(was), text = change(v); try { if (text === null) fs.rmSync(f); else fs.writeFileSync(f, typeof text === "string" ? text : JSON.stringify(v)); return check(made).bad; } finally { fs.writeFileSync(f, was); } };

test("正しいデータは通す", () => { const { bad, races } = check(made); assert.deepEqual(bad, []); assert.ok(races > 10); });
for (const [name, file, change] of [
  ["ファイルが欠けている", TODAY, () => null],
  ["途中で切れている", TODAY, () => '[{"id":'],
  ["レースが1つもない", TODAY, (v) => { v.length = 0; }],
  ["ほかの日のレースが混ざっている", TODAY, (v) => { v[0].date = "2026-12-28"; }],
  ["同じレースが2つある", TODAY, (v) => { v.push(v[0]); }],
  ["馬番が重なっている", TODAY, (v) => { v[0].horses[1].no = v[0].horses[0].no; }],
  ["オッズが0になっている", TODAY, (v) => { v[0].horses[0].odds = 0; }],
  ["1頭だけ予想が欠けている", TODAY, (v) => { delete v[0].horses[0].edge; }],
  ["これから走る日に、予想が1つもない", TODAY, (v) => { v.forEach((r) => r.horses.forEach((h) => { delete h.edge; })); }],
  ["予想が全部0になっている", TODAY, (v) => { v.forEach((r) => r.horses.forEach((h) => { h.edge = 0; })); }],
  ["単勝の払戻が1着の馬と合わない", DONE, (v) => { v[0].pay.win = { [v[0].horses.find((h) => h.finish !== 1).no]: 300 }; }],
  ["近走に、そのレースより後の成績がある", "horses-2026-12-28", (v) => { Object.values(v).find((h) => h.runs.length).runs[0][0] = "2026-12-28"; }],
  ["馬主の名前が入っている", "horses-2026-12-29", (v) => { Object.values(v)[0].owner = "名前"; }],
  ["馬の近走が欠けている", "horses-2026-12-29", (v) => { delete v[Object.keys(v)[0]]; }],
  ["開催日の並びが違う", "index", (v) => { v.days.reverse(); }],
  ["確率の係数がない", "record", (v) => { delete v.cal; }],
  ["買うかを決める値がない", "forward", (v) => { v.rule.s = null; }],
  ["シミュレーションの係数が足りない", "pace", (v) => { delete v.edge["芝/短/良"]; }],
  ["地方のファイルが欠けている", "nar-2026-12-29", () => null],
]) test(`止める: ${name}`, () => assert.notDeepEqual(broken(file, change), []));
