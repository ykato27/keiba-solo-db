import assert from "node:assert/strict";
import { test } from "node:test";
import { RaceDay, due, jst, parseOdds, parseRefs, postAt } from "./raceday.js";

console.log = () => {}; // 試す側の出力が、Nodeの試験の通信に混ざると、まれに「Unable to deserialize cloned data」で失敗する
const DAY = "2027-01-05", ID = (no) => `2027010506${String(no).padStart(2, "0")}`;
const row = (no, odds) => `<TR> <TD class="h"><FONT>1</FONT></TD><TD>${no}</TD><TD><A horseno="20240000${no}" bamei="X">X</A></TD><TD>C2</TD><TD>56.0</TD><TD>a<BR>b</TD><TD>a<BR>b</TD><TD>a<BR>b</TD><TD>a<BR>b</TD><TD>1</TD>\n<TD> <FONT color="#ff0000">${odds}</FONT> </TD>\n`;
const card = (post, asOf, odds) => `<TD>January 5, 2027, 1200m, Dirt, Post time ${post}</TD><TABLE><TR><TD>As of ${asOf}</TD></TR>${odds.map((o, i) => row(i + 1, o)).join("")}</TR></TABLE>`;
const list = (n) => Array.from({ length: n }, (_, i) => `displayRunning('SelectRunning', '20270105', '06', '01', '01', '${i + 1}')`).join("\n");

test("出馬表から、時刻と馬番ごとのオッズを読む。取消の馬は入れない", () => {
  assert.deepEqual(parseOdds(card("9:50", "9:20", ["2.4", "", "110.3"])), { asOf: "9:20", post: "9:50", odds: { 1: 2.4, 3: 110.3 } });
});
test("結果が出た後のページと、オッズのないページは使わない", () => {
  assert.equal(parseOdds(card("9:50", "9:20", ["2.4"]) + "PAY-OFF"), null); assert.equal(parseOdds(card("9:50", "9:20", ["", ""])), null); assert.equal(parseOdds("SYSTEM"), null);
});
test("一覧から、レースごとの番号を読む", () => assert.deepEqual(parseRefs(list(1))[ID(1)], { raceYmd: "20270105", raceJoCd: "06", raceKai: "01", raceHi: "01", raceNo: "01" }));
test("記録は始める時刻の順に並び、期限を過ぎた分は出てこない", () => {
  const post = postAt(DAY, "9:50"), plan = { races: [{ id: "a", post }] };
  assert.deepEqual(due(plan, {}, post - 31 * 60e3).map((d) => d.slot), ["t30", "t10", "t05"]);
  assert.deepEqual(due(plan, {}, post - 19 * 60e3).map((d) => d.slot), ["t10", "t05"]);
  assert.deepEqual(due(plan, { a: [{ slot: "t10" }] }, post - 9 * 60e3).map((d) => d.slot), ["t05"]);
  assert.deepEqual(due(plan, {}, post - 1 * 60e3), []);
});

// 時計を自分で進める、にせの保存場所と通信
function world({ start = "8:40", posts = ["9:50", "10:20"], answer = null, cards = true } = {}) {
  const w = { now: postAt(DAY, start), box: new Map(), alarm: null, calls: [], put: {} };
  const storage = { get: async (k) => structuredClone(w.box.get(k)), put: async (k, v) => void w.box.set(k, structuredClone(v)), delete: async (k) => w.box.delete(k), getAlarm: async () => w.alarm, setAlarm: async (t) => void (w.alarm = t),
    list: async ({ prefix }) => new Map([...w.box].filter(([k]) => k.startsWith(prefix))) };
  const env = { ASSETS: { fetch: async () => (cards ? Response.json(posts.map((time, i) => ({ id: ID(i + 1), time, asOf: "20:16" }))) : new Response("", { status: 404 })) }, STATE: { put: async (k, v) => void (w.put[k] = JSON.parse(v)) } };
  const net = async (url, init) => { const b = Object.fromEntries(init.body); w.calls.push([w.now, url.split("/").pop(), b.raceNo]); w.now += 200; if (answer) { const r = answer(b, w); if (r) return r; } return new Response(url.endsWith("raceSelect") ? list(posts.length) : card(posts[+b.raceNo - 1], jst(w.now).slice(11, 16), ["2.0", "3.5", "9.9"])); };
  w.day = new RaceDay({ storage }, env, { now: () => w.now, wait: async (ms) => void (w.now += ms), fetch: net });
  w.run = async (until = 500) => { while (w.alarm && until--) { w.now = Math.max(w.now, w.alarm); w.alarm = null; await w.day.alarm(); } };
  return w;
}
test("朝の合図から最後のレースまで動き、1日分を保存場所に置く", async () => {
  const w = world(); await w.day.fetch(new Request("https://x/start")); assert.equal(jst(w.alarm).slice(11, 16), "09:00"); await w.run();
  const kept = w.put[`odds/${DAY}`]; assert.equal(kept.stopped, undefined); assert.deepEqual(await (await w.day.fetch(new Request("https://x/state"))).json(), { day: DAY, due: 1, have: 1 });
  for (const id of [ID(1), ID(2)]) { assert.deepEqual(kept.log[id].map((s) => s.slot), ["t30", "t10", "t05"]); for (const s of kept.log[id]) { const left = (kept.posts[id] - s.at) / 60e3; assert.ok(left <= +s.slot.slice(1) && left > 2, `${s.slot} ${left}`); } }
  const seen = await (await w.day.fetch(new Request(`https://x/${DAY}`))).json(); assert.deepEqual(seen.races[ID(1)][2].odds, { 1: 2, 2: 3.5, 3: 9.9 });
});
test("取得は1件ずつで、必ず3秒以上空く。同じ時刻に発走が重なっても守る", async () => {
  const w = world({ posts: Array(6).fill("9:50") }); await w.day.fetch(new Request("https://x/start")); await w.run();
  assert.equal(w.calls.length, 1 + 18); for (let i = 1; i < w.calls.length; i++) assert.ok(w.calls[i][0] - w.calls[i - 1][0] >= 3000);
});
test("拒否されたら、その日の取得をやめ、そこまでの記録を残す", async () => {
  const w = world({ answer: (b, w) => (b.raceNo === "02" ? new Response("", { status: 403 }) : null) }); await w.day.fetch(new Request("https://x/start")); await w.run();
  assert.equal(w.calls.at(-1)[2], "02"); assert.equal(w.calls.filter((c) => c[2] === "02").length, 1); assert.match(w.put[`odds/${DAY}`].stopped, /403/); assert.equal(w.put[`odds/${DAY}`].log[ID(1)].length, 3); assert.equal(w.put[`odds/${DAY}`].log[ID(2)], undefined); assert.equal(w.alarm, null);
});
test("一時的な失敗は1回だけ取り直す", async () => {
  let n = 0; const w = world({ posts: ["9:50"], answer: (b) => (b.raceNo && n++ === 0 ? new Response("SYSTEM ERROR OCCURRED") : null) }); await w.day.fetch(new Request("https://x/start")); await w.run();
  assert.deepEqual(w.put[`odds/${DAY}`].log[ID(1)].map((s) => s.slot), ["t30", "t10", "t05"]); assert.equal(w.calls.length, 1 + 4);
});
test("発走時刻が変わったら、残りの記録を新しい時刻に合わせる", async () => {
  const w = world({ posts: ["9:50"], answer: (b) => (b.raceNo ? new Response(card("10:05", "9:20", ["2.0", "3.0"])) : null) }); await w.day.fetch(new Request("https://x/start")); await w.run();
  const { log, posts } = w.put[`odds/${DAY}`]; assert.equal(jst(posts[ID(1)]).slice(11, 16), "10:05"); assert.equal(Math.round((posts[ID(1)] - log[ID(1)].at(-1).at) / 60e3), 5);
});
test("開催のない日は、10時にやめて何も取らない", async () => { const w = world({ cards: false }); await w.day.fetch(new Request("https://x/start")); await w.run(); assert.equal(w.calls.length, 0); assert.equal(w.alarm, null); assert.deepEqual(w.put, {}); });
test("動いている途中の合図では、予定を二重にしない", async () => { const w = world(); await w.day.fetch(new Request("https://x/start")); const at = w.alarm; w.now += 5000; await w.day.fetch(new Request("https://x/start")); assert.equal(w.alarm, at); });
