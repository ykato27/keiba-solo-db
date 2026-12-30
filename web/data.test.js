import test from "node:test";
import assert from "node:assert/strict";
import { courseKey, gapOf, paceOf, spotOf, choose, picks } from "./data.js";
import { readMemo } from "../server/paper.js";

test("コースの番号は、集計のファイル名と同じ形になる", () => { assert.equal(courseKey({ course: "中山", surface: "芝", distance: 2500 }), "06t2500"); assert.equal(courseKey({ course: "小倉", surface: "ダート", distance: 1000 }), "10d1000"); });
test("間隔を、中何週で言う", () => assert.deepEqual([null, 7, 8, 14, 21, 28, 190].map(gapOf), ["―", "連闘", "連闘", "中1週", "中2週", "中3週", "中26週"]));
test("時計の差は、0.3秒までをふつうとする", () => assert.deepEqual([null, .2, -.2, .5, -1.6].map(paceOf), ["―", "ふつう", "ふつう", "0.5秒速い", "1.6秒遅い"]));
test("隊列は、最初のコーナーの位置で並べる。2走に満たない馬は決めない", () => { const run = (first, last) => [, , , , , , 10, , , , , , [first, last]]; assert.equal(spotOf({ runs: [run(1, 9)] }), null); assert.equal(spotOf({ runs: [run(1, 9), run(3, 9)] }), .2); });
test("見比べるものを変えると、並びも変える", () => { choose("sort:3"); assert.equal(picks.sort, 3); assert.equal(choose("by:level"), '[data-pick="by:level"]'); assert.equal(picks.sort, 0); choose("by:index"); assert.equal(picks.sort, 1); });
test("メモは、馬名があり、200文字までのものだけを受け取る", () => {
  assert.deepEqual(readMemo({ name: "A & Co", text: " 出遅れ\r\n次も ", kana: "カナ" }), { name: "A & Co", text: "出遅れ\n次も", kana: "カナ" }); assert.deepEqual(readMemo({ name: "A", text: "", kana: "<b>" }), { name: "A", text: "" });
  for (const v of [null, {}, { name: "", text: "x" }, { name: "A" }, { name: "x".repeat(61), text: "x" }, { name: "A\n", text: "x" }, { name: "A", text: "あ".repeat(201) }]) assert.throws(() => readMemo(v)); assert.equal(readMemo({ name: "A", text: "😀".repeat(200) }).text.length, 400);
});
