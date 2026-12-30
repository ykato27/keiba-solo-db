import test from "node:test";
import assert from "node:assert/strict";
import { due, judge, look } from "./watch.mjs";
const at = (t) => Date.parse(`${t}+09:00`), good = { at: "2027-01-03T20:25:00+09:00", ok: true, trouble: [], race: "2027-01-04", next: "2027-01-05", nar: "2027-01-03" };
test("終わっているはずの更新の時刻", () => { for (const [now, slot] of [["2027-01-03T21:47:00", "2027-01-03T20:15:00"], ["2027-01-03T20:30:00", "2027-01-03T17:45:00"], ["2027-01-04T05:00:00", "2027-01-03T20:15:00"], ["2027-01-04T10:07:00", "2027-01-04T08:40:00"]]) assert.equal(due(at(now)), at(slot), now); });
test("更新が済み、予想が載っていれば、何も言わない", () => {
  assert.deepEqual(judge(good, at("2027-01-03T21:47:00")), []); assert.deepEqual(judge({ ...good, at: "2027-01-04T08:52:00+09:00", nar: "2027-01-04" }, at("2027-01-04T10:07:00")), []);
  assert.deepEqual(judge({ ...good, at: "2027-01-06T20:20:00+09:00", next: "2027-01-10" }, at("2027-01-06T21:47:00")), [], "翌日が開催日でない夜");
});
test("更新が動いていない、失敗した、予想が載っていないときは知らせる", () => {
  const night = at("2027-01-03T21:47:00"); for (const h of [{ ...good, at: null }, { ...good, at: "2027-01-03T17:55:00+09:00" }, { ...good, ok: false, trouble: ["中央の出馬表を取れない"] }, { ...good, next: "2027-01-04" }]) assert.equal(judge(h, night).length, 1, JSON.stringify(h));
  assert.equal(judge({ ...good, at: "2027-01-04T08:52:00+09:00", next: "2027-01-04", nar: "2027-01-01" }, at("2027-01-04T10:07:00")).length, 2, "当日の朝");
});
const site = (over = {}) => async (u) => { const p = new URL(u).pathname, v = over[p] ?? { "/": 401, "/data/index.json": 401, "/health": good }[p]; if (v instanceof Error) throw v; return typeof v === "number" ? new Response("", { status: v }) : Response.json(v); };
test("合言葉なしでデータが見える、開けない、つながらないときも知らせる", async () => {
  const now = at("2027-01-03T21:47:00"); assert.deepEqual(await look(site(), now), []); for (const over of [{ "/data/index.json": 200 }, { "/": 503 }, { "/health": 404 }, { "/": new TypeError("つながらない") }]) assert.equal((await look(site(over), now)).length, 1);
});
test("発走したレースにオッズを1つも取れていない日は、夕方から知らせる", () => {
  const h = (live) => ({ ...good, at: "2027-01-05T17:58:00+09:00", race: "2027-01-05", next: "2027-01-09", nar: "2027-01-05", live }), now = at("2027-01-05T19:07:00"), fine = { day: "2027-01-05", due: 9, have: 9 };
  assert.deepEqual(judge(h({ race: fine, nar: fine }), now), []); assert.equal(judge(h({ race: fine, nar: { ...fine, have: 0 } }), now).length, 1); assert.equal(judge(h({ race: null, nar: null }), now).length, 2); assert.deepEqual(judge(h({ race: fine, nar: { ...fine, due: 1, have: 0 } }), now), []);
  assert.deepEqual(judge({ ...h({ race: fine, nar: null }), nar: "2027-01-04" }, now), [], "地方のない日"); assert.deepEqual(judge(h(undefined), now), []);
});
