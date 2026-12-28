// 「走らせる」と「着せ替え」の画面。3Dの部品は、開いたときにだけ読み込む。
import { esc, pct, n, cap, load, store } from "./util.js";
import { COLORS, COATS, FACES, BODY, SLEEVE, natural, dressed } from "./looks.js";
import { Sound, groundOf } from "./sound.js";
import { lean, styleOf, prepare, run, paceWord, clock, margin, setting } from "./sim.js";

const closet = store("looks", {}), saved = () => closet.read(), lookOf = (h, all = saved()) => dressed(h, all[h.name]);
const GOINGS = ["良", "稍重", "重", "不良"], VIEWS = { tv: "中継", side: "並走", rider: "騎手の目線", front: "正面", sky: "空から" }, pathD = { play: "M8 5l11 7-11 7z", pause: "M8 5v14M16 5v14", full: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", on: "M4 10v4h3l5 4V6L7 10zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11", off: "M4 10v4h3l5 4V6L7 10zM16 10l5 5M21 10l-5 5" };
const ico = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${pathD[k]}"/></svg>`, small = (v) => pct(v, v > 0 && v < .1 ? 1 : 0);
const webgl = () => { try { return !!document.createElement("canvas").getContext("webgl2"); } catch { return false; } };
const seg = (name, list, now, label) => `<div class="seg" role="group" aria-label="${label}">${list.map(([k, v]) => `<button data-${name}="${k}" aria-pressed="${k === now}">${v}</button>`).join("")}</div>`;
let show = null, going = null, camera = "tv", rate = 1; // いま開いているレースの再現

// ---- 音。最初は出さない。選んだ状態は、この端末に残す ----
const ears = store("sound", { on: false, volume: 80 }); let { on: loud, volume } = ears.read(), sound = null;
const soundFace = () => `${ico(loud ? "on" : "off")}<span>${loud ? "音を消す" : "音を出す"}</span>`, playing = () => (loud ? sound : null);
function wake() { // ブラウザの決まりで、押した操作の中でしか音を始められない
  if (!loud) return; try { sound ??= new Sound(new AudioContext()); if (show?.ground) sound.kind = show.ground; sound.volume(volume); sound.ctx.resume(); } catch { loud = false; }
}
document.addEventListener("visibilitychange", () => { if (sound) document.hidden || !loud ? sound.ctx.suspend() : show && sound.ctx.resume(); });

// ---- 走らせる ---------------------------------------------------------------
const field = (x) => { const g = going ?? x.r.going; return { id: x.r.id, date: x.r.date, time: x.r.time, cloth: x.r.cloth ?? (x.r.video ? "G1" : "一般"), big: !!x.r.video, title: x.r.name || `${x.r.course}${x.r.no}R`, course: x.r.course, surface: x.r.surface, distance: x.r.distance, going: g, horses: x.hs.map((h, i) => ({ ...h, p: x.b.p[i], lean: lean(h.runs), big: !!x.r.video })) }; };
export function runView(x) {
  const race = field(x), all = saved();
  return `<div class="run"><div class="stage" data-run><canvas tabindex="-1" aria-label="${esc(race.title)}を3Dで走らせる映像" role="img"></canvas><div class="hud" hidden><p class="n" data-left></p><p class="n" data-clock></p></div><ol class="live" hidden aria-label="いまの順位"></ol><div class="tags" aria-hidden="true"></div>${window.AudioContext ? `<div class="mute"><button data-sound>${soundFace()}</button><input type="range" data-volume min="0" max="100" step="5" value="${volume}" aria-label="音量" ${loud ? "" : "hidden"}></div>` : ""}<p class="wait" role="status">馬を用意しています</p><button class="btn go" data-go hidden>${ico("play")}スタート</button></div>
  <div class="runbar"><button class="btn line small" data-toggle disabled>${ico("pause")}<span>一時停止</span></button><button class="btn line small" data-again disabled>別の展開で走らせる</button>${document.documentElement.requestFullscreen ? `<button class="btn line small" data-full>${ico("full")}全画面</button>` : ""}</div>
  <div class="runset"><div><p class="lab">カメラ</p>${seg("cam", Object.entries(VIEWS), camera, "カメラ")}</div><div><p class="lab">馬場</p>${seg("going", GOINGS.map((g) => [g, g]), race.going, "馬場の状態")}</div><div><p class="lab">速さ</p>${seg("rate", [[1, "1倍"], [2, "2倍"], [4, "4倍"]], rate, "再生の速さ")}</div>
    <label class="lab">追いかける馬<select data-follow><option value="">先頭の集団</option>${race.horses.map((h, i) => `<option value="${i}">${h.no}番 ${esc(h.name)}</option>`).join("")}</select></label></div>
  <section><h2 data-head>出走馬</h2><p class="sub" data-say role="status">勝つ確率は予想と同じです。走らせるたびに、位置取りと結果が変わります。</p>
  <table class="data field"><thead><tr><th class="right" data-rank>枠番</th><th>馬</th><th>脚質</th><th class="right" data-gap>勝つ確率</th><th><span class="sr">見た目</span></th></tr></thead><tbody>${race.horses.map((h, i) => `<tr data-row="${i}"><td class="right n" data-rank>${h.frame}</td><td><span class="who">${cap(h)}<span>${esc(h.name)}</span></span></td><td>${styleOf(h.lean)}</td><td class="right n" data-gap>${small(h.p)}</td><td class="right"><a href="${x.base}-d${h.no}">${all[h.name] ? "着せ替え済み" : "着せ替える"}</a></td></tr>`).join("")}</tbody></table>
  <details class="fold"><summary>展開の決め方</summary><div data-how></div></details></section></div>`;
}
function how(race, pace) {
  const s = setting(race, pace), times = Math.exp(-s.edge / 2), par = pace.par[`${race.course}/${race.surface}/${race.distance}`]?.[race.going];
  return `<p class="sub">脚質は、近5走の3コーナーの位置から決めています。${race.surface}${race.distance}mの${race.going}馬場では、勝つ見込みが同じ馬なら、4コーナーを先頭で回った馬が中団の馬の約${times.toFixed(1)}倍勝っていました（2019〜2025年のJRAのレース。前に行く馬の割合で補正）。この差を、走るたびに変わる位置取りへ掛けています。${par ? `勝ちタイムは、同じ条件の中央値の${clock(par)}を基準にしています。` : ""}</p><p class="sub">馬場を変えると、展開・タイム・映像が変わります。勝つ確率は、元の馬場で出した予想のままです。コースの形、坂、スタンド、見える山並みは、実在の競馬場の地図と標高から作りました。影の向きは、発走の日時の太陽に合わせています。毛色と勝負服は日本語版Wikipediaの記載から取り、記載のない馬は仮の色で描いています。</p><p class="sub">地図: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>　標高: <a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">国土地理院の標高タイル</a>を加工</p>`;
}
export async function mountRun(x, root) {
  const box = root.querySelector("[data-run]"), $ = (s) => root.querySelector(s), canvas = box.querySelector("canvas"), wait = box.querySelector(".wait"); if (show?.id !== x.r.id) { if (show) going = null; }
  const my = (show = { id: x.r.id, ground: groundOf(x.r.surface, going ?? x.r.going) }); if (sound) sound.kind = my.ground; if (!webgl()) { wait.textContent = "この端末では3Dの映像を表示できません。"; return; }
  box.querySelector("[data-volume]")?.addEventListener("input", (e) => { volume = +e.target.value; ears.write({ on: loud, volume }); wake(); sound?.volume(volume); });
  try {
    const [pace, { stage }] = await Promise.all([load("pace"), import("./race3d.js")]), race = field(x), all = saved(), looks = race.horses.map((h) => lookOf(h, all)), ready = prepare(race, pace), mine = race.horses.map((h, i) => (all[h.name] ? i : -1)).filter((i) => i >= 0);
    race.star = mine[0] ?? race.horses.reduce((a, h, i) => (h.p > race.horses[a].p ? i : a), 0); // 騎手の目線で乗る馬
    if (show !== my) return; $("[data-how]").innerHTML = how(race, pace);
    const tags = box.querySelector(".tags"), live = box.querySelector(".live"), hud = box.querySelector(".hud"), left = $("[data-left]"), time = $("[data-clock]"), toggle = $("[data-toggle]"); let game, follow = null, order = "", ended = false, seed = (Math.random() * 1e9) | 0, was = null;
    const names = new Map(), tagFor = (i) => { if (!names.has(i)) { const e = document.createElement("span"); e.textContent = race.horses[i].name; tags.append(e); names.set(i, e); } return names.get(i); };
    const board = (o) => { live.innerHTML = o.slice(0, 18).map((i) => `<li>${cap(race.horses[i])}</li>`).join(""); };
    const result = () => { const body = root.querySelector(".field tbody"), first = game.order[0], h = race.horses[first], late = Math.round(game.late[first] * (game.n - 1)) + 1; root.querySelectorAll("th[data-rank]").forEach((e) => (e.textContent = "着順")); root.querySelectorAll("th[data-gap]").forEach((e) => (e.textContent = "タイム・着差"));
      game.order.forEach((i, k) => { const tr = body.querySelector(`[data-row="${i}"]`); tr.querySelector("[data-rank]").textContent = k + 1; tr.querySelector("[data-gap]").textContent = k ? margin(game.finish[i] - game.finish[game.order[k - 1]]) : clock(game.finish[i]); body.append(tr); });
      $("[data-head]").textContent = "この展開の結果"; $("[data-say]").textContent = `${paceWord(game.hot)}でした。${h.no}番 ${h.name}が、4コーナー${late === 1 ? "先頭" : `${late}番手`}から勝ちました。`; };
    const view = await stage(canvas, race, looks, { sound: playing, onTick: (s) => {
      const key = s.order.join(); if (key !== order) { order = key; board(s.order); } left.textContent = s.left > 0 ? `残り${Math.ceil(s.left / 10) * 10}m` : "ゴール"; time.textContent = clock(Math.min(s.t, game.total));
      if (s.playing !== was) { was = s.playing; toggle.innerHTML = `${ico(s.playing ? "pause" : "play")}<span>${s.playing ? "一時停止" : s.done ? "もう一度見る" : "再生"}</span>`; } if (s.finished && !ended) { ended = true; result(); }
      const want = camera === "rider" ? [] : [...new Set([...(follow == null ? [] : [follow]), ...mine])]; names.forEach((e, i) => { if (!want.includes(i)) e.hidden = true; }); for (const i of want) { const p = s.tag(i), e = tagFor(i); e.hidden = !p; if (p) e.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px) translate(-50%,-100%)`; }
    } }); if (show !== my) return view.stop();
    const next = () => { game = run(ready, seed++); order = ""; }, start = () => { ended = false; $("[data-go]").hidden = true; hud.hidden = live.hidden = false; toggle.disabled = $("[data-again]").disabled = false; view.start(game); };
    next(); view.view(camera); view.speed(rate); view.start(game); view.play(false); wait.hidden = true; $("[data-go]").hidden = false; Object.assign(my, { view, start, next, follow: (i) => { follow = i; view.follow(i); }, toggle: () => { if (was === false && ended && view) ended = false; view.play(!was); } });
  } catch (e) { if (show === my) wait.textContent = `3Dの映像を読み込めませんでした。${e.message}`; }
}

// ---- 着せ替え ---------------------------------------------------------------
const swatch = (key, list, now, label, tone) => `<fieldset class="swatch"><legend class="lab">${label}</legend>${list.map((c) => `<label title="${c}"><input type="radio" name="${key}" value="${c}" ${c === now ? "checked" : ""}><i style="background:${tone(c)}"></i><span class="sr">${c}</span></label>`).join("")}<output>${esc(now)}</output></fieldset>`;
const choose = (key, list, now, label) => `<label class="pickone">${label}<select name="${key}">${list.map((v) => `<option ${v === now ? "selected" : ""}>${v}</option>`).join("")}</select></label>`;
const LEGS = ["左前", "右前", "左後", "右後"], SOCK = [["なし", 0], ["短い", .2], ["中くらい", .33], ["長い", .46]], cloth = Object.keys(COLORS), dye = (c) => COLORS[c];
export function dressView(x, no) {
  const h = x.hs[x.at.get(no)]; if (!h) return `<p class="empty">この馬は出走しません。</p>`; const k = lookOf(h), s = k.silk, note = [k.guess.coat && "毛色", k.guess.silk && "勝負服"].filter(Boolean).join("と");
  return `<div class="dress" data-dress="${h.no}"><div class="stand"><canvas tabindex="0" role="img" aria-label="${esc(h.name)}の3Dの姿。左右の矢印キーで回せます"></canvas><p class="wait" role="status">馬を用意しています</p><div class="row"><button class="btn line small" data-pose="run" aria-pressed="false">走らせる</button><button class="btn line small" data-pose="face" aria-pressed="false">顔を近くで見る</button></div></div>
  <form><div class="who2">${cap(h)}<div><h2 style="font-size:1.375rem">${esc(h.name)}</h2><p class="sub">${note ? `${note}は記録が見つからず、仮の色です。` : ""}選ぶとすぐ保存され、この馬が出るすべてのレースに反映されます。</p></div></div>
  <h3>馬</h3>${swatch("coat", Object.keys(COATS), k.coat, "毛色", (c) => COATS[c][0])}<div class="picks">${choose("face", Object.keys(FACES), k.face, "顔の白斑")}${LEGS.map((l, i) => choose(`sock${i}`, SOCK.map((v) => v[0]), SOCK.reduce((a, b) => (Math.abs(b[1] - k.socks[i]) < Math.abs(a[1] - k.socks[i]) ? b : a))[0], `${l}脚の白`)).join("")}</div>
  <h3>馬具</h3><div class="picks">${choose("mask", ["なし", "無地", "二色"], k.mask, "メンコ")}${choose("roll", ["なし", ...cloth], k.roll, "シャドーロール")}${choose("cups", ["なし", ...cloth], k.cups, "ブリンカー")}${choose("bridle", ["茶", "黒", "白"], k.bridle, "頭絡")}</div><div data-if="mask" ${k.mask === "なし" ? "hidden" : ""}>${swatch("maskColor", cloth, k.maskColor, "メンコの色", dye)}${swatch("earColor", cloth, k.earColor, "耳とふちの色", dye)}</div>
  <h3>勝負服</h3>${swatch("silk.base", cloth, s.base, "地色", dye)}<div class="picks">${choose("silk.body", Object.keys(BODY), s.body, "胴の柄")}${choose("silk.sleeve", Object.keys(SLEEVE), s.sleeve, "袖の柄")}</div><div data-if="silk.body" ${s.body === "無地" ? "hidden" : ""}>${swatch("silk.ink", cloth, s.ink, "胴の柄の色", dye)}</div>${swatch("silk.arm", cloth, s.arm, "袖の色", dye)}<div data-if="silk.sleeve" ${s.sleeve === "無地" ? "hidden" : ""}>${swatch("silk.cuff", cloth, s.cuff, "袖の柄の色", dye)}</div>
  <p class="row" style="margin-top:20px"><a class="btn" href="${x.base}-run">この姿でレースを走らせる</a><button type="button" class="btn line" data-undress ${k.own ? "" : "disabled"}>元の姿に戻す</button></p><p class="sub">メンコや馬具の有無は公開された記録にないため、最初は「なし」にしています。帽子の色は枠番で決まります。</p></form></div>`;
}
export async function mountDress(x, root) {
  const box = root.querySelector("[data-dress]"); if (!box) return; const h = x.hs[x.at.get(+box.dataset.dress)], canvas = box.querySelector("canvas"), wait = box.querySelector(".wait"), form = box.querySelector("form"), info = { no: h.no, frame: h.frame, name: h.name, big: !!x.r.video }; let view = null; const pose = { run: false, face: false };
  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("change", (e) => { const { name, value } = e.target, all = saved(), mine = (all[h.name] ??= {}); e.stopPropagation(); if (/^sock/.test(name)) { mine.socks = [...lookOf(h).socks]; mine.socks[+name.slice(4)] = SOCK.find((v) => v[0] === value)[1]; } else if (name.startsWith("silk.")) (mine.silk ??= {})[name.slice(5)] = value; else mine[name] = value;
    const ok = closet.write(all), part = box.querySelector(`[data-if="${name}"]`); if (part) part.hidden = ["なし", "無地"].includes(value) && !(name === "mask" && value === "無地"); const out = e.target.closest("fieldset")?.querySelector("output"); if (out) out.textContent = value; box.querySelector("[data-undress]").disabled = false; view?.dress(dressed(h, mine)); if (["face", "mask", "maskColor", "earColor", "roll", "cups", "bridle"].includes(name) && !pose.face) toggle("face", true); else if (/^(silk|sock|coat)/.test(name) && pose.face) toggle("face", false); wait.hidden = ok; if (!ok) wait.textContent = "この端末では着せ替えを保存できません。"; });
  const toggle = (k, on) => { pose[k] = on; box.querySelector(`[data-pose="${k}"]`).setAttribute("aria-pressed", on); k === "run" ? view?.run(on) : view?.face(on); };
  box.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.pose) { e.stopPropagation(); toggle(b.dataset.pose, !pose[b.dataset.pose]); } if ("undress" in b.dataset) { e.stopPropagation(); const all = saved(); delete all[h.name]; closet.write(all); box.closest("main").dispatchEvent(new CustomEvent("redraw")); } });
  if (!webgl()) { wait.textContent = "この端末では3Dの姿を表示できません。"; return; }
  try { const { viewer } = await import("./avatar.js"); if (!canvas.isConnected) return; view = await viewer(canvas, lookOf(h), info); wait.hidden = true; for (const k in pose) if (pose[k]) toggle(k, true); } catch (e) { wait.textContent = `3Dの姿を読み込めませんでした。${e.message}`; }
}

// 一覧と馬の詳細の絵。1度撮った絵は使い回す
const album = new Map();
export async function pictures(list) { // [{ canvas, h, race, phase }]
  if (!list.length || !webgl()) return; const all = saved(), todo = []; for (const s of list) { const look = lookOf(s.h, all), key = JSON.stringify([s.race.surface, s.h.name, s.h.no, s.phase, look, s.canvas.clientWidth]), old = album.get(key); if (old) { s.canvas.width = old.width; s.canvas.height = old.height; s.canvas.getContext("2d").drawImage(old, 0, 0); } else todo.push({ canvas: s.canvas, look, key, race: s.race, phase: s.phase, info: { no: s.h.no, frame: s.h.frame, name: s.h.name, big: !!s.race.video } }); }
  if (!todo.length) return; try { const { photograph } = await import("./poster.js"); if (!todo.some((s) => s.canvas.isConnected)) return; await photograph(todo); for (const s of todo) if (s.canvas.width) { const c = document.createElement("canvas"); c.width = s.canvas.width; c.height = s.canvas.height; c.getContext("2d").drawImage(s.canvas, 0, 0); album.set(s.key, c); } } catch { /* 絵がなくても、一覧は使える */ }
}

// 画面の外側（app.js）から呼ぶ操作。処理したら true を返す
export function runClick(b, redraw) {
  const d = b.dataset, press = (name) => document.querySelectorAll(`[data-${name}]`).forEach((e) => e.setAttribute("aria-pressed", e === b));
  if ("sound" in d) { loud = !loud; wake(); ears.write({ on: loud, volume }); if (!loud && sound) { sound.hush(); sound.ctx.suspend(); } b.innerHTML = soundFace(); b.parentElement.querySelector("[data-volume]").hidden = !loud; return true; }
  if ("go" in d || "again" in d || "toggle" in d) wake();
  if ("go" in d) { show?.start?.(); return true; } if ("again" in d) { show?.next?.(); show?.start?.(); document.querySelector("[data-run]")?.scrollIntoView({ block: "nearest" }); return true; } if ("toggle" in d) { show?.toggle?.(); return true; }
  if ("full" in d) { document.fullscreenElement ? document.exitFullscreen() : document.querySelector("[data-run]").requestFullscreen(); return true; }
  if (d.cam) { camera = d.cam; press("cam"); show?.view?.view(camera); return true; } if (d.rate) { rate = +d.rate; press("rate"); show?.view?.speed(rate); return true; } if (d.going) { going = d.going; redraw(`[data-going="${d.going}"]`); return true; } return false;
}
export const runFollow = (v) => show?.follow?.(v === "" ? null : +v);
export const leaveRun = () => { show = null; going = null; sound?.hush(); };
