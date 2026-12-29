// 買い目の計算。画面には触れず、数字だけを返す。
// 「当たる確率」は利用者の見立て、なければ予想（オッズの評価＋過去の成績から見たずれ）、「配当」はオッズの評価から求める。この2つを混ぜない。
export const RATE = { win: .8, place: .8, quinella: .775, wide: .775, exacta: .75, trio: .75, trifecta: .725 };
export const NAME = { win: "単勝", place: "複勝", quinella: "馬連", wide: "ワイド", exacta: "馬単", trio: "3連複", trifecta: "3連単" };
export const SIZE = { win: 1, place: 1, quinella: 2, wide: 2, exacta: 2, trio: 3, trifecta: 3 };
export const ORDERED = { exacta: true, trifecta: true };
export const AIMS = [1, 2, 3, 5, 10, 30];
const sorted = (...a) => a.sort((x, y) => x - y), sum = (a) => a.reduce((x, y) => x + y, 0);

// 1〜3着の並びで当たる馬券の一覧
export function hits([i, j, k], n) {
  const place = n >= 8 ? [i, j, k] : [i, j];
  return [["win", [i]], ...place.map((x) => ["place", [x]]), ["quinella", sorted(i, j)], ["wide", sorted(i, j)], ["wide", sorted(i, k)], ["wide", sorted(j, k)],
    ["exacta", [i, j]], ["trio", sorted(i, j, k)], ["trifecta", [i, j, k]]];
}

function table(p, cal) { // 着順の並びごとの確率
  const n = p.length, q2 = p.map((v) => v ** cal.l2), q3 = p.map((v) => v ** cal.l3), s2 = sum(q2), s3 = sum(q3), out = [], prob = {}, at = new Map();
  for (const k in RATE) prob[k] = new Map();
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (j !== i) for (let k = 0; k < n; k++) if (k !== i && k !== j) {
    const v = p[i] * q2[j] / (s2 - q2[i]) * q3[k] / (s3 - q3[i] - q3[j]);
    for (const [t, ids] of hits([i, j, k], n)) {
      const key = ids.join("-"); prob[t].set(key, (prob[t].get(key) || 0) + v);
      const full = t + key; if (!at.has(full)) at.set(full, []); at.get(full).push(out.length);
    }
    out.push(v);
  }
  return { out: Float64Array.from(out), prob, at };
}

// odds: 馬番順の単勝オッズ。mine: 自分の勝率（なければ null）。real: 入力された実際のオッズ。edge: 予想とオッズの評価とのずれ（なければ null）。pull: 自分の補正（対数。なければ null）
// site はサイトの予想のまま、start は自分の補正を入れたあと、p は自分の勝率も入れたあとの確率
export function board(odds, cal, mine = null, real = {}, edge = null, pull = null) {
  const raw = odds.map((o) => o ** -cal.b), s = sum(raw), market = raw.map((v) => v / s), base = table(market, cal);
  const bend = (from, by) => { const v = from.map((q, i) => q * Math.exp(by[i])), all = sum(v); return v.map((q) => q / all); }, site = edge ? bend(market, edge) : market, start = pull ? bend(site, pull) : site;
  const fixed = mine ? sum(mine.filter((v) => v != null)) : 0, free = mine ? sum(start.filter((_, i) => mine[i] == null)) : 1;
  const typed = mine?.some((v) => v != null) && fixed < 1 && (free > 0 || Math.abs(fixed - 1) < 1e-9);
  const own = typed || !!pull, p = typed ? start.map((v, i) => mine[i] ?? v / free * (1 - fixed)) : start, my = own || edge ? table(p, cal) : base;
  const rate = cal.rate || RATE, fair = (t, k) => real[t + k] || (t === "win" ? odds[+k] : rate[t] / base.prob[t].get(k)); // 平均の計算に使う配当
  const pay = (t, k) => real[t + k] || (t === "win" ? odds[+k] : Math.max(1, Math.floor(cal.bias[t] * rate[t] / base.prob[t].get(k) * 10) / 10)); // 画面に出す見込み
  const sigma = (t, k) => (t === "win" || real[t + k] ? 0 : cal.sigma[t]); // 見込みと実際のばらつき
  return { cal, n: odds.length, odds, market, site, start, model: !!edge, p, own, typed, out: my.out, at: my.at, prob: my.prob, pay, fair, sigma, real, rank: p.map((_, i) => i).sort((a, b) => p[b] - p[a] || odds[a] - odds[b]) };
}

const phi = (z) => { const t = 1 / (1 + .2316419 * Math.abs(z)), d = .3989423 * Math.exp(-z * z / 2) * t * (.3193815 + t * (-.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - d : d; };

// 買い目全体の見込み。tickets: [{ t, key, stake }]
export function analyse(b, tickets, total = sum(tickets.map((t) => t.stake)), aims = AIMS) {
  const back = new Float64Array(b.out.length), wide = new Float64Array(b.out.length); let mean = 0;
  for (const t of tickets) { const r = t.stake * b.pay(t.t, t.key), s = r * b.sigma(t.t, t.key); mean += t.stake * b.prob[t.t].get(t.key) * b.fair(t.t, t.key); for (const i of b.at.get(t.t + t.key)) { back[i] += r; wide[i] += s; } }
  const same = new Map(); let any = 0;
  for (let i = 0; i < back.length; i++) if (back[i]) { any += b.out[i]; const k = back[i] + "/" + wide[i], g = same.get(k); if (g) g[2] += b.out[i]; else same.set(k, [back[i], wide[i], b.out[i]]); }
  const at = {}; for (const a of aims) { at[a] = 0; for (const [r, w, v] of same.values()) at[a] += v * (w ? phi(Math.log((r + 1e-6) / (total * a)) / (w / r)) : r + 1e-6 >= total * a ? 1 : 0); }
  return { tickets, total, any, at, mean };
}

// 金額の配り方。どちらも100円単位で、合計は必ず予算と同じになる
export function allot(b, t, keys, money, how = "level") {
  const units = Math.floor(money / 100), m = keys.length; if (!m || units < m) return null;
  const pay = keys.map((k) => b.pay(t, k)), weight = pay.map((v) => (how === "even" ? 1 : 1 / v)), all = sum(weight), u = weight.map((w) => Math.max(1, Math.floor(w / all * units)));
  let rest = units - sum(u); const value = (i) => (how === "even" ? u[i] + i / 1e6 : u[i] * pay[i]);
  while (rest) { const up = rest > 0; let at = -1; for (let i = 0; i < m; i++) if ((up || u[i] > 1) && (at < 0 || (up ? value(i) < value(at) : value(i) > value(at)))) at = i; u[at] += up ? 1 : -1; rest += up ? -1 : 1; }
  return keys.map((key, i) => ({ t, key, stake: u[i] * 100 }));
}

// 選んだ馬から買い目を作る。sel: 列ごとの馬の番号（0始まり）
export function expand(t, way, sel, multi = false) {
  const size = SIZE[t], order = ORDERED[t], [a = [], c = [], d = []] = sel, out = new Set();
  const put = (...x) => { if (new Set(x).size === x.length) out.add((order ? x : sorted(...x)).join("-")); };
  const pick = (list, k, head = []) => { if (!k) return put(...head); for (const x of list) if (!head.includes(x)) pick(list, k - 1, [...head, x]); };
  if (size === 1) a.forEach((x) => put(x));
  else if (way === "box") pick(a, size);
  else if (way === "formation") for (const x of a) for (const y of c) if (size === 2) put(x, y); else for (const z of d) put(x, y, z);
  else { // 流し。軸をすべて含む組み合わせだけを残す
    const partners = c.filter((x) => !a.includes(x));
    if (!a.length || a.length >= size) return [];
    if (order && !multi) pick(partners, size - a.length, a); else pick([...a, ...partners], size);
    return [...out].filter((k) => { const x = k.split("-").map(Number); return a.every((v) => x.includes(v)); });
  }
  return [...out];
}

// 軸を1頭決めて相手へ流す候補。partners は印、勝率の順
function forms(b, axis, partners) {
  const list = [], add = (t, way, m, keys) => list.push({ id: `${axis}/${t}/${way}/${m}`, t, axis, m, way, keys });
  add("win", "1点", 1, [`${axis}`]); add("place", "1点", 1, [`${axis}`]);
  for (let m = 1; m <= Math.min(6, partners.length); m++) {
    const c = partners.slice(0, m), way = m > 1 ? `軸1頭から${m}頭へ流し` : "1点", first = m > 1 ? `1着固定で${m}頭へ流し` : "1点";
    for (const t of ["quinella", "wide", "exacta"]) add(t, t === "exacta" ? first : way, m, expand(t, "nagashi", [[axis], c]));
    if (m > 1) { add("trio", m > 2 ? way : "1点", m, expand("trio", "nagashi", [[axis], c])); add("trifecta", first, m, expand("trifecta", "nagashi", [[axis], c])); }
    if (m > 3) add("trifecta", `1着固定、2着2頭、3着${m}頭`, m, expand("trifecta", "formation", [[axis], c.slice(0, 2), c]));
  }
  return list;
}

// aim: 何倍以上をねらうか。cover: 元を取る押さえを付けるか。marks: { 軸, 相手の順, 消し }
export function propose(b, { aim, cover, budget, axis = null, prefer = [], drop = [] }) {
  const live = b.rank.filter((i) => !drop.includes(i)), order = [...prefer.filter((i) => live.includes(i)), ...live.filter((i) => !prefer.includes(i))];
  const axes = axis != null && live.includes(axis) ? [axis] : live.slice(0, 2), all = axes.flatMap((a) => forms(b, a, order.filter((x) => x !== a)));
  const score = (m) => (cover && aim > 1 ? m.at[1] + aim * m.at[aim] : m.at[aim]), better = (x, y) => score(y) - score(x) || y.mean - x.mean, aims = [...new Set([1, 3, 10, aim])];
  const memo = new Map(), make = (f, money) => {
    const k = f.id + "/" + money; if (memo.has(k)) return memo.get(k);
    const tickets = allot(b, f.t, f.keys, money); let leg = null;
    if (tickets && tickets.every((t) => t.stake * b.pay(t.t, t.key) >= budget)) { const back = new Float64Array(b.out.length); for (const t of tickets) for (const i of b.at.get(t.t + t.key)) back[i] += t.stake * b.pay(t.t, t.key); leg = { ...f, money, tickets, back }; }
    memo.set(k, leg); return leg;
  };
  const full = (legs) => ({ legs, ...analyse(b, legs.flatMap((l) => l.tickets), budget, aims) });
  const singles = all.map((f) => make(f, budget)).filter(Boolean).map((l) => full([l]));
  const compare = Object.keys(RATE).map((t) => singles.filter((m) => m.legs[0].t === t).sort(better)[0]).filter(Boolean);
  let pool = singles;
  if (aim > 1) {
    // まず見込みの配当だけで粗く選び、残った案だけ配当のばらつきまで計算する
    const pairs = [];
    for (const c of all) if (["place", "wide", "quinella", "win"].includes(c.t) && c.keys.length <= 3) for (const w of [.3, .4, .5, .6, .7]) {
      const money = Math.round(budget * w / 100) * 100, y = money && money < budget && make(c, money); if (!y) continue;
      for (const f of all) if (f.t !== c.t && f.axis === c.axis && (!cover || SIZE[f.t] > 1)) { // 押さえを付けるときの本線は、2頭以上の組み合わせに限る
        const x = make(f, budget - money); if (!x) continue;
        const s = [0, 0]; let one = 0; for (let i = 0; i < b.out.length; i++) { const r = x.back[i] + y.back[i]; if (!r) continue; const v = b.out[i]; one += v; if (r >= budget * aim) s[0] += v; if (r >= budget * aim * 1.25) s[1] += v; }
        pairs.push([x, y, ...s.map((v) => (cover ? one : 0) + aim * v)]); }
    }
    const keep = new Set([2, 3].flatMap((k) => pairs.sort((x, y) => y[k] - x[k]).slice(0, 40)));
    const mixed = [...keep].map(([x, y]) => full([x, y])); pool = cover && mixed.length ? mixed : [...singles, ...mixed];
  }
  const best = pool.sort(better)[0] || null;
  const main = best?.legs[0], widths = main ? singles.filter((m) => m.legs[0].t === main.t && m.legs[0].axis === main.axis && !m.legs[0].way.includes("2着2頭")).sort((x, y) => x.legs[0].m - y.legs[0].m) : [];
  const rival = axes.length > 1 && best ? pool.filter((m) => m.legs[0].axis !== main.axis).sort(better)[0] : null;
  return { best, compare, widths, rival, score };
}
