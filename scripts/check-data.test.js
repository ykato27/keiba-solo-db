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
const broken = (name, change) => { const f = path.join(made, `${name}.json`), was = fs.readFileSync(f, "utf8"), v = JSON.parse(was), text = change(v); try { if (text === null) fs.rmSync(f); else fs.writeFileSync(f, typeof text === "string" ? text : JSON.stringify(v)); return check(made); } finally { fs.writeFileSync(f, was); } };

test("前の日で同じ問題が多くても、止め続けない", () => {
  const older = JSON.parse(fs.readFileSync(path.join(made, "index.json"), "utf8")).days.filter((d) => !d.ahead)[1]?.date; assert.ok(older, "終わった日が2日以上あること");
  const { bad, note } = broken(`day-${older}`, (v) => { v.forEach((r) => r.horses.forEach((h) => { h.finish = null; })); }); assert.deepEqual(bad, []); assert.notDeepEqual(note, []);
});
test("正しいデータは通す", () => { const { bad, nar, note, races } = check(made); assert.deepEqual([bad, nar, note], [[], [], []]); assert.ok(races > 10); });
for (const [name, file, change] of [
  ["ファイルが欠けている", TODAY, () => null],
  ["途中で切れている", TODAY, () => '[{"id":'],
  ["レースが1つもない", TODAY, (v) => { v.length = 0; }],
  ["ほかの日のレースが混ざっている", TODAY, (v) => { v[0].date = "2026-12-28"; }],
  ["同じレースが2つある", TODAY, (v) => { v.push(v[0]); }],
  ["馬番が重なっている", TODAY, (v) => { v[0].horses[1].no = v[0].horses[0].no; }],
  ["オッズが0になっている", TODAY, (v) => { v[0].horses[0].odds = 0; }],
  ["これから走る日に、予想が1つもない", TODAY, (v) => { v.forEach((r) => r.horses.forEach((h) => { delete h.edge; })); }],
  ["予想が全部0になっている", TODAY, (v) => { v.forEach((r) => r.horses.forEach((h) => { h.edge = 0; })); }],
  ["近走に、そのレースより後の成績がある", "horses-2026-12-28", (v) => { Object.values(v).find((h) => h.runs.length).runs[0][0] = "2026-12-28"; }],
  ["馬主の名前が入っている", "horses-2026-12-29", (v) => { Object.values(v)[0].owner = "名前"; }],
  ["馬の近走が欠けている", "horses-2026-12-29", (v) => { delete v[Object.keys(v)[0]]; }],
  ["開催日の並びが違う", "index", (v) => { v.days.reverse(); }],
  ["どのレースも、1頭ずつ予想が欠けている", TODAY, (v) => { v.forEach((r) => { delete r.horses[0].edge; }); }],
  ["どの馬の着順も読めない", DONE, (v) => { v.forEach((r) => r.horses.forEach((h) => { h.finish = null; })); }],
  ["レースの形が違う", TODAY, (v) => { v[0] = null; }],
  ["確率の係数がない", "record", (v) => { delete v.cal; }],
  ["買うかを決める値がない", "forward", (v) => { v.rule.s = null; }],
  ["シミュレーションの係数が足りない", "pace", (v) => { delete v.edge["芝/短/良"]; }],
]) test(`止める: ${name}`, () => assert.notDeepEqual(broken(file, change).bad, []));

// 毎日の更新を止めるほどではないもの。ここを bad にすると、1件の珍しいデータでサイト全体の更新が止まる
for (const [name, kind, file, change] of [
  ["1頭だけ予想が欠けている", "note", TODAY, (v) => { delete v[0].horses[0].edge; }],
  ["単勝の払戻が1着の馬と合わない", "note", DONE, (v) => { v[0].pay.win = { [v[0].horses.find((h) => h.finish !== 1).no]: 300 }; }],
  ["払戻が0円", "note", DONE, (v) => { v[0].pay.win = { [Object.keys(v[0].pay.win)[0]]: 0 }; }],
  ["地方のファイルが欠けている", "nar", "nar-2026-12-29", () => null],
  ["地方のファイルが途中で切れている", "nar", "nar-2026-12-29", () => '[{"id":'],
  ["地方のレースの形が違う", "nar", "nar-2026-12-29", (v) => { v[0] = null; }],
  ["地方のオッズが0になっている", "nar", "nar-2026-12-29", (v) => { v[0].horses[0].odds = 0; }],
]) test(`知らせるが、止めない: ${name}`, () => { const found = broken(file, change); assert.deepEqual(found.bad, []); assert.notDeepEqual(found[kind], []); });
test("データの集計がおかしくても、公開は止めずに知らせる", () => {
  for (const [name, change] of [["data", () => null], ["data", (v) => { v.weeks[1].places[0].days[0].fav = [6, 2, 4]; }], ["data", (v) => { v.courses.push(["01t9999", "札幌", "芝", 9999, 9]); }], [`sheet-2026-12-28`, (v) => { Object.values(Object.values(v)[0])[0].runs.push([80, 0, ""]); }], ["sheet-2026-12-28", () => "{"]]) { const { bad, note } = broken(name, change); assert.deepEqual(bad, []); assert.ok(note.some((v) => v.startsWith("データの集計")), name); }
});
