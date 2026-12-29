// 走る動きの検査。画面と同じ計算（avatar.js の表と、sim.js の歩幅・脚の振り）で、足すべり・飛び・つなぎ目・左右の動きを確かめる。
// 関節の限界は、動きを作るとき（avatar/gait.py の check）に検査する。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { bake, sway } from "./avatar.js";
import { strideAt, ampAt } from "./sim.js";

const read = (f) => JSON.parse(fs.readFileSync(new URL(`./avatar/${f}`, import.meta.url))), rig = read("rig.json"), gait = read("gait.json"), N = gait.frames, anim = bake(rig, gait), side = sway(rig, gait), LIMBS = ["hindL", "hindR", "foreL", "foreR"], WAYS = ["cruise", "drive", "whipL", "whipR", "up"];
const span = (v) => Math.max(...v) - Math.min(...v), at = (name) => rig.bones.findIndex((b) => b[0] === name), jump = (v, k) => { for (; k; k--) v = v.map((a, i) => v[(i + 1) % v.length] - a); return Math.max(...v.map(Math.abs)); };

test("着地している足は、どの速さでも地面の上でほとんど動かない", () => {
  for (const v of [2.5, 4, 6, 8, 10, 12.5, 15, 16.7, 18.5]) { const L = strideAt(v), amp = ampAt(v); LIMBS.forEach((limb, k) => {
    const x = [], y = [], z = [], stay = gait.stay[limb.slice(0, 4)]; for (let s = .02; s < stay - .02; s += .004) { const p = anim.foot(k, gait.land[limb] + s, amp); x.push(p[0] + s * L); y.push(p[1]); z.push(p[2]); }
    assert.ok(span(x) < .04, `${limb} 毎秒${v}mで前後に${(span(x) * 100).toFixed(1)}cmすべる`); assert.ok(span(y) < .006, `${limb} 毎秒${v}mで左右に${(span(y) * 100).toFixed(1)}cmすべる`); assert.ok(Math.min(...z) > -.005 && Math.max(...z) < .03, `${limb} 毎秒${v}mで高さ${(Math.min(...z) * 100).toFixed(1)}〜${(Math.max(...z) * 100).toFixed(1)}cm`); }); }
});
test("着地していない足は、地面にもぐらない", () => { LIMBS.forEach((limb, k) => { for (let s = 0; s < 1; s += .005) for (const amp of [.3, .6, 1]) assert.ok(anim.foot(k, s, amp)[2] > -.012, `${limb} ${s.toFixed(2)}`); }); });
test("関節は1こまで飛ばず、最後のこまから最初のこまへもなめらかにつながる", () => {
  for (const w of WAYS) rig.bones.forEach(([name], b) => { const v = gait[w].rot[b].map((a) => a * 180 / Math.PI); assert.ok(jump(v, 1) < 20 && jump(v, 2) < 10, `${w} の ${name}: 1こま${jump(v, 1).toFixed(1)}度、変化の変化${jump(v, 2).toFixed(1)}度`); });
  for (const [name, rows] of Object.entries(gait.side)) for (const k of [0, 1]) assert.ok(jump(rows.map((r) => r[k] * 180 / Math.PI), 2) < 1.7, `${name} の左右の動き`);
  for (const w of WAYS) for (const [name, rot] of rig.bones.map((b, i) => [b[0], gait[w].rot[i]])) assert.ok(new Set(rot).size < 2 || rot[0] !== rot[N - 1] || rot[0] !== rot[1], `${w} の ${name} に、同じ姿勢が続けて入っている`);
});
test("腰と胸は逆にねじれ、馬と騎手の頭は揺れない", () => {
  const roll = (n) => gait.side[n].map((r) => r[0]), a = roll("croup"), b = roll("chest"); assert.ok(a.reduce((s, v, i) => s + v * b[i], 0) < 0); assert.ok(span(a) > .08 && span(a) < .16 && span(b) > .06);
  for (const n of ["head", "skull"]) assert.ok(span(roll(n)) < .01, n);
});
test("左右の脚は、着地したときに内側へ寄り、ぶつからない", () => { for (let s = 0; s < 1; s += .01) for (const [l, r] of [[0, 1], [2, 3]]) { const a = anim.foot(l, s), b = anim.foot(r, s); if (Math.abs(a[0] - b[0]) < .25 && Math.abs(a[2] - b[2]) < .2) assert.ok(a[1] - b[1] > .13, `${LIMBS[l]}と${LIMBS[r]} ${s.toFixed(2)} 間${((a[1] - b[1]) * 100).toFixed(1)}cm`); } });
test("騎手の足はあぶみから離れず、鞭を振る手は体の外を通る", () => {
  const W = N * 5 + 2, d = anim.image.data, e = side.image.data, put = (b, col, p, s) => { const i = (b * W + col) * 4, k = (b * N * 3 + s) * 4, x = d[i] * p[0] - d[i + 1] * p[2] + d[i + 2], z = d[i + 1] * p[0] + d[i] * p[2] + d[i + 3], [r, y, c, t] = e.subarray(k, k + 4); return [x - t * y * p[1], p[1] + c + y * x - r * z, z + t * r * p[1]]; };
  for (const s of ["L", "R"]) { const sole = rig.bones[at(`foot${s}`)].slice(2), grip = rig.bones[at(`hand${s}`)].slice(2), out = s === "L" ? 1 : -1;
    for (let f = 0; f < N; f++) { const foot = put(at(`foot${s}`), f, sole, f), iron = put(at("chest"), f, sole, f); assert.ok(Math.hypot(...foot.map((v, i) => v - iron[i])) < .03, `あぶみ ${s} ${f}`); const w = s === "L" ? 1 : 2, hand = put(at(`hand${s}`), N + 1 + N * w + f, grip, N * w + f); assert.ok(hand[1] * out > .17, `鞭 ${s} ${f} 手は中心から${(hand[1] * out * 100).toFixed(0)}cm`); } }
});
