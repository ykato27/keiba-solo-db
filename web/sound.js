// レースの音。録音は使わず、蹄・歓声・ゲートの波形をすべて計算で作る。
import { seeded } from "./sim.js";

export const LANDING = [0, .125, .345, .49]; // 脚が着地する位相（avatar/gait.py と同じ。左後→右後→左前→右前）
// 位相が a から b へ進む間に at を通ったか。通っていれば、通ってからの割合（0=いま、1=区間の始め）を返す
export function crossed(a, b, at) { const n = Math.floor(b - at); return b > a && n > Math.floor(a - at) ? (b - at - n) / (b - a) : null; }
export const groundOf = (surface, going) => `${surface === "芝" ? "turf" : "dirt"}${["重", "不良"].includes(going) ? "wet" : ""}`;

// 帯域を通すフィルター。回数を重ねるほど切れがよくなる
function band(x, rate, freq, q, loop) {
  const w = 2 * Math.PI * freq / rate, a = Math.sin(w) / (2 * q), k = 1 + a, y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let pass = loop ? 0 : 1; pass < 2; pass++) for (let i = 0; i < x.length; i++) { const v = (a * x[i] - a * x2 + 2 * Math.cos(w) * y1 - (1 - a) * y2) / k; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; } // 繰り返す音は2周させ、つなぎ目をなくす
  return y;
}
const noise = (n, r) => Float32Array.from({ length: n }, () => r() * 2 - 1), level = (x, top) => { let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); return m ? x.map((v) => v / m * top) : x; };

// 蹄が地面を打つ音。低い「ドッ」に、小さなスピーカーでも聞こえる中音の当たり（knock）を足し、芝は柔らかい擦れ、砂は粗いざらつき、濡れた馬場は水気を重ねる
const HOOF = { turf: { low: 92, body: .6, knock: .9, freq: 520, q: .7, grit: .75, tail: .030, len: .20 }, turfwet: { low: 78, body: .6, knock: .6, freq: 1100, q: .6, grit: .75, tail: .050, len: .26 }, dirt: { low: 108, body: .5, knock: .8, freq: 950, q: .7, grit: .8, tail: .026, len: .18 }, dirtwet: { low: 86, body: .55, knock: .65, freq: 1900, q: .6, grit: .9, tail: .055, len: .26 } };
export function hoofWave(kind, rate, r) {
  const k = HOOF[kind], n = Math.round(rate * k.len), f = k.low * (.88 + .24 * r()), rub = level(band(noise(n, r), rate, k.freq * (.85 + .3 * r()), k.q), 1), out = new Float32Array(n); let ph = 0;
  for (let i = 0; i < n; i++) { const t = i / rate, end = Math.min(1, (n - i) / (rate * .02)), hit = k.knock * Math.sin(2 * Math.PI * f * 3.4 * t + 4 * Math.exp(-t / .006)) * Math.exp(-t / .020); ph += 2 * Math.PI * f * (1 + 1.3 * Math.exp(-t / .010)) / rate; out[i] = end * Math.min(1, t / .0015) * Math.tanh(1.5 * (k.body * Math.sin(ph) * Math.exp(-t / .034) + hit + k.grit * rub[i] * Math.exp(-t / k.tail))); }
  return level(out, .9);
}
// 歓声。大勢の声（高さと長さがばらばらな声）と、ざわめきを重ねる。つなぎ目なく繰り返せる
export function crowdWave(rate, r, seconds = 8, voices = 150) {
  const n = Math.round(rate * seconds), voice = new Float32Array(n);
  for (let v = 0; v < voices; v++) { const f = 115 * 3.6 ** r(), long = Math.round(rate * (.5 + 1.5 * r())), at = Math.floor(r() * n), amp = .3 + .7 * r(), bend = .10 + .30 * r(), shake = 4 + 3 * r(); let ph = r();
    for (let i = 0; i < long; i++) { const u = i / long; ph += f * (1 + bend * Math.sin(Math.PI * u) + .025 * Math.sin(2 * Math.PI * shake * i / rate)) / rate; voice[(at + i) % n] += amp * Math.sin(Math.PI * u) ** 1.5 * (2 * (ph % 1) - 1); } }
  const air = noise(n, r), sum = new Float32Array(n), mix = (x, g) => { const y = level(x, 1); for (let i = 0; i < n; i++) sum[i] += y[i] * g; };
  mix(band(voice, rate, 620, 1.6, true), 1); mix(band(voice, rate, 1150, 2, true), .7); mix(band(voice, rate, 2500, 2.5, true), .3); mix(band(air, rate, 700, .7, true), .55); mix(band(air, rate, 1900, .8, true), .22);
  return level(sum, .9);
}
// ゲートが開く音。金属の「ガシャン」と、扉の重い響き
export function gateWave(rate, r) {
  const n = Math.round(rate * .9), out = new Float32Array(n), scrape = level(band(noise(n, r), rate, 2600, .7), 1), tones = Array.from({ length: 9 }, () => [330 * (1 + 7 * r() ** 1.4), .05 + .20 * r(), .4 + .6 * r()]);
  for (const [at, g] of [[0, 1], [.055, .7], [.13, .35]]) for (let i = Math.round(at * rate); i < n; i++) { const t = i / rate - at, on = Math.min(1, t / .001); out[i] += g * on * (.8 * scrape[i] * Math.exp(-t / .035) + .9 * Math.sin(2 * Math.PI * 78 * t) * Math.exp(-t / .07) + tones.reduce((s, [f, d, a]) => s + a * Math.sin(2 * Math.PI * f * t) * Math.exp(-t / d), 0) * .16); }
  for (let i = 0; i < n; i++) out[i] *= Math.min(1, (n - i) / (rate * .05)); return level(out, .9);
}

// 歓声の盛り上がり（0〜1）。スタートで一度わき、直線で高まり、ゴールのあとに静まる
export function cheer({ t, left, total }) {
  if (t > total) return .30 + .70 * Math.exp(-(t - total) / 3.2);
  return Math.max(.10 + .32 * Math.exp(-t / 3), left < 650 ? .10 + .90 * ((650 - left) / 650) ** 1.6 : 0);
}

// つまみの位置を音の大きさに直す。耳の感じ方に合わせ、小さい側を細かく変えられるようにする
export const loudness = (v) => (Math.min(100, Math.max(0, v)) / 100) ** 1.6;

export const UNDER = .20; // 実況の間の、歓声と蹄の音の大きさ

export class Sound {
  constructor(ctx, now = () => ctx.currentTime) {
    this.ctx = ctx; this.now = now; this.busy = []; this.kind = "turf"; this.r = seeded(21); const G = (v, to) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -14; limit.ratio.value = 6; limit.attack.value = .004; limit.release.value = .16; this.out = G(1, ctx.destination); limit.connect(this.out); this.duck = G(1, limit); this.master = G(.7, this.duck);
    this.sides = [-.8, -.4, 0, .4, .8].map((v) => { const p = ctx.createStereoPanner(); p.pan.value = v; p.connect(this.master); return p; });
    this.hoofs = Object.fromEntries(Object.keys(HOOF).map((k) => [k, Array.from({ length: 6 }, () => this.buffer(hoofWave(k, 44100, this.r), 44100))])); this.clang = this.buffer(gateWave(44100, this.r), 44100);
    const loop = this.buffer(crowdWave(22050, this.r), 22050); this.tone = ctx.createBiquadFilter(); this.tone.type = "lowpass"; this.tone.frequency.value = 900; this.roar = G(0, this.master); this.tone.connect(this.roar);
    for (const [pan, at] of [[-.7, 0], [.7, 3.7]]) { const s = ctx.createBufferSource(), p = ctx.createStereoPanner(); s.buffer = loop; s.loop = true; p.pan.value = pan; s.connect(p); p.connect(this.tone); s.start(0, at); }
  }
  buffer(x, rate) { const b = this.ctx.createBuffer(1, x.length, rate); b.copyToChannel(x, 0); return b; }
  play(buffer, gain, pan, at, pitch = 1) { const s = this.ctx.createBufferSource(), g = this.ctx.createGain(); s.buffer = buffer; s.playbackRate.value = pitch; g.gain.value = gain; s.connect(g); g.connect(this.sides[Math.round((Math.min(1, Math.max(-1, pan)) + 1) * 2)]); s.start(at); return at + buffer.duration / pitch; }
  // 1歩ぶん。far はカメラからの距離（m）、power は走る速さ（0〜1）、wait は鳴らすまでの秒数
  step(far, pan, power, wait) {
    const gain = .62 * power / (1 + (Math.max(4.5, far) / 5.5) ** 1.7), now = this.now(); if (gain < .006) return false; this.busy = this.busy.filter((v) => v > now); if (this.busy.length > 56) return false; // 同時に鳴らす数を抑える
    const list = this.hoofs[this.kind]; this.busy.push(this.play(list[Math.floor(this.r() * list.length)], gain * (.75 + .5 * this.r()), pan, now + wait, .92 + .16 * this.r())); return true;
  }
  gate(far = 12) { this.play(this.clang, .95 / (1 + (far / 22) ** 1.5), 0, this.now()); }
  // heat は盛り上がり、far はスタンドまでの距離（m）
  crowd(heat, far) { const near = Math.min(1, Math.max(.10, 1.12 - far / 400)), v = heat * near, t = this.now(); this.roar.gain.setTargetAtTime(.66 * v ** 1.3, t, .25); this.tone.frequency.setTargetAtTime(700 + 5200 * v, t, .3); }
  // 音量（0〜100）。割れを抑えたあとで下げるので、100にしても割れない
  volume(v) { this.out.gain.setTargetAtTime(loudness(v), this.now(), .03); }
  // 実況が話している間は、ほかの音を下げる（約14dB）。話し終わってもすぐには戻さず、次の文までの短い間に音が上下しないようにする
  under(on) { const t = this.now(), g = this.duck.gain; g.cancelScheduledValues(t); g.setTargetAtTime(on ? UNDER : 1, t + (on ? 0 : .35), on ? .06 : .45); }
  hush() { this.roar.gain.setTargetAtTime(0, this.now(), .08); }
}
