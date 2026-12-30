// 自動の改善。もとの予想と改良案を、これから走るレースでの当たり方に応じた割合で混ぜる。決まりは experiments/auto.yaml。
// 割合は「最初の割合 × それまでに勝ち馬へ付けた確率の積」に比例させる。1レースごとに直すなら、もとの予想に負ける分は、合計でも log(1/もとの予想の最初の割合) を超えない。
// 実際は1日分をまとめて直すので、日によってはこの線を超えることもある（blend.test.js で確かめる）。平均すると、この線に近い大きさに収まる。
import { chance } from "../web/pools.js";

export const NEW = .1; // 改良案が加わるときの割合
const sum = (a) => a.reduce((x, y) => x + y, 0), one = (a) => { const all = sum(a); return a.map((v) => v / all); };

// いる案の割合。新しい案には NEW を渡し、いなくなった案の分は、残りで分ける
export function seats(weights, names) {
  const known = names.filter((n) => n in weights), fresh = names.filter((n) => !(n in weights)), all = sum(known.map((n) => weights[n])), rest = known.length ? 1 - NEW * fresh.length : 0;
  if (!known.length) return Object.fromEntries(names.map((n) => [n, n === "base" ? 1 - NEW * (names.length - 1) : NEW]));
  return Object.fromEntries(names.map((n) => [n, fresh.includes(n) ? NEW : weights[n] / all * rest]));
}
export const mixed = (weights, chances) => { const names = Object.keys(chances), all = sum(names.map((n) => weights[n])); return chances[names[0]].map((_, i) => sum(names.map((n) => weights[n] * chances[n][i])) / all); };

// 1日分の結果で割合を直す。races は { w: 勝ち馬の位置, chances: { 名前: 確率の並び } } の一覧。その日のどの案の割合も、前の日までの結果だけで決まっている
export function learn(weights, races) {
  const next = { ...weights }; let gain = 0;
  for (const r of races) {
    const p = mixed(next, r.chances)[r.w], before = sum(Object.keys(r.chances).map((n) => next[n]));
    gain += Math.log(mixed(weights, r.chances)[r.w] / r.chances.base[r.w]); for (const n of Object.keys(r.chances)) next[n] *= r.chances[n][r.w] / p;
    const after = sum(Object.keys(r.chances).map((n) => next[n])); for (const n of Object.keys(r.chances)) next[n] *= before / after; // その日いない案の割合は変えない
  }
  return { weights: next, gain };
}

const tally = () => ({ weights: {}, races: 0, gain: 0, since: null });
const shown = (t, names = Object.keys(t.weights)) => ({ weights: Object.fromEntries(names.map((n) => [n, +t.weights[n].toFixed(5)])), races: t.races, gain: +t.gain.toFixed(3), since: t.since });

// 中央。案ごとの予想のずれ（vs）は、発走の前に毎日の更新が出して残したもの
export function central(races) {
  const t = tally(), use = races.filter((r) => r.vs);
  for (const day of [...new Set(use.map((r) => r.d))].sort()) {
    const today = use.filter((r) => r.d === day); t.weights = seats(t.weights, [...new Set(today.flatMap((r) => Object.keys(r.vs)))]);
    const got = learn(t.weights, today.map((r) => ({ w: r.w, chances: Object.fromEntries(Object.entries(r.vs).map(([n, e]) => [n, one(r.market.map((m, i) => m * Math.exp(e[i])))])) })));
    t.weights = got.weights; t.gain += got.gain; t.races += today.length; t.since ??= day;
  }
  return shown(t);
}

function solve(A, b) { // 小さな連立方程式（ガウスの消去法）
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) { let k = i; for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[k][i])) k = j; [M[i], M[k]] = [M[k], M[i]]; for (let j = i + 1; j < n; j++) { const f = M[j][i] / M[i][i]; for (let c = i; c <= n; c++) M[j][c] -= f * M[i][c]; } }
  const x = Array(n).fill(0); for (let i = n - 1; i >= 0; i--) x[i] = (M[i][n] - sum(x.map((v, j) => (j > i ? M[i][j] * v : 0)))) / M[i][i]; return x;
}
// 地方の係数を、1日分の結果で直す。w はいまの係数、H はそれまでの結果が係数をどれだけ決めているか
export function refit({ w, H }, races) {
  let v = [...w], A = H;
  for (let k = 0; k < 12; k++) {
    const g = H.map((row) => sum(row.map((h, j) => h * (v[j] - w[j])))); A = H.map((row) => [...row]);
    for (const { x, w: won } of races) {
      const s = x.map((row) => sum(row.map((q, j) => q * v[j]))), top = Math.max(...s), p = one(s.map((q) => Math.exp(q - top))), m = v.map((_, j) => sum(p.map((q, i) => q * x[i][j])));
      for (let a = 0; a < v.length; a++) { g[a] += m[a] - x[won][a]; for (let b = 0; b < v.length; b++) A[a][b] += sum(p.map((q, i) => q * x[i][a] * x[i][b])) - m[a] * m[b]; }
    }
    const step = solve(A, g); v = v.map((q, j) => q - step[j]); if (Math.max(...step.map(Math.abs)) < 1e-9) break;
  }
  return { w: v, H: A };
}

// 地方。もとの係数、記録をそのまま足した係数（add）、新しい記録を重く見た係数（fast）を混ぜる。start は experiments/auto_nar.json
// 返す days は、日付ごとに画面が使う係数と割合。races の edge は、その日の朝に画面が使っていた予想に置き換える（もとの予想は vs に残す）
export function local(races, cal, start, BETS = ["exacta", "trifecta", "quinella", "wide", "trio"]) {
  const t = tally(), names = ["base", ...Object.keys(start.trust)], fits = Object.fromEntries(Object.entries(start.trust).map(([n, k]) => [n, { w: cal.w, H: start.H.map((row) => row.map((v) => v * k)) }])), days = {}, out = [];
  const now = () => { t.weights = seats(t.weights, names); return names.map((n) => [n === "base" ? cal.w : fits[n].w.map((v) => +v.toFixed(5)), +t.weights[n].toFixed(5)]); };
  for (const day of [...new Set(races.map((r) => r.d))].sort()) {
    const open = day >= start.since, parts = open ? (days[day] = now()) : names.map((n, i) => [cal.w, i ? 0 : 1]), weights = Object.fromEntries(names.map((n, i) => [n, parts[i][1]])), use = [];
    for (const r of races.filter((q) => q.d === day)) {
      if (!r.share) { out.push(r); continue; }
      const win = Object.fromEntries(r.no.map((n, i) => [n, r.odds[i]])), chances = Object.fromEntries(names.map((n, i) => [n, chance(r.no, win, r.share, parts[i][0])]));
      use.push({ w: r.w, chances, x: r.no.map((n, i) => [-Math.log(r.odds[i]), ...BETS.map((b) => r.share[b][n])]) }); out.push({ ...r, edge: mixed(weights, chances).map((v, i) => Math.log(v / r.market[i])) });
    }
    if (!use.length) continue;
    if (open) { const got = learn(t.weights, use); t.weights = got.weights; t.gain += got.gain; t.races += use.length; t.since ??= day; } // 混ぜ始める前の記録は、係数を直すのにだけ使う
    for (const n of Object.keys(fits)) fits[n] = refit(fits[n], use);
  }
  const last = races.map((r) => r.d).sort().at(-1), next = last && new Date(Date.parse(last) + 864e5).toISOString().slice(0, 10); if (next) days[next > start.since ? next : start.since] = now(); // 次の日から使う分
  return { races: out, days, mix: shown({ ...t, weights: seats(t.weights, names) }) };
}
