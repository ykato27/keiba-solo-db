import test from "node:test";
import assert from "node:assert/strict";
import { TUNES, embed, watch, fanfareView, tuneFor, prelude, roomy, seen } from "./fanfare.js";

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
  // 専用の曲は、開く競馬場が変わっても同じ
  for (const c of ["京都", "中京"]) assert.equal(at(c, "OP", { song: "栗東ステークス" }), "栗東ステークス"); assert.equal(at("中京", "OP", { song: "名鉄杯" }), "名鉄杯");
  // 中京と小倉だけを関西で開く日は、中京が関西の主場になる
  const main = (course, cloth, here) => tuneFor({ course, cloth }, here)?.name; assert.equal(main("中京", "G3", ["中山", "中京", "小倉"]), "京都・阪神 重賞"); assert.equal(main("中京", "一般", ["東京", "中京", "小倉"]), "京都・阪神 一般"); assert.equal(main("小倉", "G3", ["中山", "中京", "小倉"]), "中京・小倉 重賞"); assert.equal(main("中京", "G3", ["京都", "中京", "小倉"]), "中京・小倉 重賞"); assert.equal(main("中京", "G3", ["新潟", "札幌", "中京"]), "中京・小倉 重賞");
  // 合う曲がない組み合わせは、別の曲で代わりにしない
  for (const r of [{ course: "札幌", cloth: "G1" }, { course: "東京", cloth: "知らない格" }, { course: "大井", cloth: "一般", nar: true }, { course: "大井", cloth: "一般" }]) assert.equal(tuneFor(r), null);
  for (const c of ["札幌", "函館", "福島", "新潟", "東京", "中山", "中京", "京都", "阪神", "小倉"]) for (const g of ["一般", "特別", "OP", "G3", "G2"]) assert.ok(at(c, g), `${c}${g}`);
});
test("置き場所は、3Dの大きさで決める", () => { for (const [w, h] of [[1068, 430], [788, 320], [718, 320]]) assert.ok(roomy(w, h)); for (const [w, h] of [[390, 358], [667, 178]]) assert.ok(!roomy(w, h)); const r = { left: 0, right: 200, top: 100, bottom: 300, width: 200, height: 200 }; assert.equal(seen(r, 0, 600, 390), 1); assert.equal(seen(r, 0, 200, 390), .5); assert.equal(seen(r, 0, 90, 390), 0); });
test("再生画面は見えてから入れ、始まりと終わりを知らせ、終わると片付ける", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] }); const was = { document: globalThis.document, location: globalThis.location, add: globalThis.addEventListener, remove: globalThis.removeEventListener }; let hear = null; const sent = [];
  const node = (tag) => ({ tag, contentWindow: { postMessage: (v) => sent.push(JSON.parse(v)) }, setAttribute() {}, replaceWith(f) { box.kids = box.kids.map((k) => (k === this ? f : k)); } }), box = { hidden: true, isConnected: true, kids: [], replaceChildren(...k) { this.kids = k; } }, films = () => box.kids.filter((k) => k.tag === "iframe").length;
  Object.assign(globalThis, { document: { createElement: node }, location: { origin: "http://x" }, addEventListener: (_, f) => (hear = f), removeEventListener: () => (hear = null) });
  try {
    const log = [], open = (seat) => prelude(box, TUNES[0], 80, { begin: (on) => log.push(on), done: () => log.push("発走"), seat }), tell = (m) => hear({ source: box.kids[0].contentWindow, origin: "https://www.youtube-nocookie.com", data: JSON.stringify(m) }), state = (s) => tell({ event: "infoDelivery", info: { playerState: s } });
    open((e) => (assert.equal(films(), 0), assert.equal(e.className, "film"), 1)); assert.equal(films(), 1); state(-1); state(1); state(2); state(1); state(0); assert.deepEqual(log, [true, false, true, "発走"]); assert.equal(films(), 0); assert.ok(box.hidden && !hear);
    log.length = 0; open(() => .4); assert.equal(films(), 0); await null; assert.deepEqual(log, ["発走"]); // 見えない所では鳴らさない
    log.length = 0; const s = open(() => 1); state(-1); s.volume(0); assert.ok(sent.some((v) => v.func === "mute")); s.volume(60); assert.ok(sent.some((v) => v.func === "unMute")); tell({ event: "onError" }); assert.deepEqual(log, ["発走"]);
    log.length = 0; open(() => 1); t.mock.timers.tick((TUNES[0].end - TUNES[0].start) * 1000 + 6001); assert.deepEqual(log, ["発走"]); log.length = 0; open(() => 1).close(); t.mock.timers.tick(2e5); assert.deepEqual(log, []);
  } finally { Object.assign(globalThis, { document: was.document, location: was.location, addEventListener: was.add, removeEventListener: was.remove }); }
});
