// 発走前のオッズで選んだ場合と、確定オッズで選んだ場合を比べる。決まりは experiments/timing.yaml。
// timing.py から動かす。標準入力で { edge: 確定オッズを入れた中央の予想のずれ, nar: 地方の全券種の確定オッズ } を受け取る。何も書き込まない。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { base, pair, pairLocal } from "../scripts/forward.mjs";
import { spread } from "../scripts/score.mjs";
import { chance, shares } from "../web/pools.js";
import { RULE, decide } from "../web/stake.js";

const FEW = 30, mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null), pct = (v) => (v == null ? null : +(100 * (Math.exp(v) - 1)).toFixed(1));

// races は scripts/forward.mjs の pair が作る形。late は { レースの番号: { 馬番: 確定オッズを入れた予想のずれ } }。どちらも全頭分あるレースだけを使う
export function timing(races, late, b, s = RULE.s) {
  const use = races.filter((r) => r.final?.every((o) => o > 0) && r.no.every((n) => late[r.id]?.[n] != null)), days = {}, moved = { all: [], before: [], after: [] }, bets = { before: 0, after: 0, both: 0 };
  for (const r of use) {
    const day = (days[r.d] ??= { before: [0, 0], after: [0, 0] }), move = r.odds.map((o, i) => Math.log(r.final[i] / o));
    const picks = {
      before: decide(r, 1e5, { ...RULE, s, g: 0 }).picks.map((p) => p.i),
      after: decide({ odds: r.final, market: base(r.final, b), edge: r.no.map((n) => late[r.id][n]) }, 1e5, { ...RULE, s, a: 0, g: 0 }).picks.map((p) => p.i),
    };
    r.odds.forEach((o, i) => { if (o >= RULE.odds[0] && o <= RULE.odds[1]) moved.all.push(move[i]); });
    for (const k of ["before", "after"]) for (const i of picks[k]) { bets[k]++; moved[k].push(move[i]); day[k][0] += 100; day[k][1] += Math.round(100 * r.won[i]); }
    bets.both += picks.before.filter((i) => picks.after.includes(i)).length;
  }
  const side = (k) => { const D = Object.values(days).map((d) => d[k]), stake = D.reduce((s, d) => s + d[0], 0), back = D.reduce((s, d) => s + d[1], 0); return { bets: bets[k], roi: stake ? +(back / stake).toFixed(4) : null, ci: bets[k] >= FEW ? spread(D) : null, moved: pct(mean(moved[k])) }; };
  return { races: use.length, days: Object.keys(days).length, both: bets.both, before: side("before"), after: side("after"), all: { horses: moved.all.length, moved: pct(mean(moved.all)) }, enough: Math.min(bets.before, bets.after) >= 300 };
}

// 地方のレースに、確定オッズと、それで計算し直した予想のずれを付ける。done は { レースの番号: { win: {馬番: オッズ}, pool: {券種: {"1-2": オッズ}} } }
export function settled(races, done, cal) {
  const late = {}, out = [];
  for (const r of races) {
    const q = done[r.id]; if (!q || !r.no.every((n) => q.win[n] > 0)) continue;
    const final = r.no.map((n) => q.win[n]), p = chance(r.no, q.win, shares(Object.fromEntries(r.no.map((n) => [n, q.win[n]])), q.pool), cal.w); if (!p) continue;
    const market = base(final, cal.b); late[r.id] = Object.fromEntries(r.no.map((n, i) => [n, Math.log(p[i] / market[i])])); out.push({ ...r, final });
  }
  return [out, late];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), WEB = path.join(ROOT, "web", "data"), DATA = process.env.KEIBA_DATA_DIR || path.join(os.homedir(), "data", "keiba-solo-db"), read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
  const gather = (folder, name, make) => (fs.existsSync(folder) ? fs.readdirSync(folder) : []).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort().flatMap((f) => { const card = path.join(WEB, name + f); return fs.existsSync(card) ? make(read(card), read(path.join(folder, f))) : []; });
  const plain = (r) => ({ ...r, edge: r.vs?.base ?? r.edge }); // 確定オッズの側は、もとの予想で計算してある。混ぜた予想と比べない
  const { b } = read(path.join(ROOT, "web", "cal.json")), cal = read(path.join(ROOT, "web", "nar.json")), prior = read(path.join(ROOT, "experiments", "shrink_nar.json")), given = JSON.parse(fs.readFileSync(0, "utf8"));
  const [local, late] = settled(gather(path.join(DATA, "nar", "live"), "nar-", (c, l) => pairLocal(c, l, cal)), given.nar, cal), s = prior.grid[prior.like.indexOf(Math.max(...prior.like))];
  console.log(JSON.stringify({ jra: timing(gather(path.join(DATA, "live"), "day-", (c, l) => pair(c, l, b).map(plain)), given.edge, b), nar: timing(local, late, cal.b, s) }, null, 1));
}
