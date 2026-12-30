import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { BACK, NEW, central, forget, learn, local, mixed, refit, rest, seats } from "./blend.mjs";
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
    return { d: date(Math.floor(k / per)), market, vs: { base, r1 }, edge: base, w: draw(norm(market.map((m, i) => m * Math.exp(real[i]))), next) };
  });
}
test("案の割合は、いつも合計1。新しい案は決まった割合で入り、やめた案の分は残りで分ける", () => {
  assert.deepEqual(Object.entries(seats({}, ["base", "r1", "r2", "r3"])).map(([k, v]) => [k, +v.toFixed(6)]), [["base", .7], ["r1", .1], ["r2", .1], ["r3", .1]]);
  const s = seats({ base: .5, r1: .3, r2: .2 }, ["base", "r1", "r4"]); close(total(s), 1); close(s.r4, NEW); close(s.base / s.r1, .5 / .3);
});
test("本当に当たる案の割合が増え、混ぜた予想はもとの予想より正確になる", () => { const r = central(live(made(1500, { truth: "r1", size: .3 }))); assert.ok(r.weights.r1 > .95, JSON.stringify(r)); assert.ok(r.gain > 5); });
const bent = (r, e) => norm(r.market.map((m, i) => m * Math.exp(e[i])));
// 前の日までの割合で混ぜた予想を、画面に出したもの（edge）として入れる
function live(races) { const out = []; for (const d of [...new Set(races.map((r) => r.d))]) { const w = seats(central(out).weights, ["base", "r1"]); for (const r of races.filter((q) => q.d === d)) { const p = mixed(w, { base: bent(r, r.vs.base), r1: bent(r, r.vs.r1) }); out.push({ ...r, edge: p.map((v, i) => Math.log(v / r.market[i])) }); } } return out; }
test("1日1レースなら、もとの予想に負ける分は、どんな結果でも決まった線を超えない", () => {
  for (let seed = 1; seed <= 6; seed++) for (const size of [.05, .3, 1]) { const r = central(live(made(120, { truth: seed % 2 ? "base" : null, size, seed, per: 1 }))); assert.ok(r.gain >= Math.log(1 - NEW) + 120 * Math.log(1 - BACK) - 1e-2, `${seed} ${size} ${r.gain}`); }
});
test("1日分をまとめて直しても、もとの予想が正しいときの損は、平均すると同じ線に収まる（1回ごとには超えることがある）", () => {
  const gains = Array.from({ length: 20 }, (_, i) => central(live(made(900, { truth: "base", size: .03 + .006 * (i + 1), seed: (i + 1) * 71 }))).gain), mean = gains.reduce((a, b) => a + b) / gains.length;
  assert.ok(mean > Math.log(1 - NEW) + 30 * Math.log(1 - BACK), `${mean}`);
});
test("その日の割合は、その日の結果を知らずに決まる", () => {
  const all = made(60, { truth: "r1" }), flip = all.map((r, k) => (k < 30 ? r : { ...r, w: (r.w + 1) % 10 })), a = live(all), b = live(flip);
  a.forEach((r, k) => assert.deepEqual(r.edge, b[k].edge)); assert.notDeepEqual(central(a).weights, central(b).weights);
});
test("途中で当たる案が入れ替わっても、割合が付いていく", () => {
  const before = made(3000, { truth: "r1", size: .3 }), after = made(3000, { truth: "base", size: .3, seed: 8 }).map((r) => ({ ...r, d: `2028${r.d.slice(4)}` }));
  assert.ok(central(before).weights.base < .01); assert.ok(central([...before, ...after]).weights.base > .9);
});
test("休んだ案の割合は変えず、やめた案の分だけを分ける", () => {
  const all = made(300, { truth: "r1", size: .4 }), last = "2027-03-01", off = { ...all[0], d: last, vs: { base: all[0].vs.base } }, before = central(all).weights;
  close(central([...all, off], ["r1"]).weights.r1, before.r1, 1e-2); assert.deepEqual(Object.keys(central([...all, off], []).weights), ["base"]);
  close(central([...all, off, { ...all[1], d: "2027-03-02" }]).weights.r1, before.r1, .05);
});
test("入れ替えに使う差は、その案が加わってからのレースだけで数える", () => {
  const all = made(90, { truth: "r1" }).map((r, k) => (k < 60 ? { ...r, vs: { base: r.vs.base } } : r)), { each } = central(all); assert.deepEqual(Object.keys(each), ["r1"]); assert.equal(each.r1.races, 30);
  close(each.r1.log, all.slice(60).reduce((t, r) => t + Math.log(bent(r, r.vs.r1)[r.w] / bent(r, r.vs.base)[r.w]), 0), 1e-3);
});
test("戻す分だけ最初の割合に近づき、合計は1のまま", () => { const w = rest({ base: 0, r1: 1 }, .1); close(w.base, .09); close(total(w), 1); });
test("古い記録は、決めた日数で半分忘れ、出発点は残る", () => { assert.deepEqual(forget([[30]], [[10]], 60, 60), [[20]]); close(forget([[30]], [[10]], 6e4, 60)[0][0], 10); });
test("その日に予想のない案は、割合が変わらない", () => { const p = [.5, .5], { weights } = learn({ base: .6, r1: .2, r2: .2 }, [{ w: 0, chances: { base: p, r1: [.9, .1] } }]); close(weights.r2, .2); close(total(weights), 1); assert.ok(weights.r1 > .2); });
test("改良案のない日は、何も変えない", () => { const r = central([{ d: "2027-01-05", market: [.5, .5], w: 0 }]); assert.deepEqual(r, { weights: {}, races: 0, gain: 0, since: null, each: {} }); });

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
