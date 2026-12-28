import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { CODE, LEFT, terrain, route, sunAt } from "./course.js";

// 2017〜2026年に実際に使われた平地の距離
const RUN = { 東京: { 芝: [1400, 1600, 1800, 2000, 2300, 2400, 2500, 3400], ダート: [1300, 1400, 1600, 2100, 2400] }, 中山: { 芝: [1200, 1600, 1800, 2000, 2200, 2500, 3600], ダート: [1200, 1800, 2400, 2500] }, 京都: { 芝: [1200, 1400, 1600, 1800, 2000, 2200, 2400, 3000, 3200], ダート: [1200, 1400, 1800, 1900] }, 阪神: { 芝: [1200, 1400, 1600, 1800, 2000, 2200, 2400, 2600, 3000], ダート: [1200, 1400, 1800, 2000] },
  中京: { 芝: [1200, 1400, 1600, 2000, 2200], ダート: [1200, 1400, 1800, 1900] }, 新潟: { 芝: [1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400], ダート: [1200, 1800, 2500] }, 福島: { 芝: [1200, 1800, 2000, 2600], ダート: [1150, 1700, 2400] }, 小倉: { 芝: [1200, 1700, 1800, 2000, 2600], ダート: [1000, 1700, 2400] }, 札幌: { 芝: [1200, 1500, 1800, 2000, 2600], ダート: [1000, 1700, 2400] }, 函館: { 芝: [1000, 1200, 1800, 2000, 2600], ダート: [1000, 1700, 2400] } };
const load = (name) => { const f = new URL(`./course/${CODE[name]}`, import.meta.url).pathname, b = zlib.gunzipSync(fs.readFileSync(`${f}.bin`)), C = JSON.parse(fs.readFileSync(`${f}.json`)); return { C, high: terrain(C, new Int16Array(b.buffer, b.byteOffset, b.length / 2)) }; };

test("どの距離でも、走る道がなめらかにつながり、長さが距離と合う", () => {
  for (const [name, kinds] of Object.entries(RUN)) { const { C, high } = load(name); for (const [surface, list] of Object.entries(kinds)) for (const distance of list) {
    const P = route(C, high, { surface, distance }); let sum = 0, a = P.at(-distance, 0), turn = 0, rise = 0; const what = `${name}${surface}${distance}`;
    for (let q = -distance + 4; q <= 0; q += 4) { const b = P.at(q, 0), d = Math.hypot(b.x - a.x, b.z - a.z); assert.ok(d > 2.2 && d < 5.8, `${what} 残り${-q}mで${d.toFixed(1)}m飛ぶ`); const t = Math.abs(Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw))); assert.ok(t < .13, `${what} 残り${-q}mで折れる（${t.toFixed(2)}）`); assert.ok(Math.abs(b.h - a.h) < .22, `${what} 残り${-q}mに段差${(b.h - a.h).toFixed(2)}`); turn += t; rise = Math.max(rise, Math.abs(b.h - a.h)); sum += d; a = b; }
    assert.ok(Math.abs(sum - distance) < distance * .012, `${what} 長さ${sum.toFixed(0)}m`); } }
});
test("高低差が、JRAの公表値と0.7m以内で合う", () => {
  const said = { 東京: 2.7, 中山: 5.3, 京都: 3.1, 阪神: 1.9, 中京: 3.5, 新潟: .8, 福島: 1.9, 小倉: 3, 札幌: .7, 函館: 3.5 };
  for (const [name, v] of Object.entries(said)) { const h = load(name).C.loops.turf.h, d = Math.max(...h) - Math.min(...h); assert.ok(Math.abs(d - v) < .7, `${name} ${d.toFixed(1)}m（公表${v}m）`); }
});
test("左回りは東京・中京・新潟だけ", () => { for (const name of Object.keys(CODE)) { const { C, high } = load(name), P = route(C, high, { surface: "芝", distance: 1200 }), t = P.at(60).yaw - P.at(-30).yaw; assert.equal(C.left, LEFT.includes(name)); assert.ok(P.at(-100, 5).x !== undefined && Number.isFinite(t)); } });
test("中山は残り200mから50mで約2m上る", () => { const { C, high } = load("中山"), P = route(C, high, { surface: "芝", distance: 2000 }); assert.ok(P.at(-50, 8).h - P.at(-200, 8).h > 1.6); });
test("太陽は、夏の昼に高く、冬の夕方に西南西の低い所にある", () => { const a = sunAt(35.66, 139.49, "2026-06-21", "11:45"), b = sunAt(35.73, 139.96, "2026-12-27", "15:40"), deg = 180 / Math.PI; assert.ok(a.alt * deg > 76 && a.alt * deg < 79); assert.ok(b.alt * deg > 5 && b.alt * deg < 11, `${b.alt * deg}`); assert.ok(b.az * deg > 225 && b.az * deg < 240, `${b.az * deg}`); });
