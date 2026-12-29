import { board, propose, analyse, allot, expand, NAME, RATE, SIZE, ORDERED, AIMS } from "./plan.js";
import { RULE, decide, within, flowOf } from "./stake.js";
import { chance } from "./pools.js";
import { forest } from "./charts.js";
import { runView, mountRun, pictures, runClick, runFollow, leaveRun } from "./live.js";
import { dressView, mountDress, seenReady } from "./dress.js";
import { recordView, moneyView, guideView, what } from "./pages.js";
import { homeView, myView, backup, restore } from "./home.js";
import { quizView, quizPick, quizNext, quizShare, sets, answers, tally, words, number } from "./quiz.js";
import { duelView, pick as duelPick } from "./duel.js";
import { cheer, leave, back, press, star, portrait, search, face, horseLink, calendar } from "./fans.js";
import { sheet, send } from "./share.js";
import { fanfareView, playTune } from "./fanfare.js";
import { tunes, pulls, shift, forget, saveTunes, steppers, tuneView } from "./tune.js";
import { inside, esc, pct, yen, n, icon, cap, load, store, today, spent, nm, jn, kanaOf, namesReady } from "./util.js";

const main = document.getElementById("main"), wide = () => matchMedia("(min-width:900px)").matches;
const wallet = store("wallet", { limit: 10000, unit: 100, bets: [] }), prefs = store("prefs", {}), notes = store("notes", {});
const want = { aim: 3, cover: true, budget: 1000, ...prefs.read() }; if (!AIMS.includes(want.aim)) want.aim = 3;
const MARKS = ["◎", "○", "▲", "△", "☆", "消"], SMALL = (v) => pct(v, v > 0 && v < .1 ? 1 : 0), times = (a) => (a === 1 ? "1倍以上" : `${a}倍以上`);
let place = null, message = "", type = null, sortBy = "no";

// レースごとのメモ。印・自分の勝率・入力したオッズ・組んだ買い目を、この端末に残す
const blank = () => ({ marks: {}, mine: {}, odds: null, real: {}, cart: [], b: { t: "quinella", way: "nagashi", sel: [[], [], []], multi: false, how: "level", money: 1000 } });
const all = notes.read(), note = (id) => (all[id] ??= blank()), keep = () => notes.write(all);
function setBudget(v) { // 馬券は100円単位なので、端数は切り捨てる
  const fixed = Math.min(1000000, Math.max(100, Math.floor(v / 100) * 100 || 0));
  message = !(v > 0) ? "100円以上の金額を入れてください。" : fixed === v ? "" : v < 100 ? "馬券は100円からなので、100円にしました。" : v > 1000000 ? "入力できるのは100万円までです。" : `馬券は100円単位なので、${yen(fixed)}円にしました。`;
  if (v > 0) want.budget = fixed;
}

// ---- 中央と地方。画面は同じで、読むデータと、確率の出し方だけが違う ---------------------------------
const AREA = { race: { name: "中央", index: "index", day: "day-", info: "horses-", live: "live/" }, nar: { name: "地方", index: "nar-index", day: "nar-", info: "nar-horses-", live: "nar/" } };
let area = "race", local = null; // local は地方の係数（nar.json）

// ---- レースの一覧 -----------------------------------------------------------
const feel = (r) => { const s = r.horses.map((h) => 1 / h.odds), top = Math.max(...s) / s.reduce((a, b) => a + b, 0); return top >= .42 ? "堅め" : top < .24 ? "混戦" : ""; };
const dayName = (s) => { const t = new Date(`${s}T00:00`); return `${t.getMonth() + 1}月${t.getDate()}日（${"日月火水木金土"[t.getDay()]}）`; }, months = (days) => Object.entries(Object.groupBy(days, (d) => `${+d.date.slice(0, 4)}年${+d.date.slice(5, 7)}月`));
function listView(days, day, cards, now) {
  const at = days.indexOf(day), courses = [...new Set(cards.map((r) => r.course))];
  if (!courses.includes(place)) place = now?.course ?? courses[0];
  const step = (d, label, p) => (d ? `<a href="#${area}-${d.date}" aria-label="${label}">${icon(p)}</a>` : `<span aria-hidden="true">${icon(p)}</span>`);
  return `<div class="seg areas" role="group" aria-label="主催">${Object.entries(AREA).map(([k, v]) => `<button data-area="${k}" aria-pressed="${k === area}">${v.name}</button>`).join("")}</div>
  <div class="day"><h1><label><span class="sr">開催日</span><select data-day>${months(days).map(([m, list]) => `<optgroup label="${m}">${list.map((d) => `<option value="${d.date}" ${d === day ? "selected" : ""}>${dayName(d.date)}</option>`).join("")}</optgroup>`).join("")}</select></label></h1><div class="step">${step(days[at + 1], "前の開催日", "M15 5l-7 7 7 7")}${step(days[at - 1], "次の開催日", "M9 5l7 7-7 7")}</div></div>
  <div class="seg" role="group" aria-label="競馬場">${courses.map((c) => `<button data-place="${esc(c)}" aria-pressed="${c === place}">${esc(c)}</button>`).join("")}</div>
  <ol class="races">${cards.filter((r) => r.course === place).map((r) => `<li><a href="#${area}-${day.date}-${r.id}" ${r === now ? 'aria-current="true"' : ""}><span class="n no">${r.no}</span><span class="n t">${esc(r.time)}</span><span class="dist ${r.surface === "芝" ? "" : "dirt"}">${r.surface}${n(r.distance)}m</span><span class="feel">${r.grade ? `<b>${esc(r.title)}</b>` : ""}${all[r.id]?.cart.length ? "買い目あり" : Object.keys(all[r.id]?.marks || {}).length ? "印あり" : r.grade ? "" : feel(r)}</span></a></li>`).join("")}</ol>`;
}

// ---- 直前オッズ。開催日だけ、サーバーの記録（server/raceday.js）を1分ごとに見に行く -----------------
let shots = {}, seen = {}, pools = {}, rule = RULE;
const latest = (r) => (r.nar ? (ended(r) ? r.last : shots[r.id] || r.last) : r.asOf ? shots[r.id]?.at(-1) : null) || null, ended = (r) => r.horses.some((h) => h.finish), soon = (r) => (r.asOf || r.nar) && !ended(r);
async function pull(day, id, where = area) { // 取れないときは、いま出ているオッズのまま続ける。id は、全券種のオッズも要る地方のレース
  const ask = async (path) => { if (Date.now() - (seen[path] || 0) < 45e3) return null; seen[path] = Date.now(); return fetch(path).then((q) => (q.ok ? q.json() : null)).catch(() => null); };
  if (day !== today()) return; const [all, one] = await Promise.all([ask(AREA[where].live + day), where === "nar" && id ? ask(`nar/${day}/${id}`) : null]);
  if (all) shots = { ...shots, ...all.races }; if (one?.shots.length) pools[id] = one.shots.at(-1).pool;
}
setInterval(async () => {
  const r = X?.r, was = r && latest(r)?.asOf; if (!r || !soon(r) || document.hidden || document.activeElement?.matches("input, select")) return;
  await pull(r.date, r.id); if (X?.r === r && latest(r)?.asOf !== was) render();
}, 60e3);

const tunable = (r) => soon(r) && !r.video; // 自分の補正を反映するのは、これから走るレースだけ
// ---- レース1つ分の計算 ---------------------------------------------------------
function context(r, day, cal, info) {
  const m = note(r.id), now = latest(r), hs = r.horses.map((h) => ({ ...h, ...(info[`${r.id}/${h.no}`] || info[h.name]), odds: m.odds?.[h.no] ?? (now ? now.odds[h.no] || 0 : h.odds || 0), mark: m.marks[h.no] || "" })).map((h) => ({ ...h, kana: kanaOf(h) })).filter((h) => h.odds >= 1).sort((a, b) => a.no - b.no);
  const x = { r, day, m, hs, now, info, base: r.video ? `#classic-${r.id}` : `#${area}-${day.date}-${r.id}`, at: new Map(hs.map((h, i) => [h.no, i])) };
  if (hs.length < 5) return x;
  // 馬番の組み合わせで覚えている実際のオッズを、並び順の番号に直す
  const real = {}; for (const [k, v] of Object.entries(m.real)) { const [t, c] = k.split(":"), ids = c.split("-").map((no) => x.at.get(+no)); if (!ids.includes(undefined)) real[t + ids.join("-")] = v; }
  for (const [t, all] of Object.entries((r.nar && pools[r.id]) || {})) for (const [c, v] of Object.entries(all)) { const ids = c.split("-").map((no) => x.at.get(+no)), key = t + (ORDERED[t] ? ids : ids.sort((a, b) => a - b)).join("-"); if (!ids.includes(undefined)) real[key] ??= v; }
  const mine = hs.map((h) => (m.mine[h.no] ? m.mine[h.no] / 100 : null)), odds = hs.map((h) => h.odds), p = r.nar && now?.share && hs.every((h) => now.share.exacta[h.no] != null) ? chance(hs.map((h) => h.no), Object.fromEntries(hs.map((h) => [h.no, h.odds])), now.share, cal.w) : null, base = p && board(odds, cal).market;
  x.b = board(odds, cal, mine, real, p ? p.map((v, i) => Math.log(v / base[i])) : hs.every((h) => h.edge != null) ? hs.map((h) => h.edge) : null, tunable(r) ? pulls(hs) : null);
  x.over = mine.some((v) => v != null) && !x.b.typed;
  const by = (...ms) => hs.map((h, i) => [h, i]).filter(([h]) => ms.includes(h.mark)).sort((p, q) => MARKS.indexOf(p[0].mark) - MARKS.indexOf(q[0].mark)).map(([, i]) => i);
  Object.assign(x, { axis: by("◎")[0] ?? null, prefer: by("○", "▲", "△", "☆"), drop: by("消") });
  return x;
}
const horsesOf = (x, key) => key.split("-").map((i) => x.hs[i]), inOne = (b, i, t) => [...b.prob[t]].reduce((s, [k, v]) => (k.split("-").includes(`${i}`) ? s + v : s), 0);
const combo = (x, t) => { const h = horsesOf(x, t.key); return `<span class="caps">${h.map(cap).join(`<i>${ORDERED[t.t] ? "→" : "-"}</i>`)}${h.length === 1 ? `<span class="who">${nm(h[0])}</span>` : ""}</span>`; };

function fate(m) {
  const { 1: one, 3: three, 10: ten } = m.at, v = [1 - m.any, m.any - one, one - three, three - ten, ten], name = ["外れ（0円）", "1倍未満", "1〜3倍", "3〜10倍", "10倍以上"], css = [0, 4, 1, 2, 3], color = ["--line", null, "--r1", "--r2", "--r3"];
  const show = v.map((_, i) => i).filter((i) => !i || v[i] >= (i === 1 ? .005 : .0005));
  return `<div class="fate"><h2>${yen(m.total)}円はどうなるか</h2><div class="strip" aria-hidden="true">${show.map((i) => (v[i] > 1e-4 ? `<i class="f${css[i]}" style="flex:${v[i]} 0 0"></i>` : "")).join("")}</div>
    <ul>${show.map((i) => `<li style="--c:${color[i] ? `var(${color[i]})` : "light-dark(#efc3bd,#6e2f2a)"}"><b class="n">${SMALL(v[i])}</b>${name[i]}</li>`).join("")}</ul></div>`;
}
function numbers(x, m) {
  const roi = m.mean / m.total, one = new Set(m.tickets.map((t) => t.t)).size === 1 && !["place", "wide"].includes(m.tickets[0].t), synth = one ? 1 / m.tickets.reduce((s, t) => s + 1 / x.b.pay(t.t, t.key), 0) : null;
  return `<dl class="key3"><div><dt>当たる確率</dt><dd class="n">${SMALL(m.any)}</dd></div><div><dt>${synth ? "合成オッズ" : "買い目"}</dt><dd class="n">${synth ? `${synth.toFixed(1)}倍` : `${m.tickets.length}点`}</dd></div><div><dt>期待値</dt><dd class="n ${roi > 1 ? "good" : ""}">${pct(roi)}</dd></div></dl>
  <p class="sub" style="margin-top:8px">${x.b.own ? `あなたの${x.b.typed ? "勝率" : "補正"}が正しければ、${yen(m.total)}円は平均${yen(m.mean)}円で戻ります。${x.b.typed ? "勝率" : "補正"}が外れていれば、期待値も外れます。` : x.b.model ? `予想どおりなら、${yen(m.total)}円は平均${yen(m.mean)}円で戻る計算です。過去の検証では、予想の期待値は実際より高めに出ました。100%を超えていても、利益が出るとは限りません。` : roi > 1 ? "入力したオッズが、単勝オッズから見た確率より高いため、期待値が100%を超えています。入力に誤りがないか確かめてください。" : `平均では${yen(m.mean)}円が戻る計算です。オッズどおりの確率で計算しているので、自分の見立てを入れないかぎり、期待値はほぼ払戻率のままです。`}</p>`;
}
const saveBox = (x, m) => { const w = wallet.read(), room = w.limit - spent(w); return `<div class="save"><button class="btn line" data-save="${esc(`${x.r.course}${x.r.no}R ${[...new Set(m.tickets.map((t) => NAME[t.t]))].join("＋")}`)}" data-stake="${m.total}">この買い目を収支に記録する</button><p class="sub">${room < m.total ? `<span class="bad">今月の残りは${yen(Math.max(0, room))}円です。この買い目では上限を超えます。</span>` : "記録だけで、馬券の購入はできません。"}</p></div>`; };

// ---- 馬の絵 -----------------------------------------------------------------
let posters = [], stable = {};
function mount() {
  const list = [...main.querySelectorAll("canvas[data-poster]")].map((c) => { const r = posters.find((q) => q.id === c.dataset.poster), k = +r.id.slice(6, 8), hs = r.horses.map((h) => ({ ...h, ...stable[`${r.id}/${h.no}`] })), h = hs.reduce((a, b) => (b.odds < a.odds ? b : a)); return { canvas: c, race: r, h, hs, phase: (k % 5) * .2 + .08 }; });
  main.querySelectorAll("canvas[data-horse]").forEach((c) => list.push({ canvas: c, race: X.r, h: X.hs[X.at.get(+c.dataset.horse)], hs: X.hs, phase: .32 }));
  // 3Dの部品は約7MBあるので、絵が画面に入ってから読む
  const late = new IntersectionObserver((seen) => { const now = seen.filter((e) => e.isIntersecting).map((e) => list.find((v) => v.canvas === e.target)); if (!now.length) return; late.disconnect(); pictures([...now, ...list.filter((v) => !now.includes(v))]); }, { rootMargin: "120px" }); list.forEach((v) => late.observe(v.canvas));
  if (main.querySelector("[data-run]")) mountRun(X, main); else leaveRun(); mountDress(X, main);
}

// 予想の上位5頭を、1枚の画像にする。帽子の色は枠番の色
async function raceCard(x) {
  const { r, b, hs } = x, name = r.name || (r.nar ? "" : r.title) || `${r.course}${r.no}R`, paint = (h) => { const e = document.createElement("span"); e.className = `num w${h.frame}`; e.hidden = true; document.body.append(e); const c = getComputedStyle(e), v = [c.backgroundColor, c.color]; e.remove(); return v; };
  return sheet(1200, 675, (g, text) => { text(name, 56, 100, { size: 48, head: true, most: 1080 }); text(`${r.date.replaceAll("-", "/")}　${r.course}${r.no}R ${r.time}発走　${r.surface}${r.distance}m　${hs.length}頭`, 56, 150, { size: 28, color: "#65645d" }); text("勝つ確率", 900, 210, { size: 24, color: "#65645d", align: "right" }); text("単勝", 1130, 210, { size: 24, color: "#65645d", align: "right" });
    b.rank.slice(0, 5).forEach((i, k) => { const h = hs[i], y = 268 + k * 68, [back, ink] = paint(h); text(MARKS[Math.min(k, 3)], 56, y, { size: 36, weight: 700, color: "#a84b2b" }); g.fillStyle = back; g.beginPath(); g.arc(142, y - 13, 26, 0, 7); g.fill(); g.strokeStyle = "#0003"; g.stroke(); text(h.no, 142, y - 2, { size: 30, num: true, align: "center", color: ink }); text(kanaOf(h), 190, y, { size: 36, weight: 600, most: 520 }); text(SMALL(b.p[i]), 900, y, { size: 38, num: true, align: "right" }); text(`${h.odds.toFixed(1)}倍`, 1130, y, { size: 34, num: true, align: "right", color: "#65645d" }); });
    text(`${soon(r) ? "" : "発走後に、確定オッズで計算した値です。"}予想は利益を約束しません。馬券は20歳になってから。`, 56, 639, { size: 22, color: "#65645d" }); });
}

// ---- 名レース。予想してから、本物の映像と払戻で答え合わせをする -----------------------------
const nosOf = (x, tickets) => tickets.map((t) => ({ t: t.t, stake: t.stake, nos: horsesOf(x, t.key).map((h) => h.no) }));
const settle = (r, bets) => bets.map((t) => ({ ...t, back: Math.round((r.pay[t.t]?.[t.nos.join("-")] || 0) * t.stake / 100) }));
const filmButton = (id, name, thumb) => { const face = `${icon("M8 5l11 7-11 7z")}<span><b>レース映像を見る</b><small>JRA公式チャンネル（YouTube）</small></span>`;
  return inside ? `<button class="filmlink ${thumb ? "photo" : ""}" ${thumb ? `style="--p:url(https://i.ytimg.com/vi/${id}/hqdefault.jpg)"` : ""} data-film="${id}" data-name="${esc(name)}">${face}</button>` : `<a class="filmlink" href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">${face}</a>`; };
const spoil = `<p class="sub">再生の直前に、動画の題名で勝ち馬の名前が見えることがあります。</p>`;
function duel(x) {
  const { r, m } = x, bet = m.duel, by = new Map(r.horses.map((h) => [h.no, h]));
  const film = filmButton(r.video, r.name, bet?.open);
  const now = [...new Set((x.tickets || []).map((t) => t.t))].map((k) => `${NAME[k]}${x.tickets.filter((t) => t.t === k).length}点`).join("、"), sum = (x.tickets || []).reduce((a, t) => a + t.stake, 0);
  if (!bet) return `<div class="duel2">${film}<div class="duel"><div><h2>予想してから見る</h2><p class="sub">買い目を決めてから映像を見ると、実際の払戻で答え合わせできます。</p></div><p>${now ? `${now}、合計${yen(sum)}円` : "買い目がまだありません。下で作ると、ここで決められます。"}</p><button class="btn" data-fight ${x.tickets?.length ? "" : "disabled"}>この買い目に決める</button>${spoil}</div></div>`;
  const kinds = [...new Set(bet.bets.map((t) => t.t))], stake = bet.bets.reduce((a, t) => a + t.stake, 0);
  const mine = `<div class="mybet">${kinds.map((k) => { const ts = bet.bets.filter((t) => t.t === k); return `<div><b>${NAME[k]}</b><span class="chipsrow">${ts.slice(0, 8).map((t) => `<span class="gap">${t.nos.map((no) => cap(by.get(no))).join(ORDERED[k] ? "<b>→</b>" : "")}</span>`).join("")}${ts.length > 8 ? `<small>ほか${ts.length - 8}点</small>` : ""}</span><span class="n">${yen(ts.reduce((a, t) => a + t.stake, 0))}円</span></div>`; }).join("")}</div>`;
  if (!bet.open) return `<div class="duel2">${film}<div class="duel"><h2>決めた買い目</h2>${mine}<button class="btn" data-open>結果と払戻を見る</button>${spoil}</div></div>`;
  const won = settle(r, bet.bets), back = won.reduce((a, t) => a + t.back, 0), top = r.horses.filter((h) => h.finish < 4).sort((a, b) => a.finish - b.finish);
  return `<div class="duel2"><div class="duel"><div class="podium">${top.slice(0, 3).map((h) => `<div><span class="n">${h.finish}<small>着</small></span>${cap(h)}<b>${nm(h)}</b><small>${h.odds.toFixed(1)}倍</small></div>`).join("")}</div>
    <p class="call ${back ? (back >= stake ? "win" : "") : "lose"}">${back ? `<b>的中</b><span>${[...new Set(won.filter((t) => t.back).map((t) => NAME[t.t]))].join("・")}</span>${n(`${yen(back)}円`)}` : `<b>外れ</b>${n(`−${yen(stake)}円`)}`}</p>${mine}
    <details><summary>このレースの払戻を見る</summary><table class="data"><tbody>${Object.keys(NAME).flatMap((k) => Object.entries(r.pay[k] || {}).map(([c, v]) => `<tr><td>${NAME[k]}</td><td><span class="gap">${c.split("-").map((no) => cap(by.get(+no))).join(ORDERED[k] ? "<b>→</b>" : "")}</span></td><td class="right n">${yen(v)}円</td></tr>`)).join("")}</tbody></table></details>
    <p class="row"><button class="btn line small" data-refight>もう一度予想する</button><a class="btn small" style="text-decoration:none" href="#classic">次の名レースへ</a></p></div>${film}</div>`;
}
function classicList(cards) {
  const done = cards.filter((r) => all[r.id]?.duel?.open).map((r) => { const w = settle(r, all[r.id].duel.bets); return [w.reduce((a, t) => a + t.stake, 0), w.reduce((a, t) => a + t.back, 0)]; }), stake = done.reduce((a, d) => a + d[0], 0), back = done.reduce((a, d) => a + d[1], 0), years = [...new Set(cards.map((r) => r.date.slice(0, 4)))];
  return `<h1>名レース</h1><p class="sub">買い目を決めてからJRA公式の映像を見て、実際の払戻で答え合わせできます。絵は1番人気の馬です。</p><p><a href="#fanfare">ファンファーレ集を聞く</a></p>
  ${done.length ? `<dl class="key3"><div><dt>予想したレース</dt><dd class="n">${done.length}</dd></div><div><dt>的中</dt><dd class="n">${done.filter((d) => d[1]).length}回</dd></div><div><dt>収支</dt><dd class="n ${back >= stake ? "good" : ""}">${back >= stake ? "+" : "−"}${yen(Math.abs(back - stake))}円</dd></div></dl>` : ""}
  ${years.map((y) => `<section><h2>${n(y)}年</h2><div class="posters">${cards.filter((r) => r.date.startsWith(y)).map((r) => { const d = all[r.id]?.duel, w = d?.open ? settle(r, d.bets).reduce((a, t) => a + t.back, 0) : null; return `<a class="poster ${r.surface === "芝" ? "" : "dirt"}" href="#classic-${r.id}">${d?.open && inside ? `<img src="https://i.ytimg.com/vi/${r.video}/hqdefault.jpg" alt="" loading="lazy">` : `<canvas data-poster="${r.id}" aria-hidden="true"></canvas>`}<span class="state ${w ? "" : "miss"}">${w === null ? (d ? "映像待ち" : "") : w ? `的中 ${yen(w)}円` : "外れ"}</span><b>${esc(r.name)}</b><small>${esc(r.course)} ${r.surface}${r.distance}m　${r.horses.length}頭</small></a>`; }).join("")}</div></section>`).join("")}`;
}

// ---- 買うか、見送るか。決まりは experiments/stake.yaml で、単勝だけで決める ------------------------------
function verdict(x) {
  const { b, hs, r } = x; if (!b.model && !b.own) return null; const w = wallet.read(), room = soon(r) ? Math.max(0, w.limit - spent(w)) : Infinity; if (room < 100) return null;
  const early = !r.nar && shots[r.id]?.find((s) => s.slot === "t30")?.odds, flow = early && x.now && !x.m.odds ? flowOf(hs.map((h) => early[h.no]), b.odds) : null, bank = wallet.read().limit;
  const { picks, top, ev } = decide({ odds: b.odds, market: b.market, edge: b.p.map((v, i) => Math.log(v / b.market[i])), flow }, bank, rule), buy = within(picks, room), cut = buy.reduce((a, q) => a + q.stake, 0) < picks.reduce((a, q) => a + q.stake, 0), back = (v) => `${yen(v * 100)}円`;
  const left = x.now ? (new Date(`${r.date}T${r.time.padStart(5, "0")}`) - new Date(`${r.date}T${x.now.asOf.padStart(5, "0")}`)) / 6e4 : 1e3, yet = soon(r) && left > 10 && !x.m.odds, wait = yet ? `<p class="sub">このオッズは直前のものではありません。発走の5分前のオッズで、もう一度判定します。</p>` : "";
  if (!buy.length) return { buy: false, html: `<div class="verdict"><h2>${yet ? "今のところ見送り" : "このレースは見送り"}</h2><p class="sub">${picks.length ? `条件に合う馬はいますが、資金${yen(bank)}円では、最低の100円でも賭けすぎになります。` : top < 0 ? "1.5〜50倍の馬がいません。" : `いちばん高い${hs[top].no}番でも、100円買うと平均${back(ev[top])}しか戻らない計算です。平均${back(rule.need)}以上戻る馬がいるときだけ、買う馬を出します。`}</p>${wait}</div>` };
  return { buy: true, html: `<div class="verdict"><h2>${yet ? "今のところ単勝を買う" : "単勝を買う"}</h2><ul>${buy.map((q) => `<li class="tick">${combo(x, { t: "win", key: `${q.i}` })}<span class="n">${yen(q.stake)}<small>円</small></span><b class="n">${back(q.ev).slice(0, -1)}<small>円</small></b></li>`).join("")}</ul><p class="sub">右は100円あたりの見込みです。金額は、1か月の上限${yen(bank)}円を資金として計算し${cut ? `、今月の残り${yen(room)}円に収まるように減らし` : ""}ました。この買い方で勝てることは、まだ確かめられていません。</p>${wait}</div>` };
}

// ---- 終わったレースの答え合わせ。確率は確定オッズで計算した値なので、そう書く -----------------------------
function outcome(x) {
  const { r, hs, b } = x; if (r.video || !ended(r)) return ""; const top = r.horses.filter((h) => h.finish && h.finish < 4).sort((a, c) => a.finish - c.finish).slice(0, 3); if (top.length < 3) return ""; const full = (h) => hs.find((k) => k.no === h.no) ?? h, i = b.rank[0], pick = hs[i], pay = r.pay?.win?.[pick.no];
  return `<section class="outcome"><div class="podium">${top.map((h) => `<div><span class="n">${h.finish}<small>着</small></span>${cap(h)}<b>${nm(full(h))}</b><small>${full(h).odds?.toFixed(1) ?? "―"}倍</small></div>`).join("")}</div>
  <p class="call ${pick.finish === 1 ? "win" : "lose"}"><b>${pick.finish === 1 ? "的中" : `${pick.finish ?? "―"}着`}</b><span>予想の1番手 ${pick.no}番 ${nm(pick)}</span>${pay ? n(`${yen(pay)}円`) : ""}</p></section>`;
}

// ---- おすすめ ---------------------------------------------------------------
let sell = false; // 閉じてある買い目を、開いて見ているか
function autoView(x, judge) {
  const { b, hs, r } = x, live = soon(r), room = (() => { const w = wallet.read(); return Math.max(0, w.limit - spent(w)); })(), cap100 = Math.floor(room / 100) * 100;
  if (live && room < 100) return `<h2>今月の上限まで使いました</h2><p class="sub">来月になるか、上限を変えるまで、買い目は出しません。<a href="#money">記録と上限を見る</a></p>`;
  const budget = live ? Math.min(want.budget, cap100) : want.budget, cover = want.cover && want.aim > 1 && want.aim < 30, p = propose(b, { aim: want.aim, cover, budget, axis: x.axis, prefer: x.prefer, drop: x.drop });
  const m = p.compare.find((c) => c.legs[0].t === type) || p.best;
  const ask = `<div class="ask2"><p class="lab">ねらう倍率</p><div class="seg aims" role="radiogroup" aria-label="何倍以上をねらうか">${AIMS.map((a) => `<label><input type="radio" name="aim" value="${a}" ${a === want.aim ? "checked" : ""}>${a === 1 ? "1倍〜" : `${a}倍〜`}</label>`).join("")}</div>
    <p class="lab">予算（円）</p><div class="line1 money2"><label class="sr" for="budget">このレースの予算（円）</label><input id="budget" type="number" inputmode="numeric" min="100" max="1000000" step="100" value="${want.budget}"><div class="chips" role="group" aria-label="よく使う予算">${[500, 1000, 3000, 10000].map((v) => `<button data-budget="${v}" aria-pressed="${v === want.budget}">${yen(v)}</button>`).join("")}</div></div>
    ${want.aim > 1 && want.aim < 30 ? `<label class="switch"><input type="checkbox" id="cover" ${want.cover ? "checked" : ""}>外れを減らす「押さえ」を付ける</label>` : ""}${budget < want.budget ? `<p class="sub">今月の残りが${yen(room)}円なので、${yen(budget)}円で計算しています。</p>` : ""}</div>`;
  const shut = !x.r.video && (judge && !judge.buy || ended(r)), wrap = (html) => (shut ? `<details class="fold sell" data-sell ${sell ? "open" : ""}><summary>${ended(r) ? "この予想で買い目を組んでみる" : "それでも買う場合の買い目"}</summary><section>${html}</section></details>` : html);
  if (!m) return wrap(`${ask}<h2>この条件に合う買い目がありません</h2><p class="sub">当たっても元本割れする買い目を外した結果です。ねらう倍率か印を変えてください。</p>`);
  const lead = m.legs[0], own = m !== p.best; x.tickets = m.tickets;
  const legs = m.legs.map((l, i) => { const row = (t) => `<li class="tick">${combo(x, t)}<span class="n">${yen(t.stake)}<small>円</small></span><b class="n">${yen(t.stake * b.pay(t.t, t.key))}<small>円</small></b></li>`;
    return `<div class="leg"><header class="tick"><h3>${NAME[l.t]}${m.legs.length > 1 ? `<small>${i ? (cover ? "押さえ" : "2つ目") : "本線"}</small>` : ""}<small class="mean">${what[l.t]}</small></h3><span>購入</span><span>当たると</span></header><ul>${l.tickets.slice(0, 5).map(row).join("")}</ul>${l.tickets.length > 5 ? `<details><summary>残り${l.tickets.length - 5}点</summary><ul>${l.tickets.slice(5).map(row).join("")}</ul></details>` : ""}</div>`; }).join("");
  return wrap(`${ask}<div class="lead"><h2>${own ? `${NAME[type]}だけで買う場合` : "ねらう倍率に合わせた買い目"}</h2>${own ? `<button class="btn line small" data-type="">元の買い目に戻す</button>` : ""}</div>
    <p class="sub">過去5,784レースでこの出し方の買い目を買い続けると、戻ったのは使った金額の82〜90%でした。</p>${legs}${fate(m)}
    <p class="row" style="margin-top:16px"><button class="btn ${x.r.video ? "line" : ""} small" data-save="${esc(`${x.r.course}${x.r.no}R ${m.legs.map((l) => NAME[l.t]).join("＋")}`)}" data-stake="${m.total}">収支に記録</button><button class="btn line small" data-copy>自分で直す</button><span class="sub saved" role="status"></span></p>
    <details class="fold"><summary>期待値を見る</summary>${numbers(x, m)}</details>
    ${own ? "" : `<details class="fold"><summary>この買い目にした理由</summary>${why(x, p, cover)}</details>`}
    <details class="fold" ${own ? "open" : ""}><summary>ほかの券種と比べる</summary><section><p class="sub">同じ予算を1つの券種に使った場合です。押すと買い目が変わります。</p><p class="phead"><span>券種</span><span>${times(want.aim)}の確率</span><span>点数と払戻の見込み</span></p>
    ${p.compare.map((c) => { const l = c.legs[0], w = c.tickets.map((t) => t.stake * b.pay(t.t, t.key)), lo = Math.min(...w), hi = Math.max(...w); return `<button class="pick" data-type="${l.t}" aria-pressed="${m === c || (!own && m.legs.length === 1 && l.t === lead.t)}"><b>${NAME[l.t]}</b>${n(c.at[want.aim] < .0005 ? "0%" : SMALL(c.at[want.aim]))}<span class="sub">${c.tickets.length}点、当たると約${yen(lo)}${hi - lo > 99 ? `〜${yen(hi)}` : ""}円</span>${icon("M5 12l5 5 9-10")}</button>`; }).join("")}</section></details>`);
}

// おすすめの理由。そのレースの数字だけで説明する
function why(x, p, cover) {
  const { b, hs } = x, m = p.best, l = m.legs[0], a = hs[l.axis], top = b.rank.slice(0, 3).reduce((s, i) => s + b.p[i], 0), first = b.p[b.rank[0]], shape = first >= .42 ? "1頭が抜けた、堅めのレース" : first < .24 ? "力の差が小さい、混戦のレース" : "上位と下位の差がはっきりした、標準的なレース";
  const bars = (list, on) => { const max = Math.max(...list.map(([, v]) => v), .001); return `<div class="bars">${list.map(([name, v], i) => `<span class="${i === on ? "on" : ""}">${name}</span><i style="--v:${(v / max * 100).toFixed(1)}"></i>${n(v < .0005 ? "0%" : SMALL(v))}`).join("")}</div>`; };
  const types = p.compare.map((c) => [NAME[c.legs[0].t], c.at[want.aim], c.legs[0].t]).sort((u, v) => v[1] - u[1]), widths = p.widths.map((w) => [w.legs[0].m > 1 ? `相手${w.legs[0].m}頭` : l.t === "win" || l.t === "place" ? "1点" : "相手1頭", w.at[want.aim], w.legs[0].m]);
  const rival = p.rival && hs[p.rival.legs[0].axis], best = [...widths].sort((u, v) => v[1] - u[1])[0];
  return `<section><div class="why">
    <div><h3>レースの形</h3><p>${shape}です。勝つ確率は1番手が${pct(first)}、上位3頭の合計で${pct(top)}です。</p></div>
    <div><h3>軸は${a.no}番 ${esc(a.name)}</h3><p>勝つ確率が${SMALL(b.p[l.axis])}、3着以内が${pct(inOne(b, l.axis, "trio"))}です。${x.axis != null ? "あなたが◎を付けた馬を軸にしています。" : rival ? `${rival.no}番 ${esc(rival.name)}を軸にした案とも比べ、${times(want.aim)}になる確率（${SMALL(m.at[want.aim])}と${SMALL(p.rival.at[want.aim])}）${cover ? "と元が取れる確率を合わせて" : "が"}${cover ? "、" : ""}こちらが${cover ? "上でした。" : "高くなりました。"}` : ""}</p></div>
    <div><h3>${m.legs.length > 1 ? "本線" : "券種"}は${NAME[l.t]}</h3><p>1つの券種だけに${yen(want.budget)}円を使って、${times(want.aim)}になる確率です。${m.legs.length > 1 ? `ここでは${m.legs.map((q) => `${NAME[q.t]}に${yen(q.money)}円`).join("、")}と分け、${cover ? `${times(want.aim)}になる確率は${SMALL(m.at[want.aim])}ですが、代わりに${pct(m.at[1])}の確率で元が取れるようにしています。` : `確率を${SMALL(m.at[want.aim])}にしています。`}` : ""}</p>${bars(types, types.findIndex((t) => t[2] === l.t))}</div>
    ${widths.length > 1 ? `<div><h3>相手の頭数</h3><p>${NAME[l.t]}だけに使った場合、${best[0]}で${times(want.aim)}の確率がいちばん高くなります。相手を増やすと当たりやすくなりますが、1点あたりの金額が減り、ねらう倍率に届きにくくなります。</p>${bars(widths, widths.findIndex((w) => w[2] === l.m))}</div>` : ""}
    ${x.drop.length ? `<div><h3>外した馬</h3><p>${x.drop.map((i) => `${hs[i].no}番`).join("、")}は「消」の印なので、相手に入れていません。</p></div>` : ""}</div></section>`;
}

// ---- 自分で組む ---------------------------------------------------------------
const WAYS = { nagashi: "流し", box: "ボックス", formation: "フォーメーション" };
function columns({ t, way }) {
  if (SIZE[t] === 1) return ["選ぶ"]; if (way === "box") return ["選ぶ"]; if (way === "nagashi") return ["軸", "相手"];
  return ORDERED[t] ? ["1着", "2着", "3着"].slice(0, SIZE[t]) : ["1頭目", "2頭目", "3頭目"].slice(0, SIZE[t]);
}
const about = { nagashi: "軸の馬と、選んだ相手との組み合わせをすべて買います。", box: "選んだ馬どうしの組み合わせをすべて買います。軸を決めきれないときに使います。", formation: "列ごとに馬を選び、その組み合わせをすべて買います。流しより細かく絞れます。" };
const keysOf = (x) => expand(x.m.b.t, x.m.b.way, x.m.b.sel.map((s) => s.map((no) => x.at.get(no)).filter((i) => i != null)), x.m.b.multi);

function buildView(x) {
  const { b, hs, m } = x, f = m.b, cols = columns(f), keys = keysOf(x), cost = keys.length * 100, single = SIZE[f.t] === 1;
  const chance = keys.length ? analyse(b, keys.map((key) => ({ t: f.t, key, stake: 100 }))).any : 0;
  const cart = m.cart.map((l) => ({ ...l, tickets: l.tickets.map((t) => ({ ...t, key: t.nos.map((no) => x.at.get(no)) })).filter((t) => !t.key.includes(undefined)).map((t) => ({ ...t, key: t.key.join("-") })) }));
  const tickets = (x.tickets = cart.flatMap((l) => l.tickets).filter((t) => t.stake > 0)), sum = tickets.length ? analyse(b, tickets) : null;
  const low = sum ? cart.flatMap((l) => l.tickets).filter((t) => t.stake > 0 && t.stake * b.pay(t.t, t.key) < sum.total).length : 0;
  return `<div class="cols"><div><h2>買い目を作る</h2>
    <p class="lab">券種</p><div class="wrap" role="group" aria-label="券種">${Object.keys(NAME).map((t) => `<button data-bt="${t}" aria-pressed="${t === f.t}">${NAME[t]}</button>`).join("")}</div>
    ${single ? "" : `<p class="lab">買い方</p><div class="wrap" role="group" aria-label="買い方">${Object.entries(WAYS).map(([k, v]) => `<button data-way="${k}" aria-pressed="${k === f.way}">${v}</button>`).join("")}</div><p class="sub" style="margin-top:8px">${about[f.way]}${f.way === "nagashi" && f.t === "trio" ? "軸は2頭まで選べます。" : ""}</p>`}
    ${f.way === "nagashi" && ORDERED[f.t] ? `<label class="switch"><input type="checkbox" id="multi" ${f.multi ? "checked" : ""}>マルチ（軸が1着でなくても当たる）</label>` : ""}
    <p class="row" style="margin-top:12px"><button class="btn line small" data-fill>印から選ぶ</button><button class="btn line small" data-clear>選択を消す</button></p>
    <table class="grid"><thead><tr><th style="text-align:left">馬</th><th class="right">単勝</th>${cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>
    ${hs.map((h) => `<tr><td><span class="who">${cap(h)}<span>${h.mark ? `${h.mark} ` : ""}${nm(h)}</span></span></td><td class="n">${h.odds.toFixed(1)}</td>${cols.map((c, i) => `<td class="c"><label><span class="sr">${h.no}番を${c}に</span><input type="checkbox" data-sel="${i}" value="${h.no}" id="s${i}-${h.no}" ${f.sel[i].includes(h.no) ? "checked" : ""}></label></td>`).join("")}</tr>`).join("")}</tbody></table>
    <div class="pair" style="margin-top:16px"><label>金額（円）<input id="bmoney" type="number" inputmode="numeric" min="100" step="100" value="${f.money}"></label><label>配り方<select id="how"><option value="level" ${f.how === "level" ? "selected" : ""}>払戻をそろえる</option><option value="even" ${f.how === "even" ? "selected" : ""}>同じ金額ずつ</option></select></label></div>
    <div class="addbar"><p>${keys.length ? `${n(keys.length)}点、当たる確率${n(SMALL(chance))}${cost > f.money ? `<br><span class="bad sub">最低${yen(cost)}円が必要です</span>` : ""}` : `<span class="sub">馬を選ぶと点数が出ます</span>`}</p><button class="btn" data-add ${keys.length && cost <= f.money ? "" : "disabled"}>買い目に入れる</button></div></div>
  <div><section id="cart"><div class="lead"><h2>組んだ買い目</h2>${cart.length ? `<button class="btn line small" data-empty>すべて消す</button>` : ""}</div>
    ${cart.length ? `<p class="sub">金額とオッズは直せます。JRAの画面で見たオッズを入れると、払戻と期待値を計算し直します。</p>` : `<p class="sub">まだありません。左で馬を選んで追加するか、「おすすめ」の買い目を写して直せます。券種の違う買い目も重ねられます。</p>`}
    ${cart.map((l, i) => `<div class="part"><header><h3>${NAME[l.t]}</h3><span class="sub">${l.way === "1点" ? "1点" : `${esc(l.way)}（${l.tickets.length}点）`}</span><button class="btn line small" style="margin-left:auto" data-drop="${i}">外す</button></header>
      <div class="edit h"><span>組み合わせ</span><span>金額（円）</span><span>オッズ</span><span>払戻</span></div>
      ${l.tickets.slice(0, 40).map((t, j) => { const id = `${t.t}:${t.nos.join("-")}`, pay = b.pay(t.t, t.key); return `<div class="edit"><span class="gap">${horsesOf(x, t.key).map(cap).join(ORDERED[t.t] ? "<b>→</b>" : "")}</span><input id="k${i}-${j}" data-stake-at="${i}/${j}" type="number" inputmode="numeric" min="0" step="100" value="${t.stake}" aria-label="${id}の金額"><input id="o${i}-${j}" ${t.t === "win" ? "disabled" : ""} data-real="${id}" type="number" inputmode="decimal" min="1" step="0.1" value="${m.real[id] || (t.t === "win" ? pay : "")}" placeholder="約${pay.toFixed(1)}" aria-label="${id}の実際のオッズ"><span class="n ${sum && t.stake * pay < sum.total ? "bad" : ""}">${yen(t.stake * pay)}<small>期待値${pct(b.prob[t.t].get(t.key) * b.fair(t.t, t.key))}</small></span></div>`; }).join("")}
      ${l.tickets.length > 40 ? `<p class="sub" style="margin-top:8px">ほかに${l.tickets.length - 40}点あります。計算には全点を含めています。</p>` : ""}</div>`).join("")}
    ${sum ? `${numbers(x, sum)}${low ? `<p class="bad" style="margin-top:12px;font-size:.9375rem">${low}点は、それだけが当たっても使った${yen(sum.total)}円を下回ります（トリガミ）。</p>` : ""}${fate(sum)}${saveBox(x, sum)}` : ""}</section></div></div>`;
}

// ---- 出馬表と馬の詳細 -----------------------------------------------------------
const markBox = (h) => `<select class="mark" data-mark="${h.no}" id="m${h.no}" aria-label="${h.no}番の印">${["", ...MARKS].map((k) => `<option value="${k}" ${k === h.mark ? "selected" : ""}>${k || "−"}</option>`).join("")}</select>`;
const rec = (a) => `<span class="rec ${a.every((v) => !v) ? "none" : ""}">${a.join("-")}</span>`, day2 = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
const style = (h) => { const v = h.runs.slice(0, 5).map((q) => q[12][0] / q[6]); if (v.length < 2) return "不明"; const a = v.reduce((s, c) => s + c, 0) / v.length; return a < .25 ? "前に行く" : a < .5 ? "前寄り" : a < .75 ? "後ろ寄り" : "後ろから"; };
const good = (a) => { const s = a.reduce((x, y) => x + y, 0); return s ? (a[0] + a[1] + a[2] + .8) / (s + 4) : 0; };
const SORT = { no: ["馬番", (x) => (a, b) => a.no - b.no], p: ["勝つ確率", (x) => (a, b) => x.b.p[x.at.get(b.no)] - x.b.p[x.at.get(a.no)]], form: ["近走の着順", () => { const f = (h) => { const v = h.runs.slice(0, 3); return v.length ? v.reduce((s, q) => s + q[7] / q[6], 0) / v.length : 9; }; return (a, b) => f(a) - f(b); }], dist: ["この距離", () => (a, b) => good(b.rec.dist) - good(a.rec.dist)], going: ["この馬場", () => (a, b) => good(b.rec.going) - good(a.rec.going)] };
function cardView(x) {
  const { b, r } = x, list = [...x.hs].sort(SORT[sortBy][1](x));
  return `<p class="sub">印を付けると「予想」の買い目に反映されます。◎が軸、○▲△☆の順に相手、「消」は買い目から外します。成績は1着-2着-3着-4着以下の回数です。</p>
  <label class="sort">並べ替え<select id="sort">${Object.entries(SORT).map(([k, [name]]) => `<option value="${k}" ${k === sortBy ? "selected" : ""}>${name}</option>`).join("")}</select></label>
  <div class="scroll" style="margin-top:16px"><table class="card"><thead><tr><th class="name">馬</th><th>印</th><th class="right">単勝</th><th class="right">勝つ確率</th><th>脚質</th><th>${r.surface}${r.distance}m前後</th><th>${r.going === "良" ? "良馬場" : "稍重より悪い馬場"}</th><th>${esc(r.course)}</th>${[1, 2, 3, 4, 5].map((i) => `<th>${i === 1 ? "前走" : `${i}走前`}</th>`).join("")}</tr></thead><tbody>
  ${list.map((h) => { const i = x.at.get(h.no); return `<tr><td class="name"><a href="${x.base}-h${h.no}">${cap(h)}<span>${nm(h)}<small>${esc(h.sexAge)} ${h.carried}kg ${jn(h.jockey)}</small></span></a></td><td>${markBox(h)}</td><td class="right n">${h.odds.toFixed(1)}</td><td class="right n">${SMALL(b.p[i])}</td><td>${style(h)}</td><td>${rec(h.rec.dist)}</td><td>${rec(h.rec.going)}</td><td>${rec(h.rec.course)}</td>
    ${[0, 1, 2, 3, 4].map((k) => { const q = h.runs[k]; return `<td class="run1 ${q?.[7] < 4 ? "top" : ""}">${q ? `<b>${q[7]}</b>${q[6]}頭 ${q[8]}人気<br>${esc(q[1])}${q[3][0]}${q[4]} ${q[5]}<br>${q[7] === 1 ? "勝ち" : `${q[11].toFixed(1)}秒差`}` : "―"}</td>`; }).join("")}</tr>`; }).join("")}</tbody></table></div>`;
}
// 着順の推移。上ほど良い着順で、3着以内の帯に入ったかを見る
function form(h) {
  const small = innerWidth < 600, q = h.runs.slice(0, small ? 7 : 10).reverse(); if (q.length < 2) return ""; const W = small ? 360 : 640, H = 170, x = (i) => 26 + i * (W - 52) / (q.length - 1), y = (r) => 24 + (r[7] - 1) / 15 * (H - 56);
  return `<section><h2>近走の着順</h2><svg class="trend" viewBox="0 0 ${W} ${H}" role="img" aria-label="古い順に${q.map((r) => `${r[7]}着`).join("、")}"><rect x="0" y="6" width="${W}" height="${24 + 2 / 15 * (H - 56) + 10}" rx="8" class="zone"/><polyline points="${q.map((r, i) => `${x(i)},${y(r)}`).join(" ")}"/>${q.map((r, i) => `<circle cx="${x(i)}" cy="${y(r)}" r="15" class="${r[7] < 4 ? "in" : ""}"/><text x="${x(i)}" y="${y(r) + 7}" class="${r[7] < 4 ? "in" : ""}">${r[7]}</text><text x="${x(i)}" y="${H - 4}" class="d">${day2(r[0])}</text>`).join("")}</svg><p class="sub">色の付いた帯が3着以内です。右端が前走です。</p></section>`;
}
function horseView(x, no) {
  const i = x.at.get(no), h = x.hs[i]; if (!h) return `<p class="empty">この馬は出走しません。</p>`;
  const { b, r, m } = x, j = x.hs[(i + 1) % x.hs.length], g = x.hs[(i + x.hs.length - 1) % x.hs.length], fair = 1 / b.p[i], row = (name, a) => { const s = a.reduce((p, c) => p + c, 0); return `<tr><td>${name}</td><td class="right">${rec(a)}</td><td class="right n">${s ? pct(a[0] / s) : "―"}</td><td class="right n">${s ? pct((a[0] + a[1] + a[2]) / s) : "―"}</td></tr>`; };
  return `<div class="who2">${cap(h)}<div><h2 style="font-size:1.5rem">${nm(h)}</h2><p class="sub">${esc(h.sexAge)}　${h.carried}kg　${jn(h.jockey)}　単勝${h.odds.toFixed(1)}倍（${[...x.hs].filter((k) => k.odds < h.odds).length + 1}番人気）</p></div>${r.nar ? "" : `<a class="pose" href="${x.base}-d${h.no}"><canvas data-horse="${h.no}" aria-hidden="true"></canvas>着せ替える</a>`}</div>
  <p class="row">${star(h)}</p>
  <div class="mine"><label>印${markBox(h)}</label><label>自分の勝率（%）<input id="mine" data-mine="${h.no}" type="number" inputmode="decimal" min="0.1" max="95" step="0.1" value="${m.mine[h.no] ?? ""}" placeholder="${(b.start[i] * 100).toFixed(1)}"></label><p class="sub" style="flex:1 1 260px">${m.mine[h.no] ? `オッズから見た勝率は${pct(b.market[i], 1)}です。あなたの勝率なら、単勝は${fair.toFixed(1)}倍以上で得になります。` : `空欄なら、${b.model ? `予想${b.start === b.site ? "" : "に補正を入れた値"}の${pct(b.start[i], 1)}（オッズから見ると${pct(b.market[i], 1)}）` : `オッズから見た${pct(b.market[i], 1)}`}を使います。入れると、すべての券種の確率と期待値が変わります。`}</p></div>
  ${tunable(r) ? `<div class="tuneone">${steppers(h)}<p class="sub">自分の補正です。1段階で、勝つ見込みが約1割変わります。<a href="${x.base}-tune">全頭をまとめて補正する</a></p></div>` : ""}
  <dl class="key3"><div><dt>勝つ確率</dt><dd class="n">${SMALL(b.p[i])}</dd></div><div><dt>2着以内</dt><dd class="n">${pct(inOne(b, i, "quinella"))}</dd></div><div><dt>3着以内</dt><dd class="n">${pct(inOne(b, i, "trio"))}</dd></div></dl>
  ${form(h)}<div class="two"><section><h2>条件ごとの成績</h2><table class="data"><thead><tr><th>条件</th><th class="right">1-2-3-着外</th><th class="right">勝率</th><th class="right">3着内率</th></tr></thead><tbody>${row("通算", h.rec.all)}${row(r.surface, h.rec.surf)}${row(`${r.surface}${r.distance}m前後`, h.rec.dist)}${row(esc(r.course), h.rec.course)}${row(r.going === "良" ? "良馬場" : "稍重より悪い馬場", h.rec.going)}${row("今回の騎手", h.rec.jockey)}</tbody></table></section>
  <section><h2>血統と関係者</h2><dl class="facts">${[["父", h.sire], ["母", h.dam], ["母の父", h.damsire], ["脚質（近5走）", style(h)], ["調教師", h.trainer], ["馬主", h.owner], ["生産者", h.breeder], ["前走からの間隔", h.runs[0] ? `${Math.round((new Date(x.day.date) - new Date(h.runs[0][0])) / 864e5)}日` : "初出走"]].filter(([, c]) => c).map(([a, c]) => `<div><dt>${a}</dt><dd>${esc(c)}</dd></div>`).join("")}</dl></section></div>
  <section><h2>過去${h.runs.length}走</h2>${h.runs.length ? `<div class="scroll"><table class="data past"><thead><tr><th>日付</th><th>レース</th><th class="right">着順</th><th class="right">人気</th><th class="right">単勝</th><th class="right">タイム</th><th class="right">1着との差</th><th class="right">通過順</th><th class="right">斤量</th><th>騎手</th></tr></thead><tbody>
  ${h.runs.map((q) => `<tr><td class="n">${q[0].slice(2).replaceAll("-", "/")}</td><td>${esc(q[1])}${q[2]}R ${q[3]}${q[4]}m ${q[5]}</td><td class="right n ${q[7] < 4 ? "good" : ""}">${q[7]}/${q[6]}</td><td class="right n">${q[8]}</td><td class="right n">${q[9] ? q[9].toFixed(1) : "―"}</td><td class="right n">${q[10] >= 60 ? `${Math.floor(q[10] / 60)}:` : ""}${(q[10] % 60).toFixed(1).padStart(4, "0")}</td><td class="right n">${q[7] === 1 ? "―" : `${q[11].toFixed(1)}秒`}</td><td class="right n">${q[12].join("-")}</td><td class="right n">${q[14].toFixed(1)}</td><td>${jn(q[13])}</td></tr>`).join("")}</tbody></table></div>` : `<p class="sub">過去の成績がありません。</p>`}</section>
  <p class="row" style="margin-top:24px"><a class="btn line small" style="text-decoration:none" href="${x.base}-h${g.no}">前の馬（${g.no}番）</a><a class="btn line small" style="text-decoration:none" href="${x.base}-h${j.no}">次の馬（${j.no}番）</a><a class="btn line small" style="text-decoration:none" href="${x.base}-card">出馬表へ戻る</a></p>`;
}

const entryList = (x) => `<section>${x.r.horses.map((h) => { const i = x.info[`${x.r.id}/${h.no}`]; return `<div class="horse2 plain">${cap(h)}<span class="name">${nm(h)}<small class="runs">${esc(h.sexAge)} ${h.carried}kg ${jn(h.jockey)}　近走 ${i?.runs.slice(0, 5).map((q) => q[7]).join(" ") || "なし"}</small></span>${h.finish ? `<span class="n">${h.finish}<small>着</small></span>` : ""}</div>`; }).join("")}</section>`;
const oddsForm = ({ r, m, now }) => `<details ${m.odds ? "open" : ""}><summary>単勝オッズを直す</summary><form id="odds"><p class="sub">入れたオッズで、すべての買い目を計算し直します。取消の馬は空欄にしてください。</p>
  <div class="oddsgrid">${[...r.horses].sort((a, b) => a.no - b.no).map((h) => `<label>${cap(h)}<span class="sr">${nm(h)}の単勝オッズ</span><input name="${h.no}" type="number" inputmode="decimal" min="1" max="999.9" step="0.1" value="${m.odds ? m.odds[h.no] || "" : now ? now.odds[h.no]?.toFixed(1) || "" : h.odds?.toFixed(1) || ""}"></label>`).join("")}</div><p class="row"><button class="btn small">計算し直す</button>${m.odds ? `<button type="button" class="btn line small" data-reset>元に戻す</button>` : ""}</p></form></details>`;
const TIPS = ["◎", "○", "▲", "△", "△"];
function sideHorses(x) {
  return `<section><div class="lead"><h2>出走馬</h2><a class="sub" href="${x.base}-card">出馬表で比べる</a></div><p class="hhead"><span>予想の印と馬</span><span>勝つ確率</span><span>単勝</span><span>自分</span></p>
  <div class="field2 ${x.b.rank.length > 6 ? "long" : ""}">${x.b.rank.map((i, k) => { const h = x.hs[i]; return `<div class="horse2"><a href="${x.base}-h${h.no}"><b class="omen">${TIPS[k] ?? ""}</b>${cap(h)}<span class="name">${nm(h)}<small class="runs">近走 ${h.runs.slice(0, 5).map((q) => q[7]).join(" ") || "なし"}</small></span></a><span class="n">${SMALL(x.b.p[i])}</span><span class="n">${h.odds.toFixed(1)}</span>${markBox(h)}</div>`; }).join("")}</div>${x.b.rank.length > 6 ? `<button class="btn line small allin" data-allin>残りの${x.b.rank.length - 5}頭も見る</button>` : ""}<p class="row cardrow"><button class="btn line small" data-racecard>予想を画像にする</button><span class="sub" data-carded role="status"></span></p>${oddsForm(x)}${result(x)}</section>`;
}
function result(x) { const { r, tickets } = x; if (r.video || !tickets?.length) return ""; const back = tickets?.length ? settle(r, nosOf(x, tickets)).reduce((a, t) => a + t.back, 0) : null; const top = r.horses.filter((h) => h.finish && h.finish < 4).sort((a, b) => a.finish - b.finish); return top.length < 3 ? "" : `<details><summary>いま出ている買い目の払戻を見る</summary>${back === null ? "" : `<p>いま出ている買い目では、${back ? `${yen(back)}円の払戻でした。` : "当たりはありませんでした。"}</p>`}</details>`; }

function raceView(x, view) {
  const { r, day, hs, b } = x, tab = view?.startsWith("h") ? "card" : view?.startsWith("d") ? "run" : view || "auto";
  const head = `<a class="back" href="${r.video ? "#classic" : `#${area}-${day.date}`}">${icon("M15 5l-7 7 7 7")}${r.video ? "名レース一覧" : "レース一覧"}</a><h1>${r.video ? `${n(r.date.slice(0, 4))} ${esc(r.name)}` : `${esc(r.course)}${n(r.no)}R${r.title && !r.nar ? `　${esc(r.title)}` : ""}`}</h1><p class="sub">${r.video ? `${+r.date.slice(5, 7)}月${+r.date.slice(8)}日 ${esc(r.course)}　` : ""}${esc(r.time)}発走　${r.surface}${r.distance}m　${r.asOf ? `${esc(r.going)}（見込み）` : esc(r.going)}　${hs.length || r.horses.length}頭${r.title && r.nar ? `　${esc(r.title)}` : ""}</p>`;
  if (!b) return `${head}${r.nar && r.horses.length > 4 ? `<p class="sub ended">${!soon(r) ? "このレースのオッズは残っていません。" : new Date(`${r.date}T${r.time.padStart(5, "0")}`) < new Date() ? "発走時刻を過ぎました。結果は翌日の朝に入ります。" : "オッズはまだ入っていません。最初のレースの30分前ごろから入ります。"}</p>${entryList(x)}` : `<p class="empty">出走馬が5頭より少ないため、買い目を計算できません。</p>${oddsForm(x)}`}`;
  const mine = Object.keys(x.m.mine).length, shown = soon(r) ? (x.m.odds ? "オッズは、あなたが入れた値です。" : `オッズは${x.now ? "今日" : `${day2(r.asOfDay)} `}${esc(x.now?.asOf || r.asOf)}の時点の値です。`) : "";
  const body = view === "build" ? buildView(x) : view === "card" ? cardView(x) : view === "tune" ? tuneView(x, tunable(r)) : view === "run" ? runView(x) : view?.startsWith("d") ? dressView(x, +view.slice(1)) : view ? horseView(x, +view.slice(1)) : (() => { const judge = r.video || ended(r) ? null : verdict(x), front = outcome(x) || judge?.html || ""; return `<div class="cols">${front ? `<div class="c1">${front}</div>` : ""}<div class="c2">${sideHorses(x)}</div><div class="c3">${autoView(x, judge)}</div></div>`; })();
  const scene = r.video && (!view || view === "build") ? `<div id="real">${duel(x)}</div>` : r.film && !view ? `<div class="onefilm">${filmButton(r.film, `${r.course}${r.no}R`)}${spoil}</div>` : "";
  return `${head}<nav class="views" aria-label="レースの表示">${[["auto", "予想", ""], ["card", "出馬表", "-card"], ...(tunable(r) ? [["tune", "補正", "-tune"]] : []), ["build", "自分で組む", "-build"], ...(r.nar ? [] : [["run", "3Dレース", "-run"]])].map(([k, name, h]) => `<a href="${x.base}${h}" ${k === tab ? 'aria-current="page"' : ""}>${name}</a>`).join("")}</nav>
  ${r.video || tab === "card" || tab === "run" || tab === "tune" ? "" : `<p class="sub ended">${r.nar ? (soon(r) ? new Date(`${r.date}T${r.time.padStart(5, "0")}`) < new Date() ? `発走時刻を過ぎました。結果は翌日の朝に入ります。${shown}` : `${shown}発走の30分前・10分前・5分前に、新しい値へ変わります。` : "終わったレースです。発走前の最後に取ったオッズで計算しています。") : r.asOf ? `${new Date(`${r.date}T${r.time.padStart(5, "0")}`) < new Date() ? `発走時刻を過ぎました。結果はまだ取り込んでいません。${shown}` : `${shown}${x.now ? "" : "発走の30分前・10分前・5分前に、新しい値へ変わります。"}`}馬場は${r.goingFrom ? `${day2(r.goingFrom)}と同じ${esc(r.going)}` : "良"}、天気は晴れとして予想しました。` : `終わったレースです。勝つ確率は、${r.early ? "発走前に計算した能力の補正" : "前日までの成績"}と確定オッズから出した値で、結果は使っていません。`}</p>`}<p class="sub" role="status">${message}</p>${x.over ? `<p class="bad" style="margin-bottom:12px">自分の勝率の合計が100%以上になっているため、入れた勝率を使わずに計算しています。</p>` : mine ? `<p class="sub mineon">自分の勝率を${mine}頭に入れて計算しています。<button class="btn line small" data-unmine>入れた勝率を消す</button></p>` : ""}${b.start !== b.site && tab !== "tune" ? `<p class="sub mineon">自分の補正を入れて計算しています。<a href="${x.base}-tune">補正を見る</a></p>` : ""}${scene}${body}`;
}

// 腕だめしの日。先の日付と、始まる前の日付は、今日にする
const quizDay = () => { const d = location.hash.match(/^#quiz-(\d{4}-\d\d-\d\d)$/)?.[1]; return d && d <= today() && number(d) > 0 ? d : today(); };
// ---- 切り替えと操作 -------------------------------------------------------------
let X = null;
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
      main.innerHTML = X ? `<div class="race solo">${raceView(X, cview)}</div>` : classicList(cards); mount(); if (!top && sx && main.querySelector(".scroll")) main.querySelector(".scroll").scrollLeft = sx;
    }
    else {
      const at = AREA[area], [ix, R, F] = await Promise.all([load(at.index), load("record"), load("forward").catch(() => null)]), G = area === "nar" ? F?.nar : F; rule = { ...RULE, ...G?.rule };
      if (area === "nar") local ??= await fetch("nar.json").then((q) => q.json()); const day = ix.days.find((d) => d.date === date) || ix.days[0], [cards, info] = await Promise.all([load(at.day + day.date), load(at.info + day.date)]);
      await pull(day.date, id); if (late()) return;
      const now = cards.find((r) => r.id === id) || (wide() ? cards.find((r) => r.course === place) || cards[0] : null); X = now && context(now, day, area === "nar" ? local : R.cal, info);
      const sx = main.querySelector(".scroll")?.scrollLeft;
      main.innerHTML = `<div class="shell ${id ? "open" : ""}"><div class="list">${listView(ix.days, day, cards, now)}</div><div class="race">${X ? raceView(X, view) : ""}</div></div>`;
      mount();
      if (!top && sx) main.querySelector(".scroll").scrollLeft = sx;
    }
  } catch (e) { if (late()) return; main.innerHTML = `<p class="empty">データを読み込めませんでした。${esc(e.message)}<br><button class="btn" data-retry style="margin-top:12px">もう一度読み込む</button></p>`; }
  const title = (main.querySelector(".race h1") ?? main.querySelector(":scope > .page h1, :scope > h1"))?.textContent.replace(/\s+/g, " ").trim(); document.title = title && tab !== "home" ? `${title}｜買いどき競馬` : "買いどき競馬";
  if (top) { scrollTo(0, 0); main.focus({ preventScroll: true }); }
}
const again = async (sel) => { keep(); prefs.write(want); await render(); if (sel) main.querySelector(sel)?.focus({ preventScroll: true }); };
addEventListener("hashchange", (e) => { const race = (u) => u.split("#")[1]?.split("-").slice(0, 5).join("-"); message = ""; type = null; quizNext(); if (race(e.oldURL) !== race(e.newURL)) place = null; render(true); });

function pack(legs) { return legs.map((l) => ({ t: l.t, way: l.way, tickets: l.tickets.map((t) => ({ t: t.t, stake: t.stake, nos: horsesOf(X, t.key).map((h) => h.no) })) })); }
main.addEventListener("change", (e) => {
  const t = e.target, d = t.dataset, m = X?.m, duel = t.closest("[data-duel]"); if (t.name === "pick") { const h = t.closest("label"), go = main.querySelector(".lock .btn"); go.disabled = false; go.textContent = `${t.value}番 ${h.querySelector(".name").firstChild.textContent}に決める`; return; }
  if (duel) { const v = duel.dataset, ok = duelPick(v.day, v.area, v.duel, v.time, +t.value, +v.ours, +v.crowd); if (ok === "late") { render().then(() => { main.querySelector("[data-said]")?.replaceChildren("発走時刻を過ぎたので、選べませんでした。"); }); return; } const row = t.closest("label"), who = t.closest("details").querySelector("summary .who"); who.replaceChildren(row.querySelector(".num").cloneNode(true), Object.assign(document.createElement("span"), { textContent: row.querySelector(".name").firstChild.textContent })); main.querySelector("[data-said]").textContent = ok === "saved" ? "保存しました。発走までは選び直せます。" : "この端末では保存できません。"; return; }
  if ("restore" in d) { const say = main.querySelector("[data-kept]"); t.files[0]?.text().then((v) => { const n = restore(v); say.textContent = `${n}種類の記録を戻しました。`; setTimeout(() => location.reload(), 900); }).catch((e) => { say.textContent = `戻せませんでした。${e.message}`; }); return; }
  if ("follow" in d) return runFollow(t.value); if ("day" in d) { location.hash = `${area}-${t.value}`; return; } message = "";
  if (t.name === "aim") { want.aim = +t.value; type = null; return again("[name=aim]:checked"); }
  if (t.id === "cover") { want.cover = t.checked; type = null; return again("#cover"); }
  if (t.id === "budget") { setBudget(+t.value); type = null; return again("#budget"); }
  if (d.mark) { if (t.value === "◎") for (const k in m.marks) if (m.marks[k] === "◎") m.marks[k] = "○"; if (t.value) m.marks[d.mark] = t.value; else delete m.marks[d.mark]; type = null; return again(`#m${d.mark}`); }
  if (d.mine) { const v = +t.value; if (v > 0 && v < 100) m.mine[d.mine] = v; else delete m.mine[d.mine]; return again("#mine"); }
  if (d.sel) { const s = m.b.sel[d.sel], no = +t.value; if (t.checked) { const most = m.b.way === "nagashi" && +d.sel === 0 && SIZE[m.b.t] > 1 ? (m.b.t === "trio" ? 2 : 1) : 99; while (s.length >= most) s.shift(); s.push(no); if (m.b.way === "nagashi" && SIZE[m.b.t] > 1) { const o = m.b.sel[+d.sel ? 0 : 1], at = o.indexOf(no); if (at >= 0) o.splice(at, 1); } } else s.splice(s.indexOf(no), 1); return again(`#${t.id}`); }
  if (t.id === "sort") { sortBy = t.value; return again("#sort"); }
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
  if (d.ics) { const v = JSON.parse(d.ics), a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([calendar(v)], { type: "text/calendar" })); a.download = `${v[0]}-${v[1]}.ics`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); return; }
  if ("backup" in d) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([backup()], { type: "application/json" })); a.download = `買いどき競馬の控え-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); main.querySelector("[data-kept]").textContent = "控えを保存しました。"; return; }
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
  if (d.place) { place = d.place; if (!wide()) return again(`[data-place="${d.place}"]`); const ix = await load(AREA[area].index), day = X?.day || ix.days[0], c = (await load(AREA[area].day + day.date)).find((r) => r.course === d.place); location.hash = `${area}-${day.date}-${c.id}`; return; }
  message = "";
  if ("type" in d) { type = d.type || null; return again().then(() => main.querySelector(".lead")?.scrollIntoView({ block: "start" })); }
  if (d.budget) { setBudget(+d.budget); type = null; return again(`[data-budget="${d.budget}"]`); }
  if ("reset" in d) { m.odds = null; return again(); }
  if ("unmine" in d) { m.mine = {}; return again(); }
  if (d.tuneBy || "untune" in d) { const h = d.no && X.hs[X.at.get(+d.no)], ok = saveTunes(h ? shift(d.kind, h, +d.tuneBy) : forget(X.hs)), id = b.id; type = null; if (!ok) message = "この端末では補正を保存できません。"; await again(); if (id) (main.querySelector(`#${id}:enabled`) ?? main.querySelector(`#${id.slice(0, -1)}${id.endsWith("u") ? "d" : "u"}`))?.focus({ preventScroll: true }); return; }
  if (d.bt) { if (SIZE[d.bt] !== SIZE[m.b.t] || m.b.way === "nagashi") m.b.sel[0] = m.b.sel[0].slice(0, SIZE[d.bt] > 1 && m.b.way === "nagashi" ? 1 : 99); m.b.t = d.bt; return again(`[data-bt="${d.bt}"]`); }
  if (d.way) { m.b.way = d.way; m.b.sel = [[], [], []]; return again(`[data-way="${d.way}"]`); }
  if ("clear" in d) { m.b.sel = [[], [], []]; return again("[data-clear]"); }
  if ("fill" in d) { const no = (i) => X.hs[i].no, ax = X.axis != null ? [no(X.axis)] : [], pr = X.prefer.map(no); if (!ax.length && !pr.length) { message = "印がまだありません。「出馬表」か「予想」の出走馬で、◎や○を付けてください。"; return again("[data-fill]").then(() => scrollTo(0, 0)); }
    m.b.sel = SIZE[m.b.t] === 1 || m.b.way === "box" ? [[...ax, ...pr], [], []] : m.b.way === "nagashi" ? [ax, pr, []] : [ax, pr.slice(0, 2), pr]; return again("[data-fill]"); }
  if ("add" in d) { const f = m.b, keys = keysOf(X), tickets = allot(X.b, f.t, keys, f.money, f.how); if (!tickets) return; m.cart.push(...pack([{ t: f.t, way: SIZE[f.t] === 1 ? "単独" : WAYS[f.way] + (f.multi && f.way === "nagashi" && ORDERED[f.t] ? "・マルチ" : ""), tickets }])); m.b.sel = [[], [], []]; return again().then(() => main.querySelector("#cart").scrollIntoView({ block: "start" })); }
  if (d.drop) { m.cart.splice(+d.drop, 1); return again("#cart button"); }
  if ("empty" in d) { m.cart = []; m.real = {}; return again(); }
  if ("copy" in d) { const p = propose(X.b, { aim: want.aim, cover: want.cover && want.aim > 1 && want.aim < 30, budget: want.budget, axis: X.axis, prefer: X.prefer, drop: X.drop }), c = p.compare.find((q) => q.legs[0].t === type) || p.best; m.cart = pack(c.legs); keep(); location.hash = `${X.base}-build`; return; }
  if (d.save) { const w = wallet.read(); if (+d.stake > w.limit - spent(w)) { const t = main.querySelector(".saved, .save p"); t.textContent = `今月の残りは${yen(Math.max(0, w.limit - spent(w)))}円です。上限を超えるので記録しませんでした。`; t.setAttribute("role", "status"); return; } w.bets.unshift({ on: today(), memo: d.save, stake: +d.stake, back: 0 }); const ok = wallet.write(w); await again("[data-save]"); const s = main.querySelector(".saved, .save p"); s.textContent = ok ? "記録しました。払戻は「収支」で入力できます。" : "この端末では記録を保存できません。"; s.setAttribute("role", "status"); return; }
  if (d.del) { if (d.sure) { const w = wallet.read(); w.bets.splice(+d.del, 1); wallet.write(w); again(); } else { d.sure = 1; b.textContent = "本当に消す"; } }
});
let left = [today(), Date.now()];
document.addEventListener("visibilitychange", () => { if (document.hidden) { left = [today(), Date.now()]; return; } if ((left[0] !== today() || Date.now() - left[1] > 18e5) && !main.querySelector("form :focus, [data-run], [data-dress], iframe[data-player]")) render(); });
main.addEventListener("redraw", () => render());
main.addEventListener("toggle", (e) => { if (e.target.matches("[data-sell]")) sell = e.target.open; }, true);
main.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing && e.target.matches("input[type=number]") && !e.target.form) e.target.blur(); });
main.addEventListener("submit", (e) => {
  e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); message = "";
  if (e.target.id === "quiz") { const { day, at } = e.target.dataset; quizPick(day, +at, +f.pick).then((ok) => { if (day !== quizDay()) history.replaceState(null, "", `#quiz-${day}`); return render(true).then(() => { if (!ok) main.querySelector(".quizhead")?.insertAdjacentHTML("beforeend", '<p class="sub" role="status">この端末では記録を保存できません。閉じると消えます。</p>'); }); }); return; }
  if (e.target.id === "find") { const out = main.querySelector("[data-found]"); out.textContent = "探しています"; search(f.word).then((list) => { out.innerHTML = list.length ? `<ul class="fans">${list.map((o) => `<li><a href="${horseLink(o)}">${cap(o.h)}<span class="name">${nm(o.h)}<small>${+o.day.slice(5, 7)}/${+o.day.slice(8)} ${esc(o.r.course)}${o.r.no}R</small></span></a></li>`).join("")}</ul>` : `<p class="sub">近い開催の出走馬の中には見つかりませんでした。</p>`; }); return; }
  if (e.target.id === "odds") { X.m.odds = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, +v || 0])); type = null; again().then(() => scrollTo(0, 0)); }
  if (e.target.id === "limit") { const w = wallet.read(); w.limit = +f.limit; wallet.write(w); again(); }
});
render();
