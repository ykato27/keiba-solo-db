import test from "node:test";
import assert from "node:assert/strict";
const kept = new Map(); globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
const { tally, paid, marks, streak, number, quizPick, answers, words } = await import("./quiz.js"), { anniversary } = await import("./home.js");

const q = (win, ours, crowd) => ({ win, ours, crowd }), qs = [q({ 3: 420 }, 3, 5), q({ 1: 180 }, 2, 1), q({ 7: 2500 }, 1, 1), q({ 4: 330, 9: 150 }, 9, 4), q({ 2: 260 }, 2, 2)];
test("あなた・予想・1番人気を、単勝100円ずつの払戻で比べる", () => {
  const t = tally(qs, [3, 2, 7, 4, 1]); assert.deepEqual(t.me, { hits: 3, back: 3250, v: [420, 0, 2500, 330, 0] }); assert.deepEqual([t.ours.hits, t.ours.back], [3, 830]); assert.deepEqual([t.crowd.hits, t.crowd.back], [3, 770]); assert.equal(paid(qs[0], 5), 0);
  assert.equal(marks(t.me.v), "🟩⬜🟩🟩⬜"); assert.equal(words("2026-12-28", t), "買いどき競馬 腕だめし 12月28日\n🟩⬜🟩🟩⬜ 3,250円\nこのサイトの予想 830円／1番人気 770円"); assert.equal(tally(qs, [3]).ours.v.length, 1);
});
test("答えは1日5つまで。続けた日数は、今日がまだでも途切れない", () => {
  for (const d of ["2026-12-28", "2026-12-29", "2026-12-30"]) for (let i = 0; i < 7; i++) quizPick(d, i + 1); assert.equal(answers("2026-12-29").length, 5);
  assert.equal(streak("2026-12-30"), 3); assert.equal(streak("2026-12-31"), 3); assert.equal(streak("2027-01-01"), 0); quizPick("2026-12-31", 1); assert.equal(streak("2026-12-31"), 3); assert.equal(number("2026-12-28"), 1); assert.equal(number("2027-01-01"), 5);
});
test("この時期の名レースは、年をまたいでいちばん近い日を選ぶ", () => { const c = ["2023-12-24", "2024-05-26", "2025-12-28", "2025-01-06"].map((date) => ({ date })); assert.equal(anniversary(c, "2026-12-28").date, "2025-12-28"); assert.equal(anniversary(c, "2027-01-04").date, "2025-01-06"); assert.equal(anniversary(c, "2026-06-01").date, "2024-05-26"); });
