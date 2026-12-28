// 競馬場の形。実在の10場の線・坂・建物（web/course/、作り方は avatar/courses.py）から、レースごとに走る道を決める。
// 座標は x=東、z=南（m）、高さ h。原点はゴール。
export const CODE = { 東京: "tokyo", 中山: "nakayama", 京都: "kyoto", 阪神: "hanshin", 中京: "chukyo", 新潟: "niigata", 福島: "fukushima", 小倉: "kokura", 札幌: "sapporo", 函館: "hakodate" };
export const LEFT = ["東京", "中京", "新潟"]; // 左回りの競馬場
// 外回りを使う芝の距離。京都の1400・1600mと新潟の2000mには内回りもあるが、重賞で使う外回りにそろえる
const OUTER = { 中山: [1200, 1600, 2200, 2500], 京都: [1400, 1600, 1800, 2200, 2400, 3000, 3200], 阪神: [1600, 1800, 2400, 2600], 新潟: [1000, 1600, 1800, 2000] };
// 芝の上から発走するダート戦と、芝を走る長さの目安（m）
const ON_TURF = { 東京: { 1600: 150 }, 中山: { 1200: 170 }, 京都: { 1400: 160 }, 阪神: { 1400: 150, 2000: 130 }, 中京: { 1400: 180 }, 新潟: { 1200: 160 }, 福島: { 1150: 100 } };
const mod = (a, n) => ((a % n) + n) % n;

export function terrain(C, heights) { // heights: 4mごとの高さ（cm）
  const { nx, ny, d, at } = C.fine, L = C.land, pick = (x, y) => heights[Math.min(ny - 1, Math.max(0, y)) * nx + Math.min(nx - 1, Math.max(0, x))] / 100;
  const far = (x, y) => { const u = Math.min(L.n - 1.001, Math.max(0, (x - L.at[0]) / L.d + (L.n >> 1))), v = Math.min(L.n - 1.001, Math.max(0, (y - L.at[1]) / L.d + (L.n >> 1))), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, h = (a, b) => L.h[(j + b) * L.n + i + a]; return (h(0, 0) * (1 - f) + h(1, 0) * f) * (1 - g) + (h(0, 1) * (1 - f) + h(1, 1) * f) * g; };
  // x=東、y=北 の地点の高さ
  return (x, y) => { const u = (x - at[0]) / d, v = (y - at[1]) / d; if (u < 0 || v < 0 || u > nx - 1 || v > ny - 1) return far(x, y); const i = Math.min(nx - 2, Math.floor(u)), j = Math.min(ny - 2, Math.floor(v)), f = u - i, g = v - j; return (pick(i, j) * (1 - f) + pick(i + 1, j) * f) * (1 - g) + (pick(i, j + 1) * (1 - f) + pick(i + 1, j + 1) * f) * g; };
}

export function route(C, high, { surface, distance }) {
  const turf = surface === "芝", outer = turf && C.loops.outer && OUTER[C.name]?.includes(distance), mixed = C.name === "中山" && turf && distance === 2500; // 有馬記念は、外回りの3コーナーから出て内回りへ入る
  const main = C.loops[turf ? (outer && !mixed ? "outer" : "turf") : "dirt"], side = C.left ? 1 : -1, lap = main.lap;
  const on = (loop) => { const p = loop.line, n = p.length, k = loop.lap / n; return (s) => { const u = mod(s, loop.lap) / k, i = Math.floor(u) % n, t = u - Math.floor(u), a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n], d = p[(i + 2) % n], f = (j) => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t); return [f(0), f(1)]; }; };
  const line = on(main), first = mixed ? on(C.loops.outer) : null, flats = main.flat;
  // 発走地点が曲がり角の途中に当たるときは、次の直線を手前へまっすぐ延ばした引き込み線から出る
  const s0 = mod(-distance, lap), within = flats.some(([a, n]) => mod(s0 - a, lap) <= n), gap = within || mixed ? 0 : Math.min(...flats.map(([a]) => mod(a + 12 - s0, lap))), chute = gap > 0 && gap < 460 ? gap : 0, join = -distance + chute;
  const J = chute ? line(join) : null, K = chute ? line(join + 6) : null, dir = chute ? [(K[0] - J[0]) / 6, (K[1] - J[1]) / 6] : null, turnover = -lap - 160;
  const base = (q) => { if (chute && q < join) return [J[0] + dir[0] * (q - join), J[1] + dir[1] * (q - join)]; if (mixed && q < turnover + 40) { const a = first(q + lap), t = Math.min(1, Math.max(0, (q - turnover + 40) / 80)), b = line(q); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; } return line(q); };
  const heading = (q) => { const a = base(q - 1.5), b = base(q + 1.5); return Math.atan2(b[1] - a[1], b[0] - a[0]); };
  const at = (q, y = 0) => { // q はゴールからの道のり（手前が負）、y は内ラチから外への幅
    const p = base(q), a = heading(q), x = p[0] + y * side * Math.sin(a), n = p[1] - y * side * Math.cos(a), f = heading(q + 7), g = heading(q - 7), bend = Math.abs(Math.atan2(Math.sin(f - g), Math.cos(f - g))) / 14;
    return { x, z: -n, h: high(x, n), yaw: a, bend, slope: 0 };
  };
  const slope = (q, y) => { const a = at(q + 1.5, y), b = at(q - 1.5, y); return Math.atan2(a.h - b.h, 3); };
  const wide = (q) => { const w = main.wide; return chute && q < join ? 20 : w[Math.floor(mod(q, lap) / lap * w.length) % w.length]; };
  return { C, turf, lap, straight: main.straight, side, left: C.left, chute, join, distance, at, slope, high, wide, width: Math.min(...[-300, -200, -100, 0].map(wide)), onTurf: turf ? 0 : ON_TURF[C.name]?.[distance] ?? 0, outer: !!outer };
}

// レースの日時と場所から、太陽の方角（北から時計回り）と高さ（ラジアン）を求める
export function sunAt(lat, lon, date, time = "15:40") {
  const [Y, M, D] = date.split("-").map(Number), [h, m] = time.split(":").map(Number), n = (Date.UTC(Y, M - 1, D, h - 9, m) - Date.UTC(2000, 0, 1, 12)) / 864e5, r = Math.PI / 180;
  const L = (280.46 + .9856474 * n) * r, g = (357.528 + .9856003 * n) * r, e = L + (1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * r, t = 23.439 * r, dec = Math.asin(Math.sin(t) * Math.sin(e)), ra = Math.atan2(Math.cos(t) * Math.sin(e), Math.cos(e));
  const H = (18.697374558 + 24.06570982441908 * n) * 15 * r + lon * r - ra, p = lat * r, alt = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(H)), az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(p) - Math.sin(p) * Math.cos(H));
  return { az: mod(az, 2 * Math.PI), alt };
}
const unzip = async (r) => new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
const kept = new Map();
export const loadCourse = (name) => { const code = CODE[name] ?? "tokyo", get = async (f) => { const r = await fetch(`course/${f}`); if (!r.ok) throw new Error(`${f}（${r.status}）`); return r; }; if (!kept.has(code)) kept.set(code, Promise.all([get(`${code}.json`).then((r) => r.json()), get(`${code}.bin`).then(unzip)]).then(([C, b]) => ({ C, heights: new Int16Array(b), high: terrain(C, new Int16Array(b)), mask: `course/${code}.webp` })).catch((e) => { kept.delete(code); throw e; })); return kept.get(code); };
