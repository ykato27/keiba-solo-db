// 3Dのコースと、レースの撮影。馬の位置は sim.js、形は avatar.js が持つ。
import * as T from "./vendor/three.js";
import { loadAvatar, Herd, studio, texture, skyPhoto, fitCanvas } from "./avatar.js";
import { CAPS } from "./looks.js";
import { path } from "./course.js";
import { STEP, seeded } from "./sim.js";
import { LANDING, crossed, cheer } from "./sound.js";

const V = (x, y, z) => new T.Vector3(x, y, z), mix = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), soft = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const mesh = (g, m, cast) => { const o = new T.Mesh(g, m); o.castShadow = !!cast; o.receiveShadow = true; return o; };
// コースに沿った帯。uv は道のりと幅（m）
function strip(P, y0, y1, h, rows = 1, from = 0, to = P.lap) {
  const n = Math.ceil((to - from) / 4), pos = [], uv = [], nor = [], idx = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= rows; j++) { const q = from + (to - from) * i / n, y = mix(y0, y1, j / rows), a = P.at(q, y); pos.push(a.x, h, a.z); uv.push(q, y); nor.push(0, 1, 0); }
  for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) { const a = i * (rows + 1) + j, b = a + rows + 1; idx.push(...(P.side > 0 ? [a, a + 1, b, b, a + 1, b + 1] : [a, b, a + 1, b, b + 1, a + 1])); }
  return geometry(pos, nor, uv, idx);
}
function geometry(pos, nor, uv, idx) { const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute("normal", new T.BufferAttribute(new Float32Array(nor), 3)); g.setAttribute("uv", new T.BufferAttribute(new Float32Array(uv), 2)); g.setIndex(new T.BufferAttribute(new Uint32Array(idx), 1)); return g; }
// 柵の横棒。断面が四角い棒をコースに沿って伸ばす
function bar(P, y, h, w = .05) {
  const n = Math.ceil(P.lap / 4), pos = [], nor = [], uv = [], idx = [], ring = [[-w, -w], [w, -w], [w, w], [-w, w]];
  for (let i = 0; i <= n; i++) { const q = P.lap * i / n; ring.forEach(([dy, dh]) => { const a = P.at(q, y + dy); pos.push(a.x, h + dh, a.z); const o = P.at(q, y + dy + Math.sign(dy)); nor.push((o.x - a.x) * .7, dh > 0 ? .7 : -.7, (o.z - a.z) * .7); uv.push(0, 0); }); }
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + (k + 1) % 4; idx.push(a, b, a + 4, b, b + 4, a + 4); }
  return geometry(pos, nor, uv, idx);
}
const GROUND = `float hs(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); } float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + 1.), f.x), f.y); }`;
function ground(map, { turf, wet, stripe, bump }) {
  const m = new T.MeshStandardMaterial({ map, roughness: 1, side: T.DoubleSide, normalMap: bump ?? null });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 gP;").replace("#include <begin_vertex>", "#include <begin_vertex>\ngP = uv;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec2 gP; float gWet;\n${GROUND}`).replace("#include <map_fragment>", `
      vec3 k1 = texture2D(map, gP / 2.6).rgb, k2 = texture2D(map, gP.yx / 11.3 + .3).rgb; vec3 c = mix(k1, k2, .35); float big = vn(gP / vec2(17., 7.)) * .6 + vn(gP / vec2(5., 2.6)) * .4;
      c *= .82 + .34 * big; ${stripe ? "c *= mix(.90, 1.10, smoothstep(-.06, .06, sin(gP.x / 20. * 3.14159)));" : ""} ${turf ? "c = mix(c, c * vec3(1.35, 1.05, .8), smoothstep(3.4, 0., gP.y) * step(0., gP.y) * .35);" : "c *= .96 + .06 * sin(gP.y * 21. + vn(gP / 3.) * 3.) * vn(gP / vec2(9., 1.));"}
      gWet = ${wet.toFixed(2)} * (.55 + .45 * smoothstep(.42, .62, vn(gP / vec2(6., 2.2) + 9.)${bump ? " + (vn(gP * 1.9) - .5) * .16 + (vn(gP * 6.) - .5) * .10 - (c.g - .32) * .5" : ""})); c *= mix(1., ${turf ? ".72" : ".50"}, ${wet.toFixed(2)}); diffuseColor.rgb = c;`)
      .replace("#include <roughnessmap_fragment>", `float roughnessFactor = mix(.96, ${turf ? ".45" : ".20"}, gWet * gWet);`)
      .replace("#include <normal_fragment_maps>", bump ? `vec3 b1 = texture2D(normalMap, gP / 2.6).xyz * 2. - 1., b2 = texture2D(normalMap, gP.yx / 7.3 + .37).xyz * 2. - 1.;
      normal = normalize(tbn * vec3((b1.xy * .85 + b2.yx * .45) * (1. - .85 * gWet * gWet), 1.));` : ""); // 大小2つの凹凸を重ね、水のたまった所は平らにする
  };
  return m;
}
const label = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };

// 内ラチの近くだけに生やす、立体の芝。撮影している場所に合わせて敷き直す
function blades(P, count, wet) {
  const g = new T.InstancedBufferGeometry(), pos = [], r = seeded(4), seed = new Float32Array(count * 4);
  for (let k = 0; k < 4; k++) { const a = k * .8 + .3, dx = Math.cos(a) * .008, dz = Math.sin(a) * .008, ox = Math.cos(a * 2.3) * .05, oz = Math.sin(a * 2.3) * .05; pos.push(ox - dx, 0, oz - dz, ox + dx, 0, oz + dz, ox + dz * 2, 1, oz - dx * 2); }
  for (let i = 0; i < count * 4; i++) seed[i] = r();
  g.setAttribute("position", new T.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute("normal", new T.BufferAttribute(new Float32Array(pos.map((_, i) => (i % 3 === 1 ? 1 : 0))), 3)); g.setAttribute("seed", new T.InstancedBufferAttribute(seed, 4)); g.instanceCount = count;
  const m = new T.MeshLambertMaterial({ side: T.DoubleSide }), u = { uAt: { value: V(0, 0, 0) }, uTime: { value: 0 } };
  m.onBeforeCompile = (s) => { Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\nattribute vec4 seed; uniform vec3 uAt; uniform float uTime; varying vec3 bC;\n${GROUND}`).replace("#include <begin_vertex>", `
      vec2 box = vec2(38., 38.), w = uAt.xz + (fract(seed.xy - uAt.xz / box) - .5) * box; vec2 l = vec2(w.x * ${P.side.toFixed(1)}, w.y); float y = length(vec2(l.x - clamp(l.x, ${(-P.straight).toFixed(1)}, ${P.after.toFixed(1)}), l.y + ${P.R.toFixed(2)})) - ${P.R.toFixed(2)};
      float on = step(-6.6, y) * step(y, ${(P.width + 6).toFixed(1)}) * (1. - smoothstep(12., 19., length(w - uAt.xz))); float hgt = (.035 + .050 * seed.z) * on; vec3 transformed = vec3(w.x, 0., w.y) + vec3(position.x, position.y * hgt, position.z) * vec3(on, 1., on); transformed.x += position.y * .03 * (sin(uTime * 2.2 + w.x * .7 + w.y) + seed.w - .5);
      bC = mix(vec3(.040, .150, .040), vec3(.150, .330, .085), position.y * (.5 + .5 * seed.w)) * (.85 + .4 * vn(w * .5)) * ${wet ? ".75" : "1."};`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 bC;").replace("#include <map_fragment>", "diffuseColor.rgb = bC;").replace("#include <normal_fragment_begin>", "float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;"); };
  const o = new T.Mesh(g, m); o.frustumCulled = false; o.receiveShadow = true; o.userData = { ...u, count }; return o;
}

// 木。横から見た画像を板に貼り、いつもカメラの方へ向ける。list: [{ x, z, tall }]
const SPOTS = 4;
function grove(list, { trees, treesBump, cells }, r, { sun, dark }) {
  const g = new T.PlaneGeometry(1, 1), n = list.length, kind = new Float32Array(n * 2), M = new T.Matrix4(), col = new T.Color(), q = new T.Quaternion(); for (let i = 0; i < 4; i++) g.attributes.position.setY(i, g.attributes.position.getY(i) + .5);
  const m = new T.MeshStandardMaterial({ map: trees, normalMap: treesBump, roughness: 1, alphaTest: .42, alphaToCoverage: true });
  m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 kind; vec2 face;")
    .replace("#include <uv_vertex>", `#include <uv_vertex>\nvMapUv = vNormalMapUv = vec2((mod(kind.x, ${SPOTS}.) + mix(uv.x, 1. - uv.x, kind.y)) / ${SPOTS}., (kind.x < ${SPOTS}. ? .5 : 0.) + uv.y * .5); face = normalize(cameraPosition.xz - (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xz);`)
    .replace("#include <beginnormal_vertex>", "vec3 objectNormal = vec3(face.x, 0., face.y);").replace("#include <begin_vertex>", "vec3 transformed = vec3(face.y * position.x, position.y, -face.x * position.x);");
    // 葉は上からの光をよく受け、逆光でも少し透ける
    s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4(0., 1., 0., 0.)).xyz * .45);").replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\nreflectedLight.indirectDiffuse += diffuseColor.rgb * .38;`); };
  const wood = new T.InstancedMesh(g, m, n), shade = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: dark, map: label(64, 64, (c) => { const k = c.createRadialGradient(32, 32, 4, 32, 32, 32); k.addColorStop(0, "rgba(8,16,8,1)"); k.addColorStop(1, "rgba(8,16,8,0)"); c.fillStyle = k; c.fillRect(0, 0, 64, 64); }) }), n);
  list.forEach(({ x, z, tall }, i) => { const k = Math.floor(r() * cells.length), s = tall * cells[k], b = .78 + r() * .4; kind[i * 2] = k; kind[i * 2 + 1] = r() < .5 ? 1 : 0; wood.setMatrixAt(i, M.makeScale(s, s, s).setPosition(x, -.12, z)); wood.setColorAt(i, col.setRGB(b * (.94 + r() * .14), b, b * (.86 + r() * .14))); shade.setMatrixAt(i, M.compose(V(x - sun[0] * tall * .45, .04, z - sun[2] * tall * .45), q, V(tall * 1.25, 1, tall * 1.25))); });
  g.setAttribute("kind", new T.InstancedBufferAttribute(kind, 2)); wood.frustumCulled = shade.frustumCulled = false; wood.receiveShadow = false; return [shade, wood];
}

// 蹴り上げる芝のかけら・砂・水しぶき
class Dust {
  constructor(kind) {
    this.n = 900; this.k = 0; this.kind = kind; this.p = new Float32Array(this.n * 4); this.v = new Float32Array(this.n * 4); this.c = new Float32Array(this.n * 4); const g = new T.InstancedBufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute("ip", new T.InstancedBufferAttribute(this.p, 4)); g.setAttribute("ic", new T.InstancedBufferAttribute(this.c, 4)); g.instanceCount = this.n;
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: "attribute vec4 ip, ic; varying vec4 vc; varying vec2 vq; void main(){ vc = ic; vq = position.xy; vec4 m = viewMatrix * vec4(ip.xyz, 1.); m.xy += position.xy * ip.w; gl_Position = projectionMatrix * m; }",
      fragmentShader: "varying vec4 vc; varying vec2 vq; void main(){ float r = length(vq); if (r > 1.) discard; float hard = step(.9, vc.a); gl_FragColor = vec4(vc.rgb * (hard > .5 ? .7 + .5 * vq.y : 1.), hard > .5 ? 1. : vc.a * (1. - r * r));\n#include <colorspace_fragment>\n }" })); this.mesh.frustumCulled = false;
  }
  add(x, y, z, vx, vy, vz, size, color, alpha, life) { const i = this.k = (this.k + 1) % this.n; this.p.set([x, y, z, size], i * 4); this.v.set([vx, vy, vz, life], i * 4); this.c.set([...color, alpha], i * 4); }
  kick(x, z, ux, uz, r, strength) {
    const side = () => (r() - .5) * 1.6, fly = (n, size, color, up) => { for (let i = 0; i < n; i++) { const b = 2 + r() * 5, s = side(); this.add(x, .05, z, -ux * b + uz * s, up * (.4 + r()), -uz * b - ux * s, size * (.5 + r()), color, 1, .4 + r() * .7); } };
    if (this.kind === "turf") { fly(2, .016, [.10, .24, .06], 2.6); if (r() < .4) fly(1, .022, [.20, .13, .07], 2.8); } else if (this.kind === "dirt") { fly(4, .017, [.42, .29, .17], 2.6); this.add(x, .15, z, -ux * 1.5 + side() * .4, .5, -uz * 1.5, .22 + r() * .2, [.62, .48, .33], .30 * strength, 1.1); } else { fly(4, .015, this.kind === "wetturf" ? [.50, .56, .50] : [.36, .29, .23], 3.2); fly(1, .026, [.10, .07, .045], 2.8); }
  }
  step(dt) { for (let i = 0; i < this.n; i++) { const a = i * 4; if (this.v[a + 3] <= 0) { this.p[a + 3] = 0; continue; } const cloud = this.c[a + 3] < .9; this.v[a + 3] -= dt; this.v[a + 1] -= (cloud ? .3 : 9.8) * dt; for (let k = 0; k < 3; k++) this.p[a + k] += this.v[a + k] * dt; if (cloud) { this.p[a + 3] += dt * .5; this.c[a + 3] *= 1 - dt * 2; } else if (this.p[a + 1] < 0) this.v[a + 3] = 0; } this.mesh.geometry.attributes.ip.needsUpdate = this.mesh.geometry.attributes.ic.needsUpdate = true; }
}

function scenery(scene, P, race, maps, low, sun) {
  const turf = race.surface === "芝", wet = { 良: 0, 稍重: .35, 重: .8, 不良: 1 }[race.going] ?? 0, W = P.width, green = ground(maps.turf, { turf: true, wet: wet * .8 }), mown = ground(maps.turf, { turf: true, wet: wet * .8, stripe: true }), sand = ground(maps.sand, { turf: false, wet, bump: maps.sandBump }), r = seeded(+String(race.id).slice(-6) || 5);
  const world = mesh(new T.PlaneGeometry(2600, 2600, 1, 1), green); world.rotation.x = -Math.PI / 2; world.position.y = -.12; const uv = world.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2600, uv.getY(i) * 2600 + 500); scene.add(world);
  const lay = (...a) => scene.add(mesh(strip(P, ...a.slice(0, 4)), a[4]));
  if (turf) { lay(0, W, 0, 3, mown); lay(W, W + 8, -.01, 1, green); lay(-7, 0, -.01, 1, green); lay(-27, -7, -.02, 2, sand); } else { lay(0, W, 0, 3, sand); lay(-9, 0, -.01, 1, green); lay(W, W + 5, -.01, 1, green); lay(W + 5, W + 29, -.02, 3, mown); }
  const white = new T.MeshStandardMaterial({ color: "#f3f4f1", roughness: .45 }), rails = [-.35, W + .5]; if (!turf) rails.push(W + 29.5); else rails.push(-27.5);
  for (const y of rails) { scene.add(mesh(bar(P, y, 1.12), white, true)); scene.add(mesh(bar(P, y, .78, .025), white, true)); }
  const post = new T.CylinderGeometry(.03, .035, 1.12, 8), gaps = Math.floor(P.lap / 3), posts = new T.InstancedMesh(post, white, gaps * rails.length), M = new T.Matrix4(); posts.castShadow = true; posts.frustumCulled = false; let k = 0; for (const y of rails) for (let i = 0; i < gaps; i++) { const a = P.at(i * P.lap / gaps, y); posts.setMatrixAt(k++, M.makeTranslation(a.x, .56, a.z)); } scene.add(posts);
  // ハロン棒。ゴールまでの残りを示す
  for (let left = 200; left < Math.min(race.distance, P.lap); left += 200) { const a = P.at(-left, -1.3), b = mesh(new T.CylinderGeometry(.09, .09, 3, 12), new T.MeshStandardMaterial({ map: label(32, 128, (c) => { for (let i = 0; i < 6; i++) { c.fillStyle = i % 2 ? "#fff" : left % 400 ? "#1d7a45" : "#d3202b"; c.fillRect(0, i * 22, 32, 22); } }), roughness: .5 }), true); b.position.set(a.x, 1.5, a.z); scene.add(b);
    const s = mesh(new T.PlaneGeometry(1.1, 1.1), new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: .6, map: label(128, 128, (c) => { c.fillStyle = "#fff"; c.fillRect(0, 0, 128, 128); c.fillStyle = "#16201a"; c.font = "600 104px Num,sans-serif"; c.textAlign = "center"; c.fillText(left / 200, 64, 102); }) })); s.position.set(a.x, 3.4, a.z); s.rotation.y = a.yaw + (P.side > 0 ? 0 : Math.PI); scene.add(s); }
  // ゴール板
  for (const y of [-1.6, W + 1.8]) { const a = P.at(0, y), pole = mesh(new T.CylinderGeometry(.12, .12, 7, 16), new T.MeshStandardMaterial({ roughness: .4, map: label(16, 256, (c) => { for (let i = 0; i < 10; i++) { c.fillStyle = i % 2 ? "#fff" : "#d3202b"; c.fillRect(0, i * 25.6, 16, 26); } }) }), true); pole.position.set(a.x, 3.5, a.z); scene.add(pole);
    const face = mesh(new T.CircleGeometry(1.15, 40), new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: .5, map: label(256, 256, (c) => { c.fillStyle = "#d3202b"; c.fillRect(0, 0, 256, 256); c.fillStyle = "#fff"; c.beginPath(); c.arc(128, 128, 104, 0, 7); c.fill(); c.fillStyle = "#d3202b"; c.font = "600 74px Num,sans-serif"; c.textAlign = "center"; c.fillText("GOAL", 128, 154); }) }), true); face.position.set(a.x, 7.6, a.z + .02); scene.add(face); }
  const line = mesh(strip(P, 0, W, .012, 1, -.12, .12), new T.MeshStandardMaterial({ color: "#f5f5f0", roughness: .8, transparent: true, opacity: .8 })); scene.add(line);
  // スタンドと観客
  const crowd = label(1024, 256, (c) => { c.fillStyle = "#59636a"; c.fillRect(0, 0, 1024, 256); for (let y = 0; y < 21; y++) for (let x = 0; x < 128; x++) { if (r() < .16) continue; const X = x * 8 + 2 + (y % 2) * 4, Y = y * 12 + 3; c.fillStyle = `hsl(${r() * 360},${r() * 45}%,${18 + r() * 62}%)`; c.fillRect(X, Y + 4, 6, 8); c.fillStyle = r() < .75 ? "#2a1c14" : "#e8e4da"; c.fillRect(X + 1, Y, 4, 3); c.fillStyle = "#e2b592"; c.fillRect(X + 1, Y + 2, 4, 3); } }); crowd.wrapS = crowd.wrapT = T.RepeatWrapping;
  const concrete = new T.MeshStandardMaterial({ color: "#c9cdca", roughness: .9 }), glass = new T.MeshStandardMaterial({ color: "#35505f", roughness: .12, metalness: .6 }), z0 = (turf ? W : W + 29) + 13, long = 330, cx = P.side * -(Math.min(150, P.straight * .45));
  const apron = mesh(new T.PlaneGeometry(long + 60, 60), concrete); apron.rotation.x = -Math.PI / 2; apron.position.set(cx, -.03, z0 + 22); scene.add(apron);
  [[0, 0, 14, 7, 1], [14, 9, 13, 8, .94], [26, 20, 12, 8, .9]].forEach(([back, base, deep, tall, w]) => { const seat = mesh(new T.PlaneGeometry(long * w, Math.hypot(deep, tall)), new T.MeshStandardMaterial({ map: crowd.clone(), roughness: 1 })); seat.material.map.repeat.set(long * w / 62, Math.hypot(deep, tall) / 16); seat.rotation.set(-Math.PI / 2 + Math.atan2(tall, deep), Math.PI, 0, "YXZ"); seat.position.set(cx, base + tall / 2 + 1, z0 + back + deep / 2); scene.add(seat);
    const wall = mesh(new T.BoxGeometry(long * w, 2.6, .5), back ? glass : concrete, true); wall.position.set(cx, base + (back ? -.4 : .2), z0 + back); scene.add(wall); });
  const roof = mesh(new T.BoxGeometry(long * .94, .9, 36), concrete, true); roof.position.set(cx, 35, z0 + 26); roof.rotation.x = -.05; scene.add(roof); const body = mesh(new T.BoxGeometry(long * .94, 36, 10), glass); body.position.set(cx, 18, z0 + 43); scene.add(body);
  // 内馬場の大型画面
  const board = document.createElement("canvas"); board.width = 1024; board.height = 448; const live = new T.CanvasTexture(board); live.colorSpace = T.SRGBColorSpace; const screen = new T.Mesh(new T.PlaneGeometry(38, 16.6), new T.MeshBasicMaterial({ map: live, toneMapped: false })), sx = P.side * -(P.straight * .5), sz = -Math.min(P.R * .9, 78); screen.position.set(sx, 15, sz); scene.add(screen);
  const frame = mesh(new T.BoxGeometry(40, 18.6, 2), new T.MeshStandardMaterial({ color: "#20262a", roughness: .6 }), true); frame.position.set(sx, 15, sz - 1.1); scene.add(frame); for (const d of [-13, 13]) { const leg = mesh(new T.BoxGeometry(1.6, 7, 1.6), concrete, true); leg.position.set(sx + d, 3, sz - 1.2); scene.add(leg); }
  // 木と遠くの山
  const total = low ? 500 : 1000, wood = [], len = Math.hypot(...sun); for (let i = 0; i < total; i++) { const inner = i % 3 === 0, a = inner ? P.at(r() * P.lap, -34 - r() * Math.max(4, P.R - 50)) : P.at(P.after + r() * (P.lap - P.straight - P.after), (turf ? W : W + 29) + 14 + r() * 60), tall = (inner ? 4 : 6.5) + r() * 5; if (!inner || Math.abs(a.x - sx) >= 60 || a.z <= sz - 4) wood.push({ x: a.x, z: a.z, tall }); }
  scene.add(...grove(wood, maps, r, { sun: sun.map((v) => v / len), dark: .5 - wet * .3 }));
  for (const [far, high, c] of [[700, 60, wet > .5 ? "#5d696b" : "#6d8a93"], [560, 34, wet > .5 ? "#435249" : "#56796b"]]) { const pos = [], nor = [], uv2 = [], idx = []; for (let i = 0; i <= 160; i++) { const a = i / 160 * Math.PI * 2, h = high * (.5 + .28 * Math.sin(a * 5 + far) + .16 * Math.sin(a * 13 + 2) + .06 * Math.sin(a * 37)); for (const y of [-5, h]) { pos.push(Math.cos(a) * far, y, Math.sin(a) * far - P.R); nor.push(-Math.cos(a), .3, -Math.sin(a)); uv2.push(0, 0); } if (i) { const b = i * 2; idx.push(b - 2, b - 1, b, b, b - 1, b + 1); } } scene.add(new T.Mesh(geometry(pos, nor, uv2, idx), new T.MeshBasicMaterial({ color: c, side: T.DoubleSide, fog: false }))); }
  // 発馬機
  const gate = [], n = race.horses.length, pad = new T.MeshStandardMaterial({ color: "#1f6b43", roughness: .7 }), start = -race.distance; const put = (geo, m, dq, y, h) => { const a = P.at(start + dq, y), o = mesh(geo, m, true); o.position.set(a.x, h, a.z); o.rotation.y = a.yaw; scene.add(o); gate.push(o); };
  for (let i = 0; i <= n; i++) { const y = .9 + (i - .5) * 1.35; put(new T.BoxGeometry(3.1, 1.5, .10), pad, -2.0, y, 1.15); put(new T.BoxGeometry(.12, 2.9, .12), white, -.45, y, 1.45); if (i < n) for (const e of [-1, 1]) { put(new T.BoxGeometry(.62, 1.35, .05), pad, -.12, y + .675 + e * .62, 1.25); } }
  put(new T.BoxGeometry(.5, .55, 1.35 * n + .4), white, -.5, .9 + (n - 1) * .675, 3.05);
  return { board, live, gate, turf, wet, stand: { x: cx, z: z0 + 14, half: long / 2 } };
}

const loadGround = async () => { const [turf, sand, sandBump] = await Promise.all([texture("turf", true), texture("sand", true), texture("sand-normal")]); return { turf, sand, sandBump }; };
const loadTrees = async () => { const [trees, treesBump, cells] = await Promise.all([texture("trees", true), texture("trees-normal"), fetch("avatar/trees.json").then((r) => { if (!r.ok) throw new Error(`trees.json（${r.status}）`); return r.json(); })]); return { trees, treesBump, cells }; };
export const CAMERAS = { tv: "中継", rider: "騎手の目線", front: "正面", sky: "空から" };
export async function stage(canvas, race, looks, { onTick, sound = () => null } = {}) { // sound は、音を出すときだけ Sound を返す
  const phone = matchMedia("(max-width:700px)").matches, P = path(race), from = [26 * P.side, 46, 30], wet = ["重", "不良"].includes(race.going), damp = race.going === "稍重", [kit, land, wood, photo] = await Promise.all([loadAvatar(), loadGround(), loadTrees(), skyPhoto(wet ? "rain" : damp ? "cloudy" : "fine")]);
  const { gl, scene, dome, light } = studio(canvas, { shadow: phone ? 1536 : 3072, photo, from, sun: wet ? 1.0 : damp ? 2.3 : 3.2 }), camera = new T.PerspectiveCamera(30, 16 / 9, .15, 2000), herd = new Herd(kit, race.horses.length).addTo(scene), n = race.horses.length;
  scene.add(dome); scene.fog = new T.Fog(wet ? "#8b9191" : damp ? "#aab3b6" : "#bcd3df", 140, wet ? 620 : 980); const set = scenery(scene, P, race, { ...land, ...wood }, phone, from), grass = set.turf ? blades(P, phone ? 12000 : 52000, wet) : null; if (grass) scene.add(grass);
  const dust = new Dust(set.turf ? (wet ? "wetturf" : "turf") : set.wet > .5 ? "mud" : "dirt"), rnd = seeded(8); scene.add(dust.mesh); race.horses.forEach((h, i) => herd.dress(i, looks[i], h));
  const now = race.horses.map(() => ({ x: 0, y: 0, v: 0, ph: 0 })), eye = { q: -race.distance + 9, y: 9, h: 2.4, tq: -race.distance, ty: 5, th: 1.4, fov: 34 }; let game = null, t = 0, live = true, last = 0, playing = false, speed = 1, view = "tv", follow = null, order = [], shown = 0, slow = 1, level = 0, heavy = 0, count = 0, cut = true, done = false, closed = true, heard = 0;
  const read = (arr, i) => { const f = clamp(t / STEP, 0, game.steps - 1.001), a = Math.floor(f); return mix(arr[i][a], arr[i][a + 1], f - a); };
  const ear = V(0, 0, 0);
  // 着地した脚の音を鳴らす。早送りのときは、近くの馬だけにする
  function listen(i, before, after, v, real, out) { const H = herd.at[i]; ear.set(H.x, .6, H.z).applyMatrix4(camera.matrixWorldInverse); const far = ear.length(); if (speed > 1 && far > 16) return; for (const at of LANDING) { const c = crossed(before, after, at); if (c !== null) out.step(far, ear.x / far * 1.3, soft(v / 15), (1 - c) * real); } }
  function place(dt, real = 0) {
    const f = clamp(t / STEP, 1, game.steps - 1.001), a = Math.floor(f);
    for (let i = 0; i < n; i++) { const o = now[i], before = o.ph; o.x = read(game.x, i); o.y = read(game.y, i); o.v = (game.x[i][Math.min(game.steps - 1, a + 1)] - game.x[i][a - 1]) / (2 * STEP); o.ph = read(game.phase, i); const w = P.at(o.x - race.distance - 1.85, o.y), H = herd.at[i], slide = (game.y[i][Math.min(game.steps - 1, a + 1)] - game.y[i][a - 1]) / (2 * STEP) / Math.max(4, o.v); H.x = w.x; H.z = w.z; H.yaw = w.yaw - P.side * -slide * .8 * (t > 1 ? 1 : 0); H.phase = o.ph; H.amp = soft((o.v - .2) / 7); H.roll = -P.side * .075 * w.bend * soft(o.v / 14);
      if (dt > 0 && sound()) listen(i, before, o.ph, o.v, real, sound());
      if (dt > 0 && o.v > 6) for (const at of [.19, .315, .545, .69]) { const p0 = (before - at) % 1, p1 = (o.ph - at) % 1; if (p1 < p0 && o.ph > before) { const c = Math.cos(w.yaw), s = -Math.sin(w.yaw), back = at < .4 ? -1.15 : -.2; dust.kick(w.x + c * back, w.z + s * back, c, s, rnd, soft(o.v / 15)); } } }
    order = now.map((_, i) => i).sort((p, q) => (t >= game.finish[p] || t >= game.finish[q] ? game.finish[p] - game.finish[q] : now[q].x - now[p].x));
  }
  function shoot(dt) {
    const lead = now[order[0]], D = race.distance, left = D - lead.x, me = follow == null ? null : now[follow], tall = camera.aspect < 1, pack = order.filter((i) => lead.x - now[i].x < 18), tail = Math.min(...pack.map((i) => now[i].x)), midY = pack.reduce((s, i) => s + now[i].y, 0) / pack.length; let k;
    const winner = now[game.order[0]], after = t - game.total;
    if (view === "rider") { const i = follow ?? race.star ?? order[0], o = now[i], c = Math.cos(o.ph * 6.283 + 1), a = P.at(o.x - D - 1.85 + .52, o.y), b = P.at(o.x - D + 6, o.y); camera.position.set(a.x, 2.44 + .035 * c, a.z); camera.up.set(0, 1, 0); camera.lookAt(b.x, .72 + .05 * c, b.z); camera.fov = tall ? 78 : 68; camera.updateProjectionMatrix(); cut = true; return; }
    if (view === "sky") { const c = me ? me.x : (lead.x + tail) / 2; k = { q: c - 13, y: 13, h: tall ? 34 : 24, tq: c + 2, ty: 5, th: 0, fov: 38 }; }
    else if (view === "front") { const c = me ? me : lead; k = { q: c.x + 12.5, y: c.y + 2.6, h: 2.3, tq: c.x - 5, ty: me ? c.y : midY * .6 + c.y * .4, th: 1.45, fov: tall ? 50 : 34 }; }
    else if (after > .5) { const c = me ?? winner; k = { q: c.x + 5.5, y: c.y + 7.5, h: 1.9, tq: c.x - .4, ty: c.y, th: 1.35, fov: tall ? 46 : 30 }; }
    else if (me) k = { q: me.x + 2.2, y: me.y + 11, h: 2.6, tq: me.x - .6, ty: me.y, th: 1.3, fov: tall ? 44 : 32 };
    else if (lead.x < 26) { const c = Math.max(3, lead.x); k = { q: c + 9, y: Math.min(P.width - 1, n * 1.35 + 4), h: 3.0, tq: c - 3.5, ty: n * .62, th: 1.2, fov: tall ? 58 : 40 }; }
    else { const span = clamp(lead.x - tail + 7, 13, 23), home = soft((420 - left) / 160), c = lead.x + 2.4 - span / 2, top = Math.max(...pack.map((i) => now[i].y)), y = clamp(midY + span * .75, top + 5.5, P.width - .8), dist = y - midY, fov = clamp(2 * Math.atan(span / Math.min(1.9, camera.aspect * (tall ? 1.6 : 1)) / 2 / dist) * 180 / Math.PI, 24, 62); k = { q: c + mix(2.4, 5.5, home), y, h: mix(3.8, 2.5, home) * (.7 + dist / 50), tq: c, ty: midY, th: 2.15, fov }; }
    k.q -= D; k.tq -= D; const e = cut ? 1 : 1 - Math.exp(-dt * 2.6), base = (lead.x - D) - (eye.lead ?? lead.x - D); eye.lead = lead.x - D; eye.q += base; eye.tq += base; for (const p in k) eye[p] = mix(eye[p], k[p], e); cut = false;
    const a = P.at(eye.q, eye.y), b = P.at(eye.tq, eye.ty); camera.position.set(a.x, Math.max(.5, eye.h), a.z); camera.up.set(0, 1, 0); camera.lookAt(b.x, eye.th, b.z); if (Math.abs(camera.fov - eye.fov) > .01) { camera.fov = eye.fov; camera.updateProjectionMatrix(); }
  }
  function screenUp() { const c = set.board.getContext("2d"), w = 1024, h = 448; c.fillStyle = "#0a1410"; c.fillRect(0, 0, w, h); c.fillStyle = "#fff"; c.font = '700 56px Head,"Hiragino Sans",sans-serif'; c.fillText(race.title, 40, 84); c.textAlign = "right"; c.font = "600 84px Num,sans-serif"; const left = Math.max(0, race.distance - now[order[0]].x); c.fillText(left > 0 ? `${Math.ceil(left / 10) * 10}m` : "GOAL", w - 40, 94); order.slice(0, 5).forEach((i, k) => { const x = 40 + k * 192, H = race.horses[i]; c.fillStyle = CAPS[H.frame]; c.fillRect(x, 150, 172, 172); c.fillStyle = [1, 5, 7, 8].includes(H.frame) ? "#111" : "#fff"; c.textAlign = "center"; c.font = "600 150px Num,sans-serif"; c.fillText(H.no, x + 86, 288); c.fillStyle = "#cfd8d2"; c.font = '400 26px "Hiragino Sans",sans-serif'; c.fillText(H.name, x + 86, 372, 176); }); c.textAlign = "left"; set.live.needsUpdate = true; }
  const point = V(0, 0, 0), tag = (i) => { const H = herd.at[i]; point.set(H.x, 2.75, H.z).project(camera); return point.z < 1 && Math.abs(point.x) < 1.05 && Math.abs(point.y) < 1.05 ? [(point.x + 1) / 2 * canvas.clientWidth, (1 - point.y) / 2 * canvas.clientHeight] : null; };
  function frame(ms) {
    if (!live) return; if (!canvas.isConnected) return stop(); requestAnimationFrame(frame); const gap = ms - last, real = Math.min(.1, gap / 1000 || 0); last = ms; if (!game) return;
    if (gap < 150) { heavy += gap; if (++count === 45) { if (heavy / count > 25 && level < 3) level++; heavy = count = 0; } } // 描画が追いつかない端末では、細かさを1段ずつ落とす
    const d = game.total - t; slow = view !== "rider" && d < .55 && d > -.45 && speed === 1 ? .35 : 1; const dt = playing ? real * speed * slow : 0; t = Math.min(game.end, t + dt); place(dt, real); if (dt > 0 && closed) { closed = false; sound()?.gate(); } fitCanvas(gl, camera, canvas, [phone ? 1.75 : 2, 1.4, 1, .75][level]); shoot(real); dust.step(dt); set.gate.forEach((g) => (g.visible = now[order[0]].x < 170));
    const c = P.at(eye.tq, eye.ty); light.target.position.set(c.x, 0, c.z); light.position.set(c.x + from[0], from[1], c.z + from[2]); const R = view === "sky" ? 30 : 21; Object.assign(light.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 5, far: 120 }); light.shadow.camera.updateProjectionMatrix(); dome.position.copy(camera.position);
    if (grass) { grass.userData.uTime.value = ms / 1000; const g = view === "rider" ? P.at(now[follow ?? race.star ?? order[0]].x - race.distance + 9, 6) : view === "front" ? P.at(eye.tq + 7, eye.ty) : c; grass.userData.uAt.value.set(g.x, 0, g.z); }
    herd.update(ms / 1000, camera.position, { near: phone ? 9 : 15, mid: phone ? 34 : 70, most: Math.max(0, (phone ? 2 : 6) - level * 2) }); if (grass) grass.geometry.instanceCount = grass.userData.count >> level; if (ms - shown > 200) { shown = ms; screenUp(); }
    if (ms - heard > 100) { heard = ms; const s = set.stand, p = camera.position; playing ? sound()?.crowd(cheer({ t, left: Math.max(0, race.distance - now[order[0]].x), total: game.total }), Math.hypot(Math.max(0, Math.abs(p.x - s.x) - s.half), p.z - s.z)) : sound()?.hush(); }
    gl.render(scene, camera); if (!done && t >= game.end) { done = true; playing = false; } onTick?.({ t, order, left: Math.max(0, race.distance - now[order[0]].x), playing, done, finished: t >= game.total + game.last, tag });
  }
  const stop = () => { live = false; sound()?.hush(); gl.dispose(); gl.forceContextLoss(); };
  requestAnimationFrame(frame);
  return { start(g) { game = g; t = 0; closed = true; done = false; playing = true; cut = true; eye.lead = undefined; now.forEach((o) => (o.ph = 0)); }, play(on) { playing = on; if (on && done) this.start(game); }, speed(v) { speed = v; }, view(v) { view = v; cut = true; }, follow(i) { follow = i; }, seek(v) { t = clamp(v, 0, game.end); done = false; cut = true; }, dress(i, look) { herd.dress(i, look, race.horses[i]); }, stop, debug: { gl, camera, scene } };
}

// 1頭ずつの絵をまとめて撮り、画面の canvas に写す。shots: [{ canvas, look, info, race, phase }]
export async function photograph(shots) {
  if (!shots.length) return; const from = [14, 24, 16], [kit, maps, photo] = await Promise.all([loadAvatar(), loadGround(), skyPhoto("fine")]), src = document.createElement("canvas"); Object.defineProperties(src, { clientWidth: { value: 640 }, clientHeight: { value: 360 } }); const { gl, scene, dome, light } = studio(src, { shadow: 1024, photo, from }), camera = new T.PerspectiveCamera(27, 16 / 9, .1, 2000), herd = new Herd(kit, 1).addTo(scene);
  gl.setPixelRatio(1); gl.setSize(1280, 720, false); dome.material.uniforms.uTurn.value -= .8; dome.material.uniforms.uLift.value = .16; scene.add(dome); // 小さな絵では、青空の多い所を写す
  scene.fog = new T.Fog("#c3d8e2", 60, 420); light.position.set(...from); Object.assign(light.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 5, far: 60 });
  const P = path({ course: "東京", surface: "芝", distance: 2400 }), floor = {}; for (const [k, map, turf, bump] of [["芝", maps.turf, true], ["ダート", maps.sand, false, maps.sandBump]]) { floor[k] = mesh(new T.PlaneGeometry(900, 900), ground(map, { turf, wet: 0, bump })); const uv = floor[k].geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 900, uv.getY(i) * 900 + 60); floor[k].rotation.x = -Math.PI / 2; scene.add(floor[k]); }
  const white = new T.MeshStandardMaterial({ color: "#f3f4f1", roughness: .45 }), rail = mesh(new T.BoxGeometry(300, .1, .1), white, true); rail.position.set(0, 1.12, -4); scene.add(rail); for (let i = -20; i <= 20; i++) { const b = mesh(new T.CylinderGeometry(.03, .035, 1.12, 8), white, true); b.position.set(i * 3 + 1, .56, -4); scene.add(b); } const grass = blades({ ...P, side: 1, straight: 999, after: 999, R: 6, width: 30 }, 16000, false); scene.add(grass);
  for (const { canvas, look, info, race, phase } of shots) { const h = herd.at[0]; h.phase = phase; h.amp = 1; floor.芝.visible = grass.visible = race.surface === "芝"; floor.ダート.visible = race.surface !== "芝"; herd.dress(0, look, info); camera.position.set(1.9, 1.25, 6.6); camera.lookAt(.12, 1.22, 0); dome.position.copy(camera.position); herd.update(phase * 9, camera.position, { near: 99 }); gl.render(scene, camera);
    const r = Math.min(2, devicePixelRatio || 1), w = canvas.width = canvas.clientWidth * r, H = canvas.height = canvas.clientHeight * r; if (w && H) { const k = Math.max(w / 1280, H / 720); canvas.getContext("2d").drawImage(src, (w - 1280 * k) / 2, (H - 720 * k) / 2, 1280 * k, 720 * k); } await new Promise((ok) => setTimeout(ok)); }
  gl.dispose(); gl.forceContextLoss();
}
