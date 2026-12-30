import assert from "node:assert/strict";
import { test } from "node:test";
import { GAP, NarDay, parseDay } from "./narday.js";
import { jst, postAt } from "./raceday.js";
import { pack } from "./zip.test.js";

console.log = () => {}; // 試す側の出力が、Nodeの試験の通信に混ざると、まれに「Unable to deserialize cloned data」で失敗する
const DAY = "2027-01-05", ID = (n, c = "44") => `20270105${c}${String(n).padStart(2, "0")}`;
const csv = (rows) => "\ufeff競馬場,競走年月日,レース番号,賭式,番号1,番号2,番号3,オッズ,オッズ（最大）,人気\n" + rows.map((r) => r.join(",")).join("\n");
const race = (course, no, odds = "2.4") => [[course, "20270105", no, "単勝", 1, "", "", odds, "", 1], [course, "20270105", no, "単勝", 2, "", "", "0.0", "", ""], [course, "20270105", no, "馬複", 12, 3, "", "15.5", "", 4], [course, "20270105", no, "３連単", 12, 3, 1, "99.9", "", 9], [course, "20270105", no, "複勝", 1, "", "", "1.1", "1.5", 1]];
test("頼んだレースだけを読み、ばんえい・別の日・値のない馬は入れない", () => {
  const text = csv([...race("大井", 1), ...race("帯広ば", 1), ...race("川崎", 2), ["大井", "20270104", 1, "単勝", 5, "", "", "9.9", "", 1]]), got = parseDay(text, DAY, new Set([ID(1)]));
  assert.deepEqual(got, { [ID(1)]: { win: { 1: 2.4 }, pool: { place: { 1: 1.1 }, quinella: { "3-12": 15.5 }, trifecta: { "12-3-1": 99.9 } } } });
});
function world(times, answer) {
  const w = { now: postAt(DAY, "7:00"), box: new Map(), alarm: null, calls: [], put: {} }, clone = structuredClone;
  const storage = { get: async (k) => clone(w.box.get(k)), put: async (k, v) => void w.box.set(k, clone(v)), delete: async (k) => w.box.delete(k), getAlarm: async () => w.alarm, setAlarm: async (t) => void (w.alarm = t), list: async ({ prefix }) => new Map([...w.box].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, clone(v)])) };
  const env = { ASSETS: { fetch: async () => (times.length ? Response.json(times.map((time, i) => ({ id: ID(i + 1), time }))) : new Response("", { status: 404 })) }, STATE: { put: async (k, v) => void (w.put[k] = JSON.parse(v)) } };
  const net = async () => { w.calls.push(w.now); w.now += 1500; return answer?.(w) || new Response(pack({ "20270105_odds.csv": csv(times.flatMap((_, i) => race("大井", i + 1))) })); };
  w.day = new NarDay({ storage }, env, { now: () => w.now, fetch: net }); w.run = async () => { for (let n = 0; w.alarm && n < 900; n++) { w.now = Math.max(w.now, w.alarm); w.alarm = null; await w.day.alarm(); } }; return w;
}
test("2分に1回を守りながら、どのレースも3回分を決めた時刻の中で残す", async () => {
  const w = world(["14:20", "14:25", "14:50", "15:20", "15:22", "20:50"]); await w.day.fetch(new Request("https://x/start")); await w.run(); const kept = w.put[`nar-odds/${DAY}`];
  assert.ok(w.calls[0] < postAt(DAY, "7:05"), "朝の1回目"); for (let i = 1; i < w.calls.length; i++) assert.ok(w.calls[i] - w.calls[i - 1] >= GAP && GAP >= 120e3); assert.equal(Object.keys(kept.log).length, 6);
  for (const [id, shots] of Object.entries(kept.log)) { assert.deepEqual(shots.map((s) => s.slot), ["t30", "t10", "t05"]); for (const s of shots) { const left = (kept.posts[id] - s.at) / 60e3; assert.ok(left <= +s.slot.slice(1) && left > 1.9, `${id} ${s.slot} ${left}`); } }
  const all = await (await w.day.fetch(new Request(`https://x/${DAY}`))).json(); assert.equal(all.races[ID(1)].odds[1], 2.4); assert.match(all.races[ID(1)].asOf, /^14:1[5-9]$/); assert.equal(all.races[ID(1)].share, null); // この作りものには、馬単などがない
  w.now = postAt(DAY, "21:00"); assert.deepEqual(await (await w.day.fetch(new Request("https://x/state"))).json(), { day: DAY, due: 6, have: 6 }); w.now += 864e5; assert.deepEqual(await (await w.day.fetch(new Request("https://x/state"))).json(), {});
  const one = await (await w.day.fetch(new Request(`https://x/${DAY}/${ID(1)}`))).json(); assert.equal(one.shots[0].pool.quinella["3-12"], 15.5);
});
test("断られたら、その日はやめて、そこまでを残す", async () => { const w = world(["14:20", "15:20"], (w) => (w.calls.length === 4 ? new Response("", { status: 429 }) : null)); await w.day.fetch(new Request("https://x/start")); await w.run(); assert.equal(w.calls.length, 4); assert.match(w.put[`nar-odds/${DAY}`].stopped, /429/); assert.equal(w.alarm, null); });
test("混み合いの画面が返っても、2分空けて取り直す", async () => { const w = world(["14:20"], (w) => (w.calls.length === 1 ? new Response("<html>") : null)); await w.day.fetch(new Request("https://x/start")); await w.run(); assert.deepEqual(w.put[`nar-odds/${DAY}`].log[ID(1)].map((s) => s.slot), ["t30", "t10", "t05"]); });
test("開催のない日は、昼にやめる", async () => { const w = world([]); await w.day.fetch(new Request("https://x/start")); await w.run(); assert.equal(w.calls.length, 0); assert.ok(+jst(w.now).slice(11, 13) <= 12); });
