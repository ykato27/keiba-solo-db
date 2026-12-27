import assert from "node:assert/strict";
import { test } from "node:test";
import { HOME, adopt, next, pack } from "./move.js";
const box = (v = {}) => { const m = new Map(Object.entries(v)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, x) => m.set(k, x), all: () => Object.fromEntries(m) }; };
const mine = { wallet: JSON.stringify({ limit: 5000, bets: [{ on: "2026-12-27", stake: 300, name: "有馬記念＋/?&#=" }] }), looks: JSON.stringify({ コスモ: { coat: "芦毛" } }) };
const OLD = "https://kaidoki-keiba.old.workers.dev/";

test("前のURLの記録と開いていた場所を、新しいURLへ引き継ぐ", () => {
  const to = new URL(next(new URL(`${OLD}#race-2026-12-27-202612270611-run`), box({ ...mine, other: "1" }))), here = box();
  assert.equal(to.origin + to.pathname, `${HOME}/move`); assert.equal(to.search, "");
  assert.equal(next(to, here), `${HOME}/#race-2026-12-27-202612270611-run`); assert.deepEqual(here.all(), mine);
});
test("記録がなければ、そのまま同じ場所へ移る", () => assert.equal(next(new URL(`${OLD}#classic`), box()), `${HOME}/#classic`));
test("新しいURLにある記録は上書きしない", () => { const here = box({ wallet: '{"bets":[]}' }); adopt(pack(box(mine)), here); assert.equal(here.getItem("wallet"), '{"bets":[]}'); assert.equal(here.getItem("looks"), mine.looks); });
test("壊れた記録や形の違う記録は取り込まない", () => {
  const here = box(); for (const v of ["", "%%%", btoa("[]"), btoa("null"), pack(box({ wallet: '{"bets":"x"}', notes: "[1]", looks: "壊れた" }))]) adopt(v, here); assert.deepEqual(here.all(), {});
});
test("行き先は、いつも新しいURLの中だけ", () => { for (const h of ["//evil.example", "https://evil.example", "\\evil"]) assert.equal(new URL(next(new URL(`${HOME}/move#${new URLSearchParams({ h })}`), box())).origin, HOME); });
test("渡せない大きさの記録は、消えたことにせず知らせる", () => assert.equal(next(new URL(OLD), box({ notes: JSON.stringify({ a: "x".repeat(1_500_000) }) })), null));
