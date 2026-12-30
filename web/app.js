import { propose } from "./plan.js";
import { RULE } from "./stake.js";
import { forest } from "./charts.js";
import { mountRun, pictures, runClick, runFollow, leaveRun } from "./live.js";
import { mountDress, seenReady } from "./dress.js";
import { recordView, moneyView, guideView } from "./pages.js";
import { homeView, myView, backup, restore } from "./home.js";
import { quizView, quizPick, quizNext, quizShare, sets, answers, tally, words, number } from "./quiz.js";
import { duelView, pick as duelPick } from "./duel.js";
import { worldsClick, mountWorlds } from "./worlds.js";
import { boothClick, mountBooth } from "./booth.js";
import { oracleView, oracleClick, mountOracle } from "./oracle.js";
import { cheer, leave, back, press, portrait, search, face, horseLink, calendar } from "./fans.js";
import { send } from "./share.js";
import { fanfareView, playTune } from "./fanfare.js";
import { playView, startLoad, hideStart } from "./play.js";
import { jot, close, keepUp } from "./ledger.js";
import { loadPaper, keepPaper, dropPaper, paperView } from "./paper.js";
import { tellOpen, loadVisits, visitsView } from "./visits.js";
import { callOf } from "./advice.js";
import { choose as adjust, forget, dropOld, saveTunes } from "./tune.js";
import { loadVoices, voiceOf } from "./voices.js";
import { mountTerms, closeTerm } from "./term.js";
import { keepPhrases } from "./lines.js";
import { inside, esc, yen, cap, load, today, nm, namesReady, slash, times, roomOf, saveFile } from "./util.js";
import { AREA, areaOf, loadDays, loadCards, loadHorses, loadCal } from "./areas.js";
import { wallet, want, canCover, keepWant, setBudget, keep, picked } from "./desk.js";
import { latest, soon, pull } from "./odds.js";
import { context, nosOf } from "./context.js";
import { classicList } from "./classic.js";
import { raceCard } from "./card.js";
import { pack, choose, clear, setWay, setKind, fill, add } from "./build.js";
import { listView, coursesOf } from "./list.js";
import { raceView } from "./race.js";
import { dataView, courseView, choose as pickData, loadSheet } from "./data.js";
import { loadMemos, keepMemo, memoOf, draft, dropMemo, backMemo } from "./memo.js";
import { howView } from "./why.js";
import { setNotice, noticeView } from "./notice.js";
import { claim, meet, sendKept } from "./keep.js";

const main = document.getElementById("main"), wide = () => matchMedia("(min-width:900px)").matches;
let area = "race", place = null, message = "", X = null; // 見ている主催と競馬場、操作のあとの案内、開いているレース

// 開いているレースの直前オッズを、1分ごとに見に行く
async function refresh() {
  const r = X?.r, was = r && latest(r)?.asOf; if (!r || !soon(r) || document.hidden || document.activeElement?.matches("input, select, textarea") || main.querySelector("[data-run], [data-worlds], [data-booth]")) return; // シミュレーションの途中では、描き直さない
  await pull(r.date, r.id, areaOf(r)); if (X?.r === r && latest(r)?.asOf !== was) await render();
}
setInterval(async () => { await refresh(); if (!document.hidden) { keepUp(); sendKept(); } }, 60e3);

// ---- 馬の絵 -----------------------------------------------------------------
let posters = [], stable = {};
function mount() {
  const list = [...main.querySelectorAll("canvas[data-poster]")].map((c) => { const r = posters.find((q) => q.id === c.dataset.poster), k = +r.id.slice(6, 8), hs = r.horses.map((h) => ({ ...h, ...stable[`${r.id}/${h.no}`] })), h = hs.reduce((a, b) => (b.odds < a.odds ? b : a)); return { canvas: c, race: r, h, hs, phase: (k % 5) * .2 + .08 }; });
  main.querySelectorAll("canvas[data-horse]").forEach((c) => list.push({ canvas: c, race: X.r, h: X.hs[X.at.get(+c.dataset.horse)], hs: X.hs, phase: .32 }));
  // 3Dの部品は約7MBあるので、絵が画面に入ってから読む
  const late = new IntersectionObserver((seen) => { const now = seen.filter((e) => e.isIntersecting).map((e) => list.find((v) => v.canvas === e.target)); if (!now.length) return; late.disconnect(); pictures([...now, ...list.filter((v) => !now.includes(v))]); }, { rootMargin: "120px" }); list.forEach((v) => late.observe(v.canvas));
  if (main.querySelector("[data-run]")) mountRun(X, main); else leaveRun(); mountWorlds(X, main); mountBooth(X, main); mountDress(X, main);
}

// ---- 画面の切り替え。どのページも、読み終えてから描く関数を返す ----------------------------
// 腕だめしの日。先の日付と、始まる前の日付は、今日にする
const quizDay = () => { const d = location.hash.match(/^#quiz-(\d{4}-\d\d-\d\d)$/)?.[1]; return d && d <= today() && number(d) > 0 ? d : today(); };
const plain = (html, then) => () => { X = null; leaveRun(); main.innerHTML = html; then?.(); };
// 同じ画面を描き直すとき、開いた欄・全頭の表示・入れかけのオッズを残す。戻り値は、描いたあとに呼ぶ
function hold() {
  const name = (e) => e.querySelector("summary")?.textContent, open = new Map([...main.querySelectorAll("details")].map((e) => [name(e), e.open])), every = main.querySelector(".field2") && !main.querySelector("[data-allin]"), typed = [...main.querySelectorAll("#odds input")].filter((e) => e.value !== e.defaultValue).map((e) => [e.name, e.value]);
  return () => {
    main.querySelectorAll("details").forEach((e) => { const was = open.get(name(e)); if (was !== undefined) e.open = was; });
    if (every) { main.querySelector(".field2")?.classList.remove("long"); main.querySelector("[data-allin]")?.remove(); }
    for (const [k, v] of typed) { const e = main.querySelector(`#odds input[name="${k}"]`); if (e) e.value = v; }
  };
}
function swap(html, top) { // 表を横へ動かした位置も、描き直しても残す
  const left = main.querySelector(".scroll")?.scrollLeft, back = top ? null : hold(); main.innerHTML = html; back?.(); mount();
  const box = main.querySelector(".scroll"); if (!top && left && box) box.scrollLeft = left;
}
const PAGE = {
  home: async () => plain(await homeView(context, pull)),
  play: async () => plain(await playView()),
  start: async () => plain(await startLoad()),
  my: async () => { await close(); return plain(await myView(wallet.read())); },
  quiz: async () => plain(await quizView(quizDay())),
  duel: async () => plain(await duelView(context, pull)),
  money: async () => plain(moneyView(wallet.read())),
  async paper() { const [list, F] = await Promise.all([loadPaper(true), load("forward").catch(() => null)]); return plain(paperView(list, F)); },
  async visits() { const [v, F] = await Promise.all([loadVisits(), load("forward").catch(() => null)]); return plain(visitsView(v, today(), F)); },
  notice: async () => plain(await noticeView()),
  guide: async () => plain(guideView()),
  how: async () => plain(howView(await fetch("influence.json").then((r) => { if (!r.ok) throw new Error(`influence（${r.status}）`); return r.json(); }))),
  data: async () => plain(await dataView()),
  course: async (hash) => plain(await courseView(hash.slice(7), X)),
  fanfare: async () => plain(fanfareView(inside)),
  oracle: async () => plain(await oracleView(), () => mountOracle(main)),
  async record() {
    const [R, F] = await Promise.all([load("record"), load("forward").catch(() => null)]);
    return plain(recordView(R, F), () => {
      forest(main.querySelector("[data-chart]"), [{ head: "ねらう倍率に合わせた買い目" }, ...R.rows.map((o) => ({ name: `${times(o.aim)}${o.cover ? "＋押さえ" : ""}`, roi: o.roi, ci: o.ci, own: true })), { head: "比較用の単純な買い方" }, ...Object.entries(R.base).map(([name, v]) => ({ name, ...v }))]);
      forest(main.querySelector("[data-value]"), R.value.map((o) => ({ ...o, name: `${o.name}（${yen(o.bets)}点）`, own: true })));
    });
  },
  async classic(hash) {
    const [cards, info, R] = await Promise.all([load("classic"), load("classic-horses"), load("record")]), [, id, view] = hash.match(/^classic(?:-(\d+)(?:-(build|card|run|worlds|booth|[hd]\d+))?)?$/) || [], now = cards.find((r) => r.id === id);
    return (top) => { X = now ? context(now, { date: now.date }, R.cal, info) : null; posters = cards; stable = info; swap(X ? `<div class="race solo">${raceView(X, view, message)}</div>` : classicList(cards), top); };
  },
  race: races, nar: races,
};
async function races(hash) {
  const [, date, id, view] = hash.match(/^(?:race|nar)(?:-(\d{4}-\d\d-\d\d)(?:-(\d+)(?:-(build|card|data|voice|tune\d*|run|worlds|booth|[hd]\d+))?)?)?$/) || [], here = area;
  const [ix, cal, F] = await Promise.all([loadDays(here), loadCal(here), load("forward").catch(() => null)]), rule = { ...RULE, ...(here === "nar" ? F?.nar : F)?.rule };
  const day = ix.days.find((d) => d.date === date) || ix.days[0], [cards, info] = await Promise.all([loadCards(here, day.date), loadHorses(here, day.date)]), [voices] = await Promise.all([here === "race" ? loadVoices() : [], pull(day.date, id, here), loadPaper().catch(() => null), loadMemos().catch(() => null)]), sheet = here === "race" && (view === "data" || view?.[0] === "h") ? await loadSheet(day.date) : null; // 記録を読めないときは、その欄だけを出さない
  return (top) => {
    jot(cards, day, cal); const now = cards.find((r) => r.id === id) || (wide() ? cards.find((r) => r.course === place) || cards[0] : null), courses = coursesOf(cards);
    X = now && Object.assign(context(now, day, cal, info), { rule, mates: cards.filter((r) => r.course === now.course), here: courses, sheet: sheet?.[now.id], voice: voiceOf(now, voices) }); if (id && now) place = now.course; else if (!courses.includes(place)) place = now?.course ?? courses[0];
    swap(`<div class="shell ${id && now ? "open" : ""}"><div class="list">${listView({ area, place, days: ix.days, day, cards, now, cal })}</div><div class="race">${X ? raceView(X, view, message) : ""}</div></div>`, top);
  };
}
const GROUP = { nar: "race", data: "race", course: "race", quiz: "play", duel: "play", classic: "play", fanfare: "play", oracle: "play", how: "start", record: "start", guide: "start", money: "my", paper: "my", visits: "my", notice: "my" }; // 下の並びで、どの見出しを選んだ形にするか
let turn = 0;
const toHorse = () => X?.tuning && main.querySelector(`[data-tuning="${X.tuning}"]`)?.scrollIntoView({ block: "center" }); // 馬番つきのリンクで開いた補正は、その馬まで送る
async function render(top) {
  const my = ++turn, late = () => my !== turn; await Promise.all([seenReady, namesReady]); if (late()) return;
  const hash = location.hash.slice(1) || "home", tab = hash.split("-")[0]; if (AREA[tab]) area = tab;
  document.querySelectorAll("[data-tab]").forEach((a) => (a.dataset.tab === (GROUP[tab] ?? tab) ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  try { const draw = await (PAGE[tab] ?? races)(hash); if (late()) return; closeTerm(); draw(top); message = ""; } // 案内は1回だけ出す。オッズの更新で描き直したときに、もう一度出さない
  catch (e) { if (late()) return; main.innerHTML = `<p class="empty">データを読み込めませんでした。${esc(e.message)}<br><button class="btn" data-retry style="margin-top:12px">もう一度読み込む</button></p>`; }
  const title = (main.querySelector(".race h1") ?? main.querySelector(":scope > .page h1, :scope > h1"))?.textContent.replace(/\s+/g, " ").trim(); document.title = title && tab !== "home" ? `${title}｜もしも競馬` : "もしも競馬";
  if (top) { scrollTo(0, top === true ? 0 : top.y); main.focus({ preventScroll: true }); }
  if (top === true) toHorse();
  keepUp(); sendKept(); // 補正した予想を、発走前に残す。変わった記録は、サーバーにも控える
}
const focus = (sel) => main.querySelector(sel)?.focus({ preventScroll: true }), say = (sel, text) => { main.querySelector(sel).textContent = text; };
const again = async (sel) => { keep(); keepWant(); await render(); if (sel) focus(sel); }; // 選んだことを残して、描き直す
const showAt = (sel) => again().then(() => main.querySelector(sel)?.scrollIntoView({ block: "start" }));
const money = (v, least) => Math.min(1000000, Math.max(least, Math.floor(v / 100) * 100 || least)); // 馬券は100円単位
const unit = (v) => (v > 1000000 ? "入力できるのは100万円までなので、" : "馬券は100円単位なので、");
const editWallet = (change) => { const w = wallet.read(); change(w); return wallet.write(w); };
// 「戻る」で前の画面へ来たときは、見ていた位置から見せる。履歴の1件ごとに番号を付け、離れるときの位置を覚える
const spots = (() => { try { return JSON.parse(sessionStorage.getItem("spots")) ?? {}; } catch { return {}; } })(); let spot = history.state?.spot, count = 0;
const sign = () => { spot = `${Date.now()}-${++count}`; history.replaceState({ spot }, ""); }; history.scrollRestoration = "manual"; const first = spots[spot]; if (!spot) sign();
addEventListener("pagehide", () => { spots[spot] = scrollY; try { sessionStorage.setItem("spots", JSON.stringify(spots)); } catch { /* 残せなければ、上から見せる */ } });
addEventListener("hashchange", () => { spots[spot] = scrollY; spot = history.state?.spot; const y = spot && spots[spot]; if (!spot) sign(); message = ""; picked.type = null; picked.horse = undefined; quizNext(); render(y ? { y } : true); });

// ---- 押したとき。名前は、ボタンの data-○○。d はその値、b はボタン、m はレースのメモ -----------------
const STAY = { // 出ている案内（message）を残すもの
  retry: () => render(),
  pick: (d) => { const sel = pickData(d.pick); const back = hold(); return render().then(() => { back(); focus(sel); }); }, // 「データ」の切り替え
  jump: (d) => main.querySelector(`#${d.jump}`)?.scrollIntoView(),
  async unmemo(d) { try { await dropMemo(d.unmemo); } catch { return; } return render(); },
  async rememo() { try { await backMemo(); } catch { return; } return render(); },
  async notice(d, b) { b.disabled = true; let text; try { text = await setNotice(d.notice === "on"); } catch (e) { text = e.message || "設定できませんでした。"; } await render(); say("[data-noticed]", text); },
  hideStart(d, b) { hideStart(); b.closest(".startline").remove(); main.focus({ preventScroll: true }); },
  fan(d, b) {
    const h = X.hs[X.at.get(+d.fan)], on = b.getAttribute("aria-pressed") !== "true", shot = main.querySelector("canvas[data-horse]");
    if (!(on ? cheer(h, areaOf(X.r)) : leave(h.name))) return b.insertAdjacentHTML("afterend", '<span class="sub" role="status">この端末では保存できません。</span>');
    press(b, on); if (on && shot?.width && !face(h.name).includes("<img")) portrait(h.name, shot);
  },
  unfan(d, b) {
    const was = leave(d.unfan), li = b.closest("li"); if (!was) return;
    const e = document.createElement("li"); e.innerHTML = `<div><span class="name">${nm({ name: d.unfan, kana: was.kana })}を外しました</span></div><button class="btn line small">元に戻す</button>`;
    e.querySelector("button").onclick = (v) => { v.stopPropagation(); back(d.unfan, was); e.replaceWith(li); }; li.replaceWith(e);
  },
  ics(d) { const v = JSON.parse(d.ics); saveFile(`${v[0]}-${v[1]}.ics`, new Blob([calendar(v)], { type: "text/calendar" })); },
  async claim(d, b) { b.disabled = true; if (await claim()) return render(); b.disabled = false; say("[data-kept]", "つながりませんでした。もう一度押してください。"); },
  backup() { saveFile(`もしも競馬の控え-${today()}.json`, new Blob([backup()], { type: "application/json" })); say("[data-kept]", "控えを保存しました。"); },
  allin(d, b) { b.previousElementSibling.classList.remove("long"); b.remove(); },
  async racecard(d, b) { b.disabled = true; say("[data-carded]", await send(await raceCard(X), `予想-${X.r.date}-${X.r.course}${X.r.no}R`, "もしも競馬の予想")); b.disabled = false; },
  quiznext() { quizNext(); return render(true); },
  async quizshare(d, b) { b.disabled = true; say("[data-said]", await quizShare(quizDay())); b.disabled = false; },
  async quizcopy() { const day = quizDay(), t = tally(await sets(day), answers(day)); say("[data-said]", await navigator.clipboard.writeText(words(day, t)).then(() => "コピーしました。", () => "この端末ではコピーできません。")); },
  tune: (d) => playTune(main, d.tune),
  film(d, b) { const f = document.createElement("iframe"); f.className = "film"; f.title = `${d.name}のレース映像`; f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen"; f.allowFullscreen = true; f.referrerPolicy = "strict-origin-when-cross-origin"; f.src = `https://www.youtube-nocookie.com/embed/${d.film}?autoplay=1&playsinline=1&rel=0`; b.replaceWith(f); },
  fight(d, b, m) { m.duel = { bets: nosOf(X, X.tickets), open: false }; return showAt("#real"); },
  open(d, b, m) { m.duel.open = true; return showAt("#real"); },
  refight(d, b, m) { delete m.duel; return again(); },
  area(d) { const day = main.querySelector("[data-day]")?.value; place = null; location.hash = day ? `${d.area}-${day}` : d.area; }, // 同じ日の開催があれば、その日のまま
  async place(d) {
    place = d.place; if (!wide()) return again(`[data-place="${d.place}"]`);
    const ix = await loadDays(area), day = X?.day || ix.days[0], c = (await loadCards(area, day.date)).find((r) => r.course === d.place); location.hash = `${area}-${day.date}-${c.id}`;
  },
};
const FIRST = ".adjust summary"; // 押したボタンが消えるときに、次に選ぶ場所
function retune(all, sel) { picked.type = null; if (!saveTunes(all)) message = "この端末では補正を保存できません。"; return again(sel); }
// 毎回1万円の記録。送っている間の二度押しを防ぎ、終わったら欄の見出しが見える所で結果を出す
async function paper(b, work, sel) { b.disabled = true; try { await work(); } catch (e) { message = `記録を変えられませんでした。${esc(e.message)}`; } return again(sel); }
const PRESS = { // 案内を消してから動くもの
  paper: (d, b) => { const x = X; return paper(b, () => keepPaper(x, callOf(x), d.paper), "[data-unpaper]"); },
  unpaper: (d, b) => { const x = X; return paper(b, () => dropPaper(x), "[data-paper]"); },
  type(d) { picked.type = d.type || null; return showAt(".lead"); },
  budget(d) { message = setBudget(+d.budget); picked.type = null; return again(`[data-budget="${d.budget}"]`); },
  reset(d, b, m) { b.form.reset(); m.odds = null; return again(); },
  unmine(d, b, m) { m.mine = {}; return again(); },
  level: (d, b) => { picked.horse = +d.no; return retune(adjust(d.kind, X.hs[X.at.get(+d.no)], X.r.course, +d.level), `#${b.id}`); },
  untune: () => retune(forget(X.hs, X.r.course), FIRST),
  unold: () => retune(dropOld(), FIRST),
  bt(d, b, m) { setKind(m, d.bt); return again(`[data-bt="${d.bt}"]`); },
  way(d, b, m) { setWay(m, d.way); return again(`[data-way="${d.way}"]`); },
  clear(d, b, m) { clear(m); return again("[data-clear]"); },
  fill() { if (fill(X)) return again("[data-fill]"); message = "印がまだありません。「出馬表」か「サイトの予想」の出走馬で、◎や○を付けてください。"; return again("[data-fill]").then(() => scrollTo(0, 0)); },
  add() { if (add(X)) return showAt("#cart"); },
  drop(d, b, m) { m.cart.splice(+d.drop, 1); return again("#cart button"); },
  empty(d, b, m) { m.cart = []; m.real = {}; return again(); },
  copy(d, b, m) { const p = propose(X.b, { aim: want.aim, cover: want.cover && canCover(), budget: want.budget, axis: X.axis, prefer: X.prefer, drop: X.drop }), c = p.compare.find((q) => q.legs[0].t === picked.type) || p.best; m.cart = pack(X, c.legs); keep(); location.hash = `${X.base}-build`; },
  async save(d, b) {
    const tell = (text) => { // ボタンのそばに出す。上限を使い切って買い目が消えたときや、買い目がたたまれたときは、画面の上に出す
      let s = main.querySelector(".saved, .save p"); if (!s || s.closest("details:not([open])")) { s = main.querySelector(".race > [role=status]"); scrollTo(0, 0); }
      if (s) { s.textContent = text; s.setAttribute("role", "status"); } // 描き直す間に、ほかのページへ移っていたら出さない
    }, room = roomOf(wallet.read());
    if (+d.stake > room) return tell(`今月の残りは${yen(room)}円です。上限を超えるので記録しませんでした。`);
    if (!d.sure && wallet.read().bets.some((v) => v.on === today() && v.memo === d.save && v.stake === +d.stake)) { d.sure = 1; b.textContent = "もう1件として記録する"; return tell("同じレース・券種・金額の記録が、今日すでにあります。"); }
    const ok = editWallet((w) => w.bets.unshift({ on: today(), memo: d.save, stake: +d.stake, back: 0 })); await again("[data-save]"); tell(ok ? "記録しました。払戻は「収支」で入力できます。" : "この端末では記録を保存できません。");
  },
  del(d, b) { if (!d.sure) { d.sure = 1; b.textContent = "本当に消す"; return; } editWallet((w) => w.bets.splice(+d.del, 1)); return again(); },
};
const pickBy = (table, d) => table[Object.keys(table).find((k) => k in d)];
main.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b || worldsClick(b) || boothClick(b) || oracleClick(b) || runClick(b, (sel) => render().then(() => focus(sel)))) return;
  const d = b.dataset, m = X?.m, stay = pickBy(STAY, d); if (stay) return stay(d, b, m); message = ""; pickBy(PRESS, d)?.(d, b, m);
});

// ---- 入力したとき。名前は、欄の data-○○ か id か name。t は欄、m はレースのメモ ----------------------
const setWant = (key, v, sel) => { want[key] = v; picked.type = null; return again(sel); };
const keepAt = (t) => again(`#${t.id}`);
function duelChange(t, { dataset: v }) {
  const ok = duelPick(v.day, v.area, v.duel, v.time, +t.value, +v.ours, +v.crowd); if (ok === "late") return render().then(() => { main.querySelector("[data-said]")?.replaceChildren("発走時刻を過ぎたので、選べませんでした。"); });
  const row = t.closest("label"), who = t.closest("details").querySelector("summary .who"); who.replaceChildren(row.querySelector(".num").cloneNode(true), Object.assign(document.createElement("span"), { textContent: row.querySelector(".name").firstChild.textContent }));
  say("[data-said]", ok === "saved" ? "保存しました。発走までは選び直せます。" : "この端末では保存できません。");
}
const FIELD_STAY = { // 出ている案内を残すもの
  pick(t) { const go = main.querySelector(".lock .btn"); go.disabled = false; go.textContent = `${t.value}番 ${t.closest("label").querySelector(".name").firstChild.textContent}に決める`; },
  restore(t) { t.files[0]?.text().then((v) => { say("[data-kept]", `${restore(v)}種類の記録を戻しました。`); setTimeout(() => location.reload(), 900); }).catch((e) => say("[data-kept]", `戻せませんでした。${e.message}`)); },
  follow: (t) => runFollow(t.value),
  day(t) { location.hash = `${area}-${t.value}`; },
};
const FIELD = { // 案内を消してから動くもの
  aim: (t) => setWant("aim", +t.value, "[name=aim]:checked"),
  cover: (t) => setWant("cover", t.checked, "#cover"),
  budget(t) { message = setBudget(+t.value); picked.type = null; return keepAt(t); },
  mark(t, no, m) { if (t.value === "◎") for (const k in m.marks) if (m.marks[k] === "◎") m.marks[k] = "○"; if (t.value) m.marks[no] = t.value; else delete m.marks[no]; picked.type = null; return keepAt(t); },
  mine(t, no, m) { const v = +t.value; if (v > 0 && v < 100) m.mine[no] = v; else { delete m.mine[no]; if (t.value) message = "自分の勝率は、0より大きく100より小さい数字で入れてください。"; } return keepAt(t); },
  sel(t, col, m) { choose(m, +col, +t.value, t.checked); return keepAt(t); },
  sort(t) { picked.sort = t.value; return keepAt(t); },
  multi(t, _, m) { m.b.multi = t.checked; return keepAt(t); },
  how(t, _, m) { m.b.how = t.value; return keepAt(t); },
  bmoney(t, _, m) { m.b.money = money(+t.value, 100); if (m.b.money !== +t.value) message = `${unit(+t.value)}${yen(m.b.money)}円にしました。`; return keepAt(t); },
  stakeAt(t, at, m) { const [i, j] = at.split("/"); const v = (m.cart[i].tickets[j].stake = money(+t.value, 0)); if (v !== +t.value) message = `${unit(+t.value)}${yen(v)}円にしました。`; return keepAt(t); },
  real(t, key, m) { if (+t.value >= 1) m.real[key] = +t.value; else { delete m.real[key]; if (t.value) message = "オッズは1.0以上の数字で入れてください。"; } return keepAt(t); },
  back(t, i) { editWallet((w) => { w.bets[i].back = Math.max(0, +t.value || 0); }); return again(); },
};
main.addEventListener("change", (e) => {
  const t = e.target, d = t.dataset, duel = t.closest("[data-duel]"); if (duel) return duelChange(t, duel);
  const find = (table) => Object.keys(table).find((k) => k in d || k === (t.id || t.name)), stay = find(FIELD_STAY); if (stay) return FIELD_STAY[stay](t);
  message = ""; const key = find(FIELD); FIELD[key]?.(t, d[key], X?.m);
});

// ---- 送ったとき。名前は、form の id。f は入れた値 ------------------------------------------
const SUBMIT = {
  async memo(v, form) { const h = X.hs[X.at.get(+form.dataset.memo)], b = form.querySelector("button"), say = form.querySelector("[role=status]"); b.disabled = true; try { await keepMemo(h, v.text); const e = form.querySelector("textarea"); e.value = e.defaultValue = memoOf(h); say.textContent = v.text.trim() ? "残しました。次に走るときにホームへ出ます。" : "メモを消しました。"; } catch (e) { say.textContent = `残せませんでした。${e.message}`; } b.disabled = false; },
  quiz(f, form) {
    const { day, at } = form.dataset; quizPick(day, +at, +f.pick).then((ok) => { if (day !== quizDay()) history.replaceState(history.state, "", `#quiz-${day}`); return render(true).then(() => { if (!ok) main.querySelector(".quizhead")?.insertAdjacentHTML("beforeend", '<p class="sub" role="status">この端末では記録を保存できません。閉じると消えます。</p>'); }); });
  },
  find(f) {
    const out = main.querySelector("[data-found]"); out.textContent = "探しています";
    search(f.word).then((list) => { out.innerHTML = list.length ? `<ul class="fans">${list.map((o) => `<li><a href="${horseLink(o)}">${cap(o.h)}<span class="name">${nm(o.h)}<small>${slash(o.day)} ${esc(o.r.course)}${o.r.no}R</small></span></a></li>`).join("")}</ul>` : `<p class="sub">近い開催の出走馬の中には見つかりませんでした。</p>`; });
  },
  odds(f) { X.m.odds = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, +v || 0])); picked.type = null; again().then(() => scrollTo(0, 0)); },
  limit(f) { editWallet((w) => { w.limit = +f.limit; }); again(); },
};
main.addEventListener("submit", (e) => { e.preventDefault(); message = ""; SUBMIT[e.target.id]?.(Object.fromEntries(new FormData(e.target)), e.target); });

// ---- そのほか ---------------------------------------------------------------
let left = [today(), Date.now()];
document.addEventListener("visibilitychange", () => { tellOpen(); if (document.hidden) { left = [today(), Date.now()]; sendKept(true); return; } if ((left[0] !== today() || Date.now() - left[1] > 18e5) && !main.querySelector("form :focus, [data-run], [data-worlds], [data-booth], [data-dress], iframe[data-player]")) render(); });
main.addEventListener("redraw", () => render());
main.addEventListener("toggle", (e) => { if (e.target.matches("[data-sell]")) picked.sell = e.target.open; const no = +e.target.dataset?.tuning; if (no) { if (e.target.open) picked.horse = no; else if (picked.horse === no) picked.horse = null; } }, true);
// 補正で別の馬を開くと、上で開いていた馬が閉じて行がずれる。押した行を、押したときの高さに保つ
main.addEventListener("click", (e) => { const s = e.target.closest("[data-tuning] summary"), y = s?.getBoundingClientRect().top; if (s) requestAnimationFrame(() => scrollBy(0, s.getBoundingClientRect().top - y)); });
main.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing && e.target.matches("input[type=number]") && !e.target.form) e.target.blur(); });
main.addEventListener("input", (e) => { if (e.target.id === "memotext") draft(X.hs[X.at.get(+e.target.form.dataset.memo)], e.target.value); }); // 書きかけは、ほかの画面へ移っても残す
main.addEventListener("focusin", (e) => { if (e.target.matches("input[type=number]")) e.target.select(); }); // 押したら、そのまま新しい数字を打てるように
mountTerms(); keepPhrases([main, document.querySelector("footer"), document.getElementById("hint")]);
tellOpen(); // 開いた日を数える。見たページは送らない
render(first ? { y: first } : undefined).then(() => first || toHorse());
meet().then((moved) => (moved && !main.querySelector("form :focus, [data-run], [data-worlds], [data-booth], [data-dress]") ? render() : null)).then(() => sendKept()); // 消えていた記録や、ほかの端末の記録を戻す
