// 仕上げ。明るさの幅を保ったまま描いてから、まぶしい所のにじみと周辺の落ち込みを加え、最後に1回だけ画面用の明るさへ直す。
import * as T from "./vendor/three.js";
const QUAD = "varying vec2 q; void main(){ q = uv; gl_Position = vec4(position.xy, 0., 1.); }";
export class Film {
  constructor(gl, { samples = 4, exposure = 1 } = {}) {
    this.gl = gl; const rt = (o = {}) => new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, ...o }); this.main = rt({ samples, depthBuffer: true }); this.a = rt({ depthBuffer: false }); this.b = rt({ depthBuffer: false });
    const m = (fragmentShader, uniforms) => new T.ShaderMaterial({ vertexShader: QUAD, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
    this.bright = m("varying vec2 q; uniform sampler2D t; uniform vec2 p; void main(){ vec3 c = vec3(0.); for (int i = 0; i < 4; i++) c += min(texture2D(t, q + p * (vec2(i & 1, i >> 1) - .5) * 2.).rgb, vec3(6.)); c *= .25; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(.85, 2.2, l), 1.); }", { t: { value: null }, p: { value: new T.Vector2() } });
    this.blur = m("varying vec2 q; uniform sampler2D t; uniform vec2 p; void main(){ vec3 c = texture2D(t, q).rgb * .204; c += (texture2D(t, q + p * 1.41).rgb + texture2D(t, q - p * 1.41).rgb) * .304 + (texture2D(t, q + p * 3.29).rgb + texture2D(t, q - p * 3.29).rgb) * .094; gl_FragColor = vec4(c, 1.); }", { t: { value: null }, p: { value: new T.Vector2() } });
    // 色を保つ明るさの変換（Khronos PBR Neutral）。勝負服と帽子の色が、白っぽく変わらない
    this.last = m(`varying vec2 q; uniform sampler2D t, g; uniform vec2 p; uniform float uExp, uTime; float h(vec2 v){ return fract(sin(dot(v, vec2(12.9898, 78.233))) * 43758.5453); }
      vec3 neutral(vec3 c){ float s = .8 - .04, d = .15, x = min(c.r, min(c.g, c.b)), o = x < .08 ? x - 6.25 * x * x : .04; c -= o; float k = max(c.r, max(c.g, c.b)); if (k < s) return c; float e = 1. - s, n = 1. - e * e / (k + e - s); c *= n / k; float f = 1. - 1. / (d * (k - n) + 1.); return mix(c, vec3(n), f); }
      void main(){ vec3 c = texture2D(t, q).rgb, a = (texture2D(t, q + vec2(p.x, 0.)).rgb + texture2D(t, q - vec2(p.x, 0.)).rgb + texture2D(t, q + vec2(0., p.y)).rgb + texture2D(t, q - vec2(0., p.y)).rgb) * .25; c = max(c + (c - min(a, vec3(3.))) * .22, 0.); c += texture2D(g, q).rgb * .16; vec2 v = q - .5; c *= uExp * (1. - .34 * dot(v, v)); c = neutral(c); c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, 1.06); c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c)); c += (h(q * 913. + uTime) - .5) * .010; gl_FragColor = vec4(c, 1.); }`, { t: { value: null }, g: { value: this.a.texture }, p: { value: new T.Vector2() }, uExp: { value: exposure }, uTime: { value: 0 } });
    this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.last); this.quad.frustumCulled = false; this.scene = new T.Scene(); this.scene.add(this.quad);
  }
  size(w, h) { if (this.w === w && this.h === h) return; this.w = w; this.h = h; this.main.setSize(w, h); const a = Math.max(4, w >> 2), b = Math.max(4, h >> 2); this.a.setSize(a, b); this.b.setSize(a, b); }
  pass(mat, from, to, x, y) { mat.uniforms.t.value = from; mat.uniforms.p.value.set(x, y); this.quad.material = mat; this.gl.setRenderTarget(to); this.gl.render(this.scene, this.cam); }
  render(scene, camera, time = 0) {
    const { gl, a, b, w, h } = this; gl.setRenderTarget(this.main); gl.render(scene, camera); const aw = a.width, ah = a.height;
    this.pass(this.bright, this.main.texture, a, 1 / w, 1 / h); for (const s of [1, 2.4]) { this.pass(this.blur, a.texture, b, s / aw, 0); this.pass(this.blur, b.texture, a, 0, s / ah); }
    this.last.uniforms.uTime.value = time % 10; this.pass(this.last, this.main.texture, null, 1 / w, 1 / h);
  }
  dispose() { for (const t of [this.main, this.a, this.b]) t.dispose(); }
}
// 空の写真。明るさを、描画と同じ尺度へ戻してから使う
export function skyDome(photo, turn, { gain = 1.25, lift = 0, warm = 0, ridge, haze } = {}) {
  const o = new T.Mesh(new T.SphereGeometry(900, 32, 20), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, depthTest: false, fog: false, toneMapped: false, uniforms: { uSky: { value: photo }, uTurn: { value: turn }, uGain: { value: gain }, uLift: { value: lift }, uWarm: { value: warm }, uRidge: { value: ridge }, uHaze: { value: haze } }, vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `varying vec3 d; uniform sampler2D uSky, uRidge; uniform float uTurn, uGain, uLift, uWarm; uniform vec3 uHaze; float hs(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); } float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + 1.), f.x), f.y); }
      void main(){ vec3 v = normalize(d); float u = max(asin(v.y), 0.) / 1.5707963; vec3 c = pow(texture2D(uSky, vec2((atan(v.z, v.x) - uTurn) / 6.2831853 + .5, u * .93 + .035 + uLift)).rgb, vec3(2.2)); float s = max(0., cos(atan(v.z, v.x) - uTurn)); c = mix(c, c * vec3(1.18, .98, .74), uWarm * exp(-u * 5.) * (.45 + .55 * s)); c *= uGain;
        // 山並み。x=東、z=南。遠いほど空気の色に近づく
        float az = fract(atan(v.x, -v.z) / 6.2831853 + 1.), e = asin(v.y), x = az * float(textureSize(uRidge, 0).x); int n = textureSize(uRidge, 0).x, i = int(x); vec3 h = mix(texelFetch(uRidge, ivec2(i % n, 0), 0).rgb, texelFetch(uRidge, ivec2((i + 1) % n, 0), 0).rgb, fract(x)); h.x += .0012 * (vn(vec2(az * 1400., 1.)) + .5 * vn(vec2(az * 3700., 2.))) * step(.004, h.x);
        float w = fwidth(e) + 1e-5; vec3 on = smoothstep(-w, w, h - e), far = mix(vec3(.16, .24, .36), uHaze, .66), mid = mix(vec3(.08, .13, .13), uHaze, .46), near = mix(vec3(.045, .075, .028), uHaze, .24) * (.8 + .4 * vn(vec2(az * 900., e * 500.)));
        c = mix(c, far, on.z); c = mix(c, mid, on.y); c = mix(c, near, on.x); if (e < 0.) c = mix(near, uHaze, .4); gl_FragColor = vec4(c, 1.); }` })); o.renderOrder = -10; o.frustumCulled = false; return o;
}
