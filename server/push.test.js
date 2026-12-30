import assert from "node:assert/strict";
import { test } from "node:test";
import { Paper } from "./paper.js";
import { endpointOf } from "./push.js";
const FCM = "https://fcm.googleapis.com/fcm/send/abc", APPLE = "https://web.push.apple.com/QK1", bytes = (t) => Uint8Array.from(atob(t.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
function world(net = async () => new Response(null, { status: 201 })) { const m = new Map(), sent = [], box = { get: async (k) => structuredClone(m.get(k)), put: async (k, v) => void m.set(k, structuredClone(v)) }, p = new Paper({ storage: box }, {}, { now: () => Date.parse("2027-01-08T21:00:00+09:00"), fetch: async (u, o) => { sent.push([u, o]); return net(u); } }); return { sent, ask: async (path, method = "GET", body) => { const r = await p.fetch(new Request(`https://x${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) })); return [r.status, await r.json()]; } }; }
test("知らせを送るのは、ブラウザを作る会社の決まった所だけ", () => {
  for (const u of [FCM, APPLE, "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-pn1p.notify.windows.com/w/?token=x"]) assert.equal(endpointOf({ endpoint: u }), u);
  for (const u of ["http://fcm.googleapis.com/x", "https://example.com/x", "https://fcm.googleapis.com.example.com/x", "https://evilpush.apple.com/x", "https://fcm.googleapis.com:8443/x", "https://a@fcm.googleapis.com/x", "https://127.0.0.1/", "", null, `${FCM}${"x".repeat(1000)}`]) assert.equal(endpointOf({ endpoint: u }), null, String(u));
});
test("鍵は1回だけ作り、その鍵で確かめられる証明を付けて、中身なしで送る", async () => {
  const w = world(), [[, a], [, b]] = await Promise.all([w.ask("/keys"), w.ask("/keys")]); assert.deepEqual(a, b); assert.equal(bytes(a.open).length, 65);
  await w.ask("/push", "PUT", { endpoint: FCM }); assert.deepEqual((await w.ask("/push", "POST", { day: "2027-01-09", keys: a }))[1], { sent: 1, failed: 0 }); const [[to, o]] = w.sent; assert.equal(to, FCM); assert.equal(o.body, undefined); assert.ok(+o.headers.TTL > 0);
  const [, token, k] = /^vapid t=(\S+), k=(\S+)$/.exec(o.headers.Authorization), [head, claim, mark] = token.split("."), key = await crypto.subtle.importKey("raw", bytes(k), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, bytes(mark), new TextEncoder().encode(`${head}.${claim}`))); const c = JSON.parse(atob(claim)); assert.equal(c.aud, "https://fcm.googleapis.com"); assert.match(c.sub, /^https:/); assert.ok(c.exp * 1000 > Date.parse("2027-01-08T21:00:00+09:00") && c.exp * 1000 <= Date.parse("2027-01-09T21:00:00+09:00"));
});
test("同じ日の知らせは1台に1回。失敗したら次に送り直し、届かなくなった端末は消す", async () => {
  let status = 500; const w = world(async (u) => new Response(null, { status: u === APPLE ? 410 : status })), [, keys] = await w.ask("/keys"), go = async (day) => (await w.ask("/push", "POST", { day, keys }))[1];
  for (const endpoint of [FCM, APPLE, FCM]) await w.ask("/push", "PUT", { endpoint }); assert.deepEqual((await w.ask("/push"))[1].list, [APPLE, FCM]);
  assert.deepEqual(await go("2027-01-09"), { sent: 0, failed: 1 }); assert.deepEqual((await w.ask("/push"))[1].list, [FCM]); status = 201; assert.equal((await go("2027-01-09")).sent, 1); assert.equal((await go("2027-01-09")).sent, 0);
  await w.ask("/push", "PUT", { endpoint: FCM }); assert.equal((await go("2027-01-09")).sent, 0, "入れ直しても、同じ日に2度は送らない"); assert.equal((await go("2027-01-16")).sent, 1); await w.ask("/push", "DELETE", { endpoint: FCM }); assert.deepEqual((await w.ask("/push"))[1].list, []); assert.equal((await w.ask("/push", "PUT", { endpoint: "https://example.com/" }))[0], 409);
});
