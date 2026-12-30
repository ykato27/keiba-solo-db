// 「予言の生中継」。AIが1回だけ走らせるレースを、全員が同じ時刻に見る。何時に何を走らせるかは program.js が決める
import { esc, more, n, load, forget, store, today, slash, nm, kanaOf, toPlay } from "./util.js";
import { loadDays, loadCards, loadHorses, loadCal, AREA } from "./areas.js";
import { context } from "./context.js";
import { prepare } from "./sim.js";
import { program, left, showing } from "./program.js";
import { field, replay, greet, aloudButton } from "./live.js";
import { webgl } from "./dress.js";
import { sunAt } from "./course.js";

const box = store("oracle", { seen: [] }), KEEP = 30, RUN = 15e4; // 見た予言。結果が翌日に入るので、この端末に残して比べる。RUN は、走り終わるまでのおよその長さ
const memory = () => { const { seen } = box.read(); return Array.isArray(seen) ? seen.filter((s) => s?.key && s.id && s.date && s.on && s.name && s.horse) : []; }; // 壊れた記録は読まない
const clock = (t) => new Date(t).toLocaleTimeString("ja-JP", { hour: "numeric", minute: "2-digit" }), nameOf = ({ r, real }) => (real ? `${r.course}${r.no}R${r.title ? `　${r.title}` : ""}` : `${r.date.slice(0, 4)} ${r.name}`), dayOf = (t) => new Date(t).toLocaleDateString("sv-SE");
let list = [], now = null;
const nextDay = (d) => dayOf(+new Date(`${d}T12:00`) + 864e5);
// 今日と明日の番組。開催日の一覧が読めないときは、開催のない日と区別できないので、番組を出さない
async function plan() {
  const [ix, classics] = await Promise.all([loadDays("race"), load("classic").catch(() => [])]), day = today(), has = (d) => ix.days.some((v) => v.date === d);
  return (await Promise.all([day, nextDay(day)].map(async (d) => program(d, has(d) ? await loadCards("race", d) : [], classics, !has(d) && !ix.next?.includes(d))))).flat();
}

// ---- 空。太陽の高さは、いまの中山競馬場の本当の値 ----
const SKY = [[-.3, "#0d1420", "#1a2433"], [-.12, "#1d2438", "#473f57"], [0, "#4a5678", "#e59a72"], [.12, "#7fa3c2", "#f2d2a6"], [.35, "#7db4d8", "#dcebee"], [.6, "#6aaad6", "#d6eaf1"]], hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), blend = (a, b, t) => `rgb(${hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t)).join(" ")})`;
const LAND = `<svg viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true"><path d="M0 68C90 50 150 62 230 44S380 62 470 46 640 62 740 40 900 58 1000 46V120H0Z" fill="#8f9fae"/><path d="M0 86C120 72 260 84 400 76S700 84 1000 70V130H0Z" fill="#66805a"/><path d="M0 94H1000V200H0Z" fill="#6f8a4c"/><path d="M0 112H1000" stroke="#fff" stroke-width="2.4"/>${Array.from({ length: 34 }, (_, i) => `<path d="M${i * 30 + 6} 112V121" stroke="#fff" stroke-width="1.4"/>`).join("")}</svg>`;
const sun = (t) => { const d = new Date(t); return sunAt(35.7255, 139.961, d.toLocaleDateString("sv-SE"), `${d.getHours()}:${d.getMinutes()}`).alt; }, X = (t) => { const d = new Date(t); return ((d.getHours() + d.getMinutes() / 60) - 5) / 14 * 100; }, Y = (alt) => Math.max(9, 62 - alt / .6 * 48);
function paint(el, t) {
  const alt = sun(t), k = Math.max(0, SKY.findLastIndex((s) => s[0] <= alt)), a = SKY[k], b = SKY[Math.min(SKY.length - 1, k + 1)], f = a === b ? 0 : Math.min(1, Math.max(0, (alt - a[0]) / (b[0] - a[0])));
  el.style.background = `linear-gradient(${blend(a[1], b[1], f)},${blend(a[2], b[2], f)} 78%)`; const s = el.querySelector(".sun"); s.hidden = alt < -.06; s.style.left = `${X(t)}%`; s.style.top = `${Y(alt)}%`; el.querySelector(".land").style.opacity = Math.min(1, Math.max(.35, .55 + alt * 1.5));
}

// ---- 予言を作る。全員が同じになるように、本物のレースは発走30分前のオッズで計算し、自分の補正や入れた勝率は使わない ----
const BLANK = { odds: {}, marks: {}, mine: {}, real: {} };
async function make(e) {
  const area = "race", { r, real } = e, [pace, info, cal] = await Promise.all([load("pace"), real ? loadHorses(area, r.date) : load("classic-horses"), loadCal(area)]); let horses = r.horses, odds = {};
  if (real) { const q = await fetch(AREA[area].live + r.date); if (!q.ok) throw new Error("直前のオッズを読み込めませんでした。"); odds = (await q.json()).races[r.id]?.find((s) => s.slot === "t30")?.odds; if (!odds) throw new Error("このレースは直前のオッズを記録できなかったため、予言はありません。"); horses = horses.filter((h) => odds[h.no] >= 1); }
  const x = context({ ...r, horses }, { date: r.date }, cal, info, { ...BLANK, odds }); if (!x.b) throw new Error("出走馬が5頭より少ないため、予言はありません。");
  x.b = { ...x.b, p: x.b.site }; const race = field(x, r.going); return { x, race, ready: prepare(race, pace) };
}
const remember = (e, race, game) => { const seen = memory(), h = race.horses[game.order[0]]; if (!seen.some((v) => v.key === e.key)) box.write({ seen: [{ key: e.key, id: e.r.id, date: e.r.date, on: dayOf(e.at), real: e.real, name: nameOf(e), no: h.no, frame: h.frame, horse: kanaOf(h) }, ...seen].slice(0, KEEP) }); }; // 1度残した予言は書き換えない
async function watch(key, root) {
  const note = root.querySelector("[data-oracle-note]"), my = now; if (!my || my.busy) return; my.busy = true; greet("予言の生中継です。"); note.textContent = "AIが走らせています";
  try {
    if (Date.now() - my.born > 3e5) { const d = today(); forget(["index", "record", "classic", "classic-horses", ...[d, nextDay(d)].flatMap((v) => [`day-${v}`, `horses-${v}`])]); list = await plan(); } // 開いたまま待っていた間に、番組や予想が新しくなっていることがある
    const e = list.find((v) => v.key === key); if (now !== my || !root.contains(note)) return; if (!e || !showing(e, Date.now())) return root.dispatchEvent(new Event("redraw"));
    const { x, race, ready } = await make(e); if (now !== my || !root.contains(note)) return;
    replay({ id: e.r.id, race, ready, seed: e.seed, going: e.r.going, mine: null, whole: true, at: e.at, title: `${clock(e.at)}の予言レースです。`, back: ["#oracle", "番組表に戻る"], done: (game) => remember(e, race, game) }); location.hash = `${x.base}-run`;
  } catch (q) { note.textContent = q.message; my.said = Date.now(); } finally { my.busy = false; }
}

// ---- 画面 ----
const row = (e, seen, past) => `<li><span class="n t">${clock(e.at)}</span><span class="what"><b>${esc(nameOf(e))}</b><small>${e.real ? `本物の発走は${esc(e.r.time)}` : "名レース"}${seen ? `　予言は${esc(seen.horse)}` : ""}</small></span>${past ? `<button class="btn line small" data-watch="${e.key}">${seen ? "もう一度見る" : "見る"}<span class="sr">　${clock(e.at)} ${esc(nameOf(e))}</span></button>` : ""}</li>`;
async function checked(seen) { // 見た予言を、本物の結果と比べる
  const cards = new Map(), day = (s) => { if (!cards.has(s.date)) cards.set(s.date, loadCards("race", s.date).catch(() => [])); return cards.get(s.date); }, classics = await load("classic").catch(() => []);
  return Promise.all(seen.map(async (s) => { const r = (s.real ? await day(s) : classics).find((v) => v.id === s.id), win = r?.horses.find((h) => h.finish === 1); const h = r?.horses.find((v) => v.no === s.no); return { ...s, win, at: h?.finish, gone: !h }; }));
}
export async function oracleView() {
  list = await plan(); const t = Date.now(), day = today(), seen = memory(), was = (e) => seen.find((s) => s.key === e.key), past = list.filter((e) => showing(e, t) && dayOf(e.at) === day).reverse(), soon = list.filter((e) => e.at > t), done = await checked(seen.slice(0, 10)), hits = done.filter((s) => s.at === 1).length, known = done.filter((s) => s.win).length;
  return `<div class="page oracle">${toPlay}<h1>予言の生中継</h1><p class="sub">AIが1回だけ走らせるレースを、全員が同じ時刻に見ます。</p>${more("何時に走るか", `<p class="sub">中央競馬の開催日は、本物の発走の10分前です。そのほかの日は、名レースを毎時ちょうどに走らせます。</p>`)}
  <div class="heaven" data-oracle><span class="sun"></span><div class="land">${LAND}</div><div class="next"><p data-what></p><p class="n big" role="timer" data-count></p><p data-oracle-note role="status"></p><div class="row">${past.length && webgl() ? `<button class="btn" data-watch="${past[0].key}">前のレースを見る</button>` : ""}</div></div></div>
  <div class="row oraclebar">${webgl() ? aloudButton() : `<p class="sub">この端末では3Dの映像を表示できません。</p>`}</div>
  <div class="split"><section><h2>このあとの番組</h2>${soon.length ? `<ol class="shows">${soon.slice(0, 6).map((e) => row(e)).join("")}</ol>` : `<p class="sub">まだ決まっていません。開催日の番組は、前日の夜に入ります。</p>`}</section>
  <div>${past.length && webgl() ? `<section><h2>今日の見逃し</h2>${past.some((e) => e.real) ? `<p class="sub">本物のレースは、結果が入るまで見られます。</p>` : ""}<ol class="shows">${past.slice(0, 5).map((e) => row(e, was(e), true)).join("")}</ol>${past.length > 5 ? `<details class="fold"><summary>ほかの${past.length - 5}レース</summary><ol class="shows">${past.slice(5).map((e) => row(e, was(e), true)).join("")}</ol></details>` : ""}</section>` : ""}
  <section><h2>見た予言の答え合わせ</h2>${done.length ? `<p class="sub">${known ? `結果の分かる${n(known)}レースのうち、1着を当てたのは${n(hits)}レースです。` : ""}本物のレースの結果は、翌日の朝までに入ります。</p><ol class="shows">${done.map((s) => `<li><span class="t">${slash(s.on)}</span><span class="what"><b>${esc(s.name)}</b><small>予言 ${esc(s.horse)}${s.win ? `　実際の1着 ${nm(s.win)}` : ""}</small></span><span class="${s.at === 1 ? "good" : "sub"}">${s.at === 1 ? "的中" : s.win ? (s.at ? `${s.at}着` : s.gone ? "取消・中止" : "着順なし") : "結果待ち"}</span></li>`).join("")}</ol>` : `<p class="sub">予言を最後まで見ると、本物の1着と比べます。</p>`}</section></div></div></div>`;
}
export function mountOracle(root) {
  const el = root.querySelector("[data-oracle]"); clearInterval(now?.timer); now = null; if (!el) return; const $ = (q) => el.querySelector(q), my = (now = { root, busy: false, born: Date.now(), said: 0 }), day = today(); let next, inked = 0;
  const aim = (t) => { next = list.find((e) => e.at > t); $("[data-what]").textContent = next ? `${dayOf(next.at) === today() ? "" : "明日 "}${clock(next.at)}　${nameOf(next)}` : "次の番組は、まだ決まっていません"; };
  const tick = () => {
    if (!el.isConnected) return clearInterval(my.timer); const t = Date.now(), due = next && next.at <= t ? next : null, b = $("[data-watch]"); if (today() !== day && !my.busy) { clearInterval(my.timer); root.dispatchEvent(new Event("redraw")); return; }
    if (b) b.textContent = t - list.find((e) => e.key === b.dataset.watch)?.at < RUN ? "いま走っているレースを見る" : "前のレースを見る"; if (my.said && t - my.said > 3e4) { my.said = 0; $("[data-oracle-note]").textContent = ""; }
    if (!next || due) aim(t); if (t - inked > 3e4) { inked = t; paint(el, t); } $("[data-count]").textContent = next ? left(next.at - t) : "";
    if (due) { if (webgl() && !document.hidden && t < due.at + 5000) watch(due.key, root); else root.dispatchEvent(new Event("redraw")); } // 開いて待っていた人には、そのまま始める
  };
  tick(); my.timer = setInterval(tick, 1000);
}
export function oracleClick(b) { const key = b.dataset.watch; if (!key || !now) return false; now.root.querySelector("[data-oracle]").scrollIntoView({ block: "nearest" }); watch(key, now.root); return true; }
