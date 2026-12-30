import test from "node:test";
import assert from "node:assert/strict";
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { passed } = await import("./advice.js"), { RULE } = await import("./stake.js");
const race = (odds, over = {}) => ({ b: { rank: [0, 1], p: [.4, .2] }, hs: odds.map((o, i) => ({ no: i + 4, odds: o })), axis: null, ...over }), text = (...a) => passed(...a).replace(/<[^>]+>/g, "");

test("◎も買うときは、何も書かない", () => { assert.equal(passed(race([3, 9]), { picks: [{ i: 1 }, { i: 0 }], ev: [1.2, 1.3] }, RULE), ""); });
test("◎を買わない理由は、見込みの金額か、オッズの範囲で書く。線に届かない金額を、届いたように見せない", () => {
  const less = text(race([2.4, 9]), { picks: [{ i: 1 }], ev: [1.0499, 1.3] }, RULE); assert.match(less, /◎の4番/); assert.match(less, /40%/); assert.match(less, /平均の戻りが104円/); assert.match(less, /105円以上/);
  const out = text(race([1.3, 9]), { picks: [{ i: 1 }], ev: [.9, 1.3] }, RULE); assert.match(out, /1\.3倍/); assert.match(out, /1\.5〜50倍/); assert.doesNotMatch(out, /平均の戻り/);
});
test("自分で別の馬に◎を付けているときは、◎と呼ばない", () => { assert.doesNotMatch(passed(race([2.4, 9], { axis: 1 }), { picks: [{ i: 1 }], ev: [.9, 1.3] }, RULE), /◎/); });
