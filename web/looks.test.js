import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { silkOf, natural, dressed, COATS, BODY, COLORS, FACES, MASKS, MANES, BROWS, WRAPS, TAILS, COLLARS } from "./looks.js";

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
test("写真で確かめた馬は、写真の装いだけを着け、仮の馬具を混ぜない", () => {
  for (let i = 0; i < 200; i++) { const k = natural({ name: `馬${i}`, coat: "栗毛" }, { look: { fore: "黄", hind: "黄" } }); assert.deepEqual([k.fore, k.hind, k.mask, k.roll, k.cups, k.face, k.tail], ["黄", "黄", "なし", "なし", "なし", "なし", "なし"]); assert.equal(k.guess.trim, false); }
});
test("芦毛は、写真がなければ馬齢で濃さを決める", () => { const of = (sexAge, look) => natural({ name: "A", coat: "芦毛", sexAge }, look && { look }).coat; assert.equal(of("牡3"), "黒っぽい芦毛"); assert.equal(of("牝5"), "芦毛"); assert.equal(of("セ7"), "白っぽい芦毛"); assert.equal(of("牡4", { coat: "黒っぽい芦毛" }), "黒っぽい芦毛"); });
test("騎手の姿は馬ではなく騎手に付き、女性騎手は名前で分かる", () => {
  const all = { mine: { fore: "赤" }, mate: { hair: "ボブ" } }, a = dressed({ name: "A", jockey: "Miku Kobayashi" }, all.mine, all.mate), b = dressed({ name: "B", jockey: "Miku Kobayashi" }, undefined, all.mate), c = natural({ name: "C", jockey: "Yutaka Take" });
  assert.equal(a.rider.body, "女性"); assert.equal(a.rider.hair, "ボブ"); assert.equal(b.rider.hair, "ボブ"); assert.equal(b.own, true); assert.equal(c.rider.body, "男性"); assert.deepEqual(natural({ name: "D", jockey: "Yutaka Take" }).rider, c.rider);
});
test("写真の記録（seen.json）は、選べる値だけでできている", () => {
  const dyes = ["なし", ...Object.keys(COLORS)], ok = { coat: Object.keys(COATS), face: Object.keys(FACES), eye: ["黒", "青"], mane: Object.keys(MANES), mask: Object.keys(MASKS), brow: Object.keys(BROWS), wrap: Object.keys(WRAPS), tail: Object.keys(TAILS), net: dyes, collar: Object.keys(COLLARS), nose: ["ふつう", "交差"] };
  for (const [name, v] of Object.entries(JSON.parse(fs.readFileSync(new URL("./seen.json", import.meta.url))))) { assert.match(v.on, /^20\d\d(-\d\d)?$/, name); assert.match(v.src, /^https:\/\/(commons\.wikimedia\.org|x\.com|www\.nikkansports\.com)\//, name); for (const [k, c] of Object.entries(v.look)) k === "socks" ? assert.ok(c.length === 4 && c.every((n) => n >= 0 && n < .6), name) : assert.ok((ok[k] ?? dyes).includes(c), `${name} の ${k}: ${c}`); }
});
test("いま選べる値は全部そのまま使い、知らない値と形の違う値は、もとの姿に戻す", async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {} }; const { ROOM } = await import("./dress.js"), h = { name: "A", jockey: "Miku Kobayashi", silk: "黒、赤襷" }, get = (o, key) => key.split(".").reduce((v, k) => v[k], o); let count = 0;
  for (const [, , , items] of ROOM) for (const it of items.filter((v) => !v.legs)) for (const [key, list] of [[it.k, it.pick ?? it.dye], ...(it.also ?? []).map(([k]) => [k, null])]) for (const v of list ? (Array.isArray(list) ? list : Object.keys(list)) : ["赤"]) { const [a, b] = key.split("."), look = dressed(h, a === "rider" ? undefined : b ? { [a]: { [b]: v } } : { [a]: v }, a === "rider" ? { [b]: v } : undefined); assert.equal(get(look, key), v, `${key} ${v}`); count++; }
  assert.ok(count > 300, `${count}`); const n = natural(h), d = dressed(h, { coat: "虹色", mask: "謎", socks: "x", fore: 3, silk: { base: "constructor" } }, { hair: "toString", skin: null }); for (const k of ["coat", "mask", "socks", "fore", "silk", "rider"]) assert.deepEqual(d[k], n[k], k); assert.deepEqual(dressed(h, { socks: [0, .3, 0, .5] }).socks, [0, .3, 0, .5]);
});
