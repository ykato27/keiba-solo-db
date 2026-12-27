import assert from "node:assert/strict";
import { test } from "node:test";
import { HOME, OLD as FROM, adopt, next, pack } from "./move.js";
const box = (v = {}) => { const m = new Map(Object.entries(v)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, x) => m.set(k, x), all: () => Object.fromEntries(m) }; };
const mine = { wallet: JSON.stringify({ limit: 5000, bets: [{ on: "2026-12-27", stake: 300, name: "有馬記念＋/?&#=" }] }), looks: JSON.stringify({ コスモ: { coat: "芦毛" } }) };
const OLD = `${FROM}/`;

test("前のURLの記録と開いていた場所を、新しいURLへ引き継ぐ", () => {
  const to = new URL(next(new URL(`${OLD}#race-2026-12-27-202612270611-run`), box({ ...mine, other: "1" }))), here = box();
  assert.equal(to.origin + to.pathname, `${HOME}/move`); assert.equal(to.search, "");
  assert.equal(next(to, here, OLD), `${HOME}/#race-2026-12-27-202612270611-run`); assert.deepEqual(here.all(), mine);
});
test("記録がなければ、そのまま同じ場所へ移る", () => assert.equal(next(new URL(`${OLD}#classic`), box()), `${HOME}/#classic`));
test("新しいURLにある記録は上書きしない", () => { const here = box({ wallet: '{"bets":[]}' }); adopt(pack(box(mine)), here); assert.equal(here.getItem("wallet"), '{"bets":[]}'); assert.equal(here.getItem("looks"), mine.looks); });
test("壊れた記録や形の違う記録は取り込まない", () => {
  const here = box(); for (const v of ["", "%%%", btoa("[]"), btoa("null"), pack(box({ wallet: '{"bets":"x"}', notes: "[1]", looks: "壊れた" }))]) adopt(v, here); assert.deepEqual(here.all(), {});
});
test("行き先は、いつも新しいURLの中だけ", () => { for (const h of ["//evil.example", "https://evil.example", "\\evil"]) assert.equal(new URL(next(new URL(`${HOME}/move#${new URLSearchParams({ h })}`), box())).origin, HOME); });
test("渡せない大きさの記録は、消えたことにせず知らせる", () => assert.equal(next(new URL(OLD), box({ notes: JSON.stringify({ a: "x".repeat(1_500_000) }) })), null));
test("前のURL以外から来たときは、記録を取り込まない", () => {
  const to = new URL(next(new URL(OLD), box(mine))); for (const from of ["", "https://evil.example/", "https://kaidoki-keiba.evil.workers.dev/", `${FROM}.evil.example/`, `${HOME}/`]) { const here = box(); assert.equal(next(to, here, from), null); assert.deepEqual(here.all(), {}); }
});
test("HTMLとして働く文字を含む記録は取り込まない", () => {
  for (const bad of ['1"><b>x', "<img>", "`x`", "x".repeat(301)]) { const here = box(); adopt(pack(box({ prefs: JSON.stringify({ budget: bad }), wallet: JSON.stringify({ bets: [{ memo: bad }] }), notes: JSON.stringify({ a: { marks: { [bad]: "◎" } } }), looks: mine.looks })), here); assert.deepEqual(here.all(), { looks: mine.looks }); }
  const here = box(); adopt(pack(box({ prefs: '{"__proto__":{"budget":1}}' })), here); assert.deepEqual(here.all(), {});
});
