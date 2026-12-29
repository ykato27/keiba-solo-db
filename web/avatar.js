// 3Dの馬と騎手を描く。形と動きは avatar/ で作ったデータ。色・柄は、画素ごとに計算して塗る（寄っても粗くならない）。
// 全頭をまとめて描き、骨の動きも画像データとしてGPUに渡すので、18頭でも軽い。
import * as T from "./vendor/three.js";
import { COLORS, COATS, FACES, MASKS, MANES, BROWS, COLLARS, WRAPS, TAILS, HAIRS, HAIRDYE, SKINS, LENSES, BOOTS, BODY, CAPS } from "./looks.js";
import { outfit, shown } from "./gear.js";

const ROWS = 42, CELL = 320, COLS = 6;
let assets;
const grab = async (f, kind) => { const r = await fetch(`avatar/${f}`); if (!r.ok) throw new Error(`${f}（${r.status}）`); return r[kind](); };
export const loadAvatar = () => (assets ??= Promise.all([grab("rig.json", "json"), grab("gait.json", "json"), ...["near", "mid", "far", "flesh"].map(unpack), texture("coat")]).then(([rig, gait, near, mid, far, flesh, coat]) => ({ rig, gait, coat, anim: bake(rig, gait), side: sway(rig, gait), flesh: muscles(flesh), near: outfit(shape(near)), mid: outfit(shape(mid), .6), far: outfit(shape(far), .35) })).catch((e) => { assets = null; throw e; }));
const unpack = async (n) => { const r = await fetch(`avatar/${n}.bin`); if (!r.ok) throw new Error(`${n}.bin（${r.status}）`); return new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(); };
export const texture = (name, color) => new Promise((ok, ng) => new T.TextureLoader().load(`avatar/${name}.webp`, (t) => { t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; if (color) t.colorSpace = T.SRGBColorSpace; ok(t); }, undefined, () => ng(new Error(`${name}.webp`))));

function shape(buf) {
  const [k, f] = new Uint32Array(buf, 0, 2); let at = 8; const take = (A, n) => { const v = new A(buf, at, n); at += v.byteLength; return v; };
  const i = take(Uint32Array, f * 3), p = take(Int16Array, k * 3), u = take(Int16Array, k * 2), m = take(Uint16Array, k), n = take(Int8Array, k * 4), b = take(Uint8Array, k * 4), w = take(Uint8Array, k * 4), s = take(Uint8Array, k);
  return { p, u, i, m, n, b, w, s };
}
// 走るときの筋肉の動き。点ごとに、骨で動かした位置からのずれ、表面の向き、陰りを、24こま分持つ（avatar/build.py の flesh）
function muscles(buf) {
  const [w, h, f] = new Uint32Array(buf, 0, 3), all = new Uint8Array(buf, 12), n = w * h * f, a = new Uint8Array(n * 4), b = new Uint8Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { a[i * 4 + k] = all[i * 8 + k] ^ 128; b[i * 4 + k] = all[i * 8 + 4 + k] ^ 128; }
  const make = (d) => { const t = new T.DataTexture(d, w, h * f, T.RGBAFormat); t.needsUpdate = true; return t; }; return { shift: make(a), face: make(b), rows: h };
}
// 止まっているときの騎手。鞍に座って上体を起こし、足はあぶみに掛けたまま、手綱を軽く持つ。関節の角度を、手足の行き先から逆算する
function seated(bones) {
  const at = (n) => { const b = bones.find((v) => v[0] === n); return [b[2], b[4]]; }, sub = (a, b) => [a[0] - b[0], a[1] - b[1]], turn = ([x, z], a) => [Math.cos(a) * x - Math.sin(a) * z, Math.sin(a) * x + Math.cos(a) * z], add = (a, b) => [a[0] + b[0], a[1] + b[1]], ang = ([x, z]) => Math.atan2(z, x), len = (v) => Math.hypot(...v), hip = at("hips"), shift = [.050, -.088], pelvis = .60, chest = 1.02, a = { hips: pelvis, back: chest - pelvis, skull: .06 - chest }, base = add(hip, shift), spine = add(base, turn(sub(at("back"), hip), pelvis));
  const reach = (from, first, second, last, to, bend) => { const u = sub(at(second), at(first)), v = sub(at(last), at(second)), A = len(u), B = len(v), d = Math.min(A + B - .004, len(sub(to, from))), dir = ang(sub(to, from)), w = dir + bend * Math.acos((A * A + d * d - B * B) / (2 * A * d)), mid = add(from, [Math.cos(w) * A, Math.sin(w) * A]); return [w - ang(u), ang(sub(to, mid)) - ang(v)]; };
  const leg = add(base, turn(sub(at("legL"), hip), pelvis)), [t1, t2] = reach(leg, "legL", "calfL", "footL", [.150, 1.360], 1), arm = add(spine, turn(sub(at("upperL"), at("back")), chest)), [u1, u2] = reach(arm, "upperL", "lowerL", "handL", [.385, 1.775], -1);
  for (const s of ["L", "R"]) Object.assign(a, { [`leg${s}`]: t1 - pelvis, [`calf${s}`]: t2 - t1, [`foot${s}`]: -t2, [`upper${s}`]: u1 - chest, [`lower${s}`]: u2 - u1, [`hand${s}`]: -.25 - u2 }); return { a, shift };
}
// 骨ごとの回転と移動を、こま×骨の表にする。並びは、道中48こま、立った姿勢1こま、続けて、追う・左鞭・右鞭・上体を起こす、が48こまずつ。最後の1こまは、騎手が座って待つ姿勢
export function bake(rig, gait) {
  const N = gait.frames, B = rig.bones.length, ways = [gait.cruise, gait.drive, gait.whipL, gait.whipR, gait.up], W = N * 5 + 2, sit = seated(rig.bones), d = new Float32Array(W * B * 4), turn = [], px = [], pz = [];
  for (let col = 0; col < W; col++) { const wait = col === W - 1, way = col === N || wait ? null : ways[col < N ? 0 : 1 + Math.floor((col - N - 1) / N)], f = col < N ? col : (col - N - 1) % N; for (let b = 0; b < B; b++) {
    const [name, q, x, , z] = rig.bones[b], a = way ? way.rot[b][f] : wait ? sit.a[name] ?? 0 : 0; let X, Z, A;
    if (q < 0) { X = x; Z = z + (way ? gait.root[f] : 0); A = a; } else { const [, , qx, , qz] = rig.bones[q], c = Math.cos(turn[q]), s = Math.sin(turn[q]); X = px[q] + c * (x - qx) - s * (z - qz); Z = pz[q] + s * (x - qx) + c * (z - qz); A = turn[q] + a; }
    if (name === "hips" && (way || wait)) { const [u, v] = way ? way.hips[f] : sit.shift; X += u; Z += v; }
    if (way && gait.limb[name]) { X += gait.limb[name][f][0]; Z += gait.limb[name][f][1]; } // 腰と胸のねじれで動く、脚の付け根
    turn[b] = A; px[b] = X; pz[b] = Z; const c = Math.cos(A), s = Math.sin(A); d.set([c, s, X - c * x + s * z, Z - s * x - c * z], (b * W + col) * 4);
  } }
  const t = new T.DataTexture(d, W, B, T.RGBAFormat, T.FloatType); t.needsUpdate = true;
  // 走っているときの、ひづめの位置 [前後, 左右, 高さ]。足もとの影と、蹴り上げる土に使う。amp は動きの大きさ（0 = 立った姿勢）
  const feet = ["hhoofL", "hhoofR", "hoofL", "hoofR"].map((k) => [rig.bones.findIndex((b) => b[0] === k), rig.tip[k], k]); t.foot = (k, phase, amp = 1) => { const [b, p] = feet[k], f = ((phase % 1) + 1) % 1 * N, a = Math.floor(f) % N, g = f - Math.floor(f), at = (c) => { const i = (b * W + c) * 4; return [d[i] * p[0] - d[i + 1] * p[2] + d[i + 2], d[i + 1] * p[0] + d[i] * p[2] + d[i + 3]]; }, u = at(a), v = at((a + 1) % N); const e = gait.side[feet[k][2]][Math.round(f) % N], x = u[0] + (v[0] - u[0]) * g, z = u[1] + (v[1] - u[1]) * g; return [p[0] + (x - p[0]) * amp, p[1] + (e[2] - e[0] * z) * amp, p[2] + (z - p[2]) * amp]; };
  return t;
}
// 左右の動き。骨×こまの表で、値は [前後の軸まわりの傾き, 上下の軸まわりの向き, 左右のずれ, 胴と騎手は1・脚は0]。並びは、道中・左鞭・右鞭が48こまずつ
export function sway(rig, gait) {
  const N = gait.frames, B = rig.bones.length, d = new Float32Array(N * 3 * B * 4); rig.bones.forEach(([name], b) => [gait.side, gait.sideWhip.L, gait.sideWhip.R].forEach((from, w) => { for (let f = 0; f < N; f++) d.set((from[name] ?? gait.side[name])[f], (b * N * 3 + w * N + f) * 4); }));
  const t = new T.DataTexture(d, N * 3, B, T.RGBAFormat, T.FloatType); t.needsUpdate = true; return t;
}

const VERT = `
attribute vec2 aUv; attribute vec4 aBone, aWeight; attribute float aPart, aFlesh; attribute vec4 iPos, iMove, iMore, iMode;
uniform sampler2D uAnim, uSide, uLook, uShift, uFace; uniform float uTime, uEyes, uPix; uniform int uRows, uStand;
varying vec3 vRest, vRestN; varying vec2 vPat; varying float vAO; flat varying int vPart, vSlot; flat varying float vMir, vMud;
vec4 frameAt(int from, int b){ float f = fract(iMove.x) * 48.; int a = int(f), c = (a + 1) % 48; return mix(texelFetch(uAnim, ivec2(from + a, b), 0), texelFetch(uAnim, ivec2(from + c, b), 0), fract(f)); }
vec4 bonePose(int b){ vec4 g = frameAt(0, b); if (iMore.x > .001) g = mix(g, frameAt(49, b), iMore.x); if (iMode.x > .001) g = mix(g, frameAt(iMode.z > 0. ? 97 : 145, b), iMode.x); if (iMode.y > .001) g = mix(g, frameAt(193, b), iMode.y); return mix(texelFetch(uAnim, ivec2(uStand, b), 0), g, iMove.y); }
vec4 sideAt(int from, int b){ float f = fract(iMove.x) * 48.; int a = int(f), c = (a + 1) % 48; return mix(texelFetch(uSide, ivec2(from + a, b), 0), texelFetch(uSide, ivec2(from + c, b), 0), fract(f)); }
vec4 sidePose(int b, bool man){ vec4 g = sideAt(0, b); if (man && iMode.x > .001) g = mix(g, sideAt(iMode.z > 0. ? 48 : 96, b), iMode.x); return g; }
vec3 headAt(vec3 p){ vec2 d = p.xz - vec2(1.185, 1.990); return vec3(.575 * d.x - .818 * d.y, -.818 * d.x - .575 * d.y, p.y); }
float wrapAt(float z, float soft, float kind){ vec2 r = kind > 2.5 ? vec2(.150, .285) : vec2(.222, .478); return smoothstep(r.x - soft, r.x, z) * smoothstep(r.y + soft, r.y, z); }
float maskAt(vec3 p, float kind){ if (kind > 7.5 && kind < 8.5) return 0.; vec3 h = headAt(p); if (p.x < 1.02 || p.z < 1.5) return 0.; float ear = step(h.y, -.004) * step(h.x, .06); return max(ear, smoothstep(-.050, -.040, h.x - .42 * h.y) * smoothstep(.292, .282, h.x + .06 * h.y)); }
void horseSkin(out vec3 P, out vec3 N){
  vec3 p = position * 2.4, n = normal; int part = int(aPart + .5), slot = int(iMove.w + .5); vMir = iMore.y; vRest = p * vec3(1., vMir, 1.); vRestN = n * vec3(1., vMir, 1.); vPat = aUv * vec2(1., vMir); vPart = part; vSlot = slot; vAO = 1.; vMud = iMode.w;
  vec4 mask = texelFetch(uLook, ivec2(slot, 5), 0);
  if ((part == 9 || part == 10 || part == 11 || part == 6) && float(slot) == uEyes) p = vec3(.2, 0., 1.5); // 騎手の目線では、自分の頭と胴は描かない
  if (part == 17 && aUv.y * iMode.z < 0.) p = vec3(.2, 0., 1.5);
  if (part == 14 && texelFetch(uLook, ivec2(slot, 6), 0).w < .5) p = vec3(1.3, 0., 1.75);
  if (part == 15 && texelFetch(uLook, ivec2(slot, 7), 0).w < .5) p = vec3(1.3, 0., 1.75);
  bool man = part > 5 && part < 14 || part == 17 || part > 22 && part < 28, gone = false; int bits = int(texelFetch(uLook, ivec2(slot, 18), 0).w + .5); if (part > 17) gone = (bits >> (part - 18) & 1) == 0; if (man && bits > 16383) gone = true;
  if (man && texelFetch(uLook, ivec2(slot, 29), 0).w > .5) { if (part == 6) p.y *= mix(.90, .86, smoothstep(.0, .22, p.x)); if (part == 7) { p.y -= sign(p.y) * .020; p += n * -.004; } if (part > 8 && part < 12 || part > 22 && part < 28) p = mix(vec3(.42, 0., 1.95), p, .955); } // 女性の騎手は、肩幅と頭をひと回り小さくする
  if (aFlesh < 65000. && iMove.y > .01) { // 筋肉の動き
    int id = int(aFlesh + .5), row = id / 256; float f = fract(iMove.x) * 24.; int a = int(f), b = (a + 1) % 24; f = fract(f); ivec2 at = ivec2(id % 256, row + a * uRows), bt = ivec2(id % 256, row + b * uRows);
    vec4 s = mix(texelFetch(uShift, at, 0), texelFetch(uShift, bt, 0), f), w = mix(texelFetch(uFace, at, 0), texelFetch(uFace, bt, 0), f); s = (s * 255. - 128.) / 127.; w = (w * 255. - 128.) / 127.;
    p += s.xyz * .16 * iMove.y; n = normalize(mix(n, vec3(s.w, w.xy), iMove.y)); vAO = mix(1., w.z, iMove.y);
  }
  if (part == 0 && mask.w > .5) p += n * .0055 * maskAt(p, mask.w);
  if (part == 0 && position.z < .24) { float w = texelFetch(uLook, ivec2(slot, position.x > 0. ? 15 : 16), 0).w; if (w > .5) p += n * (w > 1.5 ? .010 : .006) * wrapAt(position.z * 2.4, .012, w); } // 脚に巻いた物の厚み
  vec4 m = vec4(0.), e = vec4(0.); for (int i = 0; i < 4; i++) if (aWeight[i] > 0.) { int b = int(aBone[i] + .5); m += bonePose(b) * aWeight[i]; e += sidePose(b, man) * aWeight[i]; }
  vec3 q = vec3(m.x * p.x - m.y * p.z + m.z, p.y, m.y * p.x + m.x * p.z + m.w); n = normalize(vec3(m.x * n.x - m.y * n.z, n.y, m.y * n.x + m.x * n.z));
  e.xyz *= iMove.y; q += vec3(-e.w * e.y * q.y, e.z + e.y * q.x - e.x * q.z, e.w * e.x * q.y); n = normalize(n + vec3(-e.y * n.y, e.y * n.x - e.x * n.z, e.x * n.y)); // 左右の動き。腰と胸のねじれ、脚の開き閉じ
  if (part == 1) { float u = aUv.x, k = aUv.y * 40., a = iMove.y, w = sin(uTime * (3. + 7. * a) + k + p.x * 5. + float(slot) * 1.7), tail = step(p.x, -.5);
    q += u * u * vec3(-.13 * a * (1. - tail) - .02, (.018 + .03 * a) * w + a * .03 * (1. - tail), a * (.07 + .05 * sin(iMove.x * 6.283 + k)) * (1. - tail) + .012 * w * a);
    vec3 eye = cameraPosition - iPos.xyz; q += n * min(.007, uPix * length(eye)) * (1. - .85 * u); q.z -= u * u * (.02 + .03 * fract(float(slot) * .618)) * a; // 遠くても細い線が途切れないように、画素の幅まで太らせる
    q.y += tail * u * .05 * sin(uTime * (1.1 + 5. * a) - u * 2.5 + float(slot)); q.z += tail * u * u * a * .10 * sin(iMove.x * 6.283 - u * 2.2 + .6);
    vec3 lump = tail > .5 ? normalize(vec3((p.x + 1.09) * 1.2, p.y, .02)) : normalize(vec3(-.25, sign(p.y + .001) * .45, .85)); lump = vec3(m.x * lump.x - m.y * lump.z, lump.y, m.y * lump.x + m.x * lump.z); n = normalize(mix(n, lump, .7)); } // 光は、毛の1本ずつではなく、束の丸みで受ける
  if (part == 24 || part == 25) { float u = aUv.x; q += iMove.y * u * u * vec3(.0, .020 * sin(uTime * 7. + u * 3. + float(slot)), .034 * (.6 + sin(iMove.x * 6.283 - u * 2.4))); } // 結んだ髪は、背中で跳ねる
  if (part == 6) q += n * iMove.y * .013 * sin(uTime * 34. + p.x * 22. + p.y * 9. + float(slot)) * smoothstep(.95, .1, aUv.x);
  if (part == 3) q += n * iMove.y * .012 * smoothstep(.16, .42, abs(aUv.y)) * (.5 + .5 * sin(uTime * 23. + p.x * 14. + aUv.y * 18. + float(slot)));
  q.y *= vMir; n.y *= vMir;
  float t = iMore.z, ct = cos(t), st = sin(t); q = vec3(ct * q.x - st * q.z, q.y, st * q.x + ct * q.z); n = vec3(ct * n.x - st * n.z, n.y, st * n.x + ct * n.z);
  q *= iMore.w; float r = iMove.z, cr = cos(r), sr = sin(r); q = vec3(q.x, cr * q.y - sr * q.z, sr * q.y + cr * q.z); n = vec3(n.x, cr * n.y - sr * n.z, sr * n.y + cr * n.z);
  float c = cos(iPos.w), s = sin(iPos.w); vec3 v = vec3(q.x, q.z, -q.y), o = vec3(n.x, n.z, -n.y);
  P = gone ? iPos.xyz : vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z) + iPos.xyz; N = vec3(c * o.x + s * o.z, o.y, -s * o.x + c * o.z) * vMir; // 左右を裏返すと面の表裏も入れ替わるので、向きをそろえる
}`;
const FRAG = `
uniform sampler2D uLook, uCoat, uCloth; uniform float uTime, uMark, uEyes; uniform vec3 uMud, uArm[3]; uniform float uSolid, uWet; varying vec3 vRest, vRestN; varying vec2 vPat; varying float vAO; flat varying int vPart, vSlot; flat varying float vMir, vMud;
#define LOOK(r) texelFetch(uLook, ivec2(vSlot, r), 0)
float gRough, gMetal, gBump, gSheen, gHair, gCloth; vec3 gFlow; // gFlow は、立った姿勢での毛の向き。gHair と gCloth は、毛と布の光り方を使う割合
// 立った姿勢での向きを、いまの画面の上の向きへ移す。となりの画素との差から求めるので、骨や筋肉の動きにもそのまま付いてくる
vec3 along(vec3 view, vec3 f, vec3 n){ vec3 a = dFdx(vRest) * 1e3, b = dFdy(vRest) * 1e3, u = dFdx(view) * 1e3, v = dFdy(view) * 1e3; float aa = dot(a, a), bb = dot(b, b), ab = dot(a, b), fa = dot(f, a), fb = dot(f, b); vec3 t = u * (fa * bb - fb * ab) + v * (fb * aa - fa * ab); t -= n * dot(n, t); float l = dot(t, t); return l > 1e-20 ? t / sqrt(l) : normalize(cross(n, vec3(.31, .95, .05))); }
// 毛は1本ずつが細い筒なので、つやは毛と直角の向きに伸びる帯になる（Kajiya-Kay）。k は帯の細さ
float strand(vec3 t, vec3 h, float k){ float c = dot(t, h); return pow(max(1. - c * c, 0.), k * .5) * smoothstep(-1., 0., c); }
float dice(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float cloudy(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(dice(i), dice(i + vec2(1, 0)), f.x), mix(dice(i + vec2(0, 1)), dice(i + 1.), f.x), f.y); }
// 布の光り方。毛羽が光る分は Filament の布の式（Charlie の分布と Neubelt の遮り）
float fuzz(float nh, float nl, float nv, float a){ float i = 1. / a, q = max(1. - nh * nh, .0078); return (2. + i) * pow(q, i * .5) / 6.2831853 / (4. * (nl + nv - nl * nv) + 1e-4); }
float edge(float d){ float w = max(fwidth(d), 1e-5); return 1. - smoothstep(-w * .7, w * .7, d); }
vec3 headAt(vec3 p){ vec2 d = p.xz - vec2(1.185, 1.990); return vec3(.575 * d.x - .818 * d.y, -.818 * d.x - .575 * d.y, p.y); }
vec3 hair(vec3 p, vec3 n, float k){ vec3 w = abs(n); w = pow(w, vec3(4.)); w /= w.x + w.y + w.z; return texture2D(uCoat, p.xz * k).rgb * w.y + texture2D(uCoat, p.xy * k + .37).rgb * w.z + texture2D(uCoat, p.zy * k + .71).rgb * w.x; }
float star5(vec2 p, float r){ const vec2 a = vec2(.809017, -.587785), b = vec2(-.809017, -.587785); p.x = abs(p.x); p -= 2. * max(dot(a, p), 0.) * a; p -= 2. * max(dot(b, p), 0.) * b; p.x = abs(p.x); p.y -= r; vec2 ba = .4 * vec2(-a.y, a.x) - vec2(0, 1); float h = clamp(dot(p, ba) / dot(ba, ba), 0., r); return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y); }
float motif(int t, float u, float v, float k){ // 服色の柄。負の値が柄の内側
  float c = abs(abs(v) - .5) * 2., row; vec2 g;
  if (t == 1) return abs(u - .50) - .075; if (t == 2) return abs(abs(u - .50) - .135) - .055; if (t == 3) return min(abs(u - .5), abs(abs(u - .5) - .21)) - .05;
  if (t == 4) return abs(u - .5 - .44 * sin(v * 3.14159)) - .10; if (t == 5) return min(abs(u - .5 - .44 * sin(v * 3.14159)), abs(u - .5 + .44 * sin(v * 3.14159))) - .085;
  if (t == 6) return (abs(fract(v * 7. * k) - .5) - .25) / (7. * k); if (t == 7) return abs(abs(u - .34 - .34 * c) - .09) - .045; if (t == 8) return abs(u - .5) - .27 * (1. - 2. * abs(fract(v * 2. * k) - .5)) + .015;
  if (t == 9) return abs(u - .5 - .075 * (abs(fract(v * 6. * k) - .5) * 4. - 1.)) - .055; if (t == 10) return min((abs(fract(v * 6. * k) - .5) - .13) / 6., (abs(fract(u * 5.) - .5) - .13) / 5.);
  if (t == 11) return (fract(v * 4. * k) - .5) * (fract(u * 3.4) - .5) * .4; if (t == 12) return (abs(fract(v * 3. * k) - .5) + abs(fract(u * 2.6) - .5) - .36) * .25; if (t == 16) return abs(u - .5) - .14;
  if (t == 17) { row = floor(u * 5.); return (abs(fract(v * 6. * k + row * .5) - .5) * 2. - fract(u * 5.)) * .1; }
  row = floor(u * 4.6); g = vec2(fract(v * 5. * k + row * .5) - .5, fract(u * 4.6) - .5); g.x *= 1.15; if (t == 13) return (length(g) - .27) * .2; if (t == 14) return star5(vec2(g.x, g.y), .36) * .2; if (t == 15) return (abs(length(g) - .25) - .085) * .2; return 1.; }
vec3 coatColor(vec3 p, vec3 n){
  vec4 L0 = LOOK(0), L1 = LOOK(1), L2 = LOOK(2), L3 = LOOK(3), sock = LOOK(4), mask = LOOK(5), ear = LOOK(6); vec3 h = headAt(p), t = hair(p, n, 1.7), big = hair(p, n, .42); bool head = p.x > 1.08 && p.z > 1.30;
  // 毛の向き。胴は後ろへ、首と肩は後ろ下へ、脚は下へ、顔は鼻先へ流れる
  float down = max(smoothstep(1.42, .72, p.z), smoothstep(.40, .90, p.x) * .8), side = abs(n.y); gFlow = head ? vec3(.575, 0., -.818) : normalize(mix(vec3(-1., 0., -.26), vec3(-.30, 0., -1.), down)); { vec2 m = vec2(texture2D(uCoat, p.xz * .55, 3.5).g, texture2D(uCoat, p.zx * .47 + .3, 3.5).g) - .5; gFlow.xz += m * vec2(.14, .12); } gHair = 1.;
  t.r = mix(t.r, texture2D(uCoat, (head ? mat2(.575, .818, -.818, .575) : down > .5 ? mat2(.29, .957, -.957, .29) : mat2(.968, .25, -.25, .968)) * p.xz * 1.9).r, side * side);
  vec3 c = L0.rgb * (.80 + .34 * t.r) * (.90 + .22 * big.g); c *= mix(1.13, .86, smoothstep(1.0, 1.62, p.z)); int kind = int(L0.w + .5); float grey = kind > 0 && kind < 5 ? kind > 2 ? .35 : 1. : 0.;
  if (kind > 0 && kind < 5) { float up = smoothstep(.6, 1., p.z); // 芦毛。1 中間、2 黒っぽい（銭形の斑と白い顔）、3 白っぽい、4 赤茶の斑点
    if (kind == 2) { vec3 q = p + (hair(p, n, 1.9).ggg - .5) * .05; float coin = smoothstep(-.10, .95, hair(q, n, 1.45).b), low = smoothstep(1.62, .95, p.z) * .5 + .5 * big.g; c = mix(c, vec3(.27, .27, .28) * (.75 + .5 * t.r), up * (head ? .15 : .12 + .40 * coin * low + .34 * smoothstep(.42, .8, t.r))); if (head) c = mix(c, vec3(.44, .43, .43) * (.78 + .4 * t.r), smoothstep(.0, .24, h.x + (big.g - .5) * .06) * smoothstep(.17, .02, h.y) * .88); }
    else { float dap = hair(p, n, 2.9).b * .55 + hair(p, n, 6.5).g * .45; c = mix(c, c * mix(.72, 1.30, dap) * mix(.80, 1.18, big.g), (kind == 1 ? 1. : .28) * up * (head ? .6 : 1.)); if (kind == 1 && head) c = mix(c, c * 1.45, smoothstep(.02, .30, h.x) * smoothstep(.10, .0, h.y)); // 顔から白くなる
      if (kind == 4) { vec3 q = p + (vec3(hair(p, n, 5.1).g, hair(p, n, 6.3).g, hair(p, n, 5.7).g) - .5) * .02; float dot1 = hair(q, n, 4.4).b * (.62 + .5 * hair(p, n, 1.3).g), many = mix(.62, 1., smoothstep(.4, .9, p.x)) * smoothstep(.55, .95, p.z); c = mix(c, vec3(.21, .085, .042) * (.7 + .6 * t.r), smoothstep(.50, .72, dot1 * many) * .72); } } }
  if (kind == 5) { vec3 q = p + (vec3(hair(p, n, 2.3).g, hair(p, n, 3.1).g, hair(p, n, 2.7).g) - .5) * .085; float zone = .24 + .78 * smoothstep(.30, .80, hair(p, n, .55).g + (head || p.x > .35 ? .16 : p.x < -.45 ? .10 : -.02)), spot = max(hair(q, n, .62).b, .82 * hair(q + .3, n, 1.35).b) * zone + (t.r - .5) * .10; c = mix(c, vec3(.060, .032, .021) * (.7 + .7 * t.r), smoothstep(.44, .60, spot) * smoothstep(.5, .7, p.z)); } // ぶち
  c *= 1. + (1. - grey) * .10 * (hair(p, n, .95).b - .5) * smoothstep(1.1, 1.4, p.z) * step(p.x, -.1);
  float low = p.z + (big.g - .5) * .16 + (t.r - .5) * .05, pt = L1.w * smoothstep(.72, .46, low); c = mix(c, L1.rgb * (.8 + .4 * t.r), pt);
  float sweat = smoothstep(.35, .75, big.g + .35 * smoothstep(.55, .2, distance(p.xz, vec2(.78, 1.42))) + .30 * smoothstep(.30, .1, distance(p.xz, vec2(-.55, 1.02)))) * smoothstep(.75, 1., p.z); c *= 1. - .26 * sweat * (1. - .5 * grey); c *= 1. - .22 * uWet; gRough = mix(.43, .33, max(sweat, uWet)) + .10 * t.r * (1. - .6 * uWet); gBump = t.r * .0007; gSheen = 1.;
  { // 皮膚の下のおうとつ。血管は、なめらかなむらの等高線をななめに引き伸ばして作る。肩・腹・脚の上・頬に出て、鞍の下とお尻の上には出ない
    vec2 q = vec2(dot(p.xz, vec2(.6, .8)), dot(p.xz, vec2(-.8, .6))) * vec2(5.2, 11.) + sign(p.y) * 7.; q += (vec2(cloudy(q * .9 + 3.), cloudy(q * .9 + 17.)) - .5) * 1.7; float m = cloudy(q), w = fwidth(m), vein = smoothstep(.055 + w, 0., abs(m - .5)) * smoothstep(.16, .05, w);
    float where = head ? smoothstep(.20, .27, h.x) * smoothstep(.47, .38, h.x) * smoothstep(.0, .03, h.y) : side * (smoothstep(.62, .74, p.z) * smoothstep(1.18, 1.02, p.z) * step(.25, abs(p.x)) + .8 * smoothstep(.95, 1.05, p.z) * smoothstep(1.34, 1.18, p.z) * smoothstep(-.35, -.1, p.x) + .6 * smoothstep(.45, .6, p.x) * smoothstep(1.5, 1.3, p.z)); gBump += vein * min(where, 1.) * .0009;
    float rib = side * smoothstep(-.42, -.25, p.x) * smoothstep(.40, .22, p.x) * smoothstep(1.02, 1.14, p.z) * smoothstep(1.48, 1.32, p.z); gBump += rib * .00042 * (.4 + big.g) * sin((p.x + .30 * (p.z - 1.2)) * 104. + big.r * 1.5); }
  if (head) { float nose = smoothstep(.40, .56, h.x + (big.g - .5) * .10); c = mix(c, L3.rgb * (.85 + .3 * t.r), nose * .88); c = mix(c, L1.rgb, L1.w * smoothstep(-.045, -.09, h.y) * .8);
    float face = L2.w, w = 0., jag = (t.r - .5) * .010 + (big.g - .5) * .016; float f = h.x;
    if (face == 5.) w = .115 * smoothstep(.03, .10, f) * mix(1., .80, smoothstep(.3, .5, f)); if (face == 1. || face == 4.) w = .026 * sqrt(max(0., 1. - pow((f - .135) / .045, 2.))); if (face == 2.) w = .024 * smoothstep(.06, .11, f) * mix(1., .35, smoothstep(.14, .34, f)) * smoothstep(.47, .43, f); if (face == 3.) w = .037 * smoothstep(.04, .10, f) * smoothstep(.62, .56, f) * mix(1., .72, smoothstep(.2, .35, f)); if (face == 4.) w = max(w, .020 * smoothstep(.49, .52, f));
    if (w > 0. && h.y < .055) { float d = abs(h.z) - w + jag; c = mix(c, vec3(.86, .83, .79) * (.85 + .2 * t.r), edge(d) * step(.001, w)); }
    float nos = length(vec2((h.x - .570) / .024, (h.y - .034) / .013)); if (abs(h.z) > .030) c = mix(c, vec3(.012, .006, .005), smoothstep(1.15, .75, nos)); if (h.x > .49) c = mix(c, c * .22, smoothstep(.006, .001, abs(h.y - .0805 + .04 * (h.x - .5))) * step(.012, abs(h.z)) * .8);
    float ey = length(vec2((h.x - .184) / 1.25, h.y - .054)); if (abs(h.z) > .04) c = mix(c, c * .35, smoothstep(.036, .026, ey));
    if (mask.w > .5) { int t2 = int(mask.w + .5); float isEar = step(h.y, -.004) * step(h.x, .06), cut = min(h.x - .42 * h.y + .045, .287 - h.x - .06 * h.y), hole = length(vec2((h.x - .190) / 1.28, h.y - .056)) - .046; if (t2 == 8) cut = min(h.x - .42 * h.y + .045, .062 - abs(h.z) * .35 - h.x - .4 * h.y); // 8 は耳だけの覆い
      float d = isEar > .5 ? (t2 == 9 ? 1. : -.02) : max(-cut, abs(h.z) > .035 ? -hole : -1.);
      vec3 m = isEar > .5 ? ear.rgb : mask.rgb; if (isEar < .5) { vec2 f = vec2(h.z, .105 - h.x); // 額を正面から見た座標
        if (t2 == 2) m = mix(m, ear.rgb, edge(abs(h.z) - .021)); if (t2 == 3) m = mix(m, ear.rgb, edge(abs(d + .010) - .010)); if (t2 == 4 && h.y < .06) m = mix(m, ear.rgb, edge(star5(f, .040))); if (t2 == 5 && h.y < .06) m = mix(m, ear.rgb, edge(abs(f.x) * 1.25 + abs(f.y) * .8 - .040));
        if (t2 == 6) { vec2 g = vec2(h.x, h.y + h.z * .9) / .056; m = mix(m, ear.rgb, edge((fract(g.x) - .5) * (fract(g.y) - .5) * .05)); } if (t2 == 10 && h.y < .06) m = mix(m, ear.rgb, edge(length(f) - .030)); if (t2 == 7) m = mix(m, ear.rgb, edge(abs(fract((h.y * .8 + abs(h.z)) / .040) - .5) * .040 - .010)); }
      float trim = isEar > .5 || t2 == 3 ? 0. : edge(abs(d + .006) - .0045), weave = sin(h.x * 1900.) * sin(h.z * 1900. + h.y * 1900.); m = mix(m, ear.rgb * .9, trim); float on = edge(d); c = mix(c, m * (.94 + .05 * weave), on); gRough = mix(gRough, .82, on); gSheen *= 1. - on; gBump = mix(gBump, .00012 * weave, on); }
    if (LOOK(25).w > 1.5 && h.x > .33 && h.x < .52 && h.y < .11) { float x = min(abs(h.x - .425 - (h.y - .02) * .75), abs(h.x - .425 + (h.y - .02) * .75)) - .0070, on = edge(x); c = mix(c * (1. - .3 * smoothstep(.008, 0., x)), LOOK(19).rgb * (.8 + .3 * t.r), on); gRough = mix(gRough, .45, on); gSheen *= 1. - on; } // 交差する鼻革
    vec4 tie = LOOK(23); if (tie.w > .5 && h.y > .072 && h.x > .40) { float on = edge(abs(h.x - .468) - .0085); c = mix(c, tie.rgb * (.9 + .1 * t.r), on); gSheen *= 1. - on; gRough = mix(gRough, .8, on); } } // 舌縛り。下あごに回したひも
  int leg = (p.x > 0. ? 0 : 2) + (p.y > 0. ? 0 : 1); float s = sock[leg]; if (p.z < .8 && s > .01) c = mix(c, vec3(.84, .81, .77) * (.84 + .22 * t.r), edge(p.z - s + (t.r - .5) * .03 + (big.g - .5) * .06));
  vec4 wrap = LOOK(p.x > 0. ? 15 : 16); if (wrap.w > .5 && p.z < .55) { float side = atan(n.y * sign(p.y), n.x), on = wrap.w > 2.5 ? edge(abs(p.z - .2175) - .0675) : edge(abs(p.z - .350 + (wrap.w < 1.5 ? (big.g - .5) * .012 : 0.)) - .128), bump; vec3 k;
    if (wrap.w < 1.5) { float turn = fract((p.z + atan(n.y, n.x) * .0048) / .030), lap = smoothstep(0., .10, turn) * smoothstep(1., .93, turn); k = wrap.rgb * (.80 + .20 * lap) * (.95 + .10 * t.r) + .010; vec4 l1 = LOOK(38), l2 = LOOK(39); if (l1.w > .5) k = mix(k, l1.rgb * (.95 + .10 * t.r), edge(abs(p.z - .454) - .0040)); if (l2.w > .5) k = mix(k, l2.rgb * (.95 + .10 * t.r), edge(abs(p.z - .434) - .0040)); bump = .0011 * turn + .0002 * sin(p.z * 1900.); gRough = mix(gRough, .88, on); } // バンテージ。3cmずつずらして巻いた布の段
    else { float strap = edge(abs(fract((p.z - .245) / .072) - .5) * .072 - .012), lip = wrap.w > 2.5 ? smoothstep(.010, .0, .0675 - abs(p.z - .2175)) : smoothstep(.012, .0, .128 - abs(p.z - .350)); k = wrap.rgb * mix(1., .55, strap) * mix(1., .6, lip) * (.97 + .05 * t.r); bump = .0016 * strap + .0010 * smoothstep(.5, 1.2, side) * smoothstep(2.6, 1.9, side); gRough = mix(gRough, mix(.42, .75, strap), on); } // プロテクター。外側の当て板と、留めるベルト
    c = mix(c, k, on); gSheen *= 1. - on; gBump = mix(gBump, bump, on); }
  vec4 collar = LOOK(22); if (collar.w > .5 && !head) { float d = collar.w < 1.5 ? (p.x > .27 && p.x < 1. && p.z > 1.10 ? abs(p.z - 1.285 - .30 * (.80 - p.x) - .05 * abs(p.y)) - .017 : 1.) : (p.x > .36 && p.z > 1.15 ? abs(dot(p.xz, vec2(.707)) - 1.470) - .012 : 1.); float on = edge(d); c = mix(c * (1. - .35 * smoothstep(.014, 0., d)), collar.rgb * (.85 + .3 * t.r), on); gRough = mix(gRough, .48, on); gSheen *= 1. - on; gBump = mix(gBump, .0024 * smoothstep(0., -.006, d), on); }
  if (p.z < .088) { float on = smoothstep(.088, .082, p.z); c = mix(c, (s > .01 ? vec3(.36, .27, .19) : vec3(.045, .036, .032)) * (.75 + .5 * texture2D(uCoat, vec2(p.z * .4, atan(n.y, n.x) * .8)).r), on); gRough = mix(gRough, .38, on); gSheen *= 1. - on; }
  return c; }
// 胴と袖の柄の座標。画素ごとに求めるので、つなぎ目でも乱れない
vec2 bodyAt(vec3 p){ vec3 a = vec3(-.1383, 0., 1.8488), d = vec3(.3453, 0., 1.9232) - a; float l = length(d); d /= l; vec3 q = p - a; return vec2(dot(q, d) / l, atan(p.y, dot(q, vec3(-d.z, 0., d.x))) / 3.14159265); }
vec2 armAt(vec3 p){ float side = p.y > 0. ? 1. : -1.; vec3 q = vec3(p.x, abs(p.y), p.z), s = uArm[0], e = uArm[1], h = uArm[2], d1 = e - s, d2 = h - e; float A = length(d1), B = length(d2); d1 /= A; d2 /= B; float t1 = clamp(dot(q - s, d1), 0., A), t2 = clamp(dot(q - e, d2), 0., B); bool up = distance(q, s + d1 * t1) < distance(q, e + d2 * t2); vec3 d = up ? d1 : d2, a = up ? s : e, o = normalize(vec3(0., 1., 0.) - d * d.y); return vec2((up ? t1 : A + t2) / (A + B), atan(dot(q - a, cross(d, o)), dot(q - a, o)) / 3.14159265 * side); }
vec3 paint(){
  if (vPart == 0 && gl_FrontFacing != (vMir > 0.)) discard; // 曲げた所で皮膚が折れ重なった裏側は、描かない
  vec3 p = vRest, n = normalize(vRestN); gRough = .6; gMetal = 0.; gBump = 0.; gSheen = 0.; gHair = 0.; gCloth = 0.; gFlow = vec3(1., 0., 0.); vec4 a, b; float d;
  if (vPart == 0) return coatColor(p, n);
  if (vPart == 1) { if (p.x > -.5) { float mane = LOOK(19).w; if (mane > .5 && vPat.x > (mane > 1.5 ? .0 : .16) || LOOK(24).w > .5 && p.x > .39 && p.x < .76) discard; } float s = texture2D(uCoat, vec2(vPat.x * .5, p.y * 5. + p.x * 3. + vPat.y * 7.)).r; gRough = .46; gBump = 0.; gSheen = .35; gHair = 1.; gFlow = p.x < -.5 ? vec3(-.45, 0., -.89) : vec3(-.28, sign(p.y + .001) * .45, -.85); return LOOK(2).rgb * (.72 + .50 * s) * (.90 + .20 * fract(vPat.y * 91.7)) * mix(.80, 1.22, vPat.x); } // 毛束。付け根は暗く、先は日に焼けて明るい
  if (vPart == 2) { gRough = .03; vec3 q = normalize(vec3(.42, sign(p.y) * .72, .55)), iris = vec3(.030, .013, .006); if (mod(LOOK(25).w, 2.) > .5) { vec2 e = headAt(p).xy - vec2(.184, .098); float r = length(p.xz - vec2(1.2466, 1.8084)); iris = mix(vec3(.10, .25, .42) * (.7 + .6 * fract(r * 210.)), vec3(.008), smoothstep(.0095, .0070, length((p.xz - vec2(1.2466, 1.8084)) * vec2(.62, 1.25)))); iris = mix(iris, vec3(.02), smoothstep(.017, .022, r)); } return mix(iris, vec3(1.), smoothstep(.965, .985, dot(n, q)) * .8); }
  if (vPart == 3) { a = LOOK(14); float side = step(0., vPat.y), U = clamp(vPat.x, 0., 1.), V = clamp((abs(vPat.y) - .08) / .38, 0., 1.); U = clamp(U * 1.113 + mix(.262, .135, step(.69, V)), 0., 1.); vec2 cell = vec2(mod(float(vSlot), ${COLS}.), floor(float(vSlot) / ${COLS}.)), uv = (cell + vec2(mix(U, 1. - U, side), V) * .96 + .02) / ${COLS}., k = vec2(1.113, 1. / .38) / ${COLS}.; vec3 c = textureGrad(uCloth, vec2(uv.x, 1. - uv.y), dFdx(vPat) * k, dFdy(vPat) * k).rgb; float w = sin(p.x * 1500.) * sin(vPat.y * 1500.); gRough = .85; gCloth = 1.; gBump = w * .00008; return c * (.97 + .03 * w); }
  if (vPart == 4) { vec3 g = hair(p, n, 5.); gBump = g.r * .0004; gRough = .42; vec3 c = LOOK(19).rgb; if (p.x > 1.) { vec3 h = headAt(p); b = LOOK(20); if (b.w > .5 && h.x > .004 && h.x < .092 && h.y < .050 && p.z > 1.912) { c = b.rgb; if (b.w > 1.5) { float bead = abs(fract(h.z * 46.) - .5); c = mix(vec3(.80), b.rgb, edge((bead - .26) * .02)); gRough = .18; } } }
    else if (p.z > 1.36) c = vec3(.016, .013, .012); else { gRough = .8; c = mix(LOOK(21).rgb, vec3(.62, .61, .57), smoothstep(.024, .027, abs(p.x - .245))); } return c * (.7 + .5 * g.r); }
  if (vPart == 5) { gMetal = 1.; gRough = .22; return vec3(.82, .82, .80); }
  if (vPart == 6 || vPart == 7) { bool arm = vPart == 7; a = LOOK(arm ? 11 : 9); b = LOOK(arm ? 12 : 10); vec2 at = arm ? armAt(p) : bodyAt(p); float u = at.x, v = at.y; d = motif(int(a.w + .5), arm ? u : clamp((u - .08) / .86, 0., 1.), v, arm ? .5 : 1.); vec3 c = mix(a.rgb, b.rgb, a.w > .5 ? edge(d) : 0.);
    float fold = sin(p.x * 46. + p.y * 21. + sin(p.z * 17.) * 2.) * .5 + sin(p.z * 60. - p.x * 25. + sin(p.y * 23.) * 2.) * .5; float bend = arm ? smoothstep(.12, .02, abs(u - .47)) : smoothstep(.30, .05, u) + smoothstep(.75, .95, u) * .7; gBump = fold * .0022 + bend * .0030 * sin(u * (arm ? 74. : 60.) + sin(v * 11.) * 1.7); gRough = .52; gSheen = .5; gCloth = .8; if (arm && u > .955) c *= .6; return c * (.95 + .07 * fold); }
  if (vPart == 8) { vec3 g = hair(p, n, 1.2); float knee = smoothstep(.16, .03, distance(p.xz, vec2(.17, 1.62))), hip = smoothstep(.20, .05, distance(p.xz, vec2(-.02, 1.76))), a = dot(p.xz, vec2(.52, -.85)), b = dot(p.xz, vec2(.85, .52)); float fold = (sin(a * 150. + sin(b * 40. + p.y * 30.) * 1.6) * knee + sin(b * 120. + sin(a * 34. + p.y * 26.) * 1.8) * hip) * .6 + sin(p.x * 26. + p.z * 41. + sin(p.y * 31.) * 2.) * .35; gBump = fold * .0021; gRough = .70; gCloth = .6; return LOOK(34).rgb * .92 * (.95 + .06 * fold); }
  if (vPart == 9) { gRough = .5; vec3 c = LOOK(29).rgb; vec3 q = (p - vec3(.15, 0., 1.5)) / .93 + vec3(.15, 0., 1.5); c = mix(c, vec3(.34, .10, .08), smoothstep(.010, .003, abs(q.z - 1.923)) * step(.505, q.x) * .85); c *= 1. - .35 * smoothstep(.02, .0, abs(q.z - 1.893)) * step(.48, q.x);
    float s = texture2D(uCoat, vec2(p.z * 7., p.x * 1.1 + p.y)).r, nape = edge(max(p.x - .392 + (s - .5) * .012, 1.928 - p.z + (.40 - p.x) * .25)); c = mix(c, LOOK(30).rgb * (.5 + .9 * s), nape); gRough = mix(gRough, .6, nape); // 帽子の下に見える髪
    b = LOOK(36); if (b.w > .5) { float on = edge(p.z - 1.921 + step(p.x, .44) * .012); c = mix(c, b.rgb * (.92 + .08 * sin(p.z * 700.)), on); gRough = mix(gRough, .85, on); } return c; }
  if (vPart == 10) { a = LOOK(13); vec3 c = a.rgb; if (a.w > .5) { float q = (p.x - .425) * p.y; c = mix(c, a.w > 1.5 ? vec3(.11, .47, .77) : vec3(.93, .93, .89), edge(q * 8.)); } // 染め分け帽。同じ枠に同じ馬主の馬が2頭いるとき、1頭が使う
    gRough = .30; float seam = min(abs(p.y), abs(abs(p.y) - .062)); gBump = -.0009 * smoothstep(.003, .0, seam); return c * (1. - .15 * smoothstep(.0025, .0, seam)); }
  if (vPart == 11) { gRough = .06; if (p.x < .472 || p.z < 1.955) { gRough = .8; return vec3(.03); } a = LOOK(31); if (a.w > .5) { vec2 e = vec2((abs(p.y) - .031) / .015, (p.z - 1.938) / .007); return mix(LOOK(29).rgb * .72 + .10, vec3(.03, .018, .012), smoothstep(1.2, .8, length(e))); } return a.rgb * .9 + .004; }
  if (vPart == 12) { gRough = .55; return LOOK(32).rgb * .92 + .002; }
  if (vPart == 13) { gRough = .20; a = LOOK(33); b = LOOK(41); return p.z > 1.572 ? (b.w > .5 ? b.rgb * .9 : a.rgb * (a.w < .5 ? 2.2 : 1.)) : a.rgb; }
  if (vPart == 14) { a = LOOK(7); vec3 g = texture2D(uCoat, p.xy * 9.).rgb + texture2D(uCoat, p.zy * 9.).rgb; gRough = 1.; gBump = g.r * .006; return LOOK(8).rgb * (.55 + .32 * g.r); }
  if (vPart == 15) { if (headAt(p).x > .200) discard; gRough = .6; return LOOK(7).rgb * (gl_FrontFacing == (vMir > 0.) ? 1. : .45); }
  if (vPart == 16) { gRough = .7; gBump = .0006 * step(.5, fract(p.x * 60.)); return LOOK(40).rgb * (.86 + .14 * step(.5, fract(p.x * 60.))); }
  if (vPart == 17) { gRough = .4; return LOOK(35).rgb * .85 + .003; }
  if (vPart == 18) { a = LOOK(17); b = LOOK(18); vec2 q = vec2(vPat.y, vPat.x); gRough = .72; vec3 c = a.rgb; float w = sin(q.x * 90.) * sin(q.y * 90.); gBump = w * .00012;
    if (a.w > 4.5) { float k = atan(q.y, q.x), r = length(q); c = mix(vec3(.10, .22, .05), a.rgb, edge(r - .52 - .30 * abs(cos(k * 2.5)))); return mix(c, b.rgb, edge(r - .20)) * (.95 + .05 * w); } if (a.w > 3.5) c = mix(c, b.rgb, edge(star5(q, .62))); else if (a.w > 2.5) { c = mix(c, vec3(.86), edge(max(abs(q.x) - .56, abs(q.y) - .38))); c = mix(c, vec3(.66, .010, .022), edge(length(q) - .23)); } return mix(c, b.rgb, edge(.86 - length(q))) * (.95 + .05 * w); }
  if (vPart == 19) { a = LOOK(17); gRough = .42; gSheen = .4; gBump = .00025 * sin(vPat.x * 60.); return a.rgb * (.90 + .10 * smoothstep(.0, .12, min(vPat.x, 1. - vPat.x))); }
  if (vPart == 20 || vPart == 23) { vec3 g = texture2D(uCoat, p.xy * 9.).rgb + texture2D(uCoat, p.zy * 9.).rgb; gRough = 1.; gBump = g.r * .006; return LOOK(vPart == 20 ? 27 : 37).rgb * (.55 + .32 * g.r); } // 羊毛
  if (vPart == 21) { float r = length(vPat), w = fwidth(vPat.x) * 17.; vec2 g = fract(vPat * 17.) - .5, f = floor(gl_FragCoord.xy); if (r < .84 && (w > .55 ? mod(f.x + f.y * 2., 3.) < .5 : length(g) < .33)) discard; gRough = .45; gBump = r < .84 ? 0. : .0008; return LOOK(28).rgb * (r < .84 ? .8 : 1.) + (r > .84 && r < .90 ? .05 : 0.); } // 網目
  if (vPart == 22) { float band = edge((abs(vPat.x - .30) - .045) * .02), s = sin(vPat.y * 44. + vPat.x * 16.) * .5 + .5; gRough = .55; gBump = s * .0016 * (1. - band); return mix(LOOK(2).rgb * (.6 + .7 * s), LOOK(26).rgb, band); }
  if (vPart == 28) { float v = abs(vPat.y), side = step(0., vPat.y * vMir); vec2 cell = vec2(mod(float(vSlot + 18), 6.), floor(float(vSlot + 18) / 6.)), uv = (cell + vec2(mix(vPat.x, 1. - vPat.x, side), v) * .96 + .02) / 6.; vec3 c = textureLod(uCloth, vec2(uv.x, 1. - uv.y), 0.).rgb; float w = sin(p.x * 1300.) * sin(vPat.y * 900.); gRough = .5; gSheen = .3; gBump = w * .0001; if (v > .90) { float s = .5 + .5 * sin(vPat.x * 260.); c = vec3(.62, .42, .10) * (.45 + .75 * s); gBump = s * .001; if (v > .975 + .02 * sin(vPat.x * 71.)) discard; } return c * (.96 + .04 * w); } // 優勝レイ
  if (vPart == 29) { a = LOOK(17); vec3 g = texture2D(uCoat, p.xy * 11.).rgb + texture2D(uCoat, p.zy * 11.).rgb; gRough = 1.; gBump = g.r * .006; return a.rgb * (.5 + .38 * g.r); }
  if (vPart > 23) { a = LOOK(30); float s = texture2D(uCoat, vPart == 27 ? vec2(vPat.y * 2.6, vPat.x * .22) : vec2(vPat.y * .9, vPat.x * .35)).r, k = vPart == 25 ? .55 + .45 * abs(sin(vPat.x * 28.27 + sign(vPat.y - .5) * .5)) : 1.; gRough = .46; gSheen = .5; gBump = s * .0010; vec3 c = a.rgb * (.55 + .9 * s) * k; if (vPart == 24 || vPart == 25) c = mix(c, vec3(.02), edge((abs(vPat.x - .10) - .022) * .1)); return c; } // 髪
  gRough = .5; return vec3(.02); }
vec3 bumped(vec3 view, vec3 n, float h, float dirn){ vec3 sx = dFdx(view), sy = dFdy(view), r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1) * dirn; vec2 dh = vec2(dFdx(h), dFdy(h)); vec3 g = sign(det) * (dh.x * r1 + dh.y * r2); return normalize(abs(det) * n - g); }`;

const add = (m, head, map) => { for (const [k, v] of Object.entries(map)) { if (!m.includes(k)) throw new Error(`three.js の版が合いません: ${k}`); m = m.replace(k, v); } return `${head}\n${m}`; };
function materials(uniforms) {
  const coat = new T.MeshStandardMaterial({ side: T.DoubleSide }), depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide });
  coat.onBeforeCompile = (s) => { Object.assign(s.uniforms, uniforms);
    s.vertexShader = add(s.vertexShader, VERT, { "#include <beginnormal_vertex>": "vec3 hP, objectNormal; horseSkin(hP, objectNormal);", "#include <begin_vertex>": "vec3 transformed = hP;" });
    s.fragmentShader = add(s.fragmentShader, FRAG, { "#include <color_fragment>": "diffuseColor.rgb = paint(); if (vMud > .01) { float m = .75 * hair(vRest, normalize(vRestN), 4.3).g + .75 * hair(vRest, normalize(vRestN), 13.).g, face = smoothstep(-.4, .9, normalize(vRestN).x) * .5 + smoothstep(1.3, .5, vRest.z) * .45; float on = smoothstep(1.16, 1.00, m * .62 + vMud * (.22 + face * .75) + .28); diffuseColor.rgb = mix(diffuseColor.rgb, uMud, (1. - on) * .86); gRough = mix(gRough, .6, 1. - on); gSheen *= on; }", "#include <roughnessmap_fragment>": "float roughnessFactor = gRough;", "#include <metalnessmap_fragment>": "float metalnessFactor = gMetal;", "#include <aomap_fragment>": "reflectedLight.indirectDiffuse *= vAO; reflectedLight.indirectSpecular *= vAO * vAO; reflectedLight.directDiffuse *= mix(1., vAO, .35);", "#include <normal_fragment_maps>": "normal = bumped(-vViewPosition, normal, gBump, faceDirection);",
      // 空の映り込みも、毛の向きに引き伸ばす
      "#include <lights_fragment_maps>": `#include <lights_fragment_maps>
 float hairy = gSheen > 0. ? gHair : 0.; vec3 lay = hairy > 0. ? along(-vViewPosition, gFlow, normal) : vec3(1., 0., 0.);
 if (hairy > 0.) { vec3 bent = normalize(cross(cross(lay, geometryViewDir), lay)); if (dot(bent, normal) < 0.) bent = -bent; radiance = mix(radiance, getIBLRadiance(geometryViewDir, normalize(mix(normal, bent, .55)), material.roughness), hairy); }`,
      "#include <lights_fragment_end>": `#include <lights_fragment_end>
 float nv = saturate(dot(normal, geometryViewDir)), rim = pow(1. - nv, 4.); vec3 tint = diffuseColor.rgb;
 #if NUM_DIR_LIGHTS > 0
 { vec3 l = directLight.direction, h = normalize(l + geometryViewDir); float nl = saturate(dot(normal, l)), nh = saturate(dot(normal, h));
   if (hairy > 0.) { float j = (texture2D(uCoat, vPart == 0 ? vec2(dot(vRest.xz, normalize(gFlow.xz)), dot(vRest.xz, normalize(vec2(-gFlow.z, gFlow.x))) + vRest.y) * 1.3 : vPat * vec2(.3, 7.)).r - .5) * .16; // 1つ目は毛の表面で跳ね返る白い光、2つ目は毛の中を通って色が付いた光。根元側と先側に少しずれる
     vec3 own = directLight.color * nl * (vec3(.012) * strand(normalize(lay + normal * (j - .08)), h, 44.) + (tint * .15 + .004) * strand(normalize(lay + normal * (j + .16)), h, 14.)) * pow(nh, 9.) * 1.5;
     reflectedLight.directSpecular = mix(reflectedLight.directSpecular * mix(vec3(1.), .50 + tint * 1.6, gSheen), reflectedLight.directSpecular * .30 + own, hairy);
     reflectedLight.directDiffuse += directLight.color * nl * tint * rim * .10 * hairy; } // 逆光に近い輪郭で、短い毛が光を含む
   else reflectedLight.directSpecular *= mix(vec3(1.), .50 + tint * 1.6, gSheen);
   if (gCloth > 0.) { float w = saturate((dot(normal, l) + .35) / 1.8225) * .3183; vec3 soft = directLight.color * tint * w * saturate(tint + nl) * 1.35; // 布は光が裏へ回り込む
     reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, max(reflectedLight.directDiffuse, soft), gCloth); reflectedLight.directSpecular = mix(reflectedLight.directSpecular, reflectedLight.directSpecular * .45 + directLight.color * nl * sqrt(tint + .02) * .16 * fuzz(nh, nl, nv, .42), gCloth); } }
 #endif
 reflectedLight.indirectSpecular += gSheen * rim * .03 * mix(vec3(.35, .42, .5), tint * 2., .5); reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, reflectedLight.indirectSpecular * (.22 + hairy * mix(.80, .26, smoothstep(0., .16, tint.r)) * (1. + .5 * uWet) + tint * (2.4 + 2.6 * uWet)), gSheen); // 空の映り込みは毛の色に染まり、輪郭が灰色に浮かない
`, "#include <dithering_fragment>": "#include <dithering_fragment>\n if (uMark > .5) gl_FragColor = vec4(1., 0., 1., 1.); else gl_FragColor.a = uSolid;" }); };
  depth.onBeforeCompile = (s) => { Object.assign(s.uniforms, uniforms); s.vertexShader = add(s.vertexShader, VERT, { "#include <begin_vertex>": "vec3 hP, hN; horseSkin(hP, hN); vec3 transformed = hP;" }); };
  return { coat, depth };
}

const STRAPS = { 茶: "#33231b", 黒: "#161516", 白: "#dcdad3" }; // 革の色
const lin = (hex) => { const c = new T.Color(hex); return [c.r, c.g, c.b]; }, name = (k) => lin(COLORS[k] || "#fff");
// ゼッケンの色 [地, 文字, ふち]。レースの格ごとに決まっている
const CLOTH = { G1: ["#33298a", "#ffffff"], クラシック: ["#33298a", "#f6d64c"], ダービー: ["#f6f4ec", "#141414"], G2: ["#7c2b22", "#ffffff"], G3: ["#0c4a32", "#ffffff"], 特別: ["#17171a", "#ffffff"], OP: ["#17171a", "#f6d64c"], 一般: ["#f4f3ee", "#141414"] };
export class Herd {
  constructor(assets, count) {
    this.count = count; this.at = Array.from({ length: count }, () => ({ x: 0, y: 0, z: 0, yaw: 0, phase: 0, amp: 0, roll: 0, pitch: 0, drive: 0, whip: 0, up: 0, hand: 1, mud: 0, size: 1, lead: 1, hide: false }));
    this.look = new T.DataTexture(new Float32Array(count * ROWS * 4), count, ROWS, T.RGBAFormat, T.FloatType); this.board = document.createElement("canvas"); this.board.width = this.board.height = CELL * COLS; this.cloth = new T.CanvasTexture(this.board); this.cloth.colorSpace = T.SRGBColorSpace; this.cloth.anisotropy = 8;
    this.uniforms = { uAnim: { value: assets.anim }, uSide: { value: assets.side }, uLook: { value: this.look }, uCoat: { value: assets.coat }, uCloth: { value: this.cloth }, uShift: { value: assets.flesh.shift }, uFace: { value: assets.flesh.face }, uRows: { value: assets.flesh.rows }, uStand: { value: 48 }, uTime: { value: 0 }, uMark: { value: 0 }, uMud: { value: new T.Color(.16, .13, .10) }, uEyes: { value: -1 }, uArm: { value: assets.rig.arm.map((a) => new T.Vector3(...a)) }, uPix: { value: 0 }, uSolid: { value: 1 }, uWet: { value: 0 } };
    const { coat, depth } = materials(this.uniforms); this.material = coat;
    this.level = ["near", "mid", "far"].map((k) => { const s = assets[k], g = new T.InstancedBufferGeometry(), attr = (n, a, size, unit) => g.setAttribute(n, new T.BufferAttribute(a, size, unit));
      attr("position", s.p, 3, true); attr("aUv", s.u, 2, true); attr("normal", s.n, 4, true); attr("aBone", s.b, 4, false); attr("aWeight", s.w, 4, true); attr("aPart", s.s, 1, false); attr("aFlesh", s.m, 1, false); g.setIndex(new T.BufferAttribute(s.i, 1));
      for (const n of ["iPos", "iMove", "iMore", "iMode"]) { const a = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4); a.setUsage(T.DynamicDrawUsage); g.setAttribute(n, a); }
      const m = new T.Mesh(g, coat); m.customDepthMaterial = depth; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; g.instanceCount = 0; return m; });
  }
  addTo(scene) { this.level.forEach((m) => scene.add(m)); return this; }
  // 見た目を決める。info: { no, frame, name, cloth, big, split, bare }（big は G1 のゼッケン、split は染め分け帽、bare は騎手なし）
  // 色と種類の表。1行が1項目で、rgb が色、w が種類
  dress(i, k, info) {
    const put = (row, rgb, w = 0) => this.look.image.data.set([...rgb, w], (row * this.count + i) * 4), dye = (row, c, w = c === "なし" ? 0 : 1) => put(row, name(c), w), [body, point, amount, mane, nose, kind = 0] = COATS[k.coat], s = k.silk, r = k.rider;
    put(0, lin(body), kind); put(1, lin(point), amount); put(2, lin(mane), FACES[k.face] ?? 0); put(3, lin(nose)); this.look.image.data.set(k.socks, (4 * this.count + i) * 4);
    dye(5, k.maskColor, MASKS[k.mask] ?? 0); dye(6, k.earColor, k.roll === "なし" ? 0 : 1); put(7, name(k.cups === "なし" ? "黒" : k.cups), k.cups === "なし" ? 0 : 1); put(8, name(k.roll === "なし" ? "白" : k.roll));
    put(9, name(s.base), BODY[s.body] ?? 0); put(10, name(s.ink)); put(11, name(s.arm), BODY[s.sleeve] ?? 0); put(12, name(s.cuff)); put(13, lin(CAPS[info.frame] || "#fff"), r.cap === "染め分け" || info.split ? (info.frame === 1 ? 2 : 1) : 0);
    dye(15, k.fore, k.fore === "なし" ? 0 : WRAPS[k.wrap]); dye(16, k.hind, k.hind === "なし" ? 0 : WRAPS[k.wrap]); dye(17, k.tailColor, TAILS[k.tail] ?? 0);
    put(18, name(k.tailInk), shown([k.tail === "リボン" ? "リボン" : ["なし", "毛糸玉"].includes(k.tail) ? "" : "丸い飾り", k.cheek !== "なし" && "チークピーシーズ", k.net !== "なし" && "パシファイア", k.mane === "編み込み" && "編み込み", k.sash !== "なし" && !info.racing && "優勝レイ", k.tail === "毛糸玉" && "毛糸玉", ...(info.bare ? ["騎手なし"] : [r.pom !== "なし" && "帽子の玉", HAIRS[r.hair]])]));
    put(19, lin(STRAPS[k.bridle] ?? COLORS[k.bridle]), MANES[k.mane] ?? 0); dye(20, k.browColor, BROWS[k.brow] ?? 0); put(21, lin(STRAPS[k.girth] ?? COLORS[k.girth])); put(22, lin(STRAPS[k.collarColor] ?? COLORS[k.collarColor]), COLLARS[k.collar] ?? 0); dye(23, k.tongue); dye(24, info.racing ? "なし" : k.sash); put(25, [0, 0, 0], (k.eye === "青" ? 1 : 0) + (k.nose === "交差" ? 2 : 0)); dye(26, k.maneColor); dye(27, k.cheek); dye(28, k.net);
    put(29, lin(SKINS[r.skin] ?? SKINS.標準), r.body === "女性" ? 1 : 0); put(30, lin(HAIRDYE[r.hairColor] ?? HAIRDYE.黒)); put(31, lin(LENSES[r.lens] ?? LENSES.黒), r.lens === "透明" ? 1 : 0); dye(32, r.glove); put(33, lin(r.boots === "白" ? "#e4e3de" : "#1d1c1e"), BOOTS[r.boots] ?? 0); put(40, lin(STRAPS[k.rein] ?? COLORS[k.rein])); dye(41, r.cuff); dye(34, r.pants); dye(35, r.whip); dye(36, r.warmer); dye(37, r.pom); dye(38, k.line); dye(39, k.line2);
    const [ground, ink] = CLOTH[info.cloth] ?? CLOTH[info.big ? "G1" : "一般"]; put(14, lin(ground)); this.look.needsUpdate = true;
    // ゼッケン。横は後ろから前へ 0.53m、縦は背すじから 0.08〜0.46m の範囲を1枚に描く。騎手の脚に隠れないよう、番号は後ろ寄りに置く
    const c = this.board.getContext("2d"), X = (i % COLS) * CELL, Y = Math.floor(i / COLS) * CELL, kx = CELL / .53, ky = CELL / .38, called = info.cloth === "ダービー" && info.year ? `第${info.year - 1933}回日本ダービー` : info.kana ?? info.name; c.save(); c.beginPath(); c.rect(X, Y, CELL, CELL); c.clip(); c.fillStyle = ground; c.fillRect(X, Y, CELL, CELL); c.translate(X, Y); c.scale(kx, ky);
    c.fillStyle = ink; c.textAlign = "center"; c.textBaseline = "alphabetic"; c.font = "600 .225px Num, sans-serif"; c.save(); c.translate(.265, .240); c.scale(info.no > 9 ? .80 : 1.04, 1); c.fillText(info.no, 0, 0, .31); c.restore(); c.font = '700 .048px "Hiragino Sans", sans-serif'; c.fillText(called, .265, .318, .34); c.restore();
    if (k.sash !== "なし" && !info.racing && i < 18) { const S = i + 18, x = (S % COLS) * CELL, y = Math.floor(S / COLS) * CELL, gold = "#e0b04a", word = [..."優勝", " ", ...(info.title ?? "")].slice(0, 12), step = CELL * .84 / Math.max(6, word.length); c.save(); c.beginPath(); c.rect(x, y, CELL, CELL); c.clip(); c.fillStyle = COLORS[k.sash]; c.fillRect(x, y, CELL, CELL); c.strokeStyle = gold; c.lineWidth = CELL * .035; c.strokeRect(x + CELL * .05, y - CELL, CELL * .90, CELL * 2); c.fillStyle = gold; c.textAlign = "center"; c.textBaseline = "middle"; word.forEach((w, n) => { c.save(); c.translate(x + CELL / 2, y + CELL * .22 + step * .74 * n); c.scale(2.2, 1); if (/[ー（）]/.test(w)) c.rotate(Math.PI / 2); c.font = `700 ${step * .70}px "Hiragino Mincho ProN", serif`; c.fillText(w, 0, 0); c.restore(); }); c.restore(); }
    this.cloth.needsUpdate = true;
  }
  // 近い馬ほど細かい形で描く。near / mid は切り替える距離（m）
  update(time, eye, { near = 14, mid = 60, most = 3 } = {}) {
    this.uniforms.uTime.value = time; const n = [0, 0, 0], d = this.at.map((p, i) => [Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z), i]).sort((a, b) => a[0] - b[0]);
    for (const [far, i] of d) { const p = this.at[i]; if (p.hide) continue; const k = far < near && n[0] < most ? 0 : far < mid ? 1 : 2, g = this.level[k].geometry, j = n[k]++; g.attributes.iPos.setXYZW(j, p.x, p.y, p.z, p.yaw); g.attributes.iMove.setXYZW(j, p.phase, p.amp, p.roll, i); g.attributes.iMore.setXYZW(j, p.drive, p.lead, p.pitch, p.size); g.attributes.iMode.setXYZW(j, p.whip, p.up, p.hand * p.lead, p.mud); }
    this.level.forEach((m, k) => { m.geometry.instanceCount = n[k]; m.visible = n[k] > 0; for (const n of ["iPos", "iMove", "iMore", "iMode"]) m.geometry.attributes[n].needsUpdate = true; });
  }
}

// ---- 空と光。馬の画面とレースの画面で共通に使う ----
// 空の写真。上半分だけの全周画像で、横の中央に太陽がある
export const skyPhoto = (name) => texture(`sky-${name}`).then((t) => { t.generateMipmaps = false; t.minFilter = T.LinearFilter; t.wrapT = T.ClampToEdgeWrapping; return t; });
const turnTo = ([x, , z]) => Math.atan2(z, x);
function photoSky(photo, sun) {
  return new T.Mesh(new T.SphereGeometry(900, 32, 20), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: { uSky: { value: photo }, uTurn: { value: turnTo(sun) }, uLift: { value: 0 } }, vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `varying vec3 d; uniform sampler2D uSky; uniform float uTurn, uLift; void main(){ vec3 v = normalize(d); vec3 col = texture2D(uSky, vec2((atan(v.z, v.x) - uTurn) / 6.2831853 + .5, max(asin(v.y), 0.) / 1.5707963 + uLift)).rgb; if (v.y < 0.) col = mix(col, vec3(.52, .52, .46), smoothstep(0., -.08, v.y)); gl_FragColor = vec4(col, 1.); }` }));
}
export function sky({ cloud = .35, dim = 1 } = {}) {
  return new T.Mesh(new T.SphereGeometry(900, 32, 20), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: { uCloud: { value: cloud }, uDim: { value: dim } }, vertexShader: "varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `varying vec3 d; uniform float uCloud, uDim; float h(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); } float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); } float fb(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * ns(p); p = p * 2.03 + 7.1; a *= .5; } return s; }
      void main(){ vec3 v = normalize(d); float u = max(v.y, 0.); vec3 clear = mix(vec3(.62, .78, .92), vec3(.10, .29, .66), pow(u, .55)), grey = mix(vec3(.66, .70, .74), vec3(.42, .47, .53), u); vec2 q = v.xz / (v.y + .16) * 1.5; float f = fb(q + 3.), c = smoothstep(1. - uCloud - .22, 1. - uCloud + .22, f) * smoothstep(.0, .10, v.y); vec3 col = mix(clear, grey, smoothstep(.55, .95, uCloud)); col = mix(col, mix(vec3(.98), vec3(.60, .64, .69), smoothstep(.5, .95, uCloud)) * (.82 + .3 * fb(q * 2. + 9.)), c); if (v.y < 0.) col = mix(col, vec3(.26, .30, .22), smoothstep(0., -.08, v.y)); gl_FragColor = vec4(col * uDim, 1.); }` }));
}
export function studio(canvas, { shadow = 2048, ground = null, cloud, dim, sun = 3.1, alpha = false, photo = null, from = [.45, .75, .5], bare = false } = {}) {
  const gl = new T.WebGLRenderer({ canvas, antialias: !bare, alpha, powerPreference: "high-performance" }); gl.toneMapping = bare ? T.NoToneMapping : T.ACESFilmicToneMapping; gl.toneMappingExposure = 1.02; gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(), make = () => (photo ? photoSky(photo, from) : sky({ cloud, dim })), dome = make(), pm = new T.PMREMGenerator(gl), lit = new T.Scene(), copy = make(); copy.material.fragmentShader = copy.material.fragmentShader.replace("gl_FragColor", `${ground ? `col = v.y < 0. ? vec3(${ground.map((n) => n.toFixed(3))}) : pow(col, vec3(2.2)) * 2.1; ` : photo ? "col = pow(col, vec3(2.2)) * 2.1; " : ""}if (dot(v, normalize(vec3(${from.map((n) => n.toFixed(3))}))) > .985) col = vec3(${photo ? (sun * 2.9).toFixed(1) : "9."}); gl_FragColor`); lit.add(copy); scene.environment = pm.fromScene(lit, 0, .1, 1000).texture; scene.environmentIntensity = .62; pm.dispose();
  const light = new T.DirectionalLight("#fff3df", sun); light.castShadow = true; light.shadow.mapSize.set(shadow, shadow); light.shadow.bias = -.0004; light.shadow.normalBias = .02; scene.add(light, light.target);
  return { gl, scene, dome, light };
}
export const fitCanvas = (gl, camera, canvas, most = 2) => { const w = canvas.clientWidth, h = canvas.clientHeight, r = Math.min(most, devicePixelRatio || 1); if (!w || !h) return; const s = `${w}x${h}x${r}`; if (canvas.dataset.size === s) return; canvas.dataset.size = s; gl.setPixelRatio(r); gl.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };

// ---- 1頭を眺める画面。指やマウスで回せる ----
// 寄る場所: [前後, 高さ, 距離, 向き]。向きは、指で回すまで自動で合わせる
const SPOTS = { all: [0, 1.10, 5.5, -.55], face: [.97, 1.70, 2.6, .42], legs: [-.12, .62, 4.0, -.40], tail: [-.98, 1.22, 2.5, -1.95], rider: [.12, 1.74, 2.7, .30], back: [.02, 1.78, 2.7, -.75] };
export async function viewer(canvas, look, info) {
  const kit = await loadAvatar(), { gl, scene, light } = studio(canvas, { alpha: true, cloud: .3 }), camera = new T.PerspectiveCamera(26, 1, .1, 100), herd = new Herd(kit, 1).addTo(scene); herd.uniforms.uStand.value = 241; let yaw = -.55, tilt = .12, gait = 0, amp = 0, phase = .2, live = true, last = 0, drag = null, spot = SPOTS.all, eye = [...SPOTS.all], held = false, now0 = 0; const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const floor = new T.Mesh(new T.CircleGeometry(2.6, 64), new T.MeshStandardMaterial({ color: "#8f948f", roughness: 1, transparent: true })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.material.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 fP;").replace("#include <begin_vertex>", "#include <begin_vertex>\nfP = position.xy;"); s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 fP;").replace("#include <dithering_fragment>", "gl_FragColor.a = smoothstep(2.5, .6, length(fP)) * .8;"); }; scene.add(floor);
  light.position.set(2.2, 5, 3.4); Object.assign(light.shadow.camera, { left: -2.2, right: 2.2, top: 2.6, bottom: -1.4, near: .5, far: 14 }); herd.dress(0, look, info);
  const draw = (now) => { if (!live) return; if (!canvas.isConnected) return stop(); requestAnimationFrame(draw); const dt = Math.min(.05, (now - last) / 1000 || 0); last = now; amp += (gait - amp) * Math.min(1, dt * 3); phase += dt * 1.9 * amp; const f = still ? 1 : 1 - Math.exp(-dt * 5); for (let k = 0; k < 3; k++) eye[k] += (spot[k] - eye[k]) * f; if (!held) { yaw += (spot[3] - yaw) * f; } const p = herd.at[0]; p.phase = phase; p.amp = amp * amp * (3 - 2 * amp); p.x = -.2; fitCanvas(gl, camera, canvas); paint(now); };
  const paint = (now) => { now0 = now; const [tx, ty, far] = eye, R = far * Math.max(1, 1.18 / camera.aspect); camera.position.set(tx + Math.sin(yaw) * R * Math.cos(tilt), Math.max(.12, ty + Math.sin(tilt) * R), Math.cos(yaw) * R * Math.cos(tilt)); camera.lookAt(tx, ty, 0); herd.update(now / 1000, camera.position, { near: 99 }); gl.render(scene, camera); };
  const stop = () => { live = false; gl.dispose(); gl.forceContextLoss(); };
  canvas.addEventListener("pointerdown", (e) => { held = true; drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); }); canvas.addEventListener("pointermove", (e) => { if (!drag) return; yaw -= (e.clientX - drag[0]) * .009; tilt = Math.min(1.2, Math.max(-.08, tilt + (e.clientY - drag[1]) * .006)); drag = [e.clientX, e.clientY]; }); canvas.addEventListener("pointerup", () => { drag = null; }); canvas.addEventListener("pointercancel", () => { drag = null; });
  canvas.addEventListener("keydown", (e) => { const k = { ArrowLeft: -.2, ArrowRight: .2 }[e.key]; if (k) { held = true; yaw += k; e.preventDefault(); } });
  requestAnimationFrame(draw);
  // look は寄る場所、photo は指定した大きさで1枚撮る（背景は透明）
  return { dress: (k) => { look = k; herd.dress(0, k, info); }, run: (on) => { gait = on ? 1 : 0; }, bare: (on) => { info = { ...info, bare: on }; herd.dress(0, look, info); }, look: (k) => { spot = SPOTS[k] ?? SPOTS.all; held = false; }, turn: (a, b = .12) => { held = true; yaw = a; tilt = b; },
    photo(w, h) { const keep = [eye, yaw, tilt, camera.aspect]; eye = [...SPOTS.all]; yaw = -.42; tilt = .10; gl.setPixelRatio(1); gl.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); paint(now0); const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").drawImage(canvas, 0, 0, w, h); [eye, yaw, tilt, camera.aspect] = keep; canvas.dataset.size = ""; return c; }, stop };
}
