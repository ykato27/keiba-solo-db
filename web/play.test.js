import test from "node:test";
import assert from "node:assert/strict";
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { nextOut, localOut } = await import("./play.js"), say = (...a) => nextOut(...a).join("").replace(/<[^>]+>/g, "");
test("中央の次の予想が、出ているか、いつ出るかを言う", () => {
  const ix = { days: [{ date: "2026-12-28" }], next: ["2027-01-04"] };
  assert.match(say(ix, "2026-12-30", 12), /1月4日（月）.*1月3日（日）の夜8時半ごろに出ます/); assert.match(say(ix, "2027-01-03", 12), /今夜8時半/);
  assert.match(say(ix, "2027-01-03", 22), /まだ入っていません/); assert.match(say(ix, "2027-01-04", 7), /まだ入っていません/);
  assert.match(say({ days: [{ date: "2027-01-04" }], next: ["2027-01-04", "2027-01-05"] }, "2027-01-03", 21), /1月4日（月）の中央競馬の予想は、もう出ています。.*1月5日（火）/); assert.equal(say(null, "2027-01-03", 9), "");
  const sat = { days: [{ date: "2027-01-10" }, { date: "2027-01-09" }], next: ["2027-01-16"] }; assert.match(say(sat, "2027-01-09", 21), /1月9日（土）と1月10日（日）の中央競馬の予想は、もう出ています。1月16日（土）/);
});
test("地方の今日の予想が、何時から出るかを言う", () => {
  const cards = ["14:40", "9:50", "20:30"].map((time) => ({ date: "2026-12-30", time })), at = (t) => localOut(cards, new Date(`2026-12-30T${t}`)).join("").replace(/<[^>]+>/g, "");
  assert.match(at("08:59"), /9時20分ごろから/); assert.match(at("12:00"), /順に出ています/); assert.equal(at("21:00"), ""); assert.deepEqual(localOut([]), []);
});
