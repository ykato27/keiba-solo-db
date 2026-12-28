// 発走前に出した予想と買い目を、直前オッズの記録と実際の払戻で採点し、次に使う s と a を選び直す。毎日の更新（keiba/cloud.py）が動かす。
// 決まりは experiments/stake.yaml。その日の採点には、前の日までの記録から選んだ値だけを使う。結果は web/data/forward.json。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RULE, calm, decide, flowOf } from "../web/stake.js";
import { spread } from "./score.mjs";

const ENOUGH = 300, SURE = 20, WIDE = .3, ORDER = ["t05", "t10"]; // 採点に使う記録。5分前がなければ10分前
export function base(odds, b) { const w = odds.map((o) => o ** -b), all = w.reduce((x, y) => x + y); return w.map((v) => v / all); }

// 1日分の、採点できるレース。days は画面用のデータ、live は直前オッズの記録
export function pair(cards, live, b) {
  const out = [];
  for (const r of cards) {
    const shot = ORDER.map((s) => live.log[r.id]?.find((q) => q.slot === s)).find(Boolean); if (!shot || !r.early || !r.pay?.win) continue;
    const hs = r.horses.filter((h) => shot.odds[h.no] && h.edge != null); if (hs.length < 5) continue;
    const early = live.log[r.id].find((q) => q.slot === "t30"), odds = hs.map((h) => shot.odds[h.no]), won = hs.map((h) => (r.pay.win[h.no] || 0) / 100), w = won.findIndex((v) => v > 0); if (w < 0) continue;
    out.push({ id: r.id, d: r.date, no: hs.map((h) => h.no), odds, final: hs.map((h) => h.odds), edge: hs.map((h) => h.edge), market: base(odds, b), flow: early ? flowOf(hs.map((h) => early.odds[h.no]), odds) : null, won, w });
  }
  return out;
}

// オッズの下落の効き方 g を選ぶ。勝ち馬の対数尤度に、0へ寄せる力を足したものの頂点（ニュートン法）
export function fitFlow(races, s) {
  let g = 0; const use = races.filter((r) => r.flow);
  for (let k = 0; k < 20; k++) {
    let d = -g / WIDE ** 2, h = 1 / WIDE ** 2;
    for (const r of use) { const p = calm(r.market, r.edge, s, r.flow, g), m = p.reduce((t, v, i) => t + v * r.flow[i], 0); d += r.flow[r.w] - m; h += p.reduce((t, v, i) => t + v * (r.flow[i] - m) ** 2, 0); }
    g += d / h; if (Math.abs(d / h) < 1e-9) break;
  }
  return g;
}

// races は日付順。prior は、開発期間での s ごとの当てはまり（experiments/shrink_dev.json）
export function score(races, prior) {
  const like = [...prior.like], rule = { ...RULE }, days = {}, picks = [], past = [], turns = []; let xx = 0, xy = 0, gain = 0, sure = 1, flow = false, g = 0, lead = 0, best = 1;
  const choose = () => { // 前の日までの記録だけで、次の日に使う値を決める
    rule.s = prior.grid[like.indexOf(Math.max(...like))]; if (past.length >= ENOUGH) rule.a = +Math.min(1, Math.max(0, -xy / xx)).toFixed(3); g = +fitFlow(past, rule.s).toFixed(3); rule.g = flow ? g : 0;
  };
  for (const day of [...new Set(races.map((r) => r.d))].sort()) {
    choose(); const today = races.filter((r) => r.d === day); days[day] = [0, 0];
    for (const r of today) {
      gain += Math.log(calm(r.market, r.edge, 1)[r.w] / r.market[r.w]);
      if (r.flow) lead += (flow ? -1 : 1) * Math.log(calm(r.market, r.edge, rule.s, r.flow, g)[r.w] / calm(r.market, r.edge, rule.s)[r.w]); // いま使っていない方が、どれだけ上か
      const bets = decide(r, 1e5, rule).picks; let grown = 1;
      for (const p of bets) { const x = Math.min(.1 / bets.length, p.full); days[day][0] += 100; days[day][1] += Math.round(100 * r.won[p.i]); grown += x * (r.won[p.i] - 1); picks.push({ id: r.id, no: r.no[p.i], odds: r.odds[p.i], final: r.final[p.i], back: Math.round(100 * r.won[p.i]) }); }
      sure *= grown; best = Math.max(best, sure); // 回収率が100%以下なら、この積が20に届くことはほとんどない
    }
    for (const r of today) { // ここから先は、次の日のための記録
      past.push(r); prior.grid.forEach((s, i) => (like[i] += Math.log(calm(r.market, r.edge, s)[r.w])));
      r.edge.forEach((e, i) => { if (e > 0 && r.odds[i] <= RULE.odds[1]) { const x = e * rule.s; xx += x * x; xy += x * Math.log(r.final[i] / r.odds[i]); } });
    }
    if (lead >= Math.log(SURE)) { flow = !flow; lead = 0; turns.push({ day, to: flow ? "flow" : "now" }); } // 差がはっきりしたら入れ替える
  }
  choose();
  const D = Object.values(days), stake = D.reduce((s, d) => s + d[0], 0), back = D.reduce((s, d) => s + d[1], 0);
  return { rule: { s: rule.s, a: rule.a, g: rule.g }, races: races.length, days: D.length, since: races[0]?.d ?? null, until: races.at(-1)?.d ?? null, bets: picks.length, hits: picks.filter((p) => p.back).length, stake, back, ci: picks.length >= 30 ? spread(D) : null, ready: best >= SURE,
    gain: races.length ? +(gain / races.length).toFixed(4) : null, trial: { name: "flow", g, using: flow, ratio: +Math.exp(lead).toFixed(3) }, turns, picks: picks.slice(-30).reverse() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), DATA = process.env.KEIBA_DATA_DIR || path.join(os.homedir(), "data", "keiba-solo-db"), WEB = path.join(ROOT, "web", "data"), read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
  const folder = path.join(DATA, "live"), days = fs.existsSync(folder) ? fs.readdirSync(folder).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort() : [], b = read(path.join(ROOT, "web", "cal.json")).b;
  const races = days.flatMap((f) => { const card = path.join(WEB, `day-${f}`); return fs.existsSync(card) ? pair(read(card), read(path.join(folder, f)), b) : []; });
  const out = score(races, read(path.join(ROOT, "experiments", "shrink_dev.json"))); fs.writeFileSync(path.join(WEB, "forward.json"), JSON.stringify(out));
  console.log(`発走前の予想の採点 ${out.races}レース、買い${out.bets}点、s ${out.rule.s}、a ${out.rule.a}、改良案の比 ${out.trial.ratio}`);
}
