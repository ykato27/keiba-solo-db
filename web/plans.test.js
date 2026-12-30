import test from "node:test";
import assert from "node:assert/strict";
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { GRAND, nextBig, plansView } = await import("./plans.js");
test("G1の日付は、早い順に並び、どれも土日か年末", () => { assert.deepEqual(GRAND.map((g) => g[0]), GRAND.map((g) => g[0]).sort()); for (const [d, name] of GRAND) assert.ok(new Date(`${d}T00:00`).getDay() === 0 || d.slice(5) === "12-28", name); });
test("当日までは今日のG1、過ぎたら次のG1。一覧が終わったら何も出さない", () => { assert.equal(nextBig("2027-05-30")[1], "日本ダービー"); assert.equal(nextBig("2027-05-31")[1], "安田記念"); assert.equal(nextBig("2028-01-01"), null); assert.match(plansView([], "2027-05-30"), /今日です/); assert.doesNotMatch(plansView([], "2028-01-01"), /G1|null/); });
