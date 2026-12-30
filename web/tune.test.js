import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { board } from "./plan.js";

globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { STEP, choose, chosen, clue, dropOld, forget, hasOld, levelOf, pickers, pulls } = await import("./tune.js");
const cal = JSON.parse(fs.readFileSync(new URL("./cal.json", import.meta.url))), odds = [2.1, 4.5, 6.8, 9.9, 15.2], edge = [0, .3, -.2, 0, .1], none = odds.map(() => null);
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} と ${b}`), total = (a) => a.reduce((x, y) => x + y, 0);
const hs = ["A", "B", "C", "D", "E"].map((name, i) => ({ name, no: i + 1, jockey: i < 2 ? "J" : `K${i}` }));

test("補正がなければ、サイトの予想と同じになる", () => {
  assert.equal(pulls(hs, "中山", {}), null); const b = board(odds, cal, none, {}, edge, pulls(hs, "中山", {})); assert.equal(b.p, b.site); assert.equal(b.own, false);
});
test("馬と競馬場の補正は1頭に、騎手の補正はその騎手の全頭に効き、足し合わせる", () => {
  let all = choose("jockey3", hs[0], "中山", 1, {}); assert.deepEqual(pulls(hs, "中山", all), [STEP, STEP, 0, 0, 0]); assert.deepEqual(pulls(hs, "東京", all), [STEP, STEP, 0, 0, 0]);
  all = choose("horse3", hs[1], "中山", -1, all); all = choose("course", hs[2], "中山", 1, all); assert.deepEqual(pulls(hs, "中山", all), [STEP, 0, STEP, 0, 0]); assert.deepEqual(pulls(hs, "東京", all), [STEP, 0, 0, 0, 0]); assert.ok(chosen(hs, "中山", all));
  assert.deepEqual(choose("horse3", hs[1], "中山", 0, { horse3: { B: -1 } }), { horse3: {} }); assert.equal(levelOf({ horse3: { A: "x" } }, "horse3", hs[0], "中山"), 0); assert.equal(levelOf({ horse3: { A: 9 } }, "horse3", hs[0], "中山"), 1);
});
test("上げると下げるが打ち消し合っても、選んだことは分かる", () => { const all = { horse3: { A: 1 }, course: { "A/中山": -1 } }; assert.equal(pulls(hs, "中山", all), null); assert.ok(chosen(hs, "中山", all)); });
test("補正すると勝つ確率だけが動き、サイトの予想と配当の見込みは動かない", () => {
  const a = board(odds, cal, none, {}, edge), b = board(odds, cal, none, {}, edge, pulls(hs, "中山", choose("horse3", hs[2], "中山", 1, {})));
  near(total(b.p), 1); assert.ok(b.own && !b.typed); near(b.p[2] / b.p[0], a.p[2] / a.p[0] * Math.exp(STEP)); near(b.p[1] / b.p[0], a.p[1] / a.p[0]); assert.deepEqual(b.site, a.p);
  for (const k of a.prob.quinella.keys()) assert.equal(b.pay("quinella", k), a.pay("quinella", k));
});
test("自分の勝率は、補正より優先する", () => { const b = board(odds, cal, [.4, ...none.slice(1)], {}, edge, pulls(hs, "中山", choose("horse3", hs[0], "中山", 1, {}))); near(b.p[0], .4); near(total(b.p), 1); });
test("まとめて戻すのは、そのレースの馬と騎手と、その競馬場の分だけ", () => { const all = { horse3: { A: 1, Z: 1 }, jockey3: { J: -1, Q: 1 }, course: { "A/中山": 1, "A/東京": 1, "Z/中山": -1 } }; assert.deepEqual(forget(hs, "中山", all), { horse3: { Z: 1 }, jockey3: { Q: 1 }, course: { "A/東京": 1, "Z/中山": -1 } }); });
test("前の−5〜＋5の補正は、予想に入れず、本人が消すまで残す", () => {
  const all = { horse: { A: 5 }, jockey: { J: 3 }, pair: { "A/J": 1 } }; assert.equal(pulls(hs, "中山", all), null); assert.ok(hasOld(all) && !chosen(hs, "中山", all)); const next = choose("jockey3", hs[0], "中山", 1, all); assert.deepEqual(next.jockey, { J: 3 }); assert.deepEqual(dropOld(next), { jockey3: { J: 1 } }); assert.equal(hasOld(dropOld(next)), false);
});
test("手がかりは、近走と、この騎手と、この競馬場の成績", () => {
  const h = { jockey: "J", runs: [3, 1, 12].map((f) => [0, 0, 0, 0, 0, 0, 0, f]), rec: { course: [1, 0, 2, 3], all: [2, 1, 2, 10], jockey: [0, 1, 0, 1] } }, bare = { jockey: "J", runs: [], rec: { course: [0, 0, 0, 0], all: [0, 0, 0, 0], jockey: [0, 0, 0, 0] } };
  assert.equal(clue("horse3", h, "中山"), "近走の着順 3・1・12"); assert.equal(clue("jockey3", h, "中山"), "J、この馬で3着以内は2回中1回"); assert.equal(clue("course", h, "中山"), "3着以内は6回中3回、ほかの競馬場で9回中2回");
  assert.equal(clue("horse3", bare, "中山"), "走った記録はなし"); assert.equal(clue("jockey3", bare, "中山"), "J、この馬に乗った記録はなし"); assert.equal(clue("course", bare, "中山"), "走った記録はなし"); assert.equal(clue("course", {}, "中山"), "");
});
test("ボタンの名前は、馬と項目ごとに重ならない", () => { const ids = hs.flatMap((h) => [...pickers(h, "中山", {}).matchAll(/ id="(\w+)"/g)].map((m) => m[1])); assert.equal(ids.length, 45); assert.equal(new Set(ids).size, 45); });

test("騎手名がない馬は、騎手の補正を選べず、ほかの馬ともつながらない", () => {
  const h = { no: 1, name: "A", jockey: null }, all = { jockey3: { "": 1, null: 1 } }; assert.equal(pulls([h, { ...h, no: 2, jockey: "" }], "中山", all), null); assert.equal(choose("jockey3", h, "中山", 1, all), all); assert.ok(!pickers(h, "中山", {}).includes("jockey3"));
});

// 画面。レースは、これから走る日と、終わった日
globalThis.document ??= { addEventListener() {}, documentElement: { dataset: {} } };
const { context } = await import("./context.js"), { raceView } = await import("./race.js"), { picked } = await import("./desk.js");
const race = (more = {}) => ({ id: "209901040601", date: "2099-01-04", course: "中山", no: 1, time: "10:00", distance: 1600, surface: "芝", going: "良", asOf: "9:20", asOfDay: "2099-01-03", pay: {}, horses: [2, 4, 8, 16, 32, 64].map((o, i) => ({ no: i + 1, frame: i + 1, name: `H${i + 1}`, jockey: `J${i + 1}`, odds: o, edge: 0, runs: [], rec: { course: [0, 0, 0, 0], all: [0, 0, 0, 0], jockey: [0, 0, 0, 0] } })), ...more });
const M = () => ({ marks: {}, mine: {}, odds: null, real: {} }), draw = (view, r = race()) => raceView(context(r, { date: r.date }, cal, {}, M()), view), opened = (html) => [...html.matchAll(/data-tuning="(\d+)" open/g)].map((m) => +m[1]);
test("開いて見せるのは1頭。リンクの馬番、なければいちばん上。どの馬も閉じた状態も残す", () => {
  picked.horse = undefined; assert.deepEqual(opened(draw("tune")), [1]); assert.deepEqual(opened(draw("tune5")), [5]); assert.deepEqual(opened(draw("tune99")), [1]); assert.ok(draw("tune5").includes('aria-current="page">補正'));
  picked.horse = 3; assert.deepEqual(opened(draw("tune5")), [3]); picked.horse = null; assert.deepEqual(opened(draw("tune")), []); picked.horse = undefined;
});
test("地方の画面では、過去の成績が入っているとは書かない", () => { assert.ok(draw("tune").includes("騎手の成績、競馬場ごとの成績は、サイトの予想に入っています")); assert.ok(!draw("tune", race({ nar: true, course: "大井" })).includes("サイトの予想に入っています")); });
test("終わったレースには、補正が効かず、選ぶ所も出ない", () => {
  const was = globalThis.localStorage.getItem; globalThis.localStorage.getItem = (k) => (k === "tune" ? '{"horse3":{"H2":1}}' : null);
  const b = (r) => context(r, { date: r.date }, cal, {}, M()).b, old = race({ horses: race().horses.map((h, i) => ({ ...h, finish: i + 1 })) }); assert.notDeepEqual(b(race()).p, b(race()).site); assert.deepEqual(b(old).p, b(old).site); assert.ok(!draw("tune", old).includes("data-level")); globalThis.localStorage.getItem = was;
});
