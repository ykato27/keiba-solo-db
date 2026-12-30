import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import worker, { origin, sign } from "./worker.js";
const SECRET = "s".repeat(64), word = "はるのうまはよくはしる", hash = (w) => sign(SECRET, `word:${w}`);
const make = async (over = {}) => { let n = 0; return { SECRET, WORDS: JSON.stringify({ me: await hash(word), friend: await hash("another-long-word") }), LOGIN_LIMIT: { limit: async () => ({ success: ++n <= 16 }) }, ASSETS: { fetch: async () => new Response("中身") }, PAPER: { idFromName: (n) => n, get: () => ({ fetch: async () => Response.json({ list: [] }) }) }, ...over }; };
const get = (path, cookie) => new Request(`https://kaidoki-keiba.pages.dev${path}`, { headers: cookie ? { Cookie: cookie } : {} });
const login = (w) => new Request("https://kaidoki-keiba.pages.dev/login", { method: "POST", body: new URLSearchParams({ word: w }) });
const enter = async (env, w = word) => { const r = await worker.fetch(login(w), env); return [r, (r.headers.get("Set-Cookie") || "").split(";")[0]]; };
const PATHS = ["/", "/index.html", "/app.js", "/data/classic.json", "/data/classic-horses.json", "/fonts/head-700.woff2", "/login", "//data/classic.json"];

test("設定が1つでも抜けていたら、すべて止める（うっかり公開しないため）", async () => {
  for (const over of [{ SECRET: undefined }, { SECRET: "短い" }, { WORDS: undefined }, { WORDS: "{}" }, { WORDS: "壊れた" }, { LOGIN_LIMIT: undefined }])
    for (const p of PATHS) assert.equal((await worker.fetch(get(p), await make(over))).status, 503);
});
test("合言葉がなければ、画面もデータも返さない", async () => {
  const env = await make(); for (const p of PATHS) { const r = await worker.fetch(get(p), env); assert.equal(r.status, 401); assert.doesNotMatch(await r.text(), /中身/); }
});
test("合言葉が合えば見られる。全角半角の違いは許す", async () => {
  const env = await make(), [r, c] = await enter(env); assert.equal(r.status, 303); assert.match(r.headers.get("Set-Cookie"), /HttpOnly; Secure; SameSite=Lax/);
  assert.equal(await (await worker.fetch(get("/data/classic.json", c), env)).text(), "中身");
  assert.equal((await enter(env, "ａｎｏｔｈｅｒ-long-word"))[0].status, 303);
});
test("違う合言葉、空、名前だけでは入れない", async () => { const env = await make(); for (const w of ["", "me", "はるのうま", JSON.parse(env.WORDS).me]) assert.equal((await enter(env, w))[0].status, 403); });
test("書き換えたログインの印は通らない", async () => {
  const env = await make(), [, c] = await enter(env), [name, until, mark] = c.split("=")[1].split(".");
  for (const v of [`friend.${until}.${mark}`, `${name}.${+until + 1}.${mark}`, `${name}.${until}.${"0".repeat(64)}`, `${name}.${until}.`, `constructor.${until}.${mark}`, `${name}.${Date.now() - 1}.${await sign(SECRET, `session:${name}:${Date.now() - 1}:x`)}`]) assert.equal((await worker.fetch(get("/app.js", `__Host-keiba=${v}`), env)).status, 401);
});
test("1人の合言葉を消すと、その人だけがすぐ見られなくなる", async () => {
  const env = await make(), [, a] = await enter(env), [, b] = await enter(env, "another-long-word"), w = JSON.parse(env.WORDS); delete w.friend; env.WORDS = JSON.stringify(w);
  assert.equal((await worker.fetch(get("/", b), env)).status, 401); assert.equal((await worker.fetch(get("/", a), env)).status, 200);
});
test("回数を超えたら、正しい合言葉でも受け付けない", async () => { const env = await make({ LOGIN_LIMIT: { limit: async () => ({ success: false }) } }); assert.equal((await enter(env))[0].status, 429); });
test("外部の画面はYouTubeの再生画面だけを許す", async () => { const env = await make(), [, c] = await enter(env); assert.match((await worker.fetch(get("/", c), env)).headers.get("Content-Security-Policy"), /frame-src https:\/\/www\.youtube-nocookie\.com;/); });
test("誰かが間違え続けても、別の接続元の人は入れる", async () => {
  const count = {}, env = await make({ LOGIN_LIMIT: { limit: async ({ key }) => ({ success: (count[key] = (count[key] || 0) + 1) <= 8 }) } });
  const from = (ip, w) => { const r = login(w); r.headers.set("CF-Connecting-IP", ip); return worker.fetch(r, env); };
  for (let i = 0; i < 20; i++) await from("192.0.2.1", "wrong"); assert.equal((await from("192.0.2.1", word)).status, 429); assert.equal((await from("192.0.2.2", word)).status, 303);
});
test("IPv6の番号を変えても、同じ回線として数える", () => {
  assert.equal(origin("2001:db8:1:2::1"), origin("2001:0db8:0001:0002:ffff:1:2:3")); assert.notEqual(origin("2001:db8:1:2::1"), origin("2001:db8:1:3::1"));
  assert.equal(origin("2001:db8::1"), "2001:db8:0:0"); assert.equal(origin("192.0.2.1"), "192.0.2.1");
});

const OLD = "https://kaidoki-keiba.old.workers.dev", NEW = "https://kaidoki-keiba.pages.dev";
test("前のURLは、合言葉があっても中身を返さず、同じ場所へ転送する", async () => {
  const env = await make(), [, c] = await enter(env);
  for (const host of [OLD, "https://1a2b3c4d.kaidoki-keiba.pages.dev", "http://kaidoki-keiba.pages.dev"]) {
    for (const p of ["/app.js", "/data/classic.json?v=1", "/login", "/move", "//data/classic.json"]) { const r = await worker.fetch(new Request(host + p, { headers: { Cookie: c } }), env); assert.equal(r.status, 301); assert.equal(r.headers.get("Location"), NEW + p); assert.equal(await r.text(), ""); }
    const top = await worker.fetch(new Request(`${host}/`, { headers: { Cookie: c } }), env); assert.equal(top.status, 200); assert.match(await top.text(), /src="\/move\.js"/); assert.equal(top.headers.get("Referrer-Policy"), "origin");
    const post = await worker.fetch(new Request(`${host}/login`, { method: "POST", body: new URLSearchParams({ word }) }), env); assert.equal(post.status, 303); assert.equal(post.headers.get("Location"), `${NEW}/`); assert.equal(post.headers.get("Set-Cookie"), null);
  }
});
test("合言葉の前に配るのは、記録を移す部品だけ", async () => {
  const env = await make(); assert.equal((await worker.fetch(get("/move.js"), env)).status, 200); assert.equal((await worker.fetch(get("/move"), env)).status, 200);
  for (const p of ["/move.js/", "/MOVE.js", "/move.js%2f..%2fdata/index.json", "/x/move.js", "/move/data"]) assert.equal((await worker.fetch(get(p), env)).status, 401);
});
test("どの画面も、開いた側のサイトから操作できないようにする", async () => {
  const env = await make(), [, c] = await enter(env); for (const [u, k] of [[`${OLD}/`, ""], [`${OLD}/app.js`, ""], [`${NEW}/`, ""], [`${NEW}/move`, ""], [`${NEW}/`, c]]) assert.equal((await worker.fetch(new Request(u, { headers: k ? { Cookie: k } : {} }), env)).headers.get("Cross-Origin-Opener-Policy"), "same-origin");
});

const inbox = () => { const seen = [], box = (mark) => ({ idFromName: (n) => n, get: () => ({ fetch: async (u) => { seen.push(mark + new URL(u).pathname); return Response.json({ day: "2027-01-05", races: {} }); } }) }); return { seen, RACEDAY: box(""), NARDAY: box("地方") }; };
test("直前オッズは、合言葉のある人にだけ返す", async () => {
  const box = inbox(), env = await make(box); assert.equal((await worker.fetch(get("/live/2027-01-05"), env)).status, 401); assert.deepEqual(box.seen, []);
  const [, c] = await enter(env), r = await worker.fetch(get("/live/2027-01-05", c), env); assert.equal(r.status, 200); assert.equal(r.headers.get("Cache-Control"), "no-store"); assert.equal((await r.json()).day, "2027-01-05");
  assert.equal((await worker.fetch(get("/nar/2027-01-05/202701054401"), env)).status, 401); await worker.fetch(get("/nar/2027-01-05/202701054401", c), env);
  for (const p of ["/live/start", "/nar/start", "/nar/2027-01-05/x"]) await worker.fetch(get(p, c), env); assert.deepEqual(box.seen, ["/2027-01-05", "地方/2027-01-05/202701054401"]); // 画面から記録を始めることはできない
});
test("朝の合図だけが記録を始める。更新の合図が失敗しても記録は始まる", async () => {
  const box = inbox(), env = await make(box); // HOOK がないので、更新の合図は失敗する
  await assert.rejects(worker.scheduled({ cron: "45 8 * * *" }, env)); assert.deepEqual(box.seen, []);
  await assert.rejects(worker.scheduled({ cron: "40 23 * * *" }, env)); assert.deepEqual(box.seen, ["/start", "地方/start"]);
});
test("夜の合図は、学習が残っているときだけ更新の処理を起こし、ほかの仕事はしない", async () => {
  const real = globalThis.fetch, hits = []; globalThis.fetch = async (u) => { hits.push(u); return new Response("ok"); };
  try {
    const box = inbox(), night = { cron: "*/30 0,9,12,16-19 * * *", scheduledTime: Date.parse("2027-01-05T01:30:00+09:00") }; let study = { todo: false }; const env = await make({ ...box, HOOK: "https://hook.local/x", STATE: { get: async (k) => (k === "study" ? study : null) } });
    await worker.scheduled(night, env); study = null; await worker.scheduled(night, env); assert.deepEqual(hits, []);
    study = { todo: true }; await worker.scheduled(night, env); assert.deepEqual(hits, ["https://hook.local/x"]); assert.deepEqual(box.seen, []);
  } finally { globalThis.fetch = real; }
});
test("合図の時刻は、設定と同じ文字で書いてある", async () => {
  const [conf, code] = await Promise.all(["wrangler.jsonc", "worker.js"].map((f) => readFile(new URL(f, import.meta.url), "utf8"))); for (const [, cron] of code.matchAll(/(?:MORNING|NIGHT) = "([^"]+)"/g)) assert.ok(conf.includes(`"${cron}"`), cron);
});
test("陣営のコメントの要点は、合言葉のある人にだけ返す", async () => {
  const env = await make({ STATE: { get: async () => '[{"url":"u"}]' } }), [, c] = await enter(env); assert.equal((await worker.fetch(get("/voices"), env)).status, 401);
  const r = await worker.fetch(get("/voices", c), env); assert.equal(r.status, 200); assert.equal(await r.text(), '[{"url":"u"}]');
});
test("更新の見張りには、合言葉なしで、時刻と日付だけを返す", async () => {
  const files = { "/data/index.json": { quiz: 3, days: [{ date: "2027-01-04", ahead: true }], next: ["2027-01-05"] }, "/data/nar-index.json": { days: [{ date: "2027-01-03" }] } };
  const env = await make({ RACEDAY: { idFromName: (n) => n, get: () => ({ fetch: async () => Response.json({ day: "2027-01-03", due: 5, have: 4, ref: "x" }) }) }, ASSETS: { fetch: async (q) => Response.json(files[new URL(q.url).pathname]) }, STATE: { get: async () => ({ at: "2027-01-03T20:30:00+09:00", ok: true, trouble: [], secret: "x" }) } });
  const r = await worker.fetch(get("/health"), env); assert.equal(r.status, 200); assert.deepEqual(await r.json(), { at: "2027-01-03T20:30:00+09:00", ok: true, trouble: [], race: "2027-01-04", next: "2027-01-05", nar: "2027-01-03", live: { race: { day: "2027-01-03", due: 5, have: 4 }, nar: null } });
  const none = await worker.fetch(get("/health"), await make({ STATE: { get: async () => { throw new Error("読めない"); } } })); assert.equal(none.status, 200); assert.equal((await none.json()).at, null);
});
test("時刻の合図のたびに、全員の1万円の記録を採点する。更新の合図が失敗しても採点する", async () => {
  const seen = [], env = await make({ PAPER: { idFromName: (n) => n, get: (n) => ({ fetch: async (q) => { seen.push(n + new URL(q.url).pathname); return Response.json({ list: [] }); } }) } });
  await assert.rejects(worker.scheduled({ cron: "45 8 * * *" }, env)); assert.deepEqual(seen.sort(), ["member:friend/list", "member:me/list"]);
});
test("入口から出すのは、関数とクラスだけ。値を出すと Cloudflare で起動せず、公開できない", async () => {
  for (const [name, v] of Object.entries(await import("./worker.js"))) if (name !== "default") assert.equal(typeof v, "function", name);
});
test("馬のメモは、合言葉で入った人の分だけを読み書きし、長すぎる入力は受け取らない", async () => {
  const seen = [], env = await make({ PAPER: { idFromName: (n) => n, get: (n) => ({ fetch: async (u, o) => { seen.push([n, o?.method ?? "GET"]); return Response.json({ list: [] }); } }) } }), send = (method, body, c) => worker.fetch(new Request("https://kaidoki-keiba.pages.dev/memos", { method, body, headers: c ? { Cookie: c } : {} }), env);
  assert.equal((await send("GET")).status, 401); assert.equal((await send("PUT", "{}")).status, 401); assert.deepEqual(seen, []);
  const [, c] = await enter(env); assert.equal((await send("GET", undefined, c)).status, 200); assert.equal((await send("PUT", "{}", c)).status, 200); assert.equal((await send("PUT", "x".repeat(3001), c)).status, 413); assert.equal((await send("DELETE", undefined, c)).status, 405);
  assert.equal(seen.length, 2); assert.equal(new Set(seen.map(([n]) => n)).size, 1); assert.match(seen[0][0], /^member:/);
});
test("開くたびにログインの期限を延ばす。延ばしても、止めた人はすぐ入れなくなる", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-05T12:00:00+09:00") }); const env = await make(), day = 864e5; let [, c] = await enter(env, "another-long-word"); assert.equal((await worker.fetch(get("/", c), env)).headers.get("Set-Cookie"), null, "入った日は延ばさない");
  for (let i = 0; i < 6; i++) { t.mock.timers.tick(20 * day); const r = await worker.fetch(get("/", c), env); assert.equal(r.status, 200, `${i + 1}回目`); assert.match(r.headers.get("Set-Cookie"), /HttpOnly; Secure; SameSite=Lax/); assert.equal((await worker.fetch(get("/app.js", c), env)).headers.get("Set-Cookie"), null); c = r.headers.get("Set-Cookie").split(";")[0]; }
  assert.equal((await worker.fetch(get("/", c), { ...env, OFF_friend: "1" })).status, 401); t.mock.timers.tick(31 * day); assert.equal((await worker.fetch(get("/", c), env)).status, 401);
});
test("見回りは、止まった更新だけをやり直し、予想が載った夜に、全員へ1回だけ知らせを頼む", async () => {
  const real = globalThis.fetch, hits = []; globalThis.fetch = async (u) => { hits.push(u); return new Response("ok"); };
  try {
    let ran = { at: "2027-01-08T17:55:00+09:00", ok: true, trouble: [] }, days = [{ date: "2027-01-05" }]; const asked = [], env = await make({ HOOK: "https://hook.local/x", STATE: { get: async (k) => (k === "health" ? ran : { todo: true }) }, ASSETS: { fetch: async (q) => Response.json(q.url.includes("nar-") ? { days: [{ date: "2027-01-08" }] } : { days, next: ["2027-01-09"] }) },
      PAPER: { idFromName: (n) => n, get: (n) => ({ fetch: async (q) => { asked.push(n); return Response.json(n === "keys:push" ? { open: "o" } : { sent: 1, day: q.method }); } }) } });
    const at = (time) => worker.scheduled({ cron: "*/30 0,9,12,16-19 * * *", scheduledTime: Date.parse(`2027-01-08T${time}:00+09:00`) }, env);
    await at("18:00"); await at("18:30"); assert.deepEqual([hits, asked], [[], []]); await at("21:00"); assert.equal(hits.length, 1); assert.deepEqual(asked, []);
    ran = { at: "2027-01-08T21:12:00+09:00", ok: true, trouble: [] }; days = [{ date: "2027-01-09", ahead: true }, ...days]; await at("21:30"); assert.equal(hits.length, 1); assert.deepEqual(asked, ["keys:push", "member:me", "member:friend"]);
  } finally { globalThis.fetch = real; }
});
test("知らせの送り先は、合言葉で入った本人だけが変えられる", async () => {
  const seen = [], env = await make({ PAPER: { idFromName: (n) => n, get: (n) => ({ fetch: async (u, o) => { seen.push([n, u.method ?? o?.method]); return Response.json(n === "keys:push" ? { open: "公開", secret: "秘密" } : { list: [] }); } }) } }), ask = (method, body, c) => worker.fetch(new Request(`${NEW}/push`, { method, body, headers: c ? { Cookie: c } : {} }), env);
  for (const m of ["GET", "PUT", "DELETE", "POST"]) assert.equal((await ask(m, m === "GET" ? undefined : "{}")).status, 401); assert.deepEqual(seen, []);
  const [, c] = await enter(env), r = await ask("GET", undefined, c); assert.doesNotMatch(await r.text(), /秘密/); assert.equal((await ask("PUT", "{}", c)).status, 200); assert.equal((await ask("POST", "{}", c)).status, 405); assert.equal((await ask("PUT", "x".repeat(3001), c)).status, 413);
});
test("記録の控えは、本人の分だけを読み書きできる。合言葉なし、別の人の記録、大き過ぎるものは断る", async () => {
  const seen = [], env = await make({ PAPER: { idFromName: (n) => n, get: (n) => ({ fetch: async (r) => { seen.push([n, r.method]); return Response.json({ data: {} }); } }) } }), ask = (method, who, c, body) => worker.fetch(new Request("https://kaidoki-keiba.pages.dev/kept", { method, body, headers: { ...(c ? { Cookie: c } : {}), ...(who ? { "X-Who": who } : {}) } }), env), [, c] = await enter(env);
  assert.equal((await ask("GET")).status, 401); assert.equal((await ask("PUT", "me", null, "{}")).status, 401); assert.equal((await ask("PUT", "friend", c, "{}")).status, 409); assert.equal((await ask("PUT", null, c, "{}")).status, 409); assert.equal((await ask("PUT", "me", c, "x".repeat(5e5 + 1))).status, 413); assert.equal((await ask("DELETE", "me", c)).status, 405); assert.deepEqual(seen, []);
  assert.equal((await (await ask("GET", null, c)).json()).who, "me"); assert.equal((await ask("PUT", "me", c, "{}")).status, 200); assert.deepEqual(seen, [["member:me", "GET"], ["member:me", "PUT"]]);
});
