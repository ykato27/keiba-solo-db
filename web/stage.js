// 馬の絵。馬の詳細では走る1頭を、名レース一覧では止めた1頭を描く。
const CAPS = ["", "#fff", "#1b1b1b", "#d8292f", "#1f5fc4", "#f6d32d", "#0f8038", "#f08a24", "#f6a5c3"], INK = ["", "#111", "#fff", "#fff", "#fff", "#111", "#fff", "#111", "#111"];
const COATS = [["#6b3d22", "#1d120c"], ["#8a4b25", "#7a3f1d"], ["#4a2b1b", "#140d09"], ["#2b211d", "#0f0b09"], ["#b9b7b2", "#77746f"], ["#74421f", "#24140b"]];
const SILKS = [["#e23b3b", "#fff"], ["#2557c7", "#ffd23e"], ["#111", "#ff5fa2"], ["#ffcf24", "#1a1a1a"], ["#0b8a5a", "#fff"], ["#fff", "#d8292f"], ["#7a3fc0", "#fff"], ["#35b4e6", "#13306b"], ["#ff7d2e", "#12264f"]];
const code = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7), calm = matchMedia("(prefers-reduced-motion:reduce)");

function leg(c, x, y, phase, front, run, tint) {
  const swing = run ? Math.sin(phase) * (front ? .8 : .75) + (front ? .12 : -.08) : 0, bend = run ? Math.max(0, Math.cos(phase)) * 1.25 : 0, up = .3, low = .3;
  const kx = x + Math.sin(swing) * up, ky = y + Math.cos(swing) * up, a = swing - bend * (front ? 1 : .8), fx = kx + Math.sin(a) * low, fy = ky + Math.cos(a) * low;
  c.strokeStyle = tint; c.lineWidth = .105; c.beginPath(); c.moveTo(x, y); c.lineTo(kx, ky); c.stroke(); c.lineWidth = .06; c.beginPath(); c.moveTo(kx, ky); c.lineTo(fx, fy); c.stroke();
  c.lineWidth = .075; c.beginPath(); c.moveTo(fx, fy); c.lineTo(fx + .05 * Math.cos(a), fy - .05 * Math.sin(a) + .01); c.stroke();
}
// 右向きの馬と騎手。(x, y) は足もと、s は大きさ、phase は脚の動き
export function horse(c, x, y, s, phase, h, run = true) {
  const id = code(h.name), [coat, dark] = COATS[id % COATS.length], [silk, trim] = SILKS[(id >>> 4) % SILKS.length], bob = run ? Math.sin(phase * 1 + .6) * .03 : 0, nod = run ? Math.sin(phase + 1.2) * .05 : 0;
  c.save(); c.translate(x, y); c.scale(s, s); c.lineCap = "round"; c.lineJoin = "round";
  c.fillStyle = "#00000030"; c.beginPath(); c.ellipse(.05, .01, .62, .07, 0, 0, 7); c.fill();
  c.translate(0, bob);
  leg(c, -.36, -.62, phase + 3.6, false, run, dark); leg(c, .32, -.6, phase + .7, true, run, dark);
  c.strokeStyle = dark; c.lineWidth = .1; c.beginPath(); c.moveTo(-.48, -.8); run ? c.bezierCurveTo(-.7, -.92 + nod, -.8, -.76 - nod, -.96, -.72 + nod) : c.bezierCurveTo(-.6, -.75, -.58, -.55, -.6, -.4); c.stroke();
  c.save(); c.translate(.3, -.85); c.rotate(run ? .2 + nod : 0); c.translate(-.3, .85); // 首と頭
  c.fillStyle = coat; c.beginPath(); c.moveTo(.08, -.86); c.bezierCurveTo(.3, -.95, .4, -1.16, .56, -1.28); c.lineTo(.6, -1.4); c.lineTo(.67, -1.29); c.bezierCurveTo(.78, -1.22, .88, -1.1, .95, -1); c.bezierCurveTo(.96, -.93, .88, -.91, .83, -.94); c.bezierCurveTo(.76, -1, .7, -1.02, .64, -1.02); c.bezierCurveTo(.58, -.9, .54, -.8, .46, -.62); c.closePath(); c.fill();
  c.strokeStyle = dark; c.lineWidth = .06; c.beginPath(); c.moveTo(.16, -.92); c.quadraticCurveTo(.36, -1.04, .55, -1.3); c.stroke();
  c.fillStyle = "#0b0705"; c.beginPath(); c.arc(.7, -1.17, .022, 0, 7); c.fill(); c.strokeStyle = "#f3e9d8"; c.lineWidth = .022; c.beginPath(); c.moveTo(.8, -1.13); c.lineTo(.77, -.97); c.moveTo(.79, -1.05); c.lineTo(.3, -1); c.stroke(); c.restore();
  c.fillStyle = coat; c.beginPath(); c.moveTo(-.51, -.72); c.bezierCurveTo(-.52, -.92, -.3, -.94, -.1, -.87); c.bezierCurveTo(.06, -.84, .2, -.92, .34, -.9); c.bezierCurveTo(.52, -.84, .5, -.62, .38, -.55); c.bezierCurveTo(.24, -.5, .1, -.5, -.06, -.52); c.bezierCurveTo(-.2, -.56, -.26, -.54, -.36, -.5); c.bezierCurveTo(-.48, -.52, -.52, -.62, -.51, -.72); c.fill();
  c.fillStyle = "#ffffff18"; c.beginPath(); c.ellipse(-.3, -.8, .16, .06, .1, 0, 7); c.fill();
  leg(c, -.36, -.6, phase + 3, false, run, coat); leg(c, .33, -.58, phase, true, run, coat);
  c.fillStyle = CAPS[h.frame]; c.strokeStyle = "#0004"; c.lineWidth = .012; c.beginPath(); c.rect(-.2, -.89, .26, .24); c.fill(); c.stroke(); // ゼッケン
  c.save(); c.fillStyle = INK[h.frame]; c.font = "600 .22px Num,sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.scale(1, 1); c.fillText(h.no, -.07, -.76); c.restore();
  const r = run ? 0 : .08; c.strokeStyle = "#f7f7f2"; c.lineWidth = .1; c.beginPath(); c.moveTo(-.08, -1.03 - r); c.lineTo(.12, -.94); c.stroke(); c.strokeStyle = "#17120f"; c.lineWidth = .07; c.beginPath(); c.moveTo(.12, -.94); c.lineTo(.02, -.78); c.stroke();
  c.strokeStyle = silk; c.lineWidth = .19; c.beginPath(); c.moveTo(-.08, -1.08 - r); c.lineTo(.17, -1.21 - r + nod * .5); c.stroke(); c.strokeStyle = trim; c.lineWidth = .05; c.beginPath(); c.moveTo(.02, -1.22 - r); c.lineTo(.09, -1.08 - r); c.stroke();
  c.strokeStyle = silk; c.lineWidth = .075; c.beginPath(); c.moveTo(.16, -1.18 - r); c.lineTo(.27, -1.03); c.lineTo(.4, -1.05 + nod); c.stroke();
  c.fillStyle = "#e8b98f"; c.beginPath(); c.arc(.3, -1.27 - r, .075, 0, 7); c.fill(); c.fillStyle = CAPS[h.frame]; c.strokeStyle = "#0005"; c.lineWidth = .012; c.beginPath(); c.arc(.285, -1.3 - r, .1, 2.9, 6.5); c.lineTo(.42, -1.28 - r); c.closePath(); c.fill(); c.stroke();
  c.restore();
}

function fit(el) { const d = Math.min(2, devicePixelRatio || 1), w = el.clientWidth, h = el.clientHeight; el.width = w * d; el.height = h * d; const c = el.getContext("2d"); c.setTransform(d, 0, 0, d, 0, 0); return [c, w, h]; }
export function portrait(el, h) { const [c, w, hh] = fit(el); let on = !calm.matches, t0 = performance.now(); const draw = (t) => { if (!el.isConnected) return; c.clearRect(0, 0, w, hh); const s = hh / 1.62; horse(c, w / 2 - s * .06, hh * .93, s, on ? (t - t0) / 88 : 0, h, on); if (on) requestAnimationFrame(draw); }; draw(t0); }

function scene(c, w, h, cam, unit, goal, dirt) {
  const top = h * .36, sky = c.createLinearGradient(0, 0, 0, top); sky.addColorStop(0, "#5fb4e8"); sky.addColorStop(1, "#d8f0f7"); c.fillStyle = sky; c.fillRect(0, 0, w, top + 2);
  const px = (k) => -(cam * unit * k); // 遠いものほど、ゆっくり流れる
  c.fillStyle = "#8fbfae"; for (let i = 0, o = px(.05) % 220; i < w / 220 + 3; i++) { c.beginPath(); c.ellipse(o + i * 220 - 40, top, 170, h * .13, 0, 3.14, 6.29); c.fill(); }
  const sw = 260, so = ((px(.18) % (sw * 2)) - sw * 2) % (sw * 2); // スタンドと木立
  for (let x = so; x < w + sw; x += sw * 2) { c.fillStyle = "#e9ecef"; c.fillRect(x, top - h * .17, sw, h * .17); c.fillStyle = "#5b6b78"; c.fillRect(x - 8, top - h * .2, sw + 16, h * .035); for (let r = 0; r < 4; r++) for (let k = 0; k < 40; k++) { c.fillStyle = ["#d8292f", "#1f5fc4", "#f6d32d", "#fff", "#0f8038", "#444"][(k * 7 + r * 5) % 6]; c.fillRect(x + 5 + k * 6.35, top - h * .145 + r * h * .034, 3.6, h * .02); }
    for (let k = 0; k < 9; k++) { c.fillStyle = k % 2 ? "#2f7a4b" : "#3b8f5a"; c.beginPath(); c.arc(x + sw + 18 + k * 28, top - 7, 19, 0, 7); c.fill(); } }
  c.fillStyle = dirt ? "#b98a57" : "#4aa35a"; c.fillRect(0, top, w, h - top); const band = unit * 4, bo = px(1) % (band * 2);
  c.fillStyle = dirt ? "#b08150" : "#419750"; for (let x = bo - band * 2; x < w + band; x += band * 2) { c.beginPath(); c.moveTo(x, top); c.lineTo(x + band, top); c.lineTo(x + band - h * .2, h); c.lineTo(x - h * .2, h); c.fill(); }
  c.strokeStyle = "#fff"; c.lineWidth = 3; c.beginPath(); c.moveTo(0, top + 3); c.lineTo(w, top + 3); c.stroke(); c.lineWidth = 2; for (let x = (px(1) % (unit * 1.5)) - unit; x < w + unit; x += unit * 1.5) { c.beginPath(); c.moveTo(x, top + 3); c.lineTo(x - 2, top + 15); c.stroke(); }
  const gx = (goal - cam) * unit; if (gx > -80 && gx < w + 80) { c.strokeStyle = "#ffffffd0"; c.lineWidth = 5; c.beginPath(); c.moveTo(gx + h * .04, top); c.lineTo(gx - h * .16, h); c.stroke(); for (let k = 0; k < 9; k++) { c.fillStyle = k % 2 ? "#fff" : "#d8292f"; c.fillRect(gx + h * .04 - 4, top - h * .3 + k * h * .034, 8, h * .034); } c.fillStyle = "#d8292f"; c.beginPath(); c.arc(gx + h * .04, top - h * .31, 11, 0, 7); c.fill(); c.fillStyle = "#fff"; c.beginPath(); c.arc(gx + h * .04, top - h * .31, 5, 0, 7); c.fill(); }
}

// 名レース一覧の絵。走る1頭を止めて描く。どの馬かは結果と関係なく選ぶ
export function still(el, h, r) { const [c, w, hh] = fit(el); scene(c, w, hh, +r.id.slice(6, 8) * 3, hh * .5, -99, r.surface !== "芝"); horse(c, w * .5, hh * .93, hh * .54, +r.id.slice(6, 8), h, true); }
