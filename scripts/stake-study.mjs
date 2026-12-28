// 買う決まり（experiments/stake.yaml の dev_check）を、2024-04〜2025-12のレースで参考として計算する。決まりを選び直すためには使わない。
// 使い方: node scripts/stake-study.mjs → reports/stake_dev.json
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RULE, calm, decide } from "../web/stake.js";
import { rng, spread } from "./score.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), DATA = process.env.KEIBA_DATA_DIR || path.join(os.homedir(), "data", "keiba-solo-db"), out = path.join(ROOT, "reports", "stake_dev.json");
if (fs.existsSync(out)) { console.log("計算済み。決まりを選び直さないため、もう一度は動かさない"); process.exit(1); }
const cal = JSON.parse(fs.readFileSync(path.join(ROOT, "web", "cal.json"))), quarter = (d) => `${d.slice(0, 4)}Q${Math.ceil(+d.slice(5, 7) / 3)}`;
const base = (odds) => { const w = odds.map((o) => o ** -cal.b), all = w.reduce((a, b) => a + b); return w.map((v) => v / all); };
const races = JSON.parse(fs.readFileSync(path.join(DATA, "record_input.json"), "utf8").replace(/\bNaN\b/g, "null")).filter((r) => r.no.length >= 5 && r.pay.win).map((r) => ({ ...r, q: quarter(r.d), market: base(r.odds), won: r.no.map((no) => (r.pay.win[no] || 0) / 100) })).sort((a, b) => (a.d < b.d ? -1 : 1));

// それより前の四半期だけから s を選ぶ。最初の四半期は、縮めない値（1）から始める
const GRID = Array.from({ length: 21 }, (_, i) => i / 20), like = GRID.map(() => 0), S = {};
for (const q of [...new Set(races.map((r) => r.q))]) {
  S[q] = like.some((v) => v) ? GRID[like.indexOf(Math.max(...like))] : 1;
  for (const r of races) if (r.q === q) { const w = r.won.findIndex((v) => v > 0); GRID.forEach((s, i) => (like[i] += Math.log(calm(r.market, r.edge, s)[w]))); }
}
function play(rule, { shrink = true, noise = 0, bank = 0 } = {}) {
  const next = rng(20261228), days = {}, top = []; let money = bank, peak = bank, fall = 0, n = 0, hit = 0;
  for (const r of races) {
    const gauss = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()), odds = noise ? r.odds.map((o) => Math.max(1, o * Math.exp(noise * gauss()))) : r.odds, market = noise ? base(odds) : r.market;
    const { picks } = decide({ odds, market, edge: r.edge }, money || 1e5, { ...RULE, a: 0, ...rule, s: shrink ? S[r.q] : 1 }), d = (days[r.d] ??= [0, 0]);
    for (const p of picks) { const stake = bank ? p.stake : 100, back = stake * r.won[p.i]; d[0] += stake; d[1] += back; n++; hit += back > 0; top.push(back); if (bank) money += back - stake; }
    peak = Math.max(peak, money); fall = Math.max(fall, peak ? 1 - money / peak : 0);
  }
  const used = Object.values(days).reduce((s, d) => s + d[0], 0), back = Object.values(days).reduce((s, d) => s + d[1], 0), best = top.sort((a, b) => b - a).slice(0, 10).reduce((a, b) => a + b, 0);
  return { bets: n, hits: hit, races: races.length, roi: +(back / used).toFixed(4), ci: spread(Object.values(days)), roi_without_top10: +((back - best) / used).toFixed(4), ...(bank ? { start: bank, end: Math.round(money), max_fall: +fall.toFixed(3) } : {}) };
}
const report = { period: [races[0].d, races.at(-1).d], shrink_by_quarter: S, a: play({ need: 1 }, { shrink: false }), b: play({ need: 1 }), c: play({}), c_noise: play({}, { noise: .16 }), c_bank: play({}, { bank: 1e5 }) };
fs.writeFileSync(out, JSON.stringify(report, null, 1)); console.log(JSON.stringify(report, null, 1));
