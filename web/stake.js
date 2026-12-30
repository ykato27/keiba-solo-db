// 買うか見送るか、いくら買うか。決まりは experiments/stake.yaml。画面と、毎日の採点（scripts/forward.mjs）が同じ計算を使う。
export const RULE = { need: 1.05, odds: [1.5, 50], part: .25, one: .01, cap: .02, s: .75, a: .3, g: 0 }; // s・a・g は web/data/forward.json の値で上書きする
export const FLAT = 10000; // 毎回同じ金額で試すときの、1レースの金額（paper.js、server/paper.js、scripts/forward.mjs）
const sum = (a) => a.reduce((x, y) => x + y, 0);

// 勝つ確率。オッズの評価より高く見た馬だけ、ずれを縮める。flow は、30分前から5分前にオッズが下がった大きさ
export function calm(market, edge, s, flow = null, g = 0) {
  const raw = market.map((v, i) => v * Math.exp((edge[i] > 0 ? edge[i] * s : edge[i]) + (flow && g ? g * flow[i] : 0))), all = sum(raw);
  return raw.map((v) => v / all);
}
export const flowOf = (early, late) => { const x = late.map((o, i) => (early[i] ? Math.log(early[i] / o) : 0)), m = sum(x) / x.length; return x.map((v) => v - m); };

// 同時には当たらない賭けに、資金の何割ずつを置くと最も増えるか（ケリー基準）。得にならない馬は0
export function kelly(p, odds) {
  const order = p.map((_, i) => i).sort((i, j) => p[j] * odds[j] - p[i] * odds[i]), f = p.map(() => 0), on = [];
  let keep = 1, left = 1, room = 1;
  for (const i of order) { if (p[i] * odds[i] <= keep || room - 1 / odds[i] <= 0) break; on.push(i); left -= p[i]; room -= 1 / odds[i]; keep = left / room; }
  for (const i of on) f[i] = p[i] - keep / odds[i];
  return f;
}

// odds: 馬の並び順の単勝オッズ。market: オッズの評価。edge: 予想とのずれ。bank: 資金
// 今月の残りに収まるように、上から順に100円単位で割り当てる
export function within(picks, room) { let left = room; return picks.map((q) => { const stake = Math.min(q.stake, Math.floor(left / 100) * 100); left -= stake; return { ...q, stake }; }).filter((q) => q.stake > 0); }
export function decide({ odds, market, edge, flow = null }, bank, rule = RULE) {
  const p = calm(market, edge, rule.s, flow, rule.g), late = odds.map((o, i) => Math.max(1, o * Math.exp(-rule.a * Math.max(0, edge[i]) * rule.s))), ev = p.map((v, i) => v * late[i]);
  const range = (i) => odds[i] >= rule.odds[0] && odds[i] <= rule.odds[1], f = kelly(p.map((v, i) => (range(i) && ev[i] >= rule.need ? v : 0)), late), share = f.map((v) => Math.min(v * rule.part, rule.one)), down = Math.min(1, rule.cap / (sum(share) || 1));
  const picks = share.map((v, i) => ({ i, p: p[i], ev: ev[i], full: f[i], stake: bank * rule.one < 100 ? 0 : Math.max(100, Math.floor(v * down * bank / 100) * 100) })).filter((q) => q.full > 0).sort((x, y) => y.ev - x.ev);
  return { picks, top: ev.reduce((m, v, i) => (range(i) && (m < 0 || v > ev[m]) ? i : m), -1), ev };
}
// 判定した馬に、合計がちょうど FLAT 円になるように分ける。比は decide が付けた金額のまま、端数はいちばん多い馬に足す
export function flat(x, rule = RULE) {
  const { picks } = decide(x, 1e6, rule); if (!picks.length) return []; const all = sum(picks.map((q) => q.stake)), out = picks.map((q) => ({ ...q, stake: Math.max(100, Math.floor(q.stake / all * FLAT / 100) * 100) }));
  out.reduce((a, b) => (b.stake > a.stake ? b : a)).stake += FLAT - sum(out.map((q) => q.stake)); return out;
}
