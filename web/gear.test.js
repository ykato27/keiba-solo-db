import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { outfit, shown, PARTS } from "./gear.js";

function shape(name) { const b = zlib.gunzipSync(fs.readFileSync(new URL(`./avatar/${name}.bin`, import.meta.url))), buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length), [k, f] = new Uint32Array(buf, 0, 2); let at = 8; const take = (A, n) => { const v = new A(buf, at, n); at += v.byteLength; return v; };
  const i = take(Uint32Array, f * 3), p = take(Int16Array, k * 3), u = take(Int16Array, k * 2), m = take(Uint16Array, k), n = take(Int8Array, k * 4), b2 = take(Uint8Array, k * 4), w = take(Uint8Array, k * 4), s = take(Uint8Array, k); return { p, u, i, m, n, b: b2, w, s }; }
const BONES = JSON.parse(fs.readFileSync(new URL("./avatar/rig.json", import.meta.url))).bones.length;

for (const [name, fine] of [["mid", .6], ["far", .35]]) test(`${name}: 足した形は、元の形を変えず、すべての部品がそろう`, () => {
  const s = shape(name), o = outfit(s, fine), k = s.s.length, all = o.s.length;
  assert.deepEqual(o.p.subarray(0, k * 3), s.p); assert.deepEqual(o.i.subarray(0, s.i.length), s.i);
  assert.equal(o.p.length, all * 3); assert.equal(o.u.length, all * 2); assert.equal(o.n.length, all * 4); assert.equal(o.b.length, all * 4); assert.equal(o.w.length, all * 4); assert.equal(o.m.length, all);
  assert.deepEqual([...new Set(o.s.subarray(k))].sort((a, b) => a - b), Object.values(PARTS).sort((a, b) => a - b));
  for (let i = s.i.length; i < o.i.length; i++) assert.ok(o.i[i] >= k && o.i[i] < all);
  for (let v = k; v < all; v++) { const w = o.w.subarray(v * 4, v * 4 + 4), sum = w[0] + w[1] + w[2] + w[3]; assert.ok(Math.abs(sum - 255) <= 3, `骨の重み ${sum}`); assert.ok(o.b.subarray(v * 4, v * 4 + 4).every((b) => b < BONES)); const l = Math.hypot(o.n[v * 4], o.n[v * 4 + 1], o.n[v * 4 + 2]); assert.ok(l > 120 && l < 130, `向き ${l}`); }
  const at = (part) => { const v = []; for (let q = k; q < all; q++) if (o.s[q] === PARTS[part]) v.push([0, 1, 2].map((c) => o.p[q * 3 + c] * 2.4 / 32767)); return [0, 1, 2].map((c) => [Math.min(...v.map((p) => p[c])), Math.max(...v.map((p) => p[c]))]); };
  assert.ok(at("丸い飾り")[0][1] < -1.0); assert.ok(at("チークピーシーズ")[1][0] < -.08 && at("チークピーシーズ")[1][1] > .08); assert.ok(at("帽子の玉")[2][0] > 2.05); // しっぽの後ろ、左右の頬、帽子の上
});
test("見せる部品の数は、選んだ物だけを数える", () => { assert.equal(shown([]), 0); assert.equal(shown(["", null, false, undefined]), 0); assert.equal(shown(["丸い飾り"]), 1); assert.equal(shown(["リボン", "ボブ"]), 2 + 2 ** 9); assert.equal(shown(["騎手なし"]) , 2 ** 14); assert.ok(shown([...Object.keys(PARTS)]) < 2 ** 14); });
