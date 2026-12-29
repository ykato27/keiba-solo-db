import test from "node:test";
import assert from "node:assert/strict";
import { TUNES, embed, watch, fanfareView, tuneFor } from "./fanfare.js";

test("曲は動画の順に並び、どれも5秒以上あって、次の曲と重ならない", () => {
  for (const id of new Set(TUNES.filter((t) => t.end).map((t) => t.id))) { const list = TUNES.filter((t) => t.id === id); list.forEach((t, i) => { assert.ok(t.end - t.start >= 5 && t.end - t.start <= 60, `${t.name} ${t.start}〜${t.end}`); if (i) assert.equal(list[i - 1].end, t.start, t.name); }); }
  assert.equal(new Set(TUNES.map((t) => t.key)).size, TUNES.length); assert.equal(new Set(TUNES.map((t) => t.name)).size, TUNES.length);
});
test("再生先は、許しているYouTubeの再生画面だけで、その曲の区間だけを流す", () => {
  for (const t of TUNES) { assert.match(t.id, /^[\w-]{11}$/); assert.ok(embed(t).startsWith(`https://www.youtube-nocookie.com/embed/${t.id}?`)); assert.ok(t.by && t.title); }
  const g1 = TUNES.find((t) => t.name === "東京・中山 G1（新潟も）"); assert.match(embed(g1), /&start=164&end=189$/); assert.match(watch(g1), /&t=164s$/);
  assert.doesNotMatch(embed(TUNES.find((t) => t.key === "live0")), /start|end=/);
});
test("画面にすべての曲が出る。中で再生できない場所では、リンクにする", () => {
  assert.equal(fanfareView(true).match(/data-tune=/g).length, TUNES.length);
  const out = fanfareView(false); assert.doesNotMatch(out, /data-tune|data-player/); assert.equal(out.match(/youtube\.com\/watch/g).length, TUNES.length);
});
test("レースの格と競馬場に合う曲を選ぶ", () => {
  const at = (course, cloth, more = {}) => tuneFor({ course, cloth, ...more })?.name;
  assert.equal(at("小倉", "一般"), "中京・小倉 一般"); assert.equal(at("福島", "特別"), "新潟・福島 特別"); assert.equal(at("京都", "OP"), "京都・阪神 特別"); assert.equal(at("札幌", "G2"), "札幌・函館 重賞");
  for (const c of ["G1", "クラシック", "ダービー"]) assert.equal(at("東京", c), "東京・中山 G1（新潟も）"); assert.equal(at("中京", "G1"), "京都・阪神 G1（中京も）"); assert.equal(at("新潟", "G1"), "東京・中山 G1（新潟も）");
  assert.equal(at("中山", undefined, { video: "x", name: "有馬記念" }), "東京・中山 G1（新潟も）"); assert.equal(at("京都", "G1", { title: "宝塚記念" }), "宝塚記念"); assert.equal(at("阪神", undefined, { video: "x", name: "宝塚記念" }), "宝塚記念");
  for (const c of ["札幌", "函館", "福島", "新潟", "東京", "中山", "中京", "京都", "阪神", "小倉"]) for (const g of ["一般", "特別", "OP", "G3", "G2"]) assert.ok(at(c, g), `${c}${g}`);
});
