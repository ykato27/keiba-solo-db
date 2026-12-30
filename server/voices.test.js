import assert from "node:assert/strict";
import { test } from "node:test";
import { check, collect, KEY, parse, pick, shown } from "./voices.js";
const NOW = Date.parse("2027-02-19T11:15:00Z"), OLDER = "../../../../_news2027/", link = (f, t) => `<dd><a href="${OLDER}${f}">${t}</a></dd>`;
const LISTED = link("270219-02.html", "February Stakes (G1) - Comments from runners&#8217; connections") + link("270219.html", "Horse of the Year") + link("270101-02.html", "Old Cup (G1) - Comments from runners' connections") + `<a href="https://example.com/270219.html">Comments from connections</a>`;
const horse = (i, said) => `<strong><a href="http://www.jbis.jp/horse/000${i}/" target="_blank">Horse ${"ABCDEF"[i]}</a> (horse, 7)</strong><p><strong>Taro, trainer</strong><br>${said}</p><tr><td><hr></td></tr>`;
const PAGE = horse(0, "&ldquo;He&rsquo;s fit.&rdquo;") + `<!-- ${horse(5, "&ldquo;old&rdquo;")} -->` + horse(1, "&ldquo;Left open") + horse(2, "\"Straight.\"") + horse(3, "");
const good = { choices: [{ message: { content: '```json\n{"good": "調子が上がっています。", "worry": ""}\n```' } }] };
const make = (run = async () => good, page = PAGE) => { const kv = new Map(), log = []; return { kv, log, env: { STATE: { get: async (k, t) => (t === "json" ? JSON.parse(kv.get(k) ?? "null") : kv.get(k) ?? null), put: async (k, v) => kv.set(k, v) }, AI: { run: async (...a) => { log.push(a); return run(...a); } } }, tools: { now: NOW, wait: async () => {}, net: async (u) => { log.push(u); return new Response(u.includes("/news/2027.html") ? LISTED : page); } } }; };

test("一覧から、数日以内のコメントの記事だけを選ぶ", () => assert.deepEqual(pick(LISTED, NOW), [{ url: "https://japanracing.jp/_news2027/270219-02.html", day: "2027-02-19" }]));
test("馬ごとに発言を読む。引用符が抜けていても、消し忘れがあっても読む", () => assert.deepEqual(parse(PAGE).map((v) => [v.name, v.text]), [["Horse A", "“He’s fit.”"], ["Horse B", "“Left open"], ["Horse C", '"Straight."']]));
test("決まりを守らない答えは使わない", () => {
  assert.deepEqual(check('{"good":"好調です。","worry":""}'), { good: "好調です。", worry: "" });
  assert.deepEqual(check('{"good":"好調です。","worry":"特にありません。"}'), { good: "好調です。", worry: "" });
  for (const bad of ["", "好調です", "{", '{"good":"","worry":""}', '{"good":"Gold Dream は好調です。","worry":""}', '{"good":"<b>好調です。","worry":""}', JSON.stringify({ good: "とても好調です。".repeat(12), worry: "" }), '{"good":"状態良好","worry":""}']) assert.equal(check(bad), null, bad);
});
test("新しい記事の要点だけを残し、2回目は取りに行かない", async () => {
  const { env, kv, log, tools } = make(); assert.equal(await shown(env), "[]"); assert.equal(await collect(env, tools), 1); const [a] = JSON.parse(await shown(env)); assert.deepEqual(Object.keys(a.horses), ["Horse A", "Horse B", "Horse C"]); assert.ok(!kv.get(KEY).includes("fit"));
  log.length = 0; assert.equal(await collect(env, tools), 0); assert.equal(log.length, 1);
});
test("半分も作れなければ残さず、失敗として知らせる", async () => {
  const { env, kv, tools } = make(async () => { throw new Error("無料枠を超えた"); }); await assert.rejects(collect(env, tools), /無料枠/); assert.equal(kv.size, 0);
  const none = make(undefined, "<p>作りが変わった</p>"); await assert.rejects(collect(none.env, none.tools), /要点を作れない/);
});
test("取得を断られたら、そこでやめる", async () => { const { env, log, tools } = make(); await assert.rejects(collect(env, { ...tools, net: async (u) => { log.push(u); return new Response("", { status: 403 }); } }), /403/); assert.equal(log.length, 1); });
test("1つの記事が壊れていても、もう1つは残す", async () => {
  const { env, tools } = make(), two = LISTED + link("270218-02.html", "Other Stakes (G1) - Comments from runners' connections");
  await assert.rejects(collect(env, { ...tools, net: async (u) => (u.includes("270219-02") ? new Response("", { status: 500 }) : new Response(u.includes("/news/") ? two : PAGE)) }), /500/); assert.deepEqual(JSON.parse(await shown(env)).map((a) => a.day), ["2027-02-18"]);
});
