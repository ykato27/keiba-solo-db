// レース1つ分の計算。出走馬に、近走・いまのオッズ・印を合わせ、確率と配当を出す
import { board, ORDERED } from "./plan.js";
import { partsOn, pooled } from "./pools.js";
import { pulls } from "./tune.js";
import { areaOf } from "./areas.js";
import { note } from "./desk.js";
import { latest, poolsOf, tunable } from "./odds.js";
import { cap, nm, kanaOf } from "./util.js";

export const MARKS = ["◎", "○", "▲", "△", "☆", "消"];
export function context(r, day, cal, info, m = note(r.id)) { // m は、このレースのメモ
  const now = latest(r), hs = r.horses.map((h) => ({ ...h, ...(info[`${r.id}/${h.no}`] || info[h.name]), odds: m.odds?.[h.no] ?? (now ? now.odds[h.no] || 0 : h.odds || 0), mark: m.marks[h.no] || "" })).map((h) => ({ ...h, kana: kanaOf(h) })).filter((h) => h.odds >= 1).sort((a, b) => a.no - b.no);
  const x = { r, day, m, hs, now, info, base: r.video ? `#classic-${r.id}` : `#${areaOf(r)}-${day.date}-${r.id}`, at: new Map(hs.map((h, i) => [h.no, i])) };
  if (hs.length < 5) return x;
  // 馬番の組み合わせで覚えている実際のオッズを、並び順の番号に直す
  const real = {}; for (const [k, v] of Object.entries(m.real)) { const [t, c] = k.split(":"), ids = c.split("-").map((no) => x.at.get(+no)); if (!ids.includes(undefined)) real[t + ids.join("-")] = v; }
  for (const [t, all] of Object.entries(poolsOf(r))) for (const [c, v] of Object.entries(all)) { const ids = c.split("-").map((no) => x.at.get(+no)), key = t + (ORDERED[t] ? ids : ids.sort((a, b) => a - b)).join("-"); if (!ids.includes(undefined)) real[key] ??= v; }
  const mine = hs.map((h) => (m.mine[h.no] ? m.mine[h.no] / 100 : null)), odds = hs.map((h) => h.odds), p = r.nar && now?.share && hs.every((h) => now.share.exacta[h.no] != null) ? pooled(hs.map((h) => h.no), Object.fromEntries(hs.map((h) => [h.no, h.odds])), now.share, partsOn(cal, r.date)) : null, base = p && board(odds, cal).market;
  x.b = board(odds, cal, mine, real, p ? p.map((v, i) => Math.log(v / base[i])) : hs.every((h) => h.edge != null) ? hs.map((h) => h.edge) : null, tunable(r) ? pulls(hs, r.course) : null);
  x.over = mine.some((v) => v != null) && !x.b.typed;
  const by = (...ms) => hs.map((h, i) => [h, i]).filter(([h]) => ms.includes(h.mark)).sort((p, q) => MARKS.indexOf(p[0].mark) - MARKS.indexOf(q[0].mark)).map(([, i]) => i);
  Object.assign(x, { axis: by("◎")[0] ?? null, prefer: by("○", "▲", "△", "☆"), drop: by("消") });
  return x;
}
// 終わったレースの、サイトの予想の1番手と勝つ確率。一覧で全レース分を出すので、組み合わせの表は作らない。印・自分の勝率・入れ直したオッズは使わない
export function firstOf(r, cal) {
  const last = r.nar ? latest(r) : null, hs = r.horses.map((h) => ({ h, odds: r.nar ? last?.odds[h.no] || 0 : h.odds || 0 })).filter((v) => v.odds >= 1).sort((a, b) => a.h.no - b.h.no); if (hs.length < 5) return null;
  const bent = hs.every(({ h }) => h.edge != null), raw = hs.map(({ h, odds }) => odds ** -cal.b * (bent ? Math.exp(h.edge) : 1)), all = raw.reduce((a, b) => a + b, 0);
  const p = r.nar && last.share && hs.every(({ h }) => last.share.exacta[h.no] != null) ? pooled(hs.map(({ h }) => h.no), Object.fromEntries(hs.map(({ h, odds }) => [h.no, odds])), last.share, partsOn(cal, r.date)) : raw.map((v) => v / all);
  const i = p.reduce((a, v, k) => (v > p[a] || (v === p[a] && hs[k].odds < hs[a].odds) ? k : a), 0); return { h: hs[i].h, p: p[i] };
}
export const horsesOf = (x, key) => key.split("-").map((i) => x.hs[i]);
export const inOne = (b, i, t) => [...b.prob[t]].reduce((s, [k, v]) => (k.split("-").includes(`${i}`) ? s + v : s), 0);
export const combo = (x, t) => { const h = horsesOf(x, t.key); return `<span class="caps">${h.map(cap).join(`<i>${ORDERED[t.t] ? "→" : "-"}</i>`)}${h.length === 1 ? `<span class="who">${nm(h[0])}</span>` : ""}</span>`; };
export const nosOf = (x, tickets) => tickets.map((t) => ({ t: t.t, stake: t.stake, nos: horsesOf(x, t.key).map((h) => h.no) }));
export const settle = (r, bets) => bets.map((t) => ({ ...t, back: Math.round((r.pay[t.t]?.[t.nos.join("-")] || 0) * t.stake / 100) }));
