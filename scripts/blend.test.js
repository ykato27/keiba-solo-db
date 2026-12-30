import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { NEW, central, learn, local, mixed, refit, seats } from "./blend.mjs";
import { chance, partsOn, pooled } from "../web/pools.js";
import { rng } from "./score.mjs";

const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ${b}`), total = (o) => Object.values(o).reduce((x, y) => x + y, 0);
const gauss = (next) => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()), norm = (a) => { const all = a.reduce((x, y) => x + y, 0); return a.map((v) => v / all); };
const draw = (p, next) => { let u = next(), w = 0; while (w < p.length - 1 && (u -= p[w]) > 0) w++; return w; };
const date = (k) => new Date(Date.UTC(2027, 0, 1 + k)).toISOString().slice(0, 10);

// 中央の作りもの。truth は、どの案が本当の確率か（"base"、"r1"、どちらでもない null）
function made(n, { truth, size = .2, seed = 5, per = 30 }) {
  const next = rng(seed);
  return Array.from({ length: n }, (_, k) => {
    const market = norm(Array.from({ length: 10 }, () => Math.exp(gauss(next)))), base = market.map(() => .2 * gauss(next)), r1 = base.map((e) => e + size * gauss(next)), real = { base, r1 }[truth] ?? base.map((e, i) => (e + r1[i]) / 2);
    return { d: date(Math.floor(k / per)), market, vs: { base, r1 }, w: draw(norm(market.map((m, i) => m * Math.exp(real[i]))), next) };
  });
}
test("案の割合は、いつも合計1。新しい案は決まった割合で入り、やめた案の分は残りで分ける", () => {
  assert.deepEqual(Object.entries(seats({}, ["base", "r1", "r2", "r3"])).map(([k, v]) => [k, +v.toFixed(6)]), [["base", .7], ["r1", .1], ["r2", .1], ["r3", .1]]);
  const s = seats({ base: .5, r1: .3, r2: .2 }, ["base", "r1", "r4"]); close(total(s), 1); close(s.r4, NEW); close(s.base / s.r1, .5 / .3);
});
test("本当に当たる案の割合が増え、混ぜた予想はもとの予想より正確になる", () => { const r = central(made(3000, { truth: "r1" })); assert.ok(r.weights.r1 > .95, JSON.stringify(r)); assert.ok(r.gain > 5); });
test("もとの予想が正しければ、損は平均すると最初に渡した割合の分に収まる（20通りの平均。1日分をまとめて直すので、1回ごとには超えることもある）", () => {
  const gains = Array.from({ length: 20 }, (_, i) => central(made(1500, { truth: "base", size: .03 + .006 * (i + 1), seed: (i + 1) * 71 })).gain), mean = gains.reduce((a, b) => a + b) / gains.length;
  assert.ok(mean > Math.log(1 - NEW) - .02, `${mean}`); assert.ok(gains.every((g) => g > 5 * Math.log(1 - NEW)), JSON.stringify(gains));
});
test("その日の割合は、その日の結果を知らずに決まる", () => {
  const all = made(60, { truth: "r1" }), a = central(all), b = central(all.map((r, k) => (k < 30 ? r : { ...r, w: (r.w + 1) % 10 }))), first = central(all.slice(0, 30));
  assert.notDeepEqual(a.weights, b.weights); const want = all.slice(30).reduce((t, r) => { const c = Object.fromEntries(["base", "r1"].map((n) => [n, norm(r.market.map((m, i) => m * Math.exp(r.vs[n][i])))])); return t + Math.log(mixed(first.weights, c)[r.w] / c.base[r.w]); }, first.gain); close(a.gain, want, 2e-3);
});
test("その日に予想のない案は、割合が変わらない", () => { const p = [.5, .5], { weights } = learn({ base: .6, r1: .2, r2: .2 }, [{ w: 0, chances: { base: p, r1: [.9, .1] } }]); close(weights.r2, .2); close(total(weights), 1); assert.ok(weights.r1 > .2); });
test("改良案のない日は、何も変えない", () => { const r = central([{ d: "2027-01-05", market: [.5, .5], w: 0 }]); assert.deepEqual(r, { weights: {}, races: 0, gain: 0, since: null }); });

// 地方の作りもの。x は手がかり、w は勝ち馬の位置
const cal = JSON.parse(fs.readFileSync(new URL("../web/nar.json", import.meta.url), "utf8")), start = JSON.parse(fs.readFileSync(new URL("../experiments/auto_nar.json", import.meta.url), "utf8")), BETS = ["exacta", "trifecta", "quinella", "wide", "trio"];
function field(n, real, seed = 3) {
  const next = rng(seed);
  return Array.from({ length: n }, (_, k) => {
    const no = [1, 2, 3, 4, 5, 6, 7, 8], power = no.map(() => gauss(next)), win = norm(power.map((v) => Math.exp(v + .15 * gauss(next)))), odds = win.map((v) => .8 / v), share = Object.fromEntries(BETS.map((b) => { const s = norm(power.map((v) => Math.exp(v + .15 * gauss(next)))); return [b, Object.fromEntries(no.map((m, i) => [m, Math.log(s[i])]))]; }));
    const p = chance(no, Object.fromEntries(no.map((m, i) => [m, odds[i]])), share, real), market = norm(odds.map((o) => o ** -cal.b)), w = draw(p, next);
    return { id: `r${k}`, d: date(Math.floor(k / 50)), no, odds, share, market, edge: chance(no, Object.fromEntries(no.map((m, i) => [m, odds[i]])), share, cal.w).map((v, i) => Math.log(v / market[i])), w };
  });
}
test("地方の係数の直し方が、当てはまりの頂点にたどり着く", () => {
  const races = field(400, cal.w).map((r) => ({ w: r.w, x: r.no.map((m, i) => [-Math.log(r.odds[i]), ...BETS.map((b) => r.share[b][m])]) })), { w } = refit({ w: cal.w, H: start.H }, races);
  const cost = (v) => { let c = 0; const d = v.map((q, i) => q - cal.w[i]); start.H.forEach((row, i) => row.forEach((h, j) => (c += h * d[i] * d[j] / 2))); for (const { x, w: won } of races) { const s = x.map((row) => row.reduce((t, q, j) => t + q * v[j], 0)); c -= s[won] - Math.log(s.reduce((t, q) => t + Math.exp(q), 0)); } return c; };
  const best = cost(w); assert.ok(best < cost(cal.w)); for (let j = 0; j < 6; j++) for (const e of [-1e-3, 1e-3]) assert.ok(cost(w.map((v, i) => v + (i === j ? e : 0))) >= best);
});
test("地方の売れ方が変わったら、係数が付いていき、混ぜた予想がよくなる", () => { const r = local(field(4000, [1.2, .1, .1, .1, -.5, .1]), cal, start); assert.ok(r.mix.gain > 5, JSON.stringify(r.mix)); assert.ok(r.mix.weights.base < .1); });
test("地方の売れ方が変わらなければ、損はわずか", () => { const r = local(field(3000, cal.w), cal, start); assert.ok(r.mix.gain > -.4, JSON.stringify(r.mix)); });
test("画面の確率は、採点に使った確率と同じ。終わったレースには、その日の朝の係数を使う", () => {
  const races = field(200, [1, .1, .2, .1, -.5, .1]), r = local(races, cal, start), q = r.races.at(-1), win = Object.fromEntries(q.no.map((m, i) => [m, q.odds[i]])), at = partsOn({ ...cal, days: r.days }, q.d), p = pooled(q.no, win, q.share, at);
  p.forEach((v, i) => close(v, q.market[i] * Math.exp(q.edge[i]), 1e-4)); assert.deepEqual(at, r.days[q.d]); assert.notDeepEqual(at, partsOn({ ...cal, days: r.days }, "2027-12-31"));
  const later = local([...races, ...field(50, cal.w, 9).map((v) => ({ ...v, d: "2027-02-01" }))], cal, start); assert.deepEqual(later.days[q.d], at); // 後の結果で、前の日の係数は変わらない
  assert.deepEqual(partsOn(cal, "2027-01-01"), [[cal.w, 1]]); assert.equal(pooled(q.no, win, null, at), null);
});
test("混ぜ始める日より前は、もとの予想のまま", () => { const races = field(50, cal.w).map((r) => ({ ...r, d: "2026-12-30" })), r = local(races, cal, start); r.races.forEach((q, k) => q.edge.forEach((v, i) => close(v, races[k].edge[i]))); assert.equal(r.mix.races, 0); assert.deepEqual(Object.keys(r.days), [start.since]); });
