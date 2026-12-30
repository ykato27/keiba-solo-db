import test from "node:test";
import assert from "node:assert/strict";
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { nextOut } = await import("./play.js"), say = (...a) => nextOut(...a).join("").replace(/<[^>]+>/g, "");
test("中央の次の予想が、出ているか、いつ出るかを言う", () => {
  const ix = { days: [{ date: "2026-12-28" }], next: ["2027-01-04"] };
  assert.match(say(ix, "2026-12-30", 12), /1月4日（月）.*1月3日（日）の夜8時半ごろに出ます/); assert.match(say(ix, "2027-01-03", 12), /今夜8時半/);
  assert.match(say(ix, "2027-01-03", 22), /まだ入っていません/); assert.match(say(ix, "2027-01-04", 7), /まだ入っていません/);
  assert.match(say({ days: [{ date: "2027-01-04" }], next: ["2027-01-04", "2027-01-05"] }, "2027-01-03", 21), /1月4日（月）の中央競馬の予想は、もう出ています。.*1月5日（火）/); assert.equal(say(null, "2027-01-03", 9), "");
});
