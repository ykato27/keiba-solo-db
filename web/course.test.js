import test from "node:test";
import assert from "node:assert/strict";
import { path } from "./course.js";

test("どのコースも切れ目なくつながり、進む向きと回りが合う", () => {
  for (const [course, left] of [["東京", 1], ["中山", 0], ["京都", 0], ["阪神", 0], ["中京", 1], ["新潟", 1], ["福島", 0], ["小倉", 0], ["札幌", 0], ["函館", 0]]) for (const surface of ["芝", "ダート"]) for (const distance of [1000, 1200, 1600, 2400]) {
    const P = path({ course, surface, distance }); assert.ok(P.R > 60, `${course}${surface}${distance} ${P.R}`); let turn = 0;
    for (let q = -P.lap; q < 0; q += 5) { const a = P.at(q), b = P.at(q + 5), d = Math.hypot(b.x - a.x, b.z - a.z); assert.ok(Math.abs(d - 5) < .02, `${course} ${q} ${d}`); const fwd = (Math.cos(a.yaw) * (b.x - a.x) - Math.sin(a.yaw) * (b.z - a.z)) / d; assert.ok(fwd > .999); turn += Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)); }
    assert.ok(Math.abs(turn - (left ? 1 : -1) * 2 * Math.PI) < .05, `${course} 回り ${turn}`); const goal = P.at(0), rail = P.at(0, 5); assert.ok(Math.abs(goal.x) < 1e-6 && Math.abs(rail.z - 5) < 1e-6);
  }
});
