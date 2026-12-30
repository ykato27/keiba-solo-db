import assert from "node:assert/strict";
import { test } from "node:test";
import { Paper, settle } from "./paper.js";
import worker, { sign } from "./worker.js";

const DAY = "2027-01-05", ID = "202701050611", at = (t, day = DAY) => Date.parse(`${day}T${t}:00+09:00`), horses = [1, 2, 3, 4, 5, 6, 7, 8].map((no) => ({ no, frame: no, name: `馬${no}`, odds: no + 1 }));
const ahead = { id: ID, date: DAY, course: "中山", no: 11, time: "15:40", horses, pay: {} };
const done = { ...ahead, horses: horses.filter((h) => h.no < 7).map((h) => ({ ...h, finish: h.no })), out: [8], pay: { win: { 1: 240 }, place: { 1: 110, 2: 150, 3: 200 }, quinella: { "1-2": 860 }, exacta: { "1-2": 1500 }, trio: { "1-2-3": 1200 } } }; // 7番は途中でやめた馬、8番は取消
const plan = (bets, over = {}) => ({ way: "judge", own: false, asOf: "15:30", bets, p: Object.fromEntries(horses.map((h) => [h.no, [.125, h.odds]])), ...over }), win = (no, stake) => ({ t: "win", nos: [no], stake });
function world(cards = [ahead]) {
  const w = { now: at("15:00"), files: { [`/data/day-${DAY}.json`]: cards } }, boxes = {}, storage = () => { const m = new Map(); return { get: async (k) => m.get(k), put: async (k, v) => void m.set(k, structuredClone(v)), delete: async (k) => m.delete(k), list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, structuredClone(v)])) }; };
  const ASSETS = { fetch: async (q) => { const v = w.files[new URL(q.url).pathname]; return v === 500 ? new Response("", { status: 500 }) : v ? Response.json(v) : new Response("", { status: 404 }); } };
  w.env = { ASSETS, PAPER: { idFromName: (n) => n, get: (n) => (boxes[n] ??= new Paper({ storage: storage() }, { ASSETS }, { now: () => w.now })) } }; w.me = w.env.PAPER.get("me");
  w.ask = async (method, body, id = ID) => { const r = await w.me.fetch(new Request(`https://x/race/${DAY}/${id}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) })); return [r.status, await r.json()]; }; w.list = async () => (await (await w.me.fetch(new Request("https://x/list"))).json()).list; return w;
}

test("発走の前だけ、残す・決め直す・取り消すができる。1レースに残るのは1件", async () => {
  const w = world(); assert.equal((await w.ask("PUT", plan([win(1, 10000)])))[0], 200); assert.equal((await w.ask("PUT", plan([win(1, 6000), win(2, 4000)])))[0], 200);
  assert.deepEqual((await w.list()).map((k) => k.bets), [[win(1, 6000), win(2, 4000)]]); await w.ask("DELETE"); assert.deepEqual(await w.list(), []); await w.ask("PUT", plan([win(3, 10000)]));
  w.now = at("15:40"); assert.equal((await w.ask("PUT", plan([win(1, 10000)])))[0], 409); assert.equal((await w.ask("DELETE"))[0], 409); assert.deepEqual((await w.list())[0].bets, [win(3, 10000)]);
});
test("発走時刻の前でも、結果の入ったレースには残せない。ないレースにも残せない", async () => { const w = world([done]), ran = plan([win(1, 10000)], { p: Object.fromEntries(done.horses.map((h) => [h.no, [1 / 6, h.odds]])) }); assert.equal((await w.ask("PUT", ran))[0], 409); w.files[`/data/day-${DAY}.json`] = [{ ...done, horses: done.horses.map(({ finish, ...h }) => h) }]; assert.equal((await w.ask("PUT", ran))[0], 200); w.files[`/data/day-${DAY}.json`] = [done]; assert.equal((await w.ask("PUT", plan([win(1, 10000)]), "202701050699"))[0], 409); });
test("合計が1万円でない、いない馬、形の違う記録は受け取らない", async () => {
  const w = world(), bad = [plan([win(1, 9900)]), plan([win(1, 5000)].concat(win(1, 5000))), plan([win(9, 10000)]), plan([win(1, 10050), win(2, -50)]), plan([{ t: "quinella", nos: [1], stake: 10000 }]), plan([{ t: "quinella", nos: [1, 1], stake: 10000 }]), plan([{ t: "constructor", nos: [1], stake: 10000 }]), plan([]), plan([win(1, 10000)], { way: "x" }), plan([win(1, 10000)], { way: "aim", aim: 4 }), plan([win(1, 10000)], { asOf: "<b>" }), plan([win(1, 10000)], { p: { 1: [.5, 2] } }), null];
  for (const v of bad) assert.equal((await w.ask("PUT", v))[0], 409, JSON.stringify(v)); assert.deepEqual(await w.list(), []);
});
test("採点は確定した払戻で行う。順番のない券種は、並びが違っても当たる", () => {
  assert.deepEqual(settle(done, [win(1, 6000), win(2, 4000)]), { paid: [14400, 0], stake: 10000, back: 14400, win: [{ no: 1, frame: 1, name: "馬1" }] });
  assert.equal(settle(ahead, [win(1, 10000)]), null);
});
test("取消の馬を含む買い目と、売られなかった券種は返還。途中でやめた馬は外れ", () => {
  const r = settle(done, [win(8, 3000), win(7, 2000), { t: "quinella", nos: [1, 8], stake: 2000 }, { t: "trifecta", nos: [1, 2, 3], stake: 1000 }, { t: "place", nos: [2], stake: 2000 }]); assert.deepEqual(r.paid, [null, 0, null, null, 3000]); assert.equal(r.stake, 4000); assert.equal(r.back, 3000);
});
test("馬単は、着順どおりに買った分だけが当たる", async () => {
  const w = world(), bet = (nos, stake) => ({ t: "exacta", nos, stake }); await w.ask("PUT", plan([bet([2, 1], 6000), bet([1, 2], 4000)])); w.now = at("18:00"); w.files[`/data/day-${DAY}.json`] = [done]; assert.deepEqual((await w.list())[0].res.paid, [0, 60000]);
});
test("結果が出たら1回だけ採点し、データが消えても成績は残る", async () => {
  const w = world(); await w.ask("PUT", plan([{ t: "quinella", nos: [2, 1], stake: 10000 }], { way: "aim", aim: 3, cover: true })); w.now = at("18:00"); assert.equal((await w.list())[0].res, undefined);
  w.files = { [`/data/day-${DAY}.json`]: [done] }; assert.equal((await w.list())[0].res.back, 86000); w.files = {}; w.now = at("12:00", "2027-03-01"); assert.equal((await w.list())[0].res.back, 86000);
});
test("14日たっても結果のないレースは返還。データを読めないだけなら待つ", async () => {
  const w = world(); await w.ask("PUT", plan([win(1, 10000)])); w.now = at("15:00", "2027-01-19"); assert.equal((await w.list())[0].res, undefined); w.now = at("16:00", "2027-01-19"); w.files[`/data/day-${DAY}.json`] = 500; assert.equal((await w.list())[0].res, undefined);
  w.files[`/data/day-${DAY}.json`] = [{ ...done, id: "202701050610" }]; assert.deepEqual((await w.list())[0].res, { void: true, paid: [null], stake: 0, back: 0, win: [] });
});

test("合言葉の違う人の記録は見えず、触れない。入っていなければ何もできない", async () => {
  const w = world(), SECRET = "s".repeat(64), env = { ...w.env, SECRET, LOGIN_LIMIT: { limit: async () => ({ success: true }) }, WORDS: JSON.stringify({ me: await sign(SECRET, "word:a-word"), friend: await sign(SECRET, "word:b-word") }) }, HOME = "https://kaidoki-keiba.pages.dev";
  const enter = async (word) => (await worker.fetch(new Request(`${HOME}/login`, { method: "POST", body: new URLSearchParams({ word }) }), env)).headers.get("Set-Cookie").split(";")[0], ask = async (cookie, path, method = "GET", body) => worker.fetch(new Request(HOME + path, { method, headers: cookie ? { Cookie: cookie } : {}, ...(body ? { body } : {}) }), env), list = async (c) => (await (await ask(c, "/paper/list")).json()).list;
  const a = await enter("a-word"), b = await enter("b-word"), path = `/paper/race/${DAY}/${ID}`, body = JSON.stringify(plan([win(1, 10000)])); assert.equal((await ask("", "/paper/list")).status, 401); assert.equal((await ask("", path, "PUT", body)).status, 401);
  assert.equal((await ask(a, path, "PUT", body)).status, 200); assert.equal((await list(a)).length, 1); assert.deepEqual(await list(b), []); assert.equal((await ask(b, path, "DELETE")).status, 200); assert.equal((await list(a)).length, 1);
  assert.equal((await ask(a, "/paper/list", "DELETE")).status, 405); assert.equal((await ask(a, `/paper/x/${DAY}/${ID}`, "PUT", body)).status, 405); assert.equal((await ask(a, path, "PUT", " ".repeat(20001))).status, 413); assert.equal((await ask(a, "/app.js", "PUT", body)).status, 405);
});
test("開いた日は、日本の日付で1日1つ。1万円の記録とは混ざらない", async () => {
  const w = world(), seen = async (method = "GET") => (await (await w.me.fetch(new Request("https://x/seen", { method }))).json()).days; assert.deepEqual(await seen(), []); assert.deepEqual(await seen(), []); // 読むだけでは数えない
  for (const t of ["00:00", "08:59", "23:59"]) { w.now = at(t); await seen("POST"); } w.now = at("00:00", "2027-01-06"); await seen("POST"); assert.deepEqual(await seen(), [DAY, "2027-01-06"]); assert.deepEqual(await w.list(), []);
});
test("みんなの開いた日を読めるのは本人だけ。友人には自分の分だけを返し、読むだけでは数えない", async () => {
  const w = world(), SECRET = "s".repeat(64), KEY = "a".repeat(64), HOME = "https://kaidoki-keiba.pages.dev", env = { ...w.env, SECRET, LOGIN_LIMIT: { limit: async () => ({ success: true }) }, WORDS: JSON.stringify({ me: await sign(SECRET, "word:a-word") }), WORD_hana: `${KEY}.${await sign(KEY, "word:b-word")}`, WORD_me: `${KEY}.${await sign(KEY, "word:c-word")}`, WORD_bad: "x" };
  const login = (word) => worker.fetch(new Request(`${HOME}/login`, { method: "POST", body: new URLSearchParams({ word }) }), env), enter = async (word) => (await login(word)).headers.get("Set-Cookie").split(";")[0], ask = (Cookie, method = "GET") => worker.fetch(new Request(`${HOME}/seen`, { method, headers: Cookie ? { Cookie } : {} }), env);
  const me = await enter("a-word"), hana = await enter("b-word"); for (const word of ["c-word", "x", KEY]) assert.equal((await login(word)).status, 403, word); // 招待の仕組みで、本人の合言葉は足せない
  assert.equal((await ask("")).status, 401); assert.equal((await ask("", "POST")).status, 401); assert.equal((await ask(hana, "DELETE")).status, 405); assert.equal((await ask(hana, "POST")).status, 204);
  assert.deepEqual(await (await ask(hana)).json(), { owner: false, people: [{ id: "hana", days: [DAY] }] }); assert.deepEqual(await (await ask(me)).json(), { owner: true, people: [{ id: "me", days: [] }, { id: "hana", days: [DAY] }] });
  for (const v of ["合言葉: b-word", "B-word"]) assert.equal((await login(v)).status, 403, v); // 自分で決めた形の合言葉は、書いたとおりだけを通す
  delete env.WORD_hana; assert.equal((await ask(hana)).status, 401); assert.equal((await ask(me)).status, 200); // 招待をやめると、すぐ入れなくなる。ほかの人はそのまま
});
test("止めた人は、前の合言葉でも入れない。前からの友人も1人だけ止められる", async () => {
  const SECRET = "s".repeat(64), KEY = "a".repeat(64), HOME = "https://kaidoki-keiba.pages.dev", env = { ...world().env, SECRET, LOGIN_LIMIT: { limit: async () => ({ success: true }) }, WORDS: JSON.stringify({ me: await sign(SECRET, "word:mine"), friend: await sign(SECRET, "word:old") }) };
  const login = (word) => worker.fetch(new Request(`${HOME}/login`, { method: "POST", body: new URLSearchParams({ word }) }), env), old = (await login("old")).headers.get("Set-Cookie").split(";")[0], open = async () => (await worker.fetch(new Request(`${HOME}/seen`, { headers: { Cookie: old } }), env)).status; assert.equal(await open(), 200);
  env.WORD_friend = `${KEY}.${await sign(KEY, "word:abcd-efgh-2345")}`; assert.equal(await open(), 401); assert.equal((await login("old")).status, 403); for (const w of ["abcd-efgh-2345", "合言葉: Abcd-efgh-2345 合言葉はあなた専用です。"]) assert.equal((await login(w)).status, 303, w);
  env.WORD_friend = "壊れた値"; assert.equal((await login("old")).status, 403); delete env.WORD_friend; env.OFF_friend = "1"; env.OFF_me = "1"; assert.equal((await login("old")).status, 403); assert.equal(await open(), 401); assert.equal((await login("mine")).status, 303);
});
test("開いた日を残せないときは、成功と言わない", async () => {
  const SECRET = "s".repeat(64), HOME = "https://kaidoki-keiba.pages.dev", env = { SECRET, LOGIN_LIMIT: { limit: async () => ({ success: true }) }, WORDS: JSON.stringify({ me: await sign(SECRET, "word:mine") }), PAPER: { idFromName: (n) => n, get: () => ({ fetch: async () => Response.json({ error: "" }, { status: 409 }) }) } };
  const Cookie = (await worker.fetch(new Request(`${HOME}/login`, { method: "POST", body: new URLSearchParams({ word: "mine" }) }), env)).headers.get("Set-Cookie").split(";")[0]; for (const method of ["GET", "POST"]) assert.equal((await worker.fetch(new Request(`${HOME}/seen`, { method, headers: { Cookie } }), env)).status, 502);
});
test("馬のメモは、合言葉ごとに残り、買い目の記録とは混ざらず、空にすると消える", async () => {
  const w = world(), { env } = w, box = env.PAPER.get("member:me"), other = env.PAPER.get("member:friend"), ask = async (to, v) => { const r = await to.fetch(new Request("https://x/memos", v ? { method: "PUT", body: JSON.stringify(v) } : {})); return [r.status, await r.json()]; };
  await w.ask("PUT", plan([win(1, 10000)])); const [, a] = await ask(box, { name: "A", text: "出遅れ" }); assert.deepEqual(a.list.map((m) => [m.name, m.text]), [["A", "出遅れ"]]); assert.deepEqual((await ask(other))[1].list, []); assert.equal((await w.list()).length, 1);
  assert.deepEqual((await ask(box, { name: "A", text: "直した" }))[1].list.map((m) => m.text), ["直した"]); assert.equal((await ask(box, { name: "A", text: "あ".repeat(201) }))[0], 409); assert.deepEqual((await ask(box, { name: "A", text: "" }))[1].list, []);
  for (let i = 0; i < 300; i++) await ask(box, { name: `H${i}`, text: "x" }); assert.equal((await ask(box, { name: "多い", text: "x" }))[0], 409); assert.equal((await ask(box, { name: "H1", text: "y" }))[0], 200); // 上限でも、書いてある分は直せる
});
