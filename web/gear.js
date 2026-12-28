// 着せ替えで足す立体。avatar/ で作った馬と騎手の形に、読み込んだあとで継ぎ足す。
// 座標は馬の形と同じ（x が前、y が左、z が上。単位は m）。色と柄は avatar.js の塗り分けが持つ。
export const PARTS = { 丸い飾り: 18, リボン: 19, チークピーシーズ: 20, パシファイア: 21, 編み込み: 22, 帽子の玉: 23, ポニーテール: 24, 三つ編み: 25, お団子: 26, ボブ: 27, 優勝レイ: 28, 毛糸玉: 29 };
const FIRST = 18, { sin, cos, PI, hypot, max, min, round } = Math;
// 見せる部品の一覧を、1つの数にまとめる
const BITS = { ...PARTS, 騎手なし: FIRST + 14 }; export const shown = (list) => list.reduce((s, k) => s + (k in BITS ? 2 ** (BITS[k] - FIRST) : 0), 0);

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = hypot(...a) || 1; return a.map((v) => v / l); }, sum = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
// 点の列をなめらかにつなぐ
const curve = (pts) => (t) => { const n = pts.length - 1, f = min(n - 1e-6, max(0, t * n)), i = Math.floor(f), g = f - i, at = (k) => pts[max(0, min(n, k))], [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]; return b.map((_, k) => .5 * (2 * b[k] + (c[k] - a[k]) * g + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * g * g + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * g ** 3)); };

// s は1段ぶんの形、fine は細かさ（1 が近く用）
export function outfit(s, fine = 1) {
  const base = s.p.length / 3, P = [], N = [], U = [], S = [], I = [], B = [], W = [], seg = (n) => max(3, round(n * fine));
  // いちばん近い元の形の点から、骨の割り当てを借りる
  const owner = (p, parts) => { let best = 9, at = 0; for (let k = 0; k < base; k++) { if (!parts.includes(s.s[k])) continue; const d = hypot(s.p[k * 3] * 2.4 / 32767 - p[0], s.p[k * 3 + 1] * 2.4 / 32767 - p[1], s.p[k * 3 + 2] * 2.4 / 32767 - p[2]); if (d < best) { best = d; at = k; } } return [Array.from(s.b.subarray(at * 4, at * 4 + 4)), Array.from(s.w.subarray(at * 4, at * 4 + 4))]; };
  // f(i, j) は [位置, 向き, 柄の座標] を返す
  function sheet(part, n, m, bone, f) {
    const at = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const [p, d, uv = [0, 0]] = f(i / n, j / m), [b, w] = typeof bone === "function" ? bone(i / n) : bone; at.push(S.length); P.push(...p); N.push(...unit(d)); U.push(...uv); B.push(...b); W.push(...w); S.push(part); }
    const face = (a, b, c) => { const q = (k) => P.slice(k * 3, k * 3 + 3), n3 = cross(sum(q(b), q(a), -1), sum(q(c), q(a), -1)), d = n3[0] * N[a * 3] + n3[1] * N[a * 3 + 1] + n3[2] * N[a * 3 + 2]; I.push(base + a, ...(d >= 0 ? [base + b, base + c] : [base + c, base + b])); }; // 表の向きを、面の向きにそろえる
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const k = i * (m + 1) + j, [a, b, c, d] = [at[k], at[k + 1], at[k + m + 1], at[k + m + 2]]; face(a, b, c); face(b, d, c); }
  }
  const tube = (part, path, r, n, m, bone, ref = [0, 1, 0]) => sheet(part, n, m, bone, (i, j) => { const c = path(i), t = unit(sum(path(min(1, i + .01)), path(max(0, i - .01)), -1)), a = unit(cross(t, ref)), b = cross(t, a), g = j * 2 * PI, [x, y] = r(i, g), d = sum(a.map((v) => v * cos(g)), b, sin(g)); return [sum(sum(c, a, x * cos(g)), b, y * sin(g)), d, [i, j]]; });
  const ball = (part, c, r, n, m, bone, lump = 0) => sheet(part, n, m, bone, (i, j) => { const a = i * PI, b = j * 2 * PI, d = [sin(a) * cos(b), sin(a) * sin(b), cos(a)], k = 1 + lump * sin(a * 7 + b * 3) * sin(b * 5); return [d.map((v, q) => c[q] + v * r[q] * k), d, [i, j]]; });

  // しっぽの付け根の飾り。u は左右、v はしっぽに沿った上向き、h は後ろ向きの高さ
  const dock = ([u, v, h]) => [-1.072 + .53 * v - .85 * h, u, 1.366 + .85 * v + .53 * h], lean = ([a, b, c]) => [.53 * b - .85 * c, a, .85 * b + .53 * c], tail = [[8, 9, 0, 0], [128, 127, 0, 0]], R = .038;
  sheet(18, 4, seg(28), tail, (i, j) => { const k = round(i * 4), r = [0, .5, .9, 1, 1][k], h = [.014, .0135, .012, .008, 0][k], c = cos(j * 2 * PI), d = sin(j * 2 * PI), out = k > 2 ? 1.4 : k * .06; return [dock([R * r * c, R * r * d, h]), lean([c * out, d * out, 1]), [r * d, r * c]]; });
  for (const e of [-1, 1]) { // リボンの輪と、下がった端
    sheet(19, seg(14), 3, tail, (i, j) => { const a = i * 2 * PI, w = .010 + .013 * sin(a / 2), u = .058 * (1 - cos(a)) / 2; return [dock([e * u, (j * 2 - 1) * w - .15 * u, .013 + .013 * sin(a)]), lean([-e * .013 * cos(a), 0, .029 * sin(a) + .001]), [j, i]]; });
    sheet(19, seg(6), 2, tail, (i, j) => [dock([e * (.006 + .026 * i) + (j - .5) * (.010 + .012 * i), -.006 - .085 * i - (i === 1 ? .010 * Math.abs(j * 2 - 1) : 0), .012 + .005 * sin(i * 5)]), lean([0, -.3 * cos(i * 5), 1]), [j, i]]);
  }
  ball(19, dock([0, 0, .014]), [.010, .012, .014], seg(6), seg(10), tail);

  ball(29, dock([0, 0, .020]), [.034, .036, .034], seg(12), seg(16), tail, .05);

  // 優勝レイ。首の付け根に掛け、左右へ膝の上まで垂らす
  const ridge = curve([[.400, 1.664], [.500, 1.688], [.600, 1.718], [.700, 1.778], [.750, 1.820]]), hang = curve([[0, 0], [.055, -.020], [.112, -.085], [.160, -.190], [.205, -.300], [.252, -.405], [.276, -.520], [.282, -.680], [.282, -.840], [.282, -1.000]]), chest = [[2, 0, 0, 0], [255, 0, 0, 0]];
  sheet(28, seg(26) * 2, seg(8), chest, (i, j) => { const v = i * 2 - 1, [x, top] = ridge(j), [y, drop] = hang(Math.abs(v)), low = drop < -.3 ? Math.max(0, (-.3 - drop) / .7) : 0, z = top + drop * (1 - low) + (1.70 + drop - top - drop * (1 - low)) * low + drop * low * 0, wave = .010 * low * sin(j * 14); return [[x, Math.sign(v) * (y + wave), z], [0, Math.sign(v) * (.35 + Math.abs(v)), 1 - Math.min(1, Math.abs(v) * 2.2)], [j, v]]; });

  // チークピーシーズ。頬革に沿った羊毛の筒
  const head = [[6, 0, 0, 0], [255, 0, 0, 0]];
  for (const e of [-1, 1]) { const line = curve([[1.170, .092, 1.900], [1.183, .100, 1.850], [1.204, .104, 1.800], [1.231, .103, 1.750], [1.266, .092, 1.702], [1.302, .079, 1.655]].map(([x, y, z]) => [x, y * e, z]));
    tube(20, line, (i, g) => { const end = Math.sqrt(max(.02, 1 - (2 * i - 1) ** 6)), k = .021 * end * (1 + .07 * sin(i * 61 + g * 3) + .06 * sin(i * 37 - g * 5)); return [k, k]; }, seg(28), seg(14), head); }

  // パシファイア。目を覆う網のドーム
  for (const e of [-1, 1]) sheet(21, seg(8), seg(24), head, (i, j) => { const g = j * 2 * PI, r = sin(i * PI / 2), h = cos(i * PI / 2), a = .068 * r * cos(g), b = .056 * r * sin(g); return [[1.2466 + .575 * a + .818 * b, e * (.066 + .044 * h), 1.8084 - .818 * a + .575 * b], [.575 * a * 18 + .818 * b * 20, e * (h + .15), -.818 * a * 18 + .575 * b * 20], [r * cos(g), r * sin(g)]]; });

  // たてがみの編み込み。首の上の線に、丸めた毛を等間隔に並べる
  const crest = curve([[.50, 0, 1.662], [.60, 0, 1.693], [.72, 0, 1.771], [.84, 0, 1.854], [.96, 0, 1.942], [1.075, 0, 2.028]]), knots = 13;
  for (let k = 0; k < knots; k++) { const c = crest(k / (knots - 1)), p = [c[0] - .006, -.010, c[2] + .010]; ball(22, p, [.017, .019, .021], seg(8), seg(10), owner(c, [0])); }

  // 騎手。帽子の玉と髪
  const skull = [[36, 0, 0, 0], [255, 0, 0, 0]], back = (i) => (i < .25 ? skull : i < .5 ? [[36, 35, 0, 0], [128, 127, 0, 0]] : [[35, 0, 0, 0], [255, 0, 0, 0]]);
  ball(23, [.418, 0, 2.112], [.024, .024, .023], seg(12), seg(16), skull, .06);
  const fall = curve([[.345, 0, 1.962], [.310, .004, 1.990], [.272, .012, 2.026], [.205, .024, 2.036], [.135, .034, 2.030], [.070, .042, 2.012]]);
  for (const [dy, w] of [[0, 1], [.010, .72], [-.010, .72]]) tube(24, (t) => { const p = fall(t * (.88 + .12 * w)); return [p[0], p[1] + dy * (.4 + t), p[2] + (w - 1) * .008]; }, (i) => { const k = w * (.007 + .013 * sin(min(1, i * 2.4) * PI / 2)) * Math.sqrt(max(.03, 1 - i ** 3)); return [k * .50, k]; }, seg(18), seg(10), back);
  tube(25, fall, (i) => { const k = (.0135 - .005 * i) * (.80 + .20 * Math.abs(sin(i * 9 * PI))) * (i > .93 ? .75 : 1); return [k * .70, k * 1.10]; }, seg(44), seg(10), back);
  ball(26, [.306, 0, 1.994], [.026, .031, .028], seg(12), seg(16), skull, .03);
  sheet(27, seg(8), seg(28), skull, (i, j) => { const a = (j * 2 - 1) * 1.78, z = 1.992 - .098 * i, w = 1 - .10 * i * i + .05 * sin(i * PI), end = i === 1 ? .006 * sin(j * 60) : 0; return [[.428 - .112 * w * cos(a), .090 * w * sin(a), z + end], [-cos(a), sin(a) * 1.1, .15 - .5 * i * i], [i, j]]; });

  const join = (A, a, b) => { const v = new A(a.length + b.length); v.set(a); v.set(b, a.length); return v; }, n = S.length;
  return { i: join(Uint32Array, s.i, I), p: join(Int16Array, s.p, P.map((v) => round(v / 2.4 * 32767))), u: join(Int16Array, s.u, U.map((v) => round(v * 32767))), m: join(Uint16Array, s.m, new Array(n).fill(65535)), n: join(Int8Array, s.n, S.flatMap((_, k) => [...N.slice(k * 3, k * 3 + 3).map((v) => round(v * 127)), 0])), b: join(Uint8Array, s.b, B), w: join(Uint8Array, s.w, W), s: join(Uint8Array, s.s, S) };
}
