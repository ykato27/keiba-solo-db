// 3Dの馬と騎手を描く。形と動きは avatar/ で作ったデータ。色・柄は、画素ごとに計算して塗る（寄っても粗くならない）。
// 全頭をまとめて描き、骨の動きも画像データとしてGPUに渡すので、18頭でも軽い。
import * as T from "./vendor/three.js";
import { COLORS, COATS, FACES, BODY, CAPS } from "./looks.js";

const ROWS = 16, CELL = 320, COLS = 6;
let assets;
const grab = async (f, kind) => { const r = await fetch(`avatar/${f}`); if (!r.ok) throw new Error(`${f}（${r.status}）`); return r[kind](); };
export const loadAvatar = () => (assets ??= Promise.all([grab("rig.json", "json"), grab("gait.json", "json"), ...["near", "mid", "far", "flesh"].map(unpack), texture("coat")]).then(([rig, gait, near, mid, far, flesh, coat]) => ({ rig, gait, coat, anim: bake(rig, gait), flesh: muscles(flesh), near: shape(near), mid: shape(mid), far: shape(far) })).catch((e) => { assets = null; throw e; }));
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
// 骨ごとの回転と移動を、こま×骨の表にする。並びは、道中48こま、立った姿勢1こま、続けて、追う・左鞭・右鞭・上体を起こす、が48こまずつ
function bake(rig, gait) {
  const N = gait.frames, B = rig.bones.length, ways = [gait.cruise, gait.drive, gait.whipL, gait.whipR, gait.up], W = N * 5 + 1, d = new Float32Array(W * B * 4), turn = [], px = [], pz = [];
  for (let col = 0; col < W; col++) { const way = col === N ? null : ways[col < N ? 0 : 1 + Math.floor((col - N - 1) / N)], f = col < N ? col : (col - N - 1) % N; for (let b = 0; b < B; b++) {
    const [name, q, x, , z] = rig.bones[b], a = way ? way.rot[b][f] : 0; let X, Z, A;
    if (q < 0) { X = x; Z = z + (way ? gait.root[f] : 0); A = a; } else { const [, , qx, , qz] = rig.bones[q], c = Math.cos(turn[q]), s = Math.sin(turn[q]); X = px[q] + c * (x - qx) - s * (z - qz); Z = pz[q] + s * (x - qx) + c * (z - qz); A = turn[q] + a; }
    if (name === "hips" && way) { X += way.hips[f][0]; Z += way.hips[f][1]; }
    turn[b] = A; px[b] = X; pz[b] = Z; const c = Math.cos(A), s = Math.sin(A); d.set([c, s, X - c * x + s * z, Z - s * x - c * z], (b * W + col) * 4);
  } }
  const t = new T.DataTexture(d, W, B, T.RGBAFormat, T.FloatType); t.needsUpdate = true;
  // 走っているときの、ひづめの位置 [前後, 左右, 高さ]。足もとの影と、蹴り上げる土に使う
  const feet = ["hhoofL", "hhoofR", "hoofL", "hoofR"].map((k) => [rig.bones.findIndex((b) => b[0] === k), rig.tip[k]]); t.foot = (k, phase) => { const [b, p] = feet[k], f = ((phase % 1) + 1) % 1 * N, a = Math.floor(f) % N, g = f - Math.floor(f), at = (c) => { const i = (b * W + c) * 4; return [d[i] * p[0] - d[i + 1] * p[2] + d[i + 2], d[i + 1] * p[0] + d[i] * p[2] + d[i + 3]]; }, u = at(a), v = at((a + 1) % N); return [u[0] + (v[0] - u[0]) * g, p[1], u[1] + (v[1] - u[1]) * g]; };
  return t;
}

const VERT = `
attribute vec2 aUv; attribute vec4 aBone, aWeight; attribute float aPart, aFlesh; attribute vec4 iPos, iMove, iMore, iMode;
uniform sampler2D uAnim, uLook, uShift, uFace; uniform float uTime, uEyes, uPix; uniform int uRows;
varying vec3 vRest, vRestN; varying vec2 vPat; varying float vAO; flat varying int vPart, vSlot; flat varying float vMir, vMud;
vec4 frameAt(int from, int b){ float f = fract(iMove.x) * 48.; int a = int(f), c = (a + 1) % 48; return mix(texelFetch(uAnim, ivec2(from + a, b), 0), texelFetch(uAnim, ivec2(from + c, b), 0), fract(f)); }
vec4 bonePose(int b){ vec4 g = frameAt(0, b); if (iMore.x > .001) g = mix(g, frameAt(49, b), iMore.x); if (iMode.x > .001) g = mix(g, frameAt(iMode.z > 0. ? 97 : 145, b), iMode.x); if (iMode.y > .001) g = mix(g, frameAt(193, b), iMode.y); return mix(texelFetch(uAnim, ivec2(48, b), 0), g, iMove.y); }
vec3 headAt(vec3 p){ vec2 d = p.xz - vec2(1.185, 1.990); return vec3(.575 * d.x - .818 * d.y, -.818 * d.x - .575 * d.y, p.y); }
float maskAt(vec3 p){ vec3 h = headAt(p); if (p.x < 1.02 || p.z < 1.5) return 0.; float ear = step(h.y, -.004) * step(h.x, .06); return max(ear, smoothstep(-.050, -.040, h.x - .42 * h.y) * smoothstep(.292, .282, h.x + .06 * h.y)); }
void horseSkin(out vec3 P, out vec3 N){
  vec3 p = position * 2.4, n = normal; int part = int(aPart + .5), slot = int(iMove.w + .5); vMir = iMore.y; vRest = p * vec3(1., vMir, 1.); vRestN = n * vec3(1., vMir, 1.); vPat = aUv * vec2(1., vMir); vPart = part; vSlot = slot; vAO = 1.; vMud = iMode.w;
  vec4 mask = texelFetch(uLook, ivec2(slot, 5), 0);
  if ((part == 9 || part == 10 || part == 11 || part == 6) && float(slot) == uEyes) p = vec3(.2, 0., 1.5); // 騎手の目線では、自分の頭と胴は描かない
  if (part == 17 && aUv.y * iMode.z < 0.) p = vec3(.2, 0., 1.5);
  if (part == 14 && texelFetch(uLook, ivec2(slot, 6), 0).w < .5) p = vec3(1.3, 0., 1.75);
  if (part == 15 && texelFetch(uLook, ivec2(slot, 7), 0).w < .5) p = vec3(1.3, 0., 1.75);
  if (aFlesh < 65000. && iMove.y > .01) { // 筋肉の動き
    int id = int(aFlesh + .5), row = id / 256; float f = fract(iMove.x) * 24.; int a = int(f), b = (a + 1) % 24; f = fract(f); ivec2 at = ivec2(id % 256, row + a * uRows), bt = ivec2(id % 256, row + b * uRows);
    vec4 s = mix(texelFetch(uShift, at, 0), texelFetch(uShift, bt, 0), f), w = mix(texelFetch(uFace, at, 0), texelFetch(uFace, bt, 0), f); s = (s * 255. - 128.) / 127.; w = (w * 255. - 128.) / 127.;
    p += s.xyz * .16 * iMove.y; n = normalize(mix(n, vec3(s.w, w.xy), iMove.y)); vAO = mix(1., w.z, iMove.y);
  }
  if (part == 0 && mask.w > .5) p += n * .0055 * maskAt(p);
  vec4 m = vec4(0.); for (int i = 0; i < 4; i++) if (aWeight[i] > 0.) m += bonePose(int(aBone[i] + .5)) * aWeight[i];
  vec3 q = vec3(m.x * p.x - m.y * p.z + m.z, p.y, m.y * p.x + m.x * p.z + m.w); n = normalize(vec3(m.x * n.x - m.y * n.z, n.y, m.y * n.x + m.x * n.z));
  if (part == 1) { float u = aUv.x, k = aUv.y * 40., a = iMove.y, w = sin(uTime * (3. + 7. * a) + k + p.x * 5. + float(slot) * 1.7), tail = step(p.x, -.5);
    q += u * u * vec3(-.13 * a * (1. - tail) - .02, (.018 + .03 * a) * w + a * .03 * (1. - tail), a * (.07 + .05 * sin(iMove.x * 6.283 + k)) * (1. - tail) + .012 * w * a);
    vec3 eye = cameraPosition - iPos.xyz; q += n * min(.007, uPix * length(eye)) * (1. - .85 * u); q.z -= u * u * (.02 + .03 * fract(float(slot) * .618)) * a; // 遠くても細い線が途切れないように、画素の幅まで太らせる
    q.y += tail * u * .05 * sin(uTime * (1.1 + 5. * a) - u * 2.5 + float(slot)); q.z += tail * u * u * a * .10 * sin(iMove.x * 6.283 - u * 2.2 + .6); }
  if (part == 6) q += n * iMove.y * .013 * sin(uTime * 34. + p.x * 22. + p.y * 9. + float(slot)) * smoothstep(.95, .1, aUv.x);
  if (part == 3) q += n * iMove.y * .012 * smoothstep(.16, .42, abs(aUv.y)) * (.5 + .5 * sin(uTime * 23. + p.x * 14. + aUv.y * 18. + float(slot)));
  q.y *= vMir; n.y *= vMir;
  float t = iMore.z, ct = cos(t), st = sin(t); q = vec3(ct * q.x - st * q.z, q.y, st * q.x + ct * q.z); n = vec3(ct * n.x - st * n.z, n.y, st * n.x + ct * n.z);
  q *= iMore.w; float r = iMove.z, cr = cos(r), sr = sin(r); q = vec3(q.x, cr * q.y - sr * q.z, sr * q.y + cr * q.z); n = vec3(n.x, cr * n.y - sr * n.z, sr * n.y + cr * n.z);
  float c = cos(iPos.w), s = sin(iPos.w); vec3 v = vec3(q.x, q.z, -q.y), o = vec3(n.x, n.z, -n.y);
  P = vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z) + iPos.xyz; N = vec3(c * o.x + s * o.z, o.y, -s * o.x + c * o.z) * vMir; // 左右を裏返すと面の表裏も入れ替わるので、向きをそろえる
}`;
const FRAG = `
uniform sampler2D uLook, uCoat, uCloth; uniform float uTime, uMark, uEyes; uniform vec3 uMud, uArm[3]; uniform float uSolid; varying vec3 vRest, vRestN; varying vec2 vPat; varying float vAO; flat varying int vPart, vSlot; flat varying float vMir, vMud;
#define LOOK(r) texelFetch(uLook, ivec2(vSlot, r), 0)
float gRough, gMetal, gBump, gSheen;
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
  vec3 c = L0.rgb * (.80 + .34 * t.r) * (.90 + .22 * big.g); c *= mix(1.13, .86, smoothstep(1.0, 1.62, p.z)); float grey = L0.w;
  c = mix(c, c * mix(.72, 1.30, hair(p, n, 2.9).b * .55 + hair(p, n, 6.5).g * .45) * mix(.80, 1.18, big.g), grey * smoothstep(.6, 1., p.z) * (head ? .6 : 1.)); if (head) c = mix(c, c * 1.45, grey * smoothstep(.02, .30, h.x) * smoothstep(.10, .0, h.y)); // 芦毛は細かい斑で、顔から白くなる 
  c *= 1. + (1. - grey) * .10 * (hair(p, n, .95).b - .5) * smoothstep(1.1, 1.4, p.z) * step(p.x, -.1);
  float low = p.z + (big.g - .5) * .16 + (t.r - .5) * .05, pt = L1.w * smoothstep(.72, .46, low); c = mix(c, L1.rgb * (.8 + .4 * t.r), pt);
  float sweat = smoothstep(.35, .75, big.g + .35 * smoothstep(.55, .2, distance(p.xz, vec2(.78, 1.42))) + .30 * smoothstep(.30, .1, distance(p.xz, vec2(-.55, 1.02)))) * smoothstep(.75, 1., p.z); c *= 1. - .26 * sweat * (1. - .5 * grey); gRough = mix(.50, .37, sweat) + .10 * t.r; gBump = t.r * .0008; gSheen = 1.;
  if (head) { float nose = smoothstep(.40, .56, h.x + (big.g - .5) * .10); c = mix(c, L3.rgb * (.85 + .3 * t.r), nose * .88); c = mix(c, L1.rgb, L1.w * smoothstep(-.045, -.09, h.y) * .8);
    float face = L2.w, w = 0., jag = (t.r - .5) * .010 + (big.g - .5) * .016; float f = h.x;
    if (face == 1. || face == 4.) w = .026 * sqrt(max(0., 1. - pow((f - .135) / .045, 2.))); if (face == 2.) w = .024 * smoothstep(.06, .11, f) * mix(1., .35, smoothstep(.14, .34, f)) * smoothstep(.47, .43, f); if (face == 3.) w = .037 * smoothstep(.04, .10, f) * smoothstep(.62, .56, f) * mix(1., .72, smoothstep(.2, .35, f)); if (face == 4.) w = max(w, .020 * smoothstep(.49, .52, f));
    if (w > 0. && h.y < .055) { float d = abs(h.z) - w + jag; c = mix(c, vec3(.86, .83, .79) * (.85 + .2 * t.r), edge(d) * step(.001, w)); }
    float nos = length(vec2((h.x - .570) / .024, (h.y - .034) / .013)); if (abs(h.z) > .030) c = mix(c, vec3(.012, .006, .005), smoothstep(1.15, .75, nos)); if (h.x > .49) c = mix(c, c * .22, smoothstep(.006, .001, abs(h.y - .0805 + .04 * (h.x - .5))) * step(.012, abs(h.z)) * .8);
    float ey = length(vec2((h.x - .184) / 1.25, h.y - .054)); if (abs(h.z) > .04) c = mix(c, c * .35, smoothstep(.036, .026, ey));
    if (mask.w > .5) { float isEar = step(h.y, -.004) * step(h.x, .06), cut = min(h.x - .42 * h.y + .045, .287 - h.x - .06 * h.y), hole = length(vec2((h.x - .190) / 1.28, h.y - .056)) - .046; float d = isEar > .5 ? -.02 : max(-cut, abs(h.z) > .035 ? -hole : -1.);
      vec3 m = isEar > .5 ? ear.rgb : mask.rgb; float trim = isEar > .5 ? 0. : edge(abs(d + .006) - .0045); if (mask.w > 1.5 && isEar < .5) m = mix(m, ear.rgb, edge(abs(h.z) - .021)); float weave = sin(h.x * 1900.) * sin(h.z * 1900. + h.y * 1900.); m = mix(m, ear.rgb * .9, trim); float on = edge(d); c = mix(c, m * (.94 + .05 * weave), on); gRough = mix(gRough, .82, on); gSheen *= 1. - on; gBump = mix(gBump, .00012 * weave, on); } }
  int leg = (p.x > 0. ? 0 : 2) + (p.y > 0. ? 0 : 1); float s = sock[leg]; if (p.z < .8 && s > .01) c = mix(c, vec3(.84, .81, .77) * (.84 + .22 * t.r), edge(p.z - s + (t.r - .5) * .03 + (big.g - .5) * .06));
  float wraps = LOOK(14).w; if (wraps > .5 && (p.x < 0. || wraps > 1.5) && p.z < .49 && p.z > .23 - .02 * step(p.x, 0.)) { float turn = sin(p.z * 190. + atan(n.y, n.x) * 1.); c = vec3(.80, .80, .78) * (.90 + .08 * turn); gRough = .85; gSheen = 0.; gBump = .0006 * turn; }
  if (p.z < .088) { float on = smoothstep(.088, .082, p.z); c = mix(c, (s > .01 ? vec3(.36, .27, .19) : vec3(.045, .036, .032)) * (.75 + .5 * texture2D(uCoat, vec2(p.z * .4, atan(n.y, n.x) * .8)).r), on); gRough = mix(gRough, .38, on); gSheen *= 1. - on; }
  return c; }
// 胴と袖の柄の座標。画素ごとに求めるので、つなぎ目でも乱れない
vec2 bodyAt(vec3 p){ vec3 a = vec3(-.1383, 0., 1.8488), d = vec3(.3453, 0., 1.9232) - a; float l = length(d); d /= l; vec3 q = p - a; return vec2(dot(q, d) / l, atan(p.y, dot(q, vec3(-d.z, 0., d.x))) / 3.14159265); }
vec2 armAt(vec3 p){ float side = p.y > 0. ? 1. : -1.; vec3 q = vec3(p.x, abs(p.y), p.z), s = uArm[0], e = uArm[1], h = uArm[2], d1 = e - s, d2 = h - e; float A = length(d1), B = length(d2); d1 /= A; d2 /= B; float t1 = clamp(dot(q - s, d1), 0., A), t2 = clamp(dot(q - e, d2), 0., B); bool up = distance(q, s + d1 * t1) < distance(q, e + d2 * t2); vec3 d = up ? d1 : d2, a = up ? s : e, o = normalize(vec3(0., 1., 0.) - d * d.y); return vec2((up ? t1 : A + t2) / (A + B), atan(dot(q - a, cross(d, o)), dot(q - a, o)) / 3.14159265 * side); }
vec3 paint(){
  if (vPart == 0 && gl_FrontFacing != (vMir > 0.)) discard; // 曲げた所で皮膚が折れ重なった裏側は、描かない
  vec3 p = vRest, n = normalize(vRestN); gRough = .6; gMetal = 0.; gBump = 0.; gSheen = 0.; vec4 a, b; float d;
  if (vPart == 0) return coatColor(p, n);
  if (vPart == 1) { float s = texture2D(uCoat, vec2(vPat.x * .5, p.y * 5. + p.x * 3. + vPat.y * 7.)).r; gRough = .62; gBump = 0.; gSheen = .5; return LOOK(2).rgb * (.55 + .8 * s) * (.8 + .4 * fract(vPat.y * 91.7)); }
  if (vPart == 2) { gRough = .03; vec3 q = normalize(vec3(.42, sign(p.y) * .72, .55)); return mix(vec3(.030, .013, .006), vec3(1.), smoothstep(.965, .985, dot(n, q)) * .8); }
  if (vPart == 3) { a = LOOK(14); float side = step(0., vPat.y), U = clamp(vPat.x, 0., 1.), V = clamp((abs(vPat.y) - .08) / .38, 0., 1.); U = clamp(U * 1.113 + mix(.262, .135, step(.69, V)), 0., 1.); vec2 cell = vec2(mod(float(vSlot), ${COLS}.), floor(float(vSlot) / ${COLS}.)), uv = (cell + vec2(mix(U, 1. - U, side), V) * .96 + .02) / ${COLS}., k = vec2(1.113, 1. / .38) / ${COLS}.; vec3 c = textureGrad(uCloth, vec2(uv.x, 1. - uv.y), dFdx(vPat) * k, dFdy(vPat) * k).rgb; float w = sin(p.x * 1500.) * sin(vPat.y * 1500.); gRough = .85; gBump = w * .00008; float hem = .915 + .045 * smoothstep(.1, .4, abs(vPat.y)); c = mix(c, vec3(.80, .80, .77), smoothstep(-.004, .004, vPat.x - hem)); return c * (.97 + .03 * w); }
  if (vPart == 4) { b = LOOK(3); vec3 g = hair(p, n, 5.); gBump = g.r * .0004; gRough = .42; float type = b.w; vec3 c = vec3(.026, .015, .011); if (p.x > 1.) c = type > 1.5 ? vec3(.72, .70, .66) : type > .5 ? vec3(.015) : c; else if (p.z > 1.36) c = vec3(.016, .013, .012); else { gRough = .8; c = mix(vec3(.020), vec3(.62, .61, .57), smoothstep(.024, .027, abs(p.x - .245))); } return c * (.7 + .5 * g.r); }
  if (vPart == 5) { gMetal = 1.; gRough = .22; return vec3(.82, .82, .80); }
  if (vPart == 6 || vPart == 7) { bool arm = vPart == 7; a = LOOK(arm ? 11 : 9); b = LOOK(arm ? 12 : 10); vec2 at = arm ? armAt(p) : bodyAt(p); float u = at.x, v = at.y; d = motif(int(a.w + .5), arm ? u : clamp((u - .08) / .86, 0., 1.), v, arm ? .5 : 1.); vec3 c = mix(a.rgb, b.rgb, a.w > .5 ? edge(d) : 0.);
    float fold = sin(p.x * 46. + p.y * 21. + sin(p.z * 17.) * 2.) * .5 + sin(p.z * 60. - p.x * 25. + sin(p.y * 23.) * 2.) * .5; float bend = arm ? smoothstep(.12, .02, abs(u - .47)) : smoothstep(.30, .05, u) + smoothstep(.75, .95, u) * .7; gBump = fold * .0022 + bend * .0030 * sin(u * (arm ? 74. : 60.) + sin(v * 11.) * 1.7); gRough = .52; gSheen = .5; if (arm && u > .955) c *= .6; return c * (.95 + .07 * fold); }
  if (vPart == 8) { vec3 g = hair(p, n, 1.2); float knee = smoothstep(.16, .03, distance(p.xz, vec2(.17, 1.62))), hip = smoothstep(.20, .05, distance(p.xz, vec2(-.02, 1.76))), a = dot(p.xz, vec2(.52, -.85)), b = dot(p.xz, vec2(.85, .52)); float fold = (sin(a * 150. + sin(b * 40. + p.y * 30.) * 1.6) * knee + sin(b * 120. + sin(a * 34. + p.y * 26.) * 1.8) * hip) * .6 + sin(p.x * 26. + p.z * 41. + sin(p.y * 31.) * 2.) * .35; gBump = fold * .0021; gRough = .70; return vec3(.86, .86, .85) * (.95 + .06 * fold); }
  if (vPart == 9) { gRough = .5; vec3 c = vec3(.60, .335, .22); vec3 q = (p - vec3(.15, 0., 1.5)) / .93 + vec3(.15, 0., 1.5); c = mix(c, vec3(.34, .10, .08), smoothstep(.010, .003, abs(q.z - 1.923)) * step(.505, q.x) * .85); c *= 1. - .35 * smoothstep(.02, .0, abs(q.z - 1.893)) * step(.48, q.x); return c; }
  if (vPart == 10) { vec3 c = LOOK(13).rgb; gRough = .30; float seam = min(abs(p.y), abs(abs(p.y) - .062)); gBump = -.0009 * smoothstep(.003, .0, seam); return c * (1. - .15 * smoothstep(.0025, .0, seam)); }
  if (vPart == 11) { gRough = .06; if (p.x < .472 || p.z < 1.955) { gRough = .8; return vec3(.03); } return vec3(.012, .016, .022); }
  if (vPart == 12) { gRough = .55; return mod(float(vSlot) * 7., 5.) < 3.5 ? vec3(.016) : vec3(.80, .80, .78); }
  if (vPart == 13) { gRough = .20; return vec3(.012, .011, .012) * (p.z > 1.572 ? 2.6 : 1.); }
  if (vPart == 14) { a = LOOK(7); vec3 g = texture2D(uCoat, p.xy * 9.).rgb + texture2D(uCoat, p.zy * 9.).rgb; gRough = 1.; gBump = g.r * .006; return LOOK(8).rgb * (.55 + .32 * g.r); }
  if (vPart == 15) { gRough = .6; return LOOK(7).rgb; }
  if (vPart == 16) { b = LOOK(3); gRough = .6; return b.w > 1.5 ? vec3(.7, .68, .64) : b.w > .5 ? vec3(.012) : vec3(.022, .013, .010); }
  gRough = .5; return vec3(.02); }
vec3 bumped(vec3 view, vec3 n, float h, float dirn){ vec3 sx = dFdx(view), sy = dFdy(view), r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1) * dirn; vec2 dh = vec2(dFdx(h), dFdy(h)); vec3 g = sign(det) * (dh.x * r1 + dh.y * r2); return normalize(abs(det) * n - g); }`;

const add = (m, head, map) => { for (const [k, v] of Object.entries(map)) { if (!m.includes(k)) throw new Error(`three.js の版が合いません: ${k}`); m = m.replace(k, v); } return `${head}\n${m}`; };
function materials(uniforms) {
  const coat = new T.MeshStandardMaterial({ side: T.DoubleSide }), depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide });
  coat.onBeforeCompile = (s) => { Object.assign(s.uniforms, uniforms);
    s.vertexShader = add(s.vertexShader, VERT, { "#include <beginnormal_vertex>": "vec3 hP, objectNormal; horseSkin(hP, objectNormal);", "#include <begin_vertex>": "vec3 transformed = hP;" });
    s.fragmentShader = add(s.fragmentShader, FRAG, { "#include <color_fragment>": "diffuseColor.rgb = paint(); if (vMud > .01) { float m = .75 * hair(vRest, normalize(vRestN), 4.3).g + .75 * hair(vRest, normalize(vRestN), 13.).g, face = smoothstep(-.4, .9, normalize(vRestN).x) * .5 + smoothstep(1.3, .5, vRest.z) * .45; float on = smoothstep(1.16, 1.00, m * .62 + vMud * (.22 + face * .75) + .28); diffuseColor.rgb = mix(diffuseColor.rgb, uMud, (1. - on) * .86); gRough = mix(gRough, .6, 1. - on); gSheen *= on; }", "#include <roughnessmap_fragment>": "float roughnessFactor = gRough;", "#include <metalnessmap_fragment>": "float metalnessFactor = gMetal;", "#include <aomap_fragment>": "reflectedLight.indirectDiffuse *= vAO; reflectedLight.indirectSpecular *= vAO * vAO; reflectedLight.directDiffuse *= mix(1., vAO, .35);", "#include <normal_fragment_maps>": "normal = bumped(-vViewPosition, normal, gBump, faceDirection);",
      "#include <lights_fragment_end>": "#include <lights_fragment_end>\n float rim = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 4.); reflectedLight.indirectSpecular += gSheen * rim * .03 * mix(vec3(.35, .42, .5), diffuseColor.rgb * 2., .5); reflectedLight.directSpecular *= 1. - gSheen * .45; reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, reflectedLight.indirectSpecular * (.22 + diffuseColor.rgb * 3.), gSheen); // 空の映り込みは毛の色に染まり、輪郭が灰色に浮かない\n ", "#include <dithering_fragment>": "#include <dithering_fragment>\n if (uMark > .5) gl_FragColor = vec4(1., 0., 1., 1.); else gl_FragColor.a = uSolid;" }); };
  depth.onBeforeCompile = (s) => { Object.assign(s.uniforms, uniforms); s.vertexShader = add(s.vertexShader, VERT, { "#include <begin_vertex>": "vec3 hP, hN; horseSkin(hP, hN); vec3 transformed = hP;" }); };
  return { coat, depth };
}

const lin = (hex) => { const c = new T.Color(hex); return [c.r, c.g, c.b]; }, name = (k) => lin(COLORS[k] || "#fff");
// ゼッケンの色 [地, 文字, ふち]。レースの格ごとに決まっている
const CLOTH = { G1: ["#33298a", "#ffffff"], クラシック: ["#33298a", "#f6d64c"], ダービー: ["#f6f4ec", "#141414", "#c9a24a"], G2: ["#7c2b22", "#ffffff"], G3: ["#0c4a32", "#ffffff"], 特別: ["#17171a", "#ffffff"], 一般: ["#f4f3ee", "#141414"] };
export class Herd {
  constructor(assets, count) {
    this.count = count; this.at = Array.from({ length: count }, () => ({ x: 0, y: 0, z: 0, yaw: 0, phase: 0, amp: 0, roll: 0, pitch: 0, drive: 0, whip: 0, up: 0, hand: 1, mud: 0, size: 1, lead: 1, hide: false }));
    this.look = new T.DataTexture(new Float32Array(count * ROWS * 4), count, ROWS, T.RGBAFormat, T.FloatType); this.board = document.createElement("canvas"); this.board.width = this.board.height = CELL * COLS; this.cloth = new T.CanvasTexture(this.board); this.cloth.colorSpace = T.SRGBColorSpace; this.cloth.anisotropy = 8;
    this.uniforms = { uAnim: { value: assets.anim }, uLook: { value: this.look }, uCoat: { value: assets.coat }, uCloth: { value: this.cloth }, uShift: { value: assets.flesh.shift }, uFace: { value: assets.flesh.face }, uRows: { value: assets.flesh.rows }, uTime: { value: 0 }, uMark: { value: 0 }, uMud: { value: new T.Color(.16, .13, .10) }, uEyes: { value: -1 }, uArm: { value: assets.rig.arm.map((a) => new T.Vector3(...a)) }, uPix: { value: 0 }, uSolid: { value: 1 } };
    const { coat, depth } = materials(this.uniforms); this.material = coat;
    this.level = ["near", "mid", "far"].map((k) => { const s = assets[k], g = new T.InstancedBufferGeometry(), attr = (n, a, size, unit) => g.setAttribute(n, new T.BufferAttribute(a, size, unit));
      attr("position", s.p, 3, true); attr("aUv", s.u, 2, true); attr("normal", s.n, 4, true); attr("aBone", s.b, 4, false); attr("aWeight", s.w, 4, true); attr("aPart", s.s, 1, false); attr("aFlesh", s.m, 1, false); g.setIndex(new T.BufferAttribute(s.i, 1));
      for (const n of ["iPos", "iMove", "iMore", "iMode"]) { const a = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4); a.setUsage(T.DynamicDrawUsage); g.setAttribute(n, a); }
      const m = new T.Mesh(g, coat); m.customDepthMaterial = depth; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; g.instanceCount = 0; return m; });
  }
  addTo(scene) { this.level.forEach((m) => scene.add(m)); return this; }
  // 見た目を決める。info: { no, frame, name, big }（big は G1 のゼッケン）
  dress(i, k, info) {
    const put = (row, rgb, w = 0) => this.look.image.data.set([...rgb, w], (row * this.count + i) * 4), [body, point, amount, mane, nose] = COATS[k.coat], s = k.silk, strap = { 茶: 0, 黒: 1, 白: 2 }[k.bridle] ?? 0;
    put(0, lin(body), k.coat === "芦毛" ? 1 : 0); put(1, lin(point), amount); put(2, lin(mane), FACES[k.face] ?? 0); put(3, lin(nose), strap); this.look.image.data.set(k.socks, (4 * this.count + i) * 4);
    put(5, name(k.maskColor), { なし: 0, 無地: 1, 二色: 2 }[k.mask] ?? 0); put(6, name(k.earColor), k.roll === "なし" ? 0 : 1); put(7, name(k.cups === "なし" ? "黒" : k.cups), k.cups === "なし" ? 0 : 1); put(8, name(k.roll === "なし" ? "白" : k.roll));
    put(9, name(s.base), BODY[s.body] ?? 0); put(10, name(s.ink)); put(11, name(s.arm), BODY[s.sleeve] ?? 0); put(12, name(s.cuff)); put(13, lin(CAPS[info.frame] || "#fff"));
    const [ground, ink, edge] = CLOTH[info.cloth] ?? CLOTH[info.big ? "G1" : "一般"]; put(14, lin(ground), k.wraps ?? 0); this.look.needsUpdate = true;
    // ゼッケン。横は後ろから前へ 0.53m、縦は背すじから 0.08〜0.46m の範囲を1枚に描く。騎手の脚に隠れないよう、番号は後ろ寄りに置く
    const c = this.board.getContext("2d"), X = (i % COLS) * CELL, Y = Math.floor(i / COLS) * CELL, kx = CELL / .53, ky = CELL / .38, said = info.cloth !== "一般"; c.save(); c.beginPath(); c.rect(X, Y, CELL, CELL); c.clip(); c.fillStyle = ground; c.fillRect(X, Y, CELL, CELL); c.translate(X, Y); c.scale(kx, ky);
    if (edge) { c.fillStyle = edge; c.fillRect(0, .366, .53, .014); } c.fillStyle = ink; c.textAlign = "center"; c.textBaseline = "alphabetic"; c.font = "600 .235px Num, sans-serif"; c.save(); c.translate(.265, said ? .248 : .275); c.scale(info.no > 9 ? .80 : 1.04, 1); c.fillText(info.no, 0, 0, .31); c.restore();
    if (said) { c.font = '700 .050px "Hiragino Sans", sans-serif'; c.fillText(info.kana ?? info.name, .265, .322, .33); } c.restore(); this.cloth.needsUpdate = true;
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
export function studio(canvas, { shadow = 2048, cloud, dim, sun = 3.1, alpha = false, photo = null, from = [.45, .75, .5], bare = false } = {}) {
  const gl = new T.WebGLRenderer({ canvas, antialias: !bare, alpha, powerPreference: "high-performance" }); gl.toneMapping = bare ? T.NoToneMapping : T.ACESFilmicToneMapping; gl.toneMappingExposure = 1.02; gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(), make = () => (photo ? photoSky(photo, from) : sky({ cloud, dim })), dome = make(), pm = new T.PMREMGenerator(gl), lit = new T.Scene(), copy = make(); copy.material.fragmentShader = copy.material.fragmentShader.replace("gl_FragColor", `${photo ? "col = pow(col, vec3(2.2)) * 2.1; " : ""}if (dot(v, normalize(vec3(${from.map((n) => n.toFixed(3))}))) > .985) col = vec3(${photo ? (sun * 2.9).toFixed(1) : "9."}); gl_FragColor`); lit.add(copy); scene.environment = pm.fromScene(lit, 0, .1, 1000).texture; scene.environmentIntensity = .62; pm.dispose();
  const light = new T.DirectionalLight("#fff3df", sun); light.castShadow = true; light.shadow.mapSize.set(shadow, shadow); light.shadow.bias = -.0004; light.shadow.normalBias = .02; scene.add(light, light.target);
  return { gl, scene, dome, light };
}
export const fitCanvas = (gl, camera, canvas, most = 2) => { const w = canvas.clientWidth, h = canvas.clientHeight, r = Math.min(most, devicePixelRatio || 1); if (!w || !h) return; const s = `${w}x${h}x${r}`; if (canvas.dataset.size === s) return; canvas.dataset.size = s; gl.setPixelRatio(r); gl.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };

// ---- 1頭を眺める画面。指やマウスで回せる ----
export async function viewer(canvas, look, info) {
  const kit = await loadAvatar(), { gl, scene, light } = studio(canvas, { alpha: true, cloud: .3 }), camera = new T.PerspectiveCamera(26, 1, .1, 100), herd = new Herd(kit, 1).addTo(scene); let yaw = -.55, tilt = .12, zoom = 1, gait = 0, amp = 0, phase = .2, live = true, last = 0, drag = null, face = 0, near = 0;
  const floor = new T.Mesh(new T.CircleGeometry(2.6, 64), new T.MeshStandardMaterial({ color: "#8f948f", roughness: 1, transparent: true })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.material.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 fP;").replace("#include <begin_vertex>", "#include <begin_vertex>\nfP = position.xy;"); s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 fP;").replace("#include <dithering_fragment>", "gl_FragColor.a = smoothstep(2.5, .6, length(fP)) * .8;"); }; scene.add(floor);
  light.position.set(2.2, 5, 3.4); Object.assign(light.shadow.camera, { left: -2.2, right: 2.2, top: 2.6, bottom: -1.4, near: .5, far: 14 }); herd.dress(0, look, info);
  const draw = (now) => { if (!live) return; if (!canvas.isConnected) return stop(); requestAnimationFrame(draw); const dt = Math.min(.05, (now - last) / 1000 || 0); last = now; amp += (gait - amp) * Math.min(1, dt * 3); phase += dt * 1.9 * amp; near += (face - near) * Math.min(1, dt * 4); const p = herd.at[0]; p.phase = phase; p.amp = amp * amp * (3 - 2 * amp); p.x = -.2; fitCanvas(gl, camera, canvas);
    const wide = Math.max(1, 1.18 / camera.aspect), R = (5.5 * (1 - near) + 2.6 * near) * wide * zoom, tx = 1.02 * near * .95, ty = 1.10 + .60 * near; camera.position.set(tx + Math.sin(yaw) * R * Math.cos(tilt), ty + Math.sin(tilt) * R, Math.cos(yaw) * R * Math.cos(tilt)); camera.lookAt(tx, ty, 0); herd.update(now / 1000, camera.position, { near: 99 }); gl.render(scene, camera); };
  const stop = () => { live = false; gl.dispose(); gl.forceContextLoss(); };
  canvas.addEventListener("pointerdown", (e) => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); }); canvas.addEventListener("pointermove", (e) => { if (!drag) return; yaw -= (e.clientX - drag[0]) * .009; tilt = Math.min(1.2, Math.max(-.08, tilt + (e.clientY - drag[1]) * .006)); drag = [e.clientX, e.clientY]; }); canvas.addEventListener("pointerup", () => { drag = null; }); canvas.addEventListener("pointercancel", () => { drag = null; });
  canvas.addEventListener("keydown", (e) => { const k = { ArrowLeft: -.2, ArrowRight: .2 }[e.key]; if (k) { yaw += k; e.preventDefault(); } });
  requestAnimationFrame(draw);
  return { dress: (k) => herd.dress(0, k, info), run: (on) => { gait = on ? 1 : 0; }, face: (on) => { face = on ? 1 : 0; }, turn: (a, b = .12) => { yaw = a; tilt = b; }, stop };
}
