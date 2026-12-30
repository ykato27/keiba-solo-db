import assert from "node:assert/strict";
import { test } from "node:test";
import { ROOM, dyed } from "./dress.js";
import { MASKS } from "./looks.js";
const item = (k) => ROOM.flatMap(([, , , list]) => list).find((v) => v.k === k);

test("メンコは、なし以外のどの種類でも色を選べる。無地も1色なので選べる", () => { for (const v of Object.keys(MASKS)) assert.equal(dyed(item("mask"), v), v !== "なし", v); });
test("柄のない勝負服と、編み込まないたてがみには、色の欄を出さない", () => {
  for (const k of ["silk.body", "silk.sleeve"]) { assert.equal(dyed(item(k), "無地"), false); assert.equal(dyed(item(k), "一本輪"), true); }
  assert.equal(dyed(item("mane"), "短く刈る"), false); assert.equal(dyed(item("mane"), "編み込み"), true);
});
