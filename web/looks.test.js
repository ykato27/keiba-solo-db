import test from "node:test";
import assert from "node:assert/strict";
import { silkOf, natural, dressed, COATS, BODY, COLORS } from "./looks.js";

test("服色の文を、地色・柄・袖に読み分ける", () => {
  const is = (text, base, body, ink, arm, sleeve, cuff) => assert.deepEqual(silkOf(text), { base, body, ink, arm, sleeve, cuff }, text);
  is("黒、赤十字襷、袖黄縦縞", "黒", "十字襷", "赤", "黒", "縦縞", "黄");
  is("緑、白二本輪、白袖赤一本輪", "緑", "二本輪", "白", "白", "一本輪", "赤");
  is("水色、赤玉霰、袖赤一本輪", "水色", "玉霰", "赤", "水色", "一本輪", "赤");
  is("青、桃襷、桃袖であるが、これは松本が初めて", "青", "襷", "桃", "桃", "無地", "青");
  is("黒、青袖、黄鋸歯形", "黒", "鋸歯形", "黄", "青", "無地", "黒");
  is("青、袖水色1本輪", "青", "無地", "青", "青", "一本輪", "水色");
  is("黄、黒山形二本輪、白袖赤一本輪", "黄", "山形", "黒", "白", "一本輪", "赤");
  assert.equal(silkOf("不明"), null); assert.equal(silkOf(undefined), null);
});
test("記録がない馬は仮の色だと分かり、同じ馬主の馬は同じ勝負服になる", () => {
  const a = natural({ name: "A", stable: 77 }), b = natural({ name: "B", stable: 77, coat: "芦毛" });
  assert.deepEqual(a.silk, b.silk); assert.deepEqual(a.guess, { coat: true, silk: true, trim: true }); assert.equal(b.coat, "芦毛"); assert.equal(b.guess.coat, false);
  for (let i = 0; i < 300; i++) { const n = natural({ name: `馬${i}`, stable: i }); assert.ok(n.coat in COATS && n.silk.body in BODY && n.silk.ink in COLORS && n.silk.ink !== n.silk.base); }
});
test("着せ替えは、変えた項目だけを上書きする", () => { const d = dressed({ name: "A", silk: "黒、赤襷" }, { coat: "白毛", silk: { base: "桃" } }); assert.equal(d.coat, "白毛"); assert.equal(d.silk.base, "桃"); assert.equal(d.silk.body, "襷"); assert.equal(d.own, true); });
