import assert from "node:assert/strict";
import { test } from "node:test";
import { voiceOf, voiceView } from "./voices.js";
const r = { id: "202702210511", date: "2027-02-21", horses: ["Gold Dream", "King's Best", "Copano Rickey", "Moanin"].map((name, i) => ({ name, no: i + 1 })) };
const page = (day, names) => ({ url: "https://japanracing.jp/_news2027/270219-02.html", day, horses: Object.fromEntries(names.map((n) => [n, { good: `${n}は好調です。`, worry: "" }])) });

test("記事の馬がそろうレースとだけ結び付ける。記号や大文字の違いは問わない", () => {
  const v = voiceOf(r, [page("2027-02-19", ["GOLD DREAM", "King’s Best", "Moanin"])]); assert.deepEqual([...v.said.keys()], [1, 2, 4]); assert.match(v.said.get(1).good, /好調/);
  assert.equal(voiceOf(r, [page("2027-02-19", ["Gold Dream", "Moanin"])]), null); assert.equal(voiceOf(r, [page("2027-02-19", ["Gold Dream", "Moanin", "King's Best", "A", "B", "C", "D"])]), null);
});
test("レースより後や、何日も前の記事は使わない", () => { for (const day of ["2027-02-22", "2027-02-10"]) assert.equal(voiceOf(r, [page(day, ["Gold Dream", "King's Best", "Moanin"])]), null); });
test("要点は文字として出し、元の記事のほかへはリンクしない。馬ごとに補正へつなぐ", () => {
  const r2 = { ...r, asOf: "8:40" }, hs = r.horses.map((h) => ({ ...h, frame: 1, jockey: "J" })), x = (url, good) => ({ r: r2, hs, base: "#race-2027-02-21-1", b: { site: [.1, .4, .3, .2], p: [.1, .4, .3, .2] }, voice: { url, said: new Map([[1, { good, worry: "" }], [2, { good: "", worry: "距離が心配です。" }]]) } });
  const html = voiceView(x("https://japanracing.jp/a.html", "<img src=x>")); assert.ok(!html.includes("<img")); assert.match(html, /元の記事/); assert.ok(html.indexOf("-tune2") < html.indexOf("-tune1")); assert.ok(!html.includes("-tune3"));
  const over = voiceView({ ...x("https://japanracing.jp/a.html", "好調です。"), r: { ...r2, horses: r.horses.map((h) => ({ ...h, finish: h.no })) } }); assert.match(over, /好調です/); assert.ok(!over.includes("-tune")); assert.equal(voiceOf(r, [{ url: "x", day: "2027-02-19" }]), null);
  assert.ok(!voiceView(x("javascript:alert(1)", "a")).includes("javascript")); assert.match(voiceView({ r, hs, b: x("", "").b }), /ありません/);
});
