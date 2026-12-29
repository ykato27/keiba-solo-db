import { propose } from "./plan.js";
import { RULE } from "./stake.js";
import { forest } from "./charts.js";
import { mountRun, pictures, runClick, runFollow, leaveRun } from "./live.js";
import { mountDress, seenReady } from "./dress.js";
import { recordView, moneyView, guideView } from "./pages.js";
import { homeView, myView, backup, restore } from "./home.js";
import { quizView, quizPick, quizNext, quizShare, sets, answers, tally, words, number } from "./quiz.js";
import { duelView, pick as duelPick } from "./duel.js";
import { cheer, leave, back, press, portrait, search, face, horseLink, calendar } from "./fans.js";
import { send } from "./share.js";
import { fanfareView, playTune } from "./fanfare.js";
import { shift, forget, saveTunes } from "./tune.js";
import { inside, esc, yen, n, icon, cap, load, today, nm, namesReady, slash, dayName, times, roomOf, saveFile } from "./util.js";
import { AREA, areaOf, loadDays, loadCards, loadHorses, loadCal } from "./areas.js";
import { wallet, want, canCover, keepWant, setBudget, all, keep, picked } from "./desk.js";
import { latest, soon, pull } from "./odds.js";
import { context, nosOf } from "./context.js";
import { classicList } from "./classic.js";
import { raceCard } from "./card.js";
import { pack, choose, clear, setWay, setKind, fill, add } from "./build.js";
import { raceView } from "./race.js";

const main = document.getElementById("main"), wide = () => matchMedia("(min-width:900px)").matches;
let area = "race", place = null, message = "", X = null; // 見ている主催と競馬場、操作のあとの案内、開いているレース

// ---- レースの一覧 -----------------------------------------------------------
const feel = (r) => { const s = r.horses.map((h) => 1 / h.odds), top = Math.max(...s) / s.reduce((a, b) => a + b, 0); return top >= .42 ? "堅め" : top < .24 ? "混戦" : ""; };
const months = (days) => Object.entries(Object.groupBy(days, (d) => `${+d.date.slice(0, 4)}年${+d.date.slice(5, 7)}月`));
function listView(days, day, cards, now) {
  const at = days.indexOf(day), courses = [...new Set(cards.map((r) => r.course))];
  if (!courses.includes(place)) place = now?.course ?? courses[0];
  const step = (d, label, p) => (d ? `<a href="#${area}-${d.date}" aria-label="${label}">${icon(p)}</a>` : `<span aria-hidden="true">${icon(p)}</span>`);
  return `<div class="seg areas" role="group" aria-label="主催">${Object.entries(AREA).map(([k, v]) => `<button data-area="${k}" aria-pressed="${k === area}">${v.name}</button>`).join("")}</div>
  <div class="day"><h1><label><span class="sr">開催日</span><select data-day>${months(days).map(([m, list]) => `<optgroup label="${m}">${list.map((d) => `<option value="${d.date}" ${d === day ? "selected" : ""}>${dayName(d.date)}</option>`).join("")}</optgroup>`).join("")}</select></label></h1><div class="step">${step(days[at + 1], "前の開催日", "M15 5l-7 7 7 7")}${step(days[at - 1], "次の開催日", "M9 5l7 7-7 7")}</div></div>
  <div class="seg" role="group" aria-label="競馬場">${courses.map((c) => `<button data-place="${esc(c)}" aria-pressed="${c === place}">${esc(c)}</button>`).join("")}</div>
  <ol class="races">${cards.filter((r) => r.course === place).map((r) => `<li><a href="#${area}-${day.date}-${r.id}" ${r === now ? 'aria-current="true"' : ""}><span class="n no">${r.no}</span><span class="n t">${esc(r.time)}</span><span class="dist ${r.surface === "芝" ? "" : "dirt"}">${r.surface}${n(r.distance)}m</span><span class="feel">${r.grade ? `<b>${esc(r.title)}</b>` : ""}${all[r.id]?.cart.length ? "買い目あり" : Object.keys(all[r.id]?.marks || {}).length ? "印あり" : r.grade ? "" : feel(r)}</span></a></li>`).join("")}</ol>`;
}

// 開いているレースの直前オッズを、1分ごとに見に行く
setInterval(async () => {
  const r = X?.r, was = r && latest(r)?.asOf; if (!r || !soon(r) || document.hidden || document.activeElement?.matches("input, select")) return;
  await pull(r.date, r.id, areaOf(r)); if (X?.r === r && latest(r)?.asOf !== was) render();
}, 60e3);

// ---- 馬の絵 -----------------------------------------------------------------
let posters = [], stable = {};
function mount() {
  const list = [...main.querySelectorAll("canvas[data-poster]")].map((c) => { const r = posters.find((q) => q.id === c.dataset.poster), k = +r.id.slice(6, 8), hs = r.horses.map((h) => ({ ...h, ...stable[`${r.id}/${h.no}`] })), h = hs.reduce((a, b) => (b.odds < a.odds ? b : a)); return { canvas: c, race: r, h, hs, phase: (k % 5) * .2 + .08 }; });
  main.querySelectorAll("canvas[data-horse]").forEach((c) => list.push({ canvas: c, race: X.r, h: X.hs[X.at.get(+c.dataset.horse)], hs: X.hs, phase: .32 }));
  // 3Dの部品は約7MBあるので、絵が画面に入ってから読む
  const late = new IntersectionObserver((seen) => { const now = seen.filter((e) => e.isIntersecting).map((e) => list.find((v) => v.canvas === e.target)); if (!now.length) return; late.disconnect(); pictures([...now, ...list.filter((v) => !now.includes(v))]); }, { rootMargin: "120px" }); list.forEach((v) => late.observe(v.canvas));
  if (main.querySelector("[data-run]")) mountRun(X, main); else leaveRun(); mountDress(X, main);
}

// 腕だめしの日。先の日付と、始まる前の日付は、今日にする
const quizDay = () => { const d = location.hash.match(/^#quiz-(\d{4}-\d\d-\d\d)$/)?.[1]; return d && d <= today() && number(d) > 0 ? d : today(); };
// ---- 切り替えと操作 -------------------------------------------------------------
let turn = 0;
async function render(top) {
  const my = ++turn, late = () => my !== turn; await Promise.all([seenReady, namesReady]); if (late()) return;
  const hash = location.hash.slice(1) || "home", tab = hash.split("-")[0], [, date, id, view] = hash.match(/^(?:race|nar)(?:-(\d{4}-\d\d-\d\d)(?:-(\d+)(?:-(build|card|tune|run|[hd]\d+))?)?)?$/) || [];
  if (AREA[tab]) area = tab;
  document.querySelectorAll("[data-tab]").forEach((a) => (a.dataset.tab === ({ nar: "race", duel: "quiz", record: "my", guide: "my", money: "my", fanfare: "classic" }[tab] ?? tab) ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  try {
    if (["home", "my", "quiz", "duel"].includes(tab)) { const html = await { home: () => homeView(context, pull), my: () => myView(wallet.read()), quiz: () => quizView(quizDay()), duel: () => duelView(context, pull) }[tab](); if (late()) return; X = null; leaveRun(); main.innerHTML = html; }
    else if (tab === "record") { const [R, F] = await Promise.all([load("record"), load("forward").catch(() => null)]); if (late()) return; X = null; leaveRun(); main.innerHTML = recordView(R, F);
      forest(main.querySelector("[data-chart]"), [{ head: "ねらう倍率に合わせた買い目" }, ...R.rows.map((o) => ({ name: `${times(o.aim)}${o.cover ? "＋押さえ" : ""}`, roi: o.roi, ci: o.ci, own: true })), { head: "比較用の単純な買い方" }, ...Object.entries(R.base).map(([name, v]) => ({ name, ...v }))]);
      forest(main.querySelector("[data-value]"), R.value.map((o) => ({ ...o, name: `${o.name}（${yen(o.bets)}点）`, own: true })));
    } else if (tab === "money" || tab === "guide") { X = null; leaveRun(); main.innerHTML = tab === "money" ? moneyView(wallet.read()) : guideView(); }
    else if (tab === "fanfare") { X = null; leaveRun(); main.innerHTML = fanfareView(inside); }
    else if (tab === "classic") {
      const [cards, info, R] = await Promise.all([load("classic"), load("classic-horses"), load("record")]), [, cid, cview] = hash.match(/^classic(?:-(\d+)(?:-(build|card|run|[hd]\d+))?)?$/) || [], now = cards.find((r) => r.id === cid); if (late()) return;
      X = now ? context(now, { date: now.date }, R.cal, info) : null; posters = cards; stable = info; const sx = main.querySelector(".scroll")?.scrollLeft;
      main.innerHTML = X ? `<div class="race solo">${raceView(X, cview, message)}</div>` : classicList(cards); mount(); if (!top && sx && main.querySelector(".scroll")) main.querySelector(".scroll").scrollLeft = sx;
    }
    else {
      const [ix, cal, F] = await Promise.all([loadDays(area), loadCal(area), load("forward").catch(() => null)]), G = area === "nar" ? F?.nar : F;
      const day = ix.days.find((d) => d.date === date) || ix.days[0], [cards, info] = await Promise.all([loadCards(area, day.date), loadHorses(area, day.date)]);
      await pull(day.date, id, area); if (late()) return;
      const now = cards.find((r) => r.id === id) || (wide() ? cards.find((r) => r.course === place) || cards[0] : null); X = now && Object.assign(context(now, day, cal, info), { rule: { ...RULE, ...G?.rule } });
      const sx = main.querySelector(".scroll")?.scrollLeft;
      main.innerHTML = `<div class="shell ${id ? "open" : ""}"><div class="list">${listView(ix.days, day, cards, now)}</div><div class="race">${X ? raceView(X, view, message) : ""}</div></div>`;
      mount();
      if (!top && sx) main.querySelector(".scroll").scrollLeft = sx;
    }
  } catch (e) { if (late()) return; main.innerHTML = `<p class="empty">データを読み込めませんでした。${esc(e.message)}<br><button class="btn" data-retry style="margin-top:12px">もう一度読み込む</button></p>`; }
  const title = (main.querySelector(".race h1") ?? main.querySelector(":scope > .page h1, :scope > h1"))?.textContent.replace(/\s+/g, " ").trim(); document.title = title && tab !== "home" ? `${title}｜買いどき競馬` : "買いどき競馬";
  if (top) { scrollTo(0, 0); main.focus({ preventScroll: true }); }
}
const again = async (sel) => { keep(); keepWant(); await render(); if (sel) main.querySelector(sel)?.focus({ preventScroll: true }); };
addEventListener("hashchange", (e) => { const race = (u) => u.split("#")[1]?.split("-").slice(0, 5).join("-"); message = ""; picked.type = null; quizNext(); if (race(e.oldURL) !== race(e.newURL)) place = null; render(true); });

main.addEventListener("change", (e) => {
  const t = e.target, d = t.dataset, m = X?.m, duel = t.closest("[data-duel]"); if (t.name === "pick") { const h = t.closest("label"), go = main.querySelector(".lock .btn"); go.disabled = false; go.textContent = `${t.value}番 ${h.querySelector(".name").firstChild.textContent}に決める`; return; }
  if (duel) { const v = duel.dataset, ok = duelPick(v.day, v.area, v.duel, v.time, +t.value, +v.ours, +v.crowd); if (ok === "late") { render().then(() => { main.querySelector("[data-said]")?.replaceChildren("発走時刻を過ぎたので、選べませんでした。"); }); return; } const row = t.closest("label"), who = t.closest("details").querySelector("summary .who"); who.replaceChildren(row.querySelector(".num").cloneNode(true), Object.assign(document.createElement("span"), { textContent: row.querySelector(".name").firstChild.textContent })); main.querySelector("[data-said]").textContent = ok === "saved" ? "保存しました。発走までは選び直せます。" : "この端末では保存できません。"; return; }
  if ("restore" in d) { const say = main.querySelector("[data-kept]"); t.files[0]?.text().then((v) => { const n = restore(v); say.textContent = `${n}種類の記録を戻しました。`; setTimeout(() => location.reload(), 900); }).catch((e) => { say.textContent = `戻せませんでした。${e.message}`; }); return; }
  if ("follow" in d) return runFollow(t.value); if ("day" in d) { location.hash = `${area}-${t.value}`; return; } message = "";
  if (t.name === "aim") { want.aim = +t.value; picked.type = null; return again("[name=aim]:checked"); }
  if (t.id === "cover") { want.cover = t.checked; picked.type = null; return again("#cover"); }
  if (t.id === "budget") { message = setBudget(+t.value); picked.type = null; return again("#budget"); }
  if (d.mark) { if (t.value === "◎") for (const k in m.marks) if (m.marks[k] === "◎") m.marks[k] = "○"; if (t.value) m.marks[d.mark] = t.value; else delete m.marks[d.mark]; picked.type = null; return again(`#m${d.mark}`); }
  if (d.mine) { const v = +t.value; if (v > 0 && v < 100) m.mine[d.mine] = v; else delete m.mine[d.mine]; return again("#mine"); }
  if (d.sel) { choose(m, +d.sel, +t.value, t.checked); return again(`#${t.id}`); }
  if (t.id === "sort") { picked.sort = t.value; return again("#sort"); }
  if (t.id === "multi") { m.b.multi = t.checked; return again("#multi"); }
  if (t.id === "how") { m.b.how = t.value; return again("#how"); }
  if (t.id === "bmoney") { m.b.money = Math.min(1000000, Math.max(100, Math.floor(+t.value / 100) * 100 || 100)); if (m.b.money !== +t.value) message = `馬券は100円単位なので、${yen(m.b.money)}円にしました。`; return again("#bmoney"); }
  if (d.stakeAt) { const [i, j] = d.stakeAt.split("/"); m.cart[i].tickets[j].stake = Math.min(1000000, Math.max(0, Math.floor(+t.value / 100) * 100 || 0)); return again(`#${t.id}`); }
  if (d.real) { if (+t.value >= 1) m.real[d.real] = +t.value; else delete m.real[d.real]; return again(`#${t.id}`); }
  if (d.back) { const w = wallet.read(); w.bets[d.back].back = Math.max(0, +t.value || 0); wallet.write(w); return again(); }
});
main.addEventListener("click", async (e) => {
  const b = e.target.closest("button"); if (!b) return; const d = b.dataset, m = X?.m;
  if ("retry" in d) return render();
  if (d.fan) { const h = X.hs[X.at.get(+d.fan)], on = b.getAttribute("aria-pressed") !== "true", shot = main.querySelector("canvas[data-horse]"); if (on ? cheer(h, X.r.nar ? "nar" : "race") : leave(h.name)) { press(b, on); if (on && shot?.width && !face(h.name).includes("<img")) portrait(h.name, shot); } else b.insertAdjacentHTML("afterend", '<span class="sub" role="status">この端末では保存できません。</span>'); return; }
  if (d.unfan) { const was = leave(d.unfan), li = b.closest("li"); if (was) { const e = document.createElement("li"); e.innerHTML = `<div><span class="name">${nm({ name: d.unfan, kana: was.kana })}を外しました</span></div><button class="btn line small">元に戻す</button>`; e.querySelector("button").onclick = (v) => { v.stopPropagation(); back(d.unfan, was); e.replaceWith(li); }; li.replaceWith(e); } return; }
  if (d.ics) { const v = JSON.parse(d.ics); saveFile(`${v[0]}-${v[1]}.ics`, new Blob([calendar(v)], { type: "text/calendar" })); return; }
  if ("backup" in d) { saveFile(`買いどき競馬の控え-${today()}.json`, new Blob([backup()], { type: "application/json" })); main.querySelector("[data-kept]").textContent = "控えを保存しました。"; return; }
  if ("allin" in d) { b.previousElementSibling.classList.remove("long"); b.remove(); return; }
  if ("racecard" in d) { b.disabled = true; const t = await send(await raceCard(X), `予想-${X.r.date}-${X.r.course}${X.r.no}R`, "買いどき競馬の予想"); main.querySelector("[data-carded]").textContent = t; b.disabled = false; return; }
  if ("quiznext" in d) { quizNext(); return render(true); }
  if ("quizshare" in d) { b.disabled = true; const t = await quizShare(quizDay()); main.querySelector("[data-said]").textContent = t; b.disabled = false; return; }
  if ("quizcopy" in d) { const day = quizDay(), t = tally(await sets(day), answers(day)); main.querySelector("[data-said]").textContent = await navigator.clipboard.writeText(words(day, t)).then(() => "コピーしました。", () => "この端末ではコピーできません。"); return; }
  if (runClick(b, (sel) => render().then(() => main.querySelector(sel)?.focus({ preventScroll: true })))) return;
  if (d.tune) return playTune(main, d.tune);
  if (d.film) { const f = document.createElement("iframe"); f.className = "film"; f.title = `${d.name}のレース映像`; f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen"; f.allowFullscreen = true; f.referrerPolicy = "strict-origin-when-cross-origin"; f.src = `https://www.youtube-nocookie.com/embed/${d.film}?autoplay=1&playsinline=1&rel=0`; b.replaceWith(f); return; }
  if ("fight" in d) { m.duel = { bets: nosOf(X, X.tickets), open: false }; return again().then(() => main.querySelector("#real").scrollIntoView({ block: "start" })); }
  if ("open" in d) { m.duel.open = true; return again().then(() => main.querySelector("#real").scrollIntoView({ block: "start" })); }
  if ("refight" in d) { delete m.duel; return again(); }
  if (d.area) { place = null; location.hash = d.area; return; }
  if (d.place) { place = d.place; if (!wide()) return again(`[data-place="${d.place}"]`); const ix = await loadDays(area), day = X?.day || ix.days[0], c = (await loadCards(area, day.date)).find((r) => r.course === d.place); location.hash = `${area}-${day.date}-${c.id}`; return; }
  message = "";
  if ("type" in d) { picked.type = d.type || null; return again().then(() => main.querySelector(".lead")?.scrollIntoView({ block: "start" })); }
  if (d.budget) { message = setBudget(+d.budget); picked.type = null; return again(`[data-budget="${d.budget}"]`); }
  if ("reset" in d) { m.odds = null; return again(); }
  if ("unmine" in d) { m.mine = {}; return again(); }
  if (d.tuneBy || "untune" in d) { const h = d.no && X.hs[X.at.get(+d.no)], ok = saveTunes(h ? shift(d.kind, h, +d.tuneBy) : forget(X.hs)), id = b.id; picked.type = null; if (!ok) message = "この端末では補正を保存できません。"; await again(); if (id) (main.querySelector(`#${id}:enabled`) ?? main.querySelector(`#${id.slice(0, -1)}${id.endsWith("u") ? "d" : "u"}`))?.focus({ preventScroll: true }); return; }
  if (d.bt) { setKind(m, d.bt); return again(`[data-bt="${d.bt}"]`); }
  if (d.way) { setWay(m, d.way); return again(`[data-way="${d.way}"]`); }
  if ("clear" in d) { clear(m); return again("[data-clear]"); }
  if ("fill" in d) { if (fill(X)) return again("[data-fill]"); message = "印がまだありません。「出馬表」か「予想」の出走馬で、◎や○を付けてください。"; return again("[data-fill]").then(() => scrollTo(0, 0)); }
  if ("add" in d) { if (add(X)) again().then(() => main.querySelector("#cart").scrollIntoView({ block: "start" })); return; }
  if (d.drop) { m.cart.splice(+d.drop, 1); return again("#cart button"); }
  if ("empty" in d) { m.cart = []; m.real = {}; return again(); }
  if ("copy" in d) { const p = propose(X.b, { aim: want.aim, cover: want.cover && canCover(), budget: want.budget, axis: X.axis, prefer: X.prefer, drop: X.drop }), c = p.compare.find((q) => q.legs[0].t === picked.type) || p.best; m.cart = pack(X, c.legs); keep(); location.hash = `${X.base}-build`; return; }
  if (d.save) { const w = wallet.read(); if (+d.stake > roomOf(w)) { const t = main.querySelector(".saved, .save p"); t.textContent = `今月の残りは${yen(roomOf(w))}円です。上限を超えるので記録しませんでした。`; t.setAttribute("role", "status"); return; } w.bets.unshift({ on: today(), memo: d.save, stake: +d.stake, back: 0 }); const ok = wallet.write(w); await again("[data-save]"); const s = main.querySelector(".saved, .save p"); s.textContent = ok ? "記録しました。払戻は「収支」で入力できます。" : "この端末では記録を保存できません。"; s.setAttribute("role", "status"); return; }
  if (d.del) { if (d.sure) { const w = wallet.read(); w.bets.splice(+d.del, 1); wallet.write(w); again(); } else { d.sure = 1; b.textContent = "本当に消す"; } }
});
let left = [today(), Date.now()];
document.addEventListener("visibilitychange", () => { if (document.hidden) { left = [today(), Date.now()]; return; } if ((left[0] !== today() || Date.now() - left[1] > 18e5) && !main.querySelector("form :focus, [data-run], [data-dress], iframe[data-player]")) render(); });
main.addEventListener("redraw", () => render());
main.addEventListener("toggle", (e) => { if (e.target.matches("[data-sell]")) picked.sell = e.target.open; }, true);
main.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing && e.target.matches("input[type=number]") && !e.target.form) e.target.blur(); });
main.addEventListener("submit", (e) => {
  e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); message = "";
  if (e.target.id === "quiz") { const { day, at } = e.target.dataset; quizPick(day, +at, +f.pick).then((ok) => { if (day !== quizDay()) history.replaceState(null, "", `#quiz-${day}`); return render(true).then(() => { if (!ok) main.querySelector(".quizhead")?.insertAdjacentHTML("beforeend", '<p class="sub" role="status">この端末では記録を保存できません。閉じると消えます。</p>'); }); }); return; }
  if (e.target.id === "find") { const out = main.querySelector("[data-found]"); out.textContent = "探しています"; search(f.word).then((list) => { out.innerHTML = list.length ? `<ul class="fans">${list.map((o) => `<li><a href="${horseLink(o)}">${cap(o.h)}<span class="name">${nm(o.h)}<small>${slash(o.day)} ${esc(o.r.course)}${o.r.no}R</small></span></a></li>`).join("")}</ul>` : `<p class="sub">近い開催の出走馬の中には見つかりませんでした。</p>`; }); return; }
  if (e.target.id === "odds") { X.m.odds = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, +v || 0])); picked.type = null; again().then(() => scrollTo(0, 0)); }
  if (e.target.id === "limit") { const w = wallet.read(); w.limit = +f.limit; wallet.write(w); again(); }
});
render();
