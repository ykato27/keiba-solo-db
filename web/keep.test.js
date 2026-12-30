import test from "node:test";
import assert from "node:assert/strict";
import { Paper } from "../server/paper.js";
const shelf = new Map(); globalThis.localStorage = { getItem: (k) => shelf.get(k) ?? null, setItem: (k, v) => void shelf.set(k, String(v)), removeItem: (k) => shelf.delete(k) };
const { merge, plan } = await import("./keep.js"), { markOf } = await import("./mark.js"), J = JSON.stringify, fan = (...v) => J(Object.fromEntries(v.map((k) => [k, { since: "2027-01-01" }])));
const server = () => { const m = new Map(), p = new Paper({ storage: { get: async (k) => m.get(k), put: async (k, v) => void m.set(k, v) } }, {}); return { m, who: "a", async fetch(u, o = {}) { if (o.method === "PUT" && o.headers["X-Who"] !== this.who) return Response.json({ who: this.who }, { status: 409 }); const r = await p.fetch(new Request("https://x/kept", { method: o.method ?? "GET", body: o.body })); return o.method ? r : Response.json({ who: this.who, ...(await r.json()) }); } }; };
let turn = 0; const device = async (s, had = {}) => { shelf.clear(); for (const [k, v] of Object.entries(had)) shelf.set(k, v); globalThis.fetch = (u, o) => s.fetch(u, o); return import(`./keep.js?${++turn}`); }, save = () => Object.fromEntries(shelf);
test("控えの行き先を決める。端末だけが変わったら送り、サーバーだけが変わったら受け取る", () => {
  const [a, b, c] = ["{}", '{"a":1}', '{"b":1}'], m = markOf; assert.equal(plan(a, a, undefined), "same"); assert.equal(plan("", b, m(b)), "take"); assert.equal(plan(b, "", undefined), "send"); assert.equal(plan(b, a, m(a)), "send"); assert.equal(plan(a, b, m(a)), "take"); assert.equal(plan(b, c, m(a)), "both"); assert.equal(plan(b, c, undefined), "both");
});
test("両方が変わっていたら、どちらの記録も失わない", () => {
  assert.deepEqual(Object.keys(JSON.parse(merge("fans", fan("甲"), fan("乙")))).sort(), ["乙", "甲"].sort()); const q = (n) => J({ d: { ids: [], picks: Array(n).fill(1) } }); assert.equal(JSON.parse(merge("quiz", q(2), q(5))).d.picks.length, 5); assert.equal(JSON.parse(merge("quiz", q(5), q(2))).d.picks.length, 5);
  assert.deepEqual(JSON.parse(merge("tune", J({ horse3: { a: 1 } }), J({ horse3: { a: -1, b: 1 }, course: { c: 1 } }))), { horse3: { a: 1, b: 1 }, course: { c: 1 } }); assert.equal(merge("fans", "壊れた", fan("甲")), fan("甲"));
});
test("記録が消えた端末に戻り、収支は送らない。外した推し馬は、ほかの端末でも外れる", async () => {
  const s = server(), a = await device(s, { fans: fan("甲", "乙"), wallet: J({ limit: 5000, bets: [] }) }); assert.equal(await a.meet(), false); await a.sendKept(); assert.deepEqual([...s.m.keys()], ["kept:fans"]); const first = save();
  const b = await device(s); assert.equal(await b.meet(), true); assert.equal(shelf.get("fans"), fan("甲", "乙")); assert.equal(shelf.has("wallet"), false); shelf.set("fans", fan("甲")); await b.sendKept();
  const again = await device(s, first); await again.meet(); assert.equal(shelf.get("fans"), fan("甲")); shelf.set("fans", "{}"); await again.sendKept(); const c = await device(s); await c.meet(); assert.equal(shelf.get("fans"), "{}");
});
test("2台で同時に変えても、後から送った端末が、先の記録を消さない", async () => {
  const s = server(), a = await device(s); await a.meet(); const other = await s.fetch("kept", { method: "PUT", headers: { "X-Who": "a" }, body: J({ k: "fans", text: fan("乙"), was: "" }) }); assert.equal(other.status, 200);
  shelf.set("fans", fan("甲")); await a.sendKept(); await a.sendKept(); assert.deepEqual(Object.keys(JSON.parse(s.m.get("kept:fans"))).sort(), ["乙", "甲"].sort());
});
test("同じ端末で別の合言葉に入り直しても、前の人の記録を混ぜない。読めないうちは送らない", async () => {
  const s = server(), a = await device(s, { fans: fan("甲") }); await a.meet(); await a.sendKept(); const had = save(), t = server(); t.who = "b"; const b = await device(t, had); await b.meet(); await b.sendKept(); assert.equal(t.m.size, 0);
  const c = await device(s, { fans: fan("丙") }); globalThis.fetch = async () => new Response("", { status: 502 }); await c.meet(); globalThis.fetch = (u, o) => s.fetch(u, o); await c.sendKept(); assert.equal(s.m.get("kept:fans"), fan("甲"));
});
test("控えに入れるのは決めた記録だけで、形の違うものは受け取らない", async () => {
  const s = server(), put = async (k, text) => (await s.fetch("kept", { method: "PUT", headers: { "X-Who": "a" }, body: J({ k, text, was: "" }) })).status; for (const [k, t] of [["wallet", "{}"], ["notes", "{}"], ["fans", "[]"], ["fans", "x"], ["fans", `{"a":"${"x".repeat(200001)}"}`]]) assert.equal(await put(k, t), 400); assert.equal(s.m.size, 0);
});
test("端末がいっぱいで受け取れないとき、古い記録でサーバーの分を消さない", async () => {
  const s = server(), a = await device(s, { fans: fan("甲") }); await a.meet(); await a.sendKept(); const old = save(), b = await device(s, old); await b.meet(); shelf.set("fans", fan("甲", "乙", "丙")); await b.sendKept();
  const c = await device(s, old), set = localStorage.setItem; localStorage.setItem = (k, v) => { if (k === "fans") throw new Error("いっぱい"); set(k, v); }; await c.meet(); await c.sendKept(); await c.sendKept(); localStorage.setItem = set; assert.equal(s.m.get("kept:fans"), fan("甲", "乙", "丙"));
});
test("別の合言葉の記録がある端末では控えず、そう知らせる。本人が押したら、いまの合言葉の記録に合わせる", async () => {
  const s = server(), a = await device(s, { fans: fan("甲") }); await a.meet(); await a.sendKept(); const had = save(), t = server(); t.who = "b"; const b = await device(t, had); assert.equal(await b.meet(), true); assert.equal(b.heldBack(), true); assert.equal(await b.meet(), false); assert.equal(t.m.size, 0);
  assert.equal(await b.claim(), true); assert.equal(b.heldBack(), false); assert.equal(t.m.get("kept:fans"), fan("甲")); const back = await device(s, had); await back.meet(); assert.equal(back.heldBack(), false);
});
test("腕だめしは、ほかの端末から届いた分を、前に選んだ記録で消さない", async () => {
  shelf.clear(); const D = await import("./duel.js"), early = new Date("2027-01-04T08:00"), day = "2027-01-04"; D.pick(day, "race", "r1", "15:00", 1, 1, 1, early); const v = JSON.parse(shelf.get("duel")); v[day].picks.r2 = { area: "race", no: 2, ours: 1, crowd: 1 }; shelf.set("duel", J(v));
  D.pick(day, "race", "r3", "15:00", 3, 1, 1, early); assert.deepEqual(Object.keys(JSON.parse(shelf.get("duel"))[day].picks).sort(), ["r1", "r2", "r3"]);
});
test("切り替えの途中で通信できなければ、だれの記録かの印を残す", async () => {
  const s = server(), a = await device(s, { fans: fan("甲") }); await a.meet(); await a.sendKept(); const t = server(); t.who = "b"; const b = await device(t, save()); await b.meet(); globalThis.fetch = async () => new Response("", { status: 502 }); assert.equal(await b.claim(), false); assert.equal(b.heldBack(), true); assert.equal(JSON.parse(shelf.get("kept")).who, "a");
});
test("送る途中でほかの端末の分が届き、端末がいっぱいで受け取れなくても、サーバーの分を消さない", async () => {
  const s = server(), a = await device(s, { fans: fan("甲") }); await a.meet(); await a.sendKept(); s.m.set("kept:fans", fan("甲", "乙")); shelf.set("fans", fan("甲", "丙")); const set = localStorage.setItem; localStorage.setItem = (k, v) => { if (k === "fans") throw new Error("いっぱい"); set(k, v); }; await a.sendKept(); await a.sendKept(); localStorage.setItem = set; assert.equal(s.m.get("kept:fans"), fan("甲", "乙"));
});
