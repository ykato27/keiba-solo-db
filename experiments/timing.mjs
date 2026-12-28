// 発走前のオッズで選んだ場合と、確定オッズで選んだ場合を比べる（中央）。決まりは experiments/timing.yaml。
// timing.py から動かす。確定オッズを入れて計算した予想のずれを、標準入力で受け取る。何も書き込まない。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { base, pair } from "../scripts/forward.mjs";
import { spread } from "../scripts/score.mjs";
import { RULE, decide } from "../web/stake.js";

const FEW = 30, mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null), pct = (v) => (v == null ? null : +(100 * (Math.exp(v) - 1)).toFixed(1));

// races は scripts/forward.mjs の pair が作る形。late は { レースの番号: { 馬番: 確定オッズを入れた予想のずれ } }。どちらも全頭分あるレースだけを使う
export function timing(races, late, b) {
  const use = races.filter((r) => r.final?.every((o) => o > 0) && r.no.every((n) => late[r.id]?.[n] != null)), days = {}, moved = { all: [], before: [], after: [] }, bets = { before: 0, after: 0, both: 0 };
  for (const r of use) {
    const day = (days[r.d] ??= { before: [0, 0], after: [0, 0] }), move = r.odds.map((o, i) => Math.log(r.final[i] / o));
    const picks = {
      before: decide(r, 1e5, { ...RULE, g: 0 }).picks.map((p) => p.i),
      after: decide({ odds: r.final, market: base(r.final, b), edge: r.no.map((n) => late[r.id][n]) }, 1e5, { ...RULE, a: 0, g: 0 }).picks.map((p) => p.i),
    };
    r.odds.forEach((o, i) => { if (o >= RULE.odds[0] && o <= RULE.odds[1]) moved.all.push(move[i]); });
    for (const k of ["before", "after"]) for (const i of picks[k]) { bets[k]++; moved[k].push(move[i]); day[k][0] += 100; day[k][1] += Math.round(100 * r.won[i]); }
    bets.both += picks.before.filter((i) => picks.after.includes(i)).length;
  }
  const side = (k) => { const D = Object.values(days).map((d) => d[k]), stake = D.reduce((s, d) => s + d[0], 0), back = D.reduce((s, d) => s + d[1], 0); return { bets: bets[k], roi: stake ? +(back / stake).toFixed(4) : null, ci: bets[k] >= FEW ? spread(D) : null, moved: pct(mean(moved[k])) }; };
  return { races: use.length, days: Object.keys(days).length, both: bets.both, before: side("before"), after: side("after"), all: { horses: moved.all.length, moved: pct(mean(moved.all)) }, enough: Math.min(bets.before, bets.after) >= 300 };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), WEB = process.argv[2] || path.join(ROOT, "web", "data"), LIVE = path.join(process.env.KEIBA_DATA_DIR || path.join(os.homedir(), "data", "keiba-solo-db"), "live"), read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
  const { b } = read(path.join(ROOT, "web", "cal.json")), files = fs.readdirSync(LIVE).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort();
  const races = files.flatMap((f) => { const card = path.join(WEB, `day-${f}`); return fs.existsSync(card) ? pair(read(card), read(path.join(LIVE, f)), b) : []; });
  console.log(JSON.stringify(timing(races, JSON.parse(fs.readFileSync(0, "utf8")), b), null, 1));
}
