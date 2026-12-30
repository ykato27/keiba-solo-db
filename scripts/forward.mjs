// 発走前に出した予想と買い目を、直前オッズの記録と実際の払戻で採点し、次に使う s と a、改良案を混ぜる割合（blend.mjs）を選び直す。毎日の更新（keiba/cloud.py）が動かす。
// 決まりは experiments/stake.yaml。その日の採点には、前の日までの記録から選んだ値だけを使う。結果は web/data/forward.json。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FLAT, RULE, calm, decide, flat, flowOf } from "../web/stake.js";
import { chance } from "../web/pools.js";
import { central, local as blend } from "./blend.mjs";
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
    out.push({ id: r.id, d: r.date, no: hs.map((h) => h.no), odds, final: hs.map((h) => h.odds), edge: hs.map((h) => h.edge), market: base(odds, b), flow: early ? flowOf(hs.map((h) => early.odds[h.no]), odds) : null, won, w, ...(hs.every((h) => h.vs) ? { vs: Object.fromEntries(Object.keys(hs[0].vs).map((n) => [n, hs.map((h) => h.vs[n])])) } : {}) });
  }
  return out;
}

// 地方の1日分。確率は、同じ時刻に取った全券種の売れ方から出す（web/pools.js）
export function pairLocal(cards, live, cal) {
  const out = [];
  for (const r of cards) {
    const log = live.log[r.id], shot = ORDER.map((s) => log?.find((q) => q.slot === s)).find(Boolean); if (!shot?.share || !r.pay?.win) continue;
    const no = r.horses.map((h) => h.no).filter((n) => shot.win[n]); if (no.length < 5) continue;
    const odds = no.map((n) => shot.win[n]), won = no.map((n) => (r.pay.win[n] || 0) / 100), w = won.findIndex((v) => v > 0); if (w < 0) continue;
    const market = base(odds, cal.b), p = chance(no, shot.win, shot.share, cal.w), early = log.find((q) => q.slot === "t30");
    out.push({ id: r.id, d: r.date, no, odds, final: null, edge: p.map((v, i) => Math.log(v / market[i])), market, flow: early ? flowOf(no.map((n) => early.win[n]), odds) : null, won, w, share: Object.fromEntries(Object.entries(shot.share).map(([bet, of]) => [bet, Object.fromEntries(no.map((n) => [n, of[n]]))])) });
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

// 日ごとの記録。当たり外れは、発走前の予想の◎と、単勝の1番人気で比べる。like は、勝ち馬に付けていた確率の対数の合計（[サイトの予想, オッズだけ]）
// held は {日付: [行われたレース, 発走前に予想を載せたレース]}。予想の載らなかった日を数えるために、採点できなかった日も残す
export function daily(races, held) {
  const days = Object.fromEntries(Object.entries(held).map(([d, [ran, told]]) => [d, { d, ran, told, n: 0, ours: 0, crowd: 0, like: [0, 0] }])), top = (a) => a.indexOf(Math.max(...a));
  for (const r of races) {
    const o = (days[r.d] ??= { d: r.d, ran: 0, told: 0, n: 0, ours: 0, crowd: 0, like: [0, 0] }), p = calm(r.market, r.edge, 1);
    o.n++; o.ours += top(p) === r.w; o.crowd += top(r.market) === r.w; o.like[0] += Math.log(p[r.w]); o.like[1] += Math.log(r.market[r.w]);
  }
  return Object.values(days).map((o) => ({ ...o, ran: Math.max(o.ran, o.n), told: Math.max(o.told, o.n), like: o.like.map((v) => +v.toFixed(3)) })).sort((a, b) => (a.d < b.d ? 1 : -1));
}
// 1日分の、行われたレースと、予想を載せたレースの数。5頭未満のレースは予想を出さない決まりなので、数えない
export function heldOn(cards, told) { const ran = cards.filter((r) => r.horses.filter((h) => h.finish).length > 4); return ran.length ? [ran.length, ran.filter(told).length] : null; }
// 2026-12-20までの成績は、最後の1回の確認（README）まで集計しない
export const counts = (file) => /^\d{4}-\d\d-\d\d\.json$/.test(file) && file >= "2026-12-21";
// 予想を載せ始めた日より前は、数えない
export function since(held) { const first = Object.keys(held).filter((d) => held[d][1]).sort()[0]; return Object.fromEntries(Object.entries(held).filter(([d]) => first && d >= first)); }

// races は日付順。prior は、開発期間での s ごとの当てはまり（experiments/shrink_dev.json）
export function score(races, prior) {
  const like = [...prior.like], rule = { ...RULE }, days = {}, picks = [], past = [], turns = [], even = { races: 0, hits: 0, stake: 0, back: 0 }; let xx = 0, xy = 0, seen = 0, gain = 0, sure = 1, flow = false, g = 0, lead = 0, best = 1;
  const choose = () => { // 前の日までの記録だけで、次の日に使う値を決める
    rule.s = prior.grid[like.indexOf(Math.max(...like))]; if (seen >= ENOUGH) rule.a = +Math.min(1, Math.max(0, -xy / xx)).toFixed(3); g = +fitFlow(past, rule.s).toFixed(3); rule.g = flow ? g : 0;
  };
  for (const day of [...new Set(races.map((r) => r.d))].sort()) {
    choose(); const today = races.filter((r) => r.d === day); days[day] = [0, 0];
    for (const r of today) {
      gain += Math.log(calm(r.market, r.edge, 1)[r.w] / r.market[r.w]);
      if (r.flow) lead += (flow ? -1 : 1) * Math.log(calm(r.market, r.edge, rule.s, r.flow, g)[r.w] / calm(r.market, r.edge, rule.s)[r.w]); // いま使っていない方が、どれだけ上か
      const bets = decide(r, 1e5, rule).picks; let grown = 1;
      for (const p of bets) { const x = Math.min(.1 / bets.length, p.full); days[day][0] += 100; days[day][1] += Math.round(100 * r.won[p.i]); grown += x * (r.won[p.i] - 1); picks.push({ id: r.id, no: r.no[p.i], odds: r.odds[p.i], final: r.final?.[p.i] ?? null, back: Math.round(100 * r.won[p.i]) }); }
      if (bets.length) { const back = flat(r, rule).reduce((a, q) => a + Math.round(q.stake * r.won[q.i]), 0); even.races++; even.hits += back > 0; even.stake += FLAT; even.back += back; } // 毎回1万円なら（画面の「毎回1万円」で、自分の記録と並べる）
      sure *= grown; best = Math.max(best, sure); // 回収率が100%以下なら、この積が20に届くことはほとんどない
    }
    for (const r of today) { // ここから先は、次の日のための記録
      past.push(r); prior.grid.forEach((s, i) => (like[i] += Math.log(calm(r.market, r.edge, s)[r.w])));
      if (r.final) seen++; if (r.final) r.edge.forEach((e, i) => { if (e > 0 && r.odds[i] <= RULE.odds[1]) { const x = e * rule.s; xx += x * x; xy += x * Math.log(r.final[i] / r.odds[i]); } });
    }
    if (lead >= Math.log(SURE)) { flow = !flow; lead = 0; turns.push({ day, to: flow ? "flow" : "now" }); } // 差がはっきりしたら入れ替える
  }
  choose();
  const D = Object.values(days), stake = D.reduce((s, d) => s + d[0], 0), back = D.reduce((s, d) => s + d[1], 0);
  return { rule: { s: rule.s, a: rule.a, g: rule.g }, races: races.length, days: D.length, since: races[0]?.d ?? null, until: races.at(-1)?.d ?? null, bets: picks.length, hits: picks.filter((p) => p.back).length, stake, back, even, ci: picks.length >= 30 ? spread(D) : null, ready: best >= SURE,
    gain: races.length ? +(gain / races.length).toFixed(4) : null, trial: { name: "flow", g, using: flow, ratio: +Math.exp(lead).toFixed(3) }, turns, picks: picks.slice(-30).reverse() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), DATA = process.env.KEIBA_DATA_DIR || path.join(os.homedir(), "data", "keiba-solo-db"), WEB = path.join(ROOT, "web", "data"), read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
  const gather = (folder, file, make) => (fs.existsSync(folder) ? fs.readdirSync(folder) : []).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort().flatMap((f) => { const card = path.join(WEB, file + f); return fs.existsSync(card) ? make(read(card), read(path.join(folder, f))) : []; });
  const b = read(path.join(ROOT, "web", "cal.json")).b, cal = read(path.join(ROOT, "web", "nar.json")), prior = (name) => read(path.join(ROOT, "experiments", `${name}.json`));
  // 地方の画面用のデータは30日で消えるので、採点に使う形にしたものを貯めておく
  // もとの係数での予想（edge）を貯める。experiments/discount.yaml の判定が使うので、混ぜた予想では上書きしない
  const stock = path.join(DATA, "nar", "live", "scored.json"), kept = fs.existsSync(stock) ? read(stock) : [], had = new Set(kept.filter((r) => r.share).map((r) => r.id)), again = gather(path.join(DATA, "nar", "live"), "nar-", (c, l) => pairLocal(c, l, cal)).filter((r) => !had.has(r.id));
  const now = new Map(kept.map((r) => [r.id, r])); for (const r of again) now.set(r.id, { ...r, ...now.get(r.id), share: r.share }); const local = [...now.values()].sort((x, y) => (x.id < y.id ? -1 : 1));
  if (again.length) fs.writeFileSync(stock, JSON.stringify(local));
  const races = gather(path.join(DATA, "live"), "day-", (c, l) => pair(c, l, b)), side = blend(local, cal, prior("auto_nar")), recent = Object.entries(side.days).slice(-40);
  // 中央の画面用のデータは消えないので、毎回数え直す。地方は30日で消えるので、数えたものを貯めておく
  const count = (file, told) => Object.fromEntries((fs.existsSync(WEB) ? fs.readdirSync(WEB) : []).filter((f) => f.startsWith(file) && counts(f.slice(file.length))).map((f) => [f.slice(file.length, -5), heldOn(read(path.join(WEB, f)), told)]).filter(([, v]) => v));
  const shelf = path.join(DATA, "nar", "live", "held.json"), held = since({ ...(fs.existsSync(shelf) ? read(shelf) : {}), ...count("nar-", (r) => !!r.last?.share) }); if (Object.keys(held).length) fs.writeFileSync(shelf, JSON.stringify(held));
  const team = path.join(DATA, "rivals", "roster.json"), brief = ({ rule, races, bets, hits, stake, back, ready }) => ({ rule, races, bets, hits, stake, back, ready }); // plain は、もとの予想だけで判定していた場合。混ぜたことの影響を見分けるために残す
  const out = { ...score(races, prior("shrink_dev")), daily: daily(races, since(count("day-", (r) => !!r.early))), mix: central(races, fs.existsSync(team) ? read(team).map((o) => o.id) : []), plain: brief(score(races.map((r) => ({ ...r, edge: r.vs?.base ?? r.edge })), prior("shrink_dev"))), nar: { ...score(side.races, prior("shrink_nar")), daily: daily(side.races, held), plain: brief(score(local, prior("shrink_nar"))), mix: { ...side.mix, days: Object.fromEntries(recent) } } }; fs.writeFileSync(path.join(WEB, "forward.json"), JSON.stringify(out));
  for (const [name, o] of [["中央", out], ["地方", out.nar]]) console.log(`発走前の判定の採点（${name}） ${o.races}レース、買い${o.bets}点、s ${o.rule.s}、a ${o.rule.a}、改良案の比 ${o.trial.ratio}、混ぜる割合 ${JSON.stringify(o.mix.weights)}（${o.mix.races}レースで ${o.mix.gain}）`);
}
