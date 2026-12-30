import test from "node:test";
import assert from "node:assert/strict";
import { tellOpen, countIn, monday, monthOf, often, visitsLine, visitsView, weeksOf } from "./visits.js";

test("2027年6月は、週末が全部6月に入る4週になる。月をまたぐ週は、1つの月だけに入る", () => {
  assert.deepEqual(weeksOf("2027-06"), ["2027-05-31", "2027-06-07", "2027-06-14", "2027-06-21"]);
  const all = Array.from({ length: 12 }, (_, i) => weeksOf(`2027-${String(i + 1).padStart(2, "0")}`)).flat(); assert.equal(new Set(all).size, all.length); assert.equal(all.length, 52); assert.equal(all[0], "2027-01-04");
  assert.equal(monday("2027-06-27"), "2027-06-21"); assert.equal(monthOf("2027-05-31"), "2027-06"); assert.equal(monthOf("2027-01-03"), "2026-12");
});
test("同じ週に何日開いても1週。3週開いて、初めて数に入る", () => {
  const w = weeksOf("2027-06"), two = ["2027-05-31", "2027-06-05", "2027-06-06", "2027-06-13"]; assert.deepEqual(countIn(two, w), [3, 1, 0, 0]); assert.equal(often(two, w), false); assert.equal(often([...two, "2027-06-27"], w), true); assert.equal(often([...two, "2027-06-28"], w), false);
});
test("本人の分は、友人の人数に入れない", () => {
  const every = ["2027-06-01", "2027-06-08", "2027-06-15", "2027-06-22"], html = visitsView({ owner: true, people: [{ id: "me", days: every }, { id: "a", days: every }, { id: "b", days: every.slice(2) }] }, "2027-06-27").replace(/<[^>]+>/g, "");
  assert.match(html, /4週のうち3週以上開いた友人は、2人中1人です/); assert.match(html, /自分/);
});
test("友人の画面には、数えていることと、だれが見るかが出る。読めなくても出る", () => {
  for (const v of [null, { owner: false, people: [{ id: "a", days: [] }] }]) { const html = visitsLine(v); assert.match(html, /開いた日を数えています/); assert.match(html, /作った人も見ます/); assert.doesNotMatch(html, /#visits/); }
  const mine = visitsLine({ owner: true, people: [{ id: "me", days: [] }] }); assert.match(mine, /#visits/); assert.doesNotMatch(mine, /作った人も見ます/);
});
test("知らせるのは見えているときに1日1回。送れなければ、次に送り直す", async (t) => {
  const real = globalThis.fetch, had = globalThis.document, sent = []; let ok = false; globalThis.document = { hidden: true }; globalThis.fetch = async (u, { method }) => { sent.push(`${method} ${u}`); return new Response(null, { status: ok ? 204 : 502 }); };
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-05T12:00:00+09:00") });
  try {
    await tellOpen(); assert.equal(sent.length, 0); document.hidden = false; await tellOpen(); assert.deepEqual(sent, ["POST seen"]); ok = true; await tellOpen(); assert.equal(sent.length, 2); await tellOpen(); assert.equal(sent.length, 2);
    t.mock.timers.setTime(Date.parse("2027-01-06T12:00:00+09:00")); await tellOpen(); assert.equal(sent.length, 3);
  } finally { globalThis.fetch = real; globalThis.document = had; }
});
