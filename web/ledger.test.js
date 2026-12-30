import assert from "node:assert/strict";
import { test } from "node:test";
const kept = new Map(); globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
const cal = { b: 1, l2: 1, l3: 1 }, DAY = "2027-01-04", before = new Date(`${DAY}T09:00`), after = new Date(`${DAY}T10:30`), day = { date: DAY };
const race = (more = {}) => ({ id: "202701040601", date: DAY, course: "中山", no: 1, time: "10:00", distance: 1600, surface: "芝", going: "良", asOf: "9:20", asOfDay: "2027-01-03", pay: {}, horses: [2, 4, 8, 16, 32, 64].map((o, i) => ({ no: i + 1, frame: i + 1, name: `H${i + 1}`, jockey: `J${i + 1}`, odds: o, edge: 0 })), ...more });
const ended = (order) => race({ asOf: undefined, horses: race().horses.map((h, i) => ({ ...h, ...(order[i] ? { finish: order[i] } : {}) })) });
const files = {}; globalThis.fetch = async (path) => { const f = /^data\/(.*)\.json$/.exec(path)?.[1]; return f in files ? { ok: true, json: async () => structuredClone(files[f]) } : { ok: false, status: 404 }; };
const L = await import("./ledger.js"), read = () => JSON.parse(kept.get("ledger") ?? "{}"), tune = (v) => kept.set("tune", JSON.stringify(v)), near = (a, b, e = 1e-4) => assert.ok(Math.abs(a - b) < e, `${a} と ${b}`);

test("補正が付いたレースだけを、同じオッズの2つの予想の組で残す", () => {
  L.jot([race()], day, cal, before); assert.deepEqual(read(), {});
  tune({ course: { "H2/中山": 1 } }); L.jot([race()], day, cal, before); const k = read()["202701040601"]; assert.deepEqual([k.by, k.area, k.day, k.place, k.on, k.at], ["three", "race", DAY, "中山1R", "2027-01-03", "9:20"]);
  for (const j of [0, 1]) near(Object.values(k.p).reduce((a, q) => a + q[j], 0), 1); near(k.p[2][1] / k.p[1][1] / (k.p[2][0] / k.p[1][0]), Math.exp(.2));
});
test("自分で入れたオッズと勝率は、残す予想に入らない", async () => {
  const { note } = await import("./desk.js"), was = kept.get("ledger"); Object.assign(note("202701040601"), { odds: { 1: 50, 2: 50, 3: 50, 4: 50, 5: 50, 6: 1.1 }, mine: { 6: 90 } }); L.jot([race()], day, cal, before); assert.equal(kept.get("ledger"), was);
});
test("発走前は最後の値に入れ替わり、補正を外すと消える", () => {
  tune({ course: { "H2/中山": -1 } }); L.jot([race({ asOf: "9:50", asOfDay: DAY })], day, cal, before); const k = read()["202701040601"]; assert.equal(k.at, "9:50"); assert.ok(k.p[2][1] < k.p[2][0]);
  tune({}); L.jot([race()], day, cal, before); assert.deepEqual(read(), {});
});
test("発走時刻を過ぎたら、残さず、書き換えず、消さない", () => {
  tune({ course: { "H2/中山": 1 } }); L.jot([race()], day, cal, new Date(`${DAY}T10:00`)); assert.deepEqual(read(), {});
  L.jot([race()], day, cal, before); const was = kept.get("ledger"); tune({ course: { "H2/中山": -1 } }); L.jot([race()], day, cal, after); tune({}); L.jot([race()], day, cal, after); assert.equal(kept.get("ledger"), was);
  tune({ course: { "H1/中山": 1 } }); L.jot([ended([1, 2, 3, 4, 5, 6])], day, cal, before); assert.equal(kept.get("ledger"), was); assert.match(L.keptLine(race(), after), /発走前に残した予想（.*）で採点します/);
});
test("勝ち馬に付けた確率の比で採点する。取り消した馬の分は、両方から除く", () => {
  const k = { p: { 1: [.5, .4], 2: [.25, .35], 3: [.25, .25] } }, r = (...f) => ({ horses: f.map((finish, i) => ({ no: i + 1, frame: 1, name: `H${i + 1}`, ...(finish ? { finish } : {}) })) });
  assert.equal(L.judge(r(0, 0, 0), k), null); const a = L.judge(r(2, 1, 3), k); near(a.ratio, 1.4); assert.deepEqual([a.site, a.mine, a.win.no], [.25, .35, 2]); assert.deepEqual(a.hit, [false, false]);
  const b = L.judge(r(0, 1, 2), k); near(b.site, .5); near(b.mine, .35 / .6); near(b.ratio, .35 / .6 / .5); assert.deepEqual(b.hit, [true, true]);
  near(L.judge(r(1, 1, 3), k).ratio, (.8 + 1.4) / 2); assert.deepEqual(L.judge(r(2, 3, 4, 1), k), { out: true });
});
test("結果が入ったら採点して残し、あとからデータが消えても成績は変わらない", async () => {
  await L.close(after); assert.equal(read()["202701040601"].res, undefined); assert.match(L.ledgerView(after), /結果を待っているのは1レース/);
  files[`day-${DAY}`] = [ended([2, 1, 3, 4, 5, 6])]; const U = await import("./util.js"); assert.ok(U.load); await new Promise((ok) => setTimeout(ok, 5));
  // 1回目に読めなかった結果は、覚えずに取り直す
  await L.close(after); const k = read()["202701040601"]; assert.ok(k.res.ratio > 1); assert.equal(k.p, undefined); delete files[`day-${DAY}`]; await L.close(after); assert.deepEqual(read()["202701040601"], k);
  const html = L.ledgerView(after); assert.match(html, /1レースあたり平均で/); assert.match(html, /まだ、どちらが当たるとは言えません/); assert.match(html, /中山1R/);
});
test("比の積が先に届いた方を判定にし、そのあとは変えない", () => {
  const row = (i, ratio) => [`r${i}`, { by: "course", area: "race", day: `2027-02-${String(i + 1).padStart(2, "0")}`, time: "10:00", place: "中山1R", on: "", at: "", res: { ratio, site: .1, mine: .1, hit: [i % 2 === 0, true], win: { no: 1, frame: 1, name: "H" } } }];
  const t = (...v) => L.total(Object.fromEntries(v.map((q, i) => row(i, q)).reverse())); assert.equal(t(2, 3).call, null); near(t(2, 3).ratio, 6); assert.equal(t(5, 5, .001).call, "mine"); assert.equal(t(.2, .2, 1000).call, "site"); assert.deepEqual(t(2, 2, 2).hits, [2, 3]);
  assert.equal(L.total({ a: { by: "course", area: "race", day: DAY, time: "10:00", res: { out: true } } }).done.length, 0);
});
test("控えから戻すとき、形の違う記録は受け取らない", () => {
  assert.ok(L.ledgerOk(read())); const k = { area: "race", day: DAY, time: "10:00", place: "中山1R", on: DAY, at: "9:20", p: { 1: [.5, .6] } }; assert.ok(L.ledgerOk({ a: k }));
  for (const bad of [{ area: "x" }, { day: "a" }, { p: null }, { p: { 1: [2, .1] } }, { res: { ratio: -1 } }, { place: 3 }]) assert.equal(L.ledgerOk({ a: { ...k, ...bad } }), false);
});
test("前の補正の予想は、発走前のレースなら外し、発走したレースなら残す", () => {
  kept.clear(); tune({ jockey: { J1: 5 } }); const { by, ...old } = { by: "course", area: "race", day: DAY, time: "10:00", place: "中山1R", on: DAY, at: "9:20", p: { 1: [.5, .6], 2: [.5, .4] } }; kept.set("ledger", JSON.stringify({ "202701040601": old }));
  L.jot([race()], day, cal, after); assert.deepEqual(read(), { "202701040601": old }); L.jot([race()], day, cal, before); assert.deepEqual(read(), {}); assert.ok(kept.get("tune").includes("J1"));
});
test("前の補正の記録は消さず、いまの成績には混ぜない", () => {
  const row = (by, ratio, day) => ({ ...(by && { by }), area: "race", day, time: "10:00", place: "中山1R", on: day, at: "9:20", res: { ratio, site: .1, mine: .1, hit: [true, false], win: { no: 1, frame: 1, name: "H" } } }), all = { a: row(null, 30, "2027-01-01"), b: row("course", 1.1, "2027-01-02") };
  assert.equal(L.total(all).call, null); assert.equal(L.total(all).done.length, 1); assert.equal(L.total(all, true).done.length, 1); near(L.total({ ...all, c: row("three", 2, "2027-01-03") }).ratio, 2.2); assert.ok(L.ledgerOk(all)); assert.equal(L.ledgerOk({ a: row("x", 1, "2027-01-01") }), false);
  kept.set("ledger", JSON.stringify(all)); assert.match(L.ledgerView(after), /以前の、数字で付けた補正は1レースで採点し、自分の的中は0、サイトの的中は1/);
});
