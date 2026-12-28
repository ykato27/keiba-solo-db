// 地方競馬の勝つ確率。単勝のほかに、馬単・3連単・馬複・ワイド・3連複の売れ方も合わせて計算する（experiments/nar.yaml の pools）。係数は web/nar.json。
export const POOLS = ["exacta", "trifecta", "quinella", "wide", "trio"], FIRST = new Set(["exacta", "trifecta"]);

// 券種ごとに、その馬が（馬単と3連単は1着として）どれだけ買われているかの割合の対数。win は {馬番: オッズ}、pool は {券種: {"1-2": オッズ}}
export function shares(win, pool) {
  const out = {};
  for (const bet of POOLS) {
    const got = Object.fromEntries(Object.keys(win).map((no) => [no, 0])); let all = 0; if (!pool[bet]) return null;
    for (const [combo, odds] of Object.entries(pool[bet])) { const nos = combo.split("-"); if (!nos.every((n) => n in got)) continue; for (const n of FIRST.has(bet) ? nos.slice(0, 1) : nos) { got[n] += 1 / odds; all += 1 / odds; } }
    if (!all) return null; out[bet] = Object.fromEntries(Object.entries(got).map(([n, v]) => [n, +Math.log(v / all + 1e-9).toFixed(5)]));
  }
  return out;
}
// 馬番の順の勝つ確率。ほかの券種がそろっていなければ null
export function chance(nos, win, share, w) {
  if (!share) return null; const s = nos.map((n) => -w[0] * Math.log(win[n]) + POOLS.reduce((t, bet, i) => t + w[i + 1] * share[bet][n], 0)), top = Math.max(...s), e = s.map((v) => Math.exp(v - top)), all = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / all);
}
