// 「走らせる」の画面と、一覧に出す馬の絵。3Dの部品は、開いたときにだけ読み込む。
import { tuneFor, prelude, roomy, seen } from "./fanfare.js";
import { inside, esc, small, cap, load, store, nm, kanaOf } from "./util.js";
import { webgl, saved, lookOf, touched, splitCap, infoOf } from "./dress.js";
import { Sound, groundOf } from "./sound.js";
import { script, speak, hush, canSpeak, onVoice, prime, ready as gather, revive, rest, greet as greeting } from "./talk.js";
import { STEP, lean, styleOf, prepare, run, paceWord, clock, margin, setting } from "./sim.js";

const GOINGS = ["良", "稍重", "重", "不良"], VIEWS = { tv: "中継", side: "並走", rider: "騎手の目線", front: "正面", sky: "空から" }, pathD = { play: "M8 5l11 7-11 7z", pause: "M8 5v14M16 5v14", full: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", on: "M4 10v4h3l5 4V6L7 10zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11", off: "M4 10v4h3l5 4V6L7 10zM16 10l5 5M21 10l-5 5" };
const ico = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${pathD[k]}"/></svg>`;
const seg = (name, list, now, label) => `<div class="seg" role="group" aria-label="${label}">${list.map(([k, v]) => `<button data-${name}="${k}" aria-pressed="${k === now}">${v}</button>`).join("")}</div>`;
let show = null, going = null, camera = "tv", rate = 1; // いま開いているレースの再現

// ---- 音。最初は出さない。選んだ状態は、この端末に残す ----
const ears = store("sound", { on: false, volume: 80 }); let { on: loud, volume } = ears.read(), sound = null;
const soundFace = () => `${ico(loud ? "on" : "off")}<span>${loud ? "音を消す" : "音を出す"}</span>`, playing = () => (loud ? sound : null);
function wake() { // ブラウザの決まりで、押した操作の中でしか音を始められない
  if (!loud) return; try { sound ??= new Sound(new AudioContext()); if (show?.ground) sound.kind = show.ground; sound.volume(volume); sound.ctx.resume(); } catch { loud = false; }
}
document.addEventListener("visibilitychange", () => { if (sound) document.hidden || !loud ? sound.ctx.suspend() : show && sound.ctx.resume(); if (!document.hidden && aloud && show) revive(); });
onVoice((on) => sound?.under(on));

// ---- 実況。文は映像に重ね、声は選んだ人にだけ出す ----
const mouth = store("talk", { on: false }); let aloud = mouth.read().on;
const talkFace = () => (aloud ? "実況の声を消す" : "実況の声を出す");
export const aloudButton = () => (canSpeak() ? `<button class="btn line small" data-aloud aria-pressed="${aloud}">${talkFace()}</button>` : ""), greet = (text) => { if (aloud) { prime(); greeting(text); } }; // 押した操作の中で1度話すと、iPhoneでも続きが話せる

// ---- ほかの画面で選んだ1回。残り640mから見せる。whole を付けると、発走から見せる ----
const LATE = 640; let one = null;
export function replay(o) { one = o; going = o.going; if (o.at) rate = 1; wake(); if (aloud) prime(o.race); } // { id, ready, seed, going, mine, title, back: [戻る先, 文], whole, at: 全員が見始める時刻, race: 出走馬が画面と違うとき, done(着順の出た展開) }
export const foretold = (id) => one?.id === id && !!one.race; // 予言のレースを見せているか
const oneLine = (x) => { const [to, text] = one?.back ?? ["-worlds", "1,000回の結果に戻る"]; return one?.id === x.r.id ? `<p class="sub one" data-one>${one.title}<a href="${to[0] === "#" ? to : x.base + to}">${text}</a></p>` : ""; };

// ---- 走らせる ---------------------------------------------------------------
export const field = (x, g = going ?? x.r.going) => { return { id: x.r.id, date: x.r.date, time: x.r.time, cloth: x.r.cloth ?? (x.r.video ? "G1" : "一般"), big: !!x.r.video, title: x.r.name || (x.r.nar ? "" : x.r.title) || `${x.r.course}${x.r.no}R`, course: x.r.course, surface: x.r.surface, distance: x.r.distance, going: g, horses: x.hs.map((h, i) => ({ ...h, p: x.b.p[i], lean: lean(h.runs), big: !!x.r.video, racing: true, year: +x.r.date.slice(0, 4), split: splitCap(h, x.hs) })) }; };
const raceOf = (x) => (one?.id === x.r.id && one.race) || field(x); // 予言は、決めた時刻のオッズと出走馬で走らせる
const songOf = (x) => tuneFor(x.r, x.here); // 中京は、その日に開いているほかの競馬場で曲が変わる
export function runView(x) {
  const race = raceOf(x), all = saved(), song = inside && songOf(x);
  return `<div class="run">${oneLine(x)}<div class="stage" data-run><canvas tabindex="-1" aria-label="${esc(race.title)}を3Dで走らせる映像" role="img"></canvas><div class="hud" hidden><p class="n" data-left></p><p class="n" data-clock></p></div><ol class="live" hidden aria-label="いまの順位"></ol><div class="tags" aria-hidden="true"></div><p class="talk" hidden></p><p class="credit">シミュレーションです。実際の結果ではありません　地図 © OpenStreetMap contributors</p>${window.AudioContext ? `<div class="mute"><button data-sound>${soundFace()}</button><input type="range" data-volume min="0" max="100" step="5" value="${volume}" aria-label="音量" ${loud ? "" : "hidden"}></div>` : ""}<p class="wait" role="status">馬を用意しています</p><div class="prelude" data-prelude hidden></div><div class="go" data-skip hidden><button class="btn small quick" data-go="skip">飛ばして発走</button></div><div class="go" data-ready hidden>${song ? `<button class="btn" data-go="fanfare">${ico("play")}ファンファーレから</button><button class="btn quick" data-go>すぐに発走</button>` : `<button class="btn" data-go>${ico("play")}スタート</button>`}</div></div><div class="prelude below" data-prelude hidden></div>
  <div class="runbar"><button class="btn line small" data-toggle disabled>${ico("pause")}<span>一時停止</span></button><button class="btn line small" data-again disabled>別の展開で走らせる</button>${aloudButton()}${document.documentElement.requestFullscreen ? `<button class="btn line small" data-full>${ico("full")}全画面</button>` : ""}</div>
  <div class="runset"><div><p class="lab">カメラ</p>${seg("cam", Object.entries(VIEWS), camera, "カメラ")}</div><div><p class="lab">馬場</p>${seg("going", GOINGS.map((g) => [g, g]), race.going, "馬場の状態")}</div><div><p class="lab">速さ</p>${seg("rate", [[1, "1倍"], [2, "2倍"], [4, "4倍"]], rate, "再生の速さ")}</div>
    <label class="lab">追いかける馬<select data-follow><option value="">先頭の集団</option>${race.horses.map((h, i) => `<option value="${i}">${h.no}番 ${nm(h)}</option>`).join("")}</select></label></div>
  <section><h2 data-head>出走馬</h2><p class="sub" data-say role="status">走らせるたびに、結果が変わります。</p>
  <table class="data field"><thead><tr><th class="right" data-rank>枠番</th><th>馬</th><th>脚質</th><th class="right" data-gap>勝つ<wbr>確率</th><th><span class="sr">見た目</span></th></tr></thead><tbody>${race.horses.map((h, i) => `<tr data-row="${i}"><td class="right n" data-rank>${h.frame}</td><td><span class="who">${cap(h)}<span>${nm(h)}</span></span></td><td>${styleOf(h.lean)}</td><td class="right n" data-gap>${small(h.p)}</td><td class="right"><a href="${x.base}-d${h.no}">${touched(h, all) ? "着せ替え済み" : "着せ替える"}</a></td></tr>`).join("")}</tbody></table>
  <details class="fold"><summary>展開の決め方</summary><p class="sub">勝つ確率は予想と同じです。写真のない馬の白斑と馬具、騎手の姿は仮のものです。</p><div data-how></div></details></section></div>`;
}
function how(race, pace) {
  const s = setting(race, pace), times = Math.exp(-s.edge / 2), par = pace.par[`${race.course}/${race.surface}/${race.distance}`]?.[race.going];
  return `<p class="sub">脚質は、近5走の3コーナーの位置から決めています。${race.surface}${race.distance}mの${race.going}馬場では、勝つ見込みが同じ馬なら、4コーナーを先頭で回った馬が中団の馬の約${times.toFixed(1)}倍勝っていました（2019〜2025年のJRAのレース。前に行く馬の割合で補正）。この差を、走るたびに変わる位置取りへ掛けています。${par ? `勝ちタイムは、同じ条件の中央値の${clock(par)}を基準にしています。` : ""}</p><p class="sub">馬場を変えると、展開・タイム・映像が変わります。勝つ確率は、元の馬場で出した予想のままです。コースの形、坂、スタンド、見える山並みは、実在の競馬場の地図と標高から作りました。影の向きは、発走の日時の太陽に合わせています。毛色と勝負服は日本語版Wikipediaの記載から取り、記載のない馬は仮の色で描いています。</p><p class="sub">地図: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>　標高: <a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">国土地理院の標高タイル</a>を加工</p>`;
}
export async function mountRun(x, root) {
  const box = root.querySelector("[data-run]"), $ = (s) => root.querySelector(s), canvas = box.querySelector("canvas"), wait = box.querySelector(".wait"); if (show?.id !== x.r.id) { if (show) going = null; }
  if (one?.id === x.r.id && !one.race && one.ready.base.length !== x.hs.length) { one = null; root.querySelector("[data-one]")?.remove(); } // 選んだあとで馬が取り消された
  const my = (show = { id: x.r.id, ground: groundOf(x.r.surface, going ?? x.r.going) }); if (sound) sound.kind = my.ground; if (!webgl()) { wait.textContent = "この端末では3Dの映像を表示できません。"; return; }
  box.querySelector("[data-volume]")?.addEventListener("input", (e) => { volume = +e.target.value; ears.write({ on: loud, volume }); wake(); sound?.volume(volume); my.song?.volume(volume); });
  if (!one?.whole) hush(); try {
    const [pace, { stage }] = await Promise.all([load("pace"), import("./race3d.js")]), race = raceOf(x), all = saved(), looks = race.horses.map((h) => lookOf(h, all)), ready = prepare(race, pace), mine = race.horses.map((h, i) => (touched(h, all) ? i : -1)).filter((i) => i >= 0);
    race.star = mine[0] ?? race.horses.reduce((a, h, i) => (h.p > race.horses[a].p ? i : a), 0); // 騎手の目線で乗る馬
    if (show !== my) return; my.race = race; if (aloud) gather(race); $("[data-how]").innerHTML = how(race, pace);
    const tags = box.querySelector(".tags"), live = box.querySelector(".live"), hud = box.querySelector(".hud"), left = $("[data-left]"), time = $("[data-clock]"), toggle = $("[data-toggle]"); const talk = box.querySelector(".talk"); let lines = [], said = 0, game, follow = null, order = "", ended = false, seed = (Math.random() * 1e9) | 0, was = null;
    const names = new Map(), tagFor = (i) => { if (!names.has(i)) { const e = document.createElement("span"); e.textContent = kanaOf(race.horses[i]); tags.append(e); names.set(i, e); } return names.get(i); };
    const board = (o) => { live.innerHTML = o.slice(0, 18).map((i) => `<li>${cap(race.horses[i])}</li>`).join(""); };
    const result = () => { const body = root.querySelector(".field tbody"), first = game.order[0], h = race.horses[first], late = Math.round(game.late[first] * (game.n - 1)) + 1; root.querySelectorAll("th[data-rank]").forEach((e) => (e.textContent = "着順")); root.querySelectorAll("th[data-gap]").forEach((e) => (e.textContent = "タイム・着差"));
      game.order.forEach((i, k) => { const tr = body.querySelector(`[data-row="${i}"]`); tr.querySelector("[data-rank]").textContent = k + 1; tr.querySelector("[data-gap]").textContent = k ? margin(game.finish[i] - game.finish[game.order[k - 1]]) : clock(game.finish[i]); body.append(tr); });
      $("[data-head]").textContent = "この展開の結果"; $("[data-say]").textContent = `${paceWord(game.hot)}でした。${h.no}番 ${kanaOf(h)}が、4コーナー${late === 1 ? "先頭" : `${late}番手`}から勝ちました。`; shown?.done?.(game); };
    const view = await stage(canvas, race, looks, { sound: playing, onTick: (s) => {
      over = s.done; while (s.playing && said < lines.length && lines[said].t <= s.t) { const l = lines[said++]; talk.textContent = l.text; talk.hidden = false; talk.className = `talk${l.hot ? " hot" : ""}${l.own ? " own" : ""}`; if (aloud && rate === 1) speak(l, loud ? volume : 100); }
      const key = s.order.join(); if (key !== order) { order = key; board(s.order); } left.textContent = s.left > 0 ? `残り${Math.ceil(s.left / 10) * 10}m` : "ゴール"; time.textContent = clock(Math.min(s.t, game.total));
      if (s.playing !== was) { was = s.playing; toggle.innerHTML = `${ico(s.playing ? "pause" : "play")}<span>${s.playing ? "一時停止" : s.done ? "もう一度見る" : "再生"}</span>`; } if (s.finished && !ended) { ended = true; result(); }
      // 名札は、重ならないように3頭まで
      const want = camera === "rider" ? [] : [...new Set([...(follow == null ? [] : [follow]), ...mine])].slice(0, 3); names.forEach((e, i) => { if (!want.includes(i)) e.hidden = true; }); for (const i of want) { const p = s.tag(i), e = tagFor(i); e.hidden = !p; if (p) e.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px) translate(-50%,-100%)`; }
    } }); if (show !== my) return view.stop();
    const pick = one?.id === x.r.id ? one : null; let first = pick, shown = pick, over = false; const next = () => { shown = first; game = first ? run(first.ready, first.seed) : run(ready, seed++); first = null; order = ""; }, start = () => { my.song?.close(); my.song = null; $("[data-skip]").hidden = true; box.classList.remove("tuned"); if ($("[data-full]")) $("[data-full]").disabled = false; ended = false; $("[data-ready]").hidden = true; hud.hidden = live.hidden = false; toggle.disabled = $("[data-again]").disabled = false; view.start(game); hush(); talk.hidden = true; said = 0; let t = 0;
      if (shown && !shown.whole) { while (t < game.total && race.distance - Math.max(...game.x.map((v) => v[Math.round(t / STEP)])) > LATE) t += STEP; view.seek(t); } else if (shown?.at && Date.now() - shown.at > 3000 && Date.now() - shown.at < (game.total - 8) * 1000) { t = (Date.now() - shown.at) / 1000; view.seek(t); } else if (pick && !shown) { one = null; root.querySelector("[data-one]")?.remove(); }
      lines = script(game, race, { straight: view.straight, mine: follow, from: t }); };
    const chosen = $("[data-follow]")?.value; if (chosen) { follow = +chosen; view.follow(follow); } else if (pick) { follow = pick.mine; $("[data-follow]").value = follow ?? ""; } // 読み込み中に選ばれた馬
    next(); view.view(camera); view.speed(rate); view.start(game); view.play(false); wait.hidden = true; $("[data-ready]").hidden = false; Object.assign(my, { view, start, next, fanfare: () => { // 映像は3Dの楽隊。YouTubeの再生画面は、広い画面では右上、狭い画面では3Dの下に小さく出す
      const t = songOf(x), small = !roomy(box.clientWidth, box.clientHeight), spots = root.querySelectorAll("[data-prelude]"), full = $("[data-full]"); $("[data-ready]").hidden = true; $("[data-skip]").hidden = false; box.classList.toggle("tuned", !small); if (small) { if (document.fullscreenElement) document.exitFullscreen(); if (full) full.disabled = true; }
      view.fanfare(t.end - t.start); my.song = prelude(spots[small ? 1 : 0], t, volume, { begin: (on) => view.tune(on), done: () => show === my && start(), seat: (e) => { // 下のタブに隠れる分を除いて、全部が見える位置まで動かす
        const bar = document.querySelector(".tabs")?.getBoundingClientRect(), share = () => seen(e.getBoundingClientRect(), 0, bar && bar.top > innerHeight / 2 ? bar.top : innerHeight, innerWidth), go = (o, block) => o.scrollIntoView({ block, behavior: "instant" });
        if (small || share() < 1) go(box, "start"); if (share() < 1) go(e, "end"); return share(); } }); $("[data-go=skip]").focus({ preventScroll: true }); }, follow: (i) => { follow = i; view.follow(i); if (game) { const t = lines[said]?.t ?? 1e9; lines = script(game, race, { straight: view.straight, mine: i }); said = lines.findIndex((l) => l.t >= t); if (said < 0) said = lines.length; } }, toggle: () => { hush(); if (over) start(); else view.play(!was); } }); if (pick) start();
  } catch (e) { if (show === my) wait.textContent = `3Dの映像を読み込めませんでした。${e.message}`; }
}

// 一覧と馬の詳細の絵。1度撮った絵は使い回す
const album = new Map();
export async function pictures(list) { // [{ canvas, h, race, phase }]
  if (!list.length || !webgl()) return; const all = saved(), todo = []; for (const s of list) { const look = lookOf(s.h, all), key = JSON.stringify([s.race.surface, s.h.name, s.h.no, s.phase, look, s.canvas.clientWidth]), old = album.get(key); if (old) { s.canvas.width = old.width; s.canvas.height = old.height; s.canvas.getContext("2d").drawImage(old, 0, 0); } else todo.push({ canvas: s.canvas, look, key, race: s.race, phase: s.phase, info: infoOf(s.h, s.race, s.hs ?? []) }); }
  if (!todo.length) return; try { const { photograph } = await import("./poster.js"); if (!todo.some((s) => s.canvas.isConnected)) return; await photograph(todo); for (const s of todo) if (s.canvas.width) { const c = document.createElement("canvas"); c.width = s.canvas.width; c.height = s.canvas.height; c.getContext("2d").drawImage(s.canvas, 0, 0); album.set(s.key, c); } } catch { /* 絵がなくても、一覧は使える */ }
}

const hear = (on, b = document.querySelector("[data-sound]")) => { loud = on; wake(); ears.write({ on: loud, volume }); if (!loud && sound) { sound.hush(); sound.ctx.suspend(); } show?.song?.volume(loud ? volume : 0); if (b) { b.innerHTML = soundFace(); b.parentElement.querySelector("[data-volume]").hidden = !loud; } };
// 画面の外側（app.js）から呼ぶ操作。処理したら true を返す
export function runClick(b, redraw) { const did = press(b, redraw), d = b.dataset; if (did && aloud && ("go" in d || "again" in d || "toggle" in d)) prime(show?.race); return did; } // iPhoneは、押した操作の中で1度話しておかないと、あとの実況が出ない
function press(b, redraw) {
  const d = b.dataset, mark = (name) => document.querySelectorAll(`[data-${name}]`).forEach((e) => e.setAttribute("aria-pressed", e === b));
  if ("sound" in d) { hear(!loud, b); return true; }
  if ("aloud" in d) { aloud = !aloud; mouth.write({ on: aloud }); b.textContent = talkFace(); b.setAttribute("aria-pressed", aloud); if (aloud) { prime(show?.race); greeting("実況の声を出します。", loud ? volume : 100); } else rest(); return true; }
  if (d.go === "skip") { wake(); show?.song?.skip(); return true; }
  if (d.go === "fanfare") { hear(true); show?.fanfare?.(); return true; } // 曲を選んだ人には、続く蹄と歓声も聞こえるようにする
  if ("go" in d || "again" in d || "toggle" in d) wake();
  if ("go" in d) { show?.start?.(); return true; } if ("again" in d) { show?.next?.(); show?.start?.(); document.querySelector("[data-run]")?.scrollIntoView({ block: "nearest" }); return true; } if ("toggle" in d) { show?.toggle?.(); return true; }
  if ("full" in d) { document.fullscreenElement ? document.exitFullscreen() : document.querySelector("[data-run]").requestFullscreen(); return true; }
  if (d.cam) { camera = d.cam; mark("cam"); show?.view?.view(camera); return true; } if (d.rate) { rate = +d.rate; mark("rate"); show?.view?.speed(rate); return true; } if (d.going) { going = d.going; one = null; redraw(`[data-going="${d.going}"]`); return true; } return false;
}
export const runFollow = (v) => show?.follow?.(v === "" ? null : +v);
export const leaveRun = () => { show?.song?.close(); show = null; going = null; one = null; sound?.hush(); hush(); };
