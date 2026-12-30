import test from "node:test";
import assert from "node:assert/strict";
import { prepare, decide, run, seeded, lean, STEP, margin } from "./sim.js";

const pace = { front: .2, early: [.0966, .5457, -.0359, .2724], late: [-.0293, .8049, -.0329, .1526], edge: { "ダート/短/良": -3.2, "ダート/短/重": -3.6, "芝/長/良": -1.9 }, crowd: { ダート: 2.1, 芝: 1.6 }, par: { "中山/ダート/1200": { 良: 71.8, 重: 70.6 } }, laps: {} };
const weights = [30, 18, 12, 9, 7, 6, 5, 4, 3, 2, 2, 1, .5, .3, .15, .05], sum = weights.reduce((a, b) => a + b, 0);
const race = (over = {}) => ({ course: "中山", surface: "ダート", distance: 1200, going: "良", horses: weights.map((w, i) => ({ no: i + 1, p: w / sum, lean: i === 5 ? null : (i * 7 % 16) / 15 })), ...over });

test("何度も走らせると、勝つ確率は画面の値と一致する", () => {
  for (const over of [{}, { going: "重" }, { surface: "芝", distance: 2500, course: "東京" }]) {
    const ready = prepare(race(over), pace), r = seeded(1), win = new Array(16).fill(0), N = 20000;
    for (let i = 0; i < N; i++) win[decide(ready, r).order[0]]++;
    win.forEach((w, i) => { const p = weights[i] / sum; assert.ok(Math.abs(w / N - p) < .008 + 4 * Math.sqrt(p * (1 - p) / N), `${i + 1}番 ${w / N} ${p}`); });
  }
});
test("前に行けた馬の勝ちやすさは、芝よりダートで大きい", () => {
  const front = (over) => { const ready = prepare(race(over), pace), r = seeded(2); let s = 0; for (let i = 0; i < 6000; i++) { const d = decide(ready, r); s += d.late[d.order[0]]; } return s / 6000; };
  assert.ok(front({}) < front({ surface: "芝", distance: 2500 }) - .02); assert.ok(front({ going: "重" }) < front({}));
});
test("馬は後ろへ下がらず、計算した着順とタイムどおりにゴールする", () => {
  for (const over of [{}, { surface: "芝", distance: 2500 }, { distance: 1000, horses: race().horses.slice(0, 5) }]) {
    const ready = prepare(race(over), pace);
    for (let seed = 1; seed < 30; seed++) {
      const g = run(ready, seed), cross = g.x.map((x) => { let s = 1; while (x[s] < g.D - .01) s++; return (s - 1 + (g.D - x[s - 1]) / (x[s] - x[s - 1])) * STEP; });
      g.x.forEach((x) => { for (let s = 1; s < g.steps; s++) assert.ok(x[s] >= x[s - 1] && x[s] - x[s - 1] < 2.3, `速さ ${(x[s] - x[s - 1]) / STEP}`); });
      cross.forEach((t, i) => assert.ok(Math.abs(t - g.finish[i]) < .06, `${i} ${t} ${g.finish[i]}`));
      assert.ok(g.last < 9 && g.finish[g.order[0]] > ready.time * .97 && g.finish[g.order[0]] < ready.time * 1.03);
    }
  }
});
test("馬どうしが重なって走る時間は、ごくわずか", () => {
  const ready = prepare(race({ surface: "芝", distance: 2500 }), pace); let bad = 0, all = 0;
  for (let seed = 1; seed < 12; seed++) { const g = run(ready, seed); for (let s = 0; s < g.steps; s += 5) for (let i = 0; i < g.n; i++) for (let j = 0; j < i; j++) { all++; if (Math.abs(g.x[i][s] - g.x[j][s]) < 2.2 && Math.abs(g.y[i][s] - g.y[j][s]) < .75) bad++; } }
  assert.ok(bad / all < .002, `${bad}/${all}`);
});
test("同じ番号からは同じレースになり、近走のない馬も走れる", () => {
  const ready = prepare(race(), pace); assert.deepEqual(run(ready, 5).order, run(ready, 5).order); assert.equal(lean([]), null); assert.equal(margin(0), "同着"); assert.equal(margin(.17), "1馬身"); assert.equal(margin(.42), "2 1/2馬身");
});

test("脚質は3コーナーの位置で決める。通過順が2つの古い形でも、4つの形でも同じ", () => { const run = (at) => [, , , , , , 11, , , , , , at]; for (const at of [[3, 9], [8, 7, 3, 9]]) assert.equal(lean([run(at)]), .2); assert.equal(lean([run([3])]), .2); });
