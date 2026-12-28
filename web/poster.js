// 一覧と馬の詳細に出す、1頭ずつの絵を撮る。
import * as T from "./vendor/three.js";
import { loadAvatar, Herd, studio, texture, skyPhoto } from "./avatar.js";
import { seeded } from "./sim.js";
import { V, mesh } from "./world.js";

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

const loadGround = async () => { const [turf, sand, sandBump] = await Promise.all([texture("turf", true), texture("sand", true), texture("sand-normal")]); return { turf, sand, sandBump }; };
// 1頭ずつの絵をまとめて撮り、画面の canvas に写す。shots: [{ canvas, look, info, race, phase }]
export async function photograph(shots) {
  if (!shots.length) return; const from = [14, 24, 16], [kit, maps, photo] = await Promise.all([loadAvatar(), loadGround(), skyPhoto("fine")]), src = document.createElement("canvas"); Object.defineProperties(src, { clientWidth: { value: 640 }, clientHeight: { value: 360 } }); const { gl, scene, dome, light } = studio(src, { shadow: 1024, photo, from }), camera = new T.PerspectiveCamera(27, 16 / 9, .1, 2000), herd = new Herd(kit, 1).addTo(scene);
  gl.setPixelRatio(1); gl.setSize(1280, 720, false); dome.material.uniforms.uTurn.value -= .8; dome.material.uniforms.uLift.value = .16; scene.add(dome); // 小さな絵では、青空の多い所を写す
  scene.fog = new T.Fog("#c3d8e2", 60, 420); light.position.set(...from); Object.assign(light.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 5, far: 60 });
  const floor = {}; for (const [k, map, turf, bump] of [["芝", maps.turf, true], ["ダート", maps.sand, false, maps.sandBump]]) { floor[k] = mesh(new T.PlaneGeometry(900, 900), ground(map, { turf, wet: 0, bump })); const uv = floor[k].geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 900, uv.getY(i) * 900 + 60); floor[k].rotation.x = -Math.PI / 2; scene.add(floor[k]); }
  const white = new T.MeshStandardMaterial({ color: "#f3f4f1", roughness: .45 }), teal = new T.MeshStandardMaterial({ color: "#2f9a86", roughness: .55 }), rail = mesh(new T.CylinderGeometry(.08, .08, 300, 10).rotateZ(Math.PI / 2), white, true); rail.position.set(0, 1.12, -4); scene.add(rail); for (let i = -30; i <= 30; i++) { const b = mesh(new T.CylinderGeometry(.034, .040, 1.06, 8), teal, true); b.position.set(i * 2 + 1, .53, -4); scene.add(b); } const grass = blades({ side: 1, straight: 999, after: 999, R: 6, width: 30 }, 16000, false); scene.add(grass);
  for (const { canvas, look, info, race, phase } of shots) { const h = herd.at[0]; h.phase = phase; h.amp = 1; floor.芝.visible = grass.visible = race.surface === "芝"; floor.ダート.visible = race.surface !== "芝"; herd.dress(0, look, info); camera.position.set(1.9, 1.25, 6.6); camera.lookAt(.12, 1.22, 0); dome.position.copy(camera.position); herd.update(phase * 9, camera.position, { near: 99 }); gl.render(scene, camera);
    const r = Math.min(2, devicePixelRatio || 1), w = canvas.width = canvas.clientWidth * r, H = canvas.height = canvas.clientHeight * r; if (w && H) { const k = Math.max(w / 1280, H / 720); canvas.getContext("2d").drawImage(src, (w - 1280 * k) / 2, (H - 720 * k) / 2, 1280 * k, 720 * k); } await new Promise((ok) => setTimeout(ok)); }
  gl.dispose(); gl.forceContextLoss();
}
