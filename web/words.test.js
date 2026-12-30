// 判断を誤らせないための一言が、開かなくても見える所にあるか
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { howView } = await import("./why.js"), { recordView } = await import("./pages.js"), { startView } = await import("./play.js");

const shown = (html) => { let was; do { was = html; html = html.replace(/<details(?![^>]*\bopen\b)[^>]*>\s*<summary>((?:(?!<details)[\s\S])*?)<\/summary>(?:(?!<details)[\s\S])*?<\/details>/g, "$1"); } while (was !== html); return html.replace(/<[^>]+>/g, ""); }; // 閉じた欄の中を除いた文
test("続けると減ること、数字の限界、地方の予想の作り方は、開かなくても見える", () => {
  const how = shown(howView(JSON.parse(fs.readFileSync(new URL("influence.json", import.meta.url))))); assert.match(how, /お金は減りました/); assert.match(how, /良く見えている可能性/); assert.match(how, /中央の近走や騎手/); assert.match(how, /近走や騎手の成績は使いません/); assert.doesNotMatch(how, /95%の範囲/);
  const o = { aim: 1, cover: false, est: { aimed: .5 }, aimed: .5, hit: .5 }, record = shown(recordView({ period: ["2024-04", "2025-12"], races: 5784, budget: 1000, rows: [o] }, { races: 10, bets: 0, since: "2026-12-20" }));
  assert.match(record, /続けると減りました/); assert.match(record, /良く見えている可能性/); assert.match(record, /まだ分かりません/); assert.match(shown(startView()), /お金が減りました/);
});
