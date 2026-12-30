import test from "node:test";
import assert from "node:assert/strict";
import worker from "../server/worker.js";
import { letter, makeWord, seal } from "./invite.mjs";

test("招待の文にある合言葉とURLで、入れる", async () => {
  const text = letter(makeWord()), url = /https:\S+/.exec(text)[0], word = /合言葉: (\S+)/.exec(text)[1], env = { SECRET: "s".repeat(64), WORDS: '{"me":"x"}', WORD_hana: await seal(word), LOGIN_LIMIT: { limit: async () => ({ success: true }) } };
  assert.ok(word.length >= 12); assert.equal((await worker.fetch(new Request(url), env)).status, 401);
  const r = await worker.fetch(new Request(new URL("/login", url), { method: "POST", body: new URLSearchParams({ word }) }), env); assert.equal(r.status, 303); assert.match(r.headers.get("Set-Cookie"), /=hana\./);
});
test("合言葉は毎回違う", () => { assert.equal(new Set(Array.from({ length: 200 }, makeWord)).size, 200); });
