import assert from "node:assert/strict";
import { test } from "node:test";
import { again, eve } from "./keeper.js";
const at = (t) => Date.parse(`${t}:00+09:00`), ok = (t) => ({ at: `${t}:00+09:00`, ok: true, trouble: [] }), seen = { next: "2027-01-10", nar: "2027-01-08" };
test("更新が終わっていないか、途中で止まったときだけやり直す", () => {
  const night = at("2027-01-08T21:00"); assert.equal(again(ok("2027-01-08T20:25"), seen, night), false); assert.equal(again(ok("2027-01-08T17:55"), seen, night), true); assert.equal(again(null, seen, night), true);
  const bad = (why) => ({ ...ok("2027-01-08T20:25"), ok: false, trouble: [why] }); assert.equal(again(bad("更新が途中で止まった"), seen, night), true); for (const why of ["取得を拒否された", "地方の更新に失敗した", "改良案の一部を使えない"]) assert.equal(again(bad(why), seen, night), false, why);
  assert.equal(again(ok("2027-01-08T08:50"), seen, at("2027-01-08T18:30")), true); assert.equal(again(ok("2027-01-08T08:50"), seen, at("2027-01-08T18:00")), false, "始まったばかりなら待つ"); assert.equal(again(null, seen, at("2027-01-09T01:00")), false, "夜の学習の時間には動かさない");
});
test("やり直しても止まったら、次の更新までくり返さない", () => {
  const bad = (t) => ({ at: `2027-01-08T${t}:00+09:00`, ok: false, trouble: ["更新が途中で止まった"] }), go = (ran, t) => again(bad(ran), { next: "2027-01-09", nar: "2027-01-07" }, at(`2027-01-08T${t}`));
  assert.equal(go("20:50", "21:00"), true); assert.equal(go("21:20", "21:30"), false); assert.equal(go("18:20", "18:30"), true); assert.equal(go("08:55", "09:00"), true); assert.equal(go("09:20", "09:30"), false);
});
test("朝は、今日の予想がもう載っていれば、直前オッズの記録とぶつからないようにやり直さない", () => {
  const late = ok("2027-01-08T20:25"), now = at("2027-01-09T09:00"); assert.equal(again(late, { next: "2027-01-10", nar: "2027-01-09" }, now), false); assert.equal(again(late, { next: "2027-01-09", nar: "2027-01-09" }, now), true); assert.equal(again(late, { next: "2027-01-10", nar: "2027-01-08" }, now), true); assert.equal(again(late, { next: undefined, nar: "" }, now), true);
});
test("知らせは、開催の前の夜に、続く開催なら最初の1回だけ", () => {
  const d = (...v) => v.map((date) => ({ date })); assert.equal(eve(d("2027-01-09", "2027-01-05"), at("2027-01-08T21:00")), "2027-01-09"); assert.equal(eve(d("2027-01-10", "2027-01-09"), at("2027-01-09T21:00")), null); assert.equal(eve(d("2027-01-05"), at("2027-01-08T21:00")), null); assert.equal(eve(d("2027-01-09"), at("2027-01-08T18:30")), null);
});
