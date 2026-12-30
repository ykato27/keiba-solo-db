// レースの展開を計算する。勝つ確率は画面の「勝つ確率」と一致し、脚質と馬場は、位置取りと、その日の決まり方を変える。
// 数字の出どころは keiba/pace.py（2019〜2025年の実測）。
export const seeded = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const normal = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()), gumbel = (r) => -Math.log(-Math.log(1 - r() * .999999 - 5e-7));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const band = (d) => (d <= 1400 ? "短" : d <= 1800 ? "中" : "長");
export const STYLES = ["逃げ・先行", "好位", "中団", "後方"];

// 近5走の3コーナーの位置（0=先頭、1=最後方）。走ったことがなければ null
export function lean(runs) { // 3コーナーの位置。係数（keiba/pace.py）もそこで決めている
  const v = runs.slice(0, 5).map((q) => clamp(((q[12].at(-2) ?? q[12][0]) - 1) / Math.max(1, q[6] - 1), 0, 1)); return v.length ? mean(v) : null; }
export const styleOf = (v) => (v == null ? "不明" : STYLES[v < .25 ? 0 : v < .5 ? 1 : v < .75 ? 2 : 3]);

// (x, y) の点をなめらかに結ぶ。行き過ぎない（単調な区間は単調のまま）
export function curve(xs, ys) {
  const n = xs.length, h = [], d = [], m = [];
  for (let i = 0; i < n - 1; i++) { h[i] = xs[i + 1] - xs[i]; d[i] = (ys[i + 1] - ys[i]) / h[i]; }
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (3 * (h[i - 1] + h[i])) / ((2 * h[i] + h[i - 1]) / d[i - 1] + (h[i] + 2 * h[i - 1]) / d[i]);
  return (x) => {
    if (x <= xs[0]) return ys[0]; if (x >= xs[n - 1]) return ys[n - 1];
    let a = 0, b = n - 1; while (b - a > 1) { const c = (a + b) >> 1; xs[c] <= x ? (a = c) : (b = c); }
    const t = (x - xs[a]) / h[a], t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[a] + (t3 - 2 * t2 + t) * h[a] * m[a] + (3 * t2 - 2 * t3) * ys[b] + (t3 - t2) * h[a] * m[b];
  };
}
const ranks = (v) => { const o = v.map((_, i) => i).sort((a, b) => v[a] - v[b]), r = []; o.forEach((i, k) => (r[i] = v.length > 1 ? k / (v.length - 1) : 0)); return r; };

// レースの条件から、位置取りの効き方と、基準のタイムを決める
export function setting({ distance, surface, going, course, horses }, pace) {
  const wet = going === "不良" ? "重" : going, front = mean(horses.map((h) => (h.lean != null && h.lean < .25 ? 1 : 0)));
  const edge = Math.min(-.3, pace.edge[`${surface}/${band(distance)}/${wet}`] + pace.crowd[surface] * (front - pace.front));
  const key = `${course}/${surface}/${distance}`, par = pace.par[key] || {}, time = par[going] ?? par["良"] ?? Object.values(par)[0] ?? distance / (surface === "芝" ? 16.6 : 16.1) + Math.max(0, distance - 1600) * .0012;
  return { edge, front, time, laps: pace.laps[key] };
}

export function prepare(race, pace) {
  const s = setting(race, pace), n = race.horses.length, p = race.horses.map((h) => Math.max(h.p, 1e-5)), lp = p.map(Math.log);
  const [e0, e1, e2, es] = pace.early, [l0, l1, l2, ls] = pace.late, st = race.horses.map((h) => h.lean ?? .5);
  const places = (r) => { const early = ranks(st.map((v, i) => e0 + e1 * v + e2 * lp[i] + es * normal(r) + 99 * (race.horses[i].pin ?? 0))), late = ranks(early.map((v, i) => l0 + l1 * v + l2 * lp[i] + ls * normal(r))); return { early, late }; };
  // 位置の有利を足しても、1頭ずつの勝つ確率が元のまま残るように、あらかじめ差し引く
  const r = seeded(99), draws = Array.from({ length: 400 }, () => places(r).late), base = [...lp];
  for (let k = 0; k < 12; k++) {
    const got = new Array(n).fill(0);
    for (const d of draws) { const u = d.map((v, i) => base[i] + s.edge * v), top = Math.max(...u), w = u.map((v) => Math.exp(v - top)), sum = w.reduce((a, b) => a + b, 0); w.forEach((v, i) => (got[i] += v / sum / draws.length)); }
    for (let i = 0; i < n; i++) base[i] += lp[i] - Math.log(got[i] / 1 || 1e-9) - (lp[0] - Math.log(got[0] || 1e-9));
  }
  return { ...race, ...s, base, places };
}

// 着順だけを決める（試験と、何度も走らせるときに使う）
export function decide(ready, r) { const { early, late } = ready.places(r), u = late.map((v, i) => ready.base[i] + ready.edge * v + gumbel(r)); return { early, late, u, order: u.map((_, i) => i).sort((a, b) => u[b] - u[a]) }; }

// ---- 1,000回走らせる。s 番目の回は run(ready, s) と同じ馬が勝つ ----
export const TIMES = 1000;
// 1,000回の結果。w は勝った馬、at はその馬の4コーナーの順位
export const outcomes = (ready) => Array.from({ length: TIMES }, (_, s) => { const d = decide(ready, seeded(s)), w = d.order[0]; return { w, at: Math.round(d.late[w] * (d.order.length - 1)) + 1 }; });
export const count = (worlds, size) => { const c = new Array(size).fill(0); worlds.forEach((v) => c[v.w]++); return c; };
// 条件を変えたレース。馬の力（base）は元のまま、位置取りとその効き方だけを変える。pin が -1 の馬は必ず道中の先頭、1 の馬は必ず最後方になる
export function suppose(site, race, pace, { going = race.going, horse = null, pin = null } = {}) {
  if (going === race.going && pin == null) return site; const r = { ...race, going, horses: race.horses.map((h, i) => (i === horse && pin != null ? { ...h, pin, lean: pin < 0 ? 0 : 1 } : h)) }; return { ...prepare(r, pace), base: site.base, edge: setting(r, pace).edge };
}

export const STEP = .1, STRIDE = 7.3; // 0.1秒ごとに計算する。1完歩は、競走の速さ（毎秒16.7m）で7.3m
// 1完歩の長さ。毎秒9.5mで4.7m、12.5mで6.0m（Parsons ら 2008、サラブレッドの実測）と、競走の速さの7.3mに合わせた曲線
export const strideAt = (v) => STRIDE * Math.pow(clamp(v, 3, 20) / 16.7, .74);
// 脚の振りの大きさ。1完歩の長さに合わせ、着地した足が地面の上で滑らないようにする。止まる直前だけ、立った姿勢へ戻す
export const ampAt = (v, gait = 1, size = 1) => { const k = clamp(v / 2.4, 0, 1); return k * k * (3 - 2 * k) * clamp(strideAt(v) * gait / STRIDE / size, .2, 1.12); };
// 1回ぶんのレース。0.1秒ごとの、進んだ距離 x・内からの幅 y・脚の動き phase を持つ
export function run(ready, seed) {
  const r = seeded(seed), { distance: D, surface, horses } = ready, n = horses.length, { early, late, u, order } = decide(ready, r), best = u[order[0]];
  const [near, far] = surface === "芝" ? [.135, .012] : [.215, .007], most = (g) => (g < 5 ? g : 5 + 3.5 * (1 - Math.exp((5 - g) / 3.5))), gap = u.map((v) => most(near * Math.pow(best - v, 1.22) * (1 + far * (best - v) ** 2))) /* 2019〜2025年の、勝ち馬との差の分布に合わせた */, hot = clamp((ready.front - .2) * 1.6 + normal(r) * .35, -1, 1);
  const total = ready.time * (1 + .005 * normal(r)), k = Math.ceil(D / 200), laps = ready.laps?.length === k ? ready.laps : Array.from({ length: k }, (_, i) => (i ? 12.2 : (D - 200 * (k - 1)) / 200 * 12.2 + 1)), tilt = laps.map((v, i) => v * (1 - .018 * hot * (1 - 2 * (i + .5) / k))), sum = tilt.reduce((a, b) => a + b, 0);
  const first = D - 200 * (k - 1), ts = [0], xs = [0]; tilt.forEach((v, i) => { ts.push(ts[i] + v / sum * total); xs.push(i ? xs[i] + 200 : first); });
  // 発走直後は止まった状態から加速する
  const go = Math.min(3, ts[1] * .3), quick = ((xs[1] - 0) / (ts[1] - go / 2)); ts.splice(1, 0, go * .5, go); xs.splice(1, 0, quick * go * .125, quick * go * .5);
  const lead = curve(ts, xs), vf = 200 / (ts[ts.length - 1] - ts[ts.length - 2]), last = Math.max(...gap), front = (t) => (t <= total ? lead(t) : D + vf * (t - total));
  // 先頭からの差（m）。序盤→道中→4コーナー→ゴールと移り変わる
  const wideE = 2.0 * (n - 1) * (1 - .15 * hot), wide4 = 1.55 * (n - 1), jitter = () => .85 + .3 * r(), turn = Math.max(D * .55, D - 420);
  const off = horses.map((_, i) => { const e = wideE * Math.pow(early[i], 1.15) * jitter(), l = wide4 * Math.pow(late[i], 1.1) * jitter(), g = gap[i] * vf, start = r() * r() * 1.6;
    return curve([0, D * .04, Math.min(300, D * .22), D * .42, turn, D - (D - turn) * .45, D, D + 1], [start, start + e * .1, e * .85, e * .9 + l * .1, l, l * .55 + g * .45, g, g]); });
  const steps = Math.ceil((total + last + 5) / STEP) + 1, x = horses.map(() => new Float32Array(steps)), y = horses.map(() => new Float32Array(steps)), phase = horses.map(() => new Float32Array(steps));
  for (let s = 0; s < steps; s++) { const t = s * STEP, f = front(t), o = off.map((q) => q(f)), lift = f < D ? Math.min(...o) : 0; for (let i = 0; i < n; i++) x[i][s] = Math.max(s ? x[i][s - 1] : 0, f - o[i] + lift); }
  // 内外の動き。前から順に、前後3m以内の馬と重ならない、いちばん内の場所を選ぶ
  const now = horses.map((h) => 1.7 + (h.no - 1) * 1.35), side = now.map(() => 0), want = [...now], taste = horses.map(() => r()); let ph = horses.map(() => r()); const own = seeded(seed + 77), gait = horses.map(() => .955 + .09 * own()); // 馬ごとの歩幅の違い（±4.5%）
  for (let s = 0; s < steps; s++) {
    const near = horses.map((_, i) => i).sort((a, b) => x[b][s] - x[a][s]), ahead = x[near[0]][s], home = D - ahead < 380;
    if (s % 3 === 0) for (const i of near) {
      let pick = now[i], low = 1e9; const reach = ahead < 60 ? .9 : 99, ideal = home ? .9 + Math.pow(taste[i], 1.5) * Math.min(11, n * .72) : .9;
      for (let c = .9; c < 16; c += .45) { if (Math.abs(c - now[i]) > reach) continue; let cost = (home ? .10 : .28) * Math.abs(c - ideal) + .22 * Math.abs(c - now[i]);
        for (let j = 0; j < n; j++) if (j !== i) { const dx = Math.abs(x[j][s] - x[i][s]), dy = Math.abs(want[j] * .5 + now[j] * .5 - c); if (dx < 3.4 && dy < 1.05) cost += (1.05 - dy) * 11 * (dx < 2.7 ? 1 : (3.4 - dx) / .7); if (dx < 3.0 && (now[j] - now[i]) * (now[j] - c) < 0) cost += 7; }
        if (cost < low) { low = cost; pick = c; } }
      want[i] = pick;
    }
    for (let i = 0; i < n; i++) { const push = near.reduce((a, j) => { if (j === i || Math.abs(x[j][s] - x[i][s]) > 2.7) return a; const d = now[i] - now[j]; return Math.abs(d) < .98 ? a + (.98 - Math.abs(d)) * (d > 0 || (d === 0 && i > j) ? 1 : -1) * 3 : a; }, 0);
      side[i] += (clamp((want[i] - now[i]) * 1.1 + push, -1.6, 1.6) - side[i]) * .25; now[i] = Math.max(.8, now[i] + side[i] * STEP); y[i][s] = now[i];
      const v = s ? (x[i][s] - x[i][s - 1]) / STEP : 0; ph[i] += v > .3 ? STEP * v / strideAt(v) / gait[i] : 0; phase[i][s] = ph[i]; }
  }
  const finish = gap.map((g) => total + g);
  return { D, n, total, last, order, finish, early, late, hot, steps, x, y, phase, gait, end: total + last + 4.5, laps: tilt.map((v) => v / sum * total) };
}
export const paceWord = (hot) => (hot > .35 ? "速い流れ" : hot < -.35 ? "ゆったりした流れ" : "平均的な流れ");
export const clock = (t) => `${t >= 60 ? `${Math.floor(t / 60)}:` : ""}${t >= 60 ? (t % 60).toFixed(1).padStart(4, "0") : (t % 60).toFixed(1)}`;
// 着差を競馬の言い方にする。1馬身は約0.17秒
export function margin(sec) { const b = sec / .17; if (sec <= 0) return "同着"; const t = [[.12, "ハナ"], [.25, "アタマ"], [.4, "クビ"], [.62, "1/2馬身"], [.87, "3/4馬身"], [1.12, "1馬身"], [1.37, "1 1/4馬身"], [1.62, "1 1/2馬身"], [1.87, "1 3/4馬身"]].find(([v]) => b < v); return t ? t[1] : b > 10 ? "大差" : `${Math.round(b * 2) / 2}馬身`.replace(".5", " 1/2"); }
// 画面を開き直したときに、前に選んでいた馬と条件を戻す。取り消しで並びがずれるので、馬番で探す。その馬がいなければ、馬の選択だけ初めに戻す
export function recall(kept, id, horses) {
  if (kept?.id !== id) return null; const sel = horses.findIndex((h) => h.no === kept.no); return sel < 0 ? { ...kept, sel: undefined, pin: null } : { ...kept, sel };
}
