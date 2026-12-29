import test from "node:test";
import assert from "node:assert/strict";
const fan = (area, since) => ({ area, since }), kept = new Map([["fans", JSON.stringify({ C1: fan("race", "2026-12-20"), N1: fan("nar", "2026-12-25"), C2: fan("race", "2026-12-28"), N2: fan("nar", "2026-12-29"), C3: fan("race", "2026-12-30") })]]);
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
// data/ の代わり。中央の方が遅く届く
const day = (date, id, names) => [{ id, date, course: "東京", no: 1, time: "10:00", horses: names.map((name, i) => ({ no: i + 1, frame: i + 1, name, finish: i + 1 })) }];
const files = { index: { days: [{ date: "2027-01-05" }, { date: "2027-01-04" }] }, "nar-index": { days: [{ date: "2027-01-05" }, { date: "2027-01-04" }] }, "day-2027-01-05": day("2027-01-05", "c5", ["C1", "C2"]), "day-2027-01-04": day("2027-01-04", "c4", ["C3"]), "nar-2027-01-05": day("2027-01-05", "n5", ["N1"]), "nar-2027-01-04": day("2027-01-04", "n4", ["N2"]) };
globalThis.fetch = async (path) => { const f = /^data\/(.*)\.json$/.exec(path)?.[1]; if (f && !f.startsWith("nar-")) await new Promise((r) => setTimeout(r, 20)); return f in files ? { ok: true, json: async () => structuredClone(files[f]) } : { ok: false, status: 404 }; };
const { fanList } = await import("./home.js");

test("推し馬は走る日の新しい順、同じ日は推し馬にした日の新しい順に並べ、中央と地方の届く順で変えない", async () => {
  const order = async () => [...(await fanList()).matchAll(/data-unfan="(\w+)"/g)].map((m) => m[1]), want = ["C2", "N1", "C1", "C3", "N2"];
  assert.deepEqual(await order(), want); assert.deepEqual(await order(), want); // 2回目は、読み終えたデータで並べる
});
