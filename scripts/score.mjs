// 成績の計算で使う部品。範囲は、開催日ごとに引き直して求める（同じ日のレースは、馬場などの影響を一緒に受けるため）
export const rng = (seed) => () => (seed = seed * 16807 % 2147483647) / 2147483647;
export function spread(days, level = .05, draws = 4000) { // days: [使った金額, 戻った金額] の一覧
  const D = days.filter((d) => d[0]), next = rng(1), x = []; if (D.length < 2) return null;
  for (let i = 0; i < draws; i++) { let a = 0, b = 0; for (let j = 0; j < D.length; j++) { const d = D[Math.floor(next() * D.length)]; a += d[0]; b += d[1]; } x.push(b / a); }
  x.sort((a, b) => a - b); return [x[Math.floor(draws * level / 2)], x[Math.ceil(draws * (1 - level / 2)) - 1]].map((v) => +v.toFixed(4));
}
