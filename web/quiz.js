// 腕だめし。検証に使い終えた実際のレースから、1日5問。全員が同じ問題を解き、このサイトの予想と1番人気に払戻で挑む。
import { board } from "./plan.js";
import { lean, styleOf } from "./sim.js";
import { esc, n, cap, yen, load, store, today, nm, jn } from "./util.js";
import { sheet, send } from "./share.js";

const book = store("quiz", {}), START = "2026-12-28", DAY = 864e5; // 1日目
const days = (a, b) => Math.round((new Date(`${b}T00:00`) - new Date(`${a}T00:00`)) / DAY), plus = (d, k) => new Date(new Date(`${d}T12:00`).getTime() + k * DAY).toLocaleDateString("sv-SE");
export const number = (day) => days(START, day) + 1, label = (day) => `${+day.slice(5, 7)}月${+day.slice(8)}日`;
export const answers = (day) => book.read()[day] ?? [];
// 今日まで（今日が途中なら昨日まで）、続けて解き終えた日数
export function streak(now = today()) { const b = book.read(), done = (d) => b[d]?.length === 5; let d = done(now) ? now : plus(now, -1), k = 0; while (done(d)) { k++; d = plus(d, -1); } return k; }
export async function sets(day) { const [ix, R] = await Promise.all([load("index"), load("record")]), k = ((number(day) - 1) % ix.quiz + ix.quiz) % ix.quiz, q = await load(`quiz${k}`); return q.races.map((r) => question(r, q.horses, R.cal)); }
// 1問分。ours はこのサイトの予想がいちばん高い馬、crowd は1番人気
export function question(r, info, cal) {
  const hs = r.horses.map((h) => ({ ...h, ...info[`${r.id}/${h.no}`] })).sort((a, b) => a.no - b.no), b = board(hs.map((h) => h.odds), cal, null, {}, hs.map((h) => h.edge)), top = b.p.indexOf(Math.max(...b.p)), first = hs.reduce((a, h, i) => (h.odds < hs[a].odds ? i : a), 0);
  return { r, hs, p: b.p, win: r.pay.win, ours: hs[top].no, crowd: hs[first].no };
}
export const paid = (q, no) => q.win[no] ?? 0; // 単勝100円の払戻
export function tally(qs, picks) { const of = (f) => { const v = qs.slice(0, picks.length).map((q, i) => paid(q, f(q, i))); return { hits: v.filter(Boolean).length, back: v.reduce((a, c) => a + c, 0), v }; }; return { me: of((_, i) => picks[i]), ours: of((q) => q.ours), crowd: of((q) => q.crowd) }; }
export const marks = (v) => v.map((c) => (c ? "🟩" : "⬜")).join("");

const RIVALS = [["me", "あなた"], ["ours", "このサイトの予想"], ["crowd", "1番人気"]];
const place = (r) => `${/^G|クラシック|ダービー/.test(r.cloth) ? `${n(/^G/.test(r.cloth) ? r.cloth : "G1")}　` : ""}${esc(r.course)} ${r.surface}${n(r.distance)}m　${esc(r.going)}　${n(r.horses.length)}頭`;
const row = (q, h) => `<label class="runner"><input type="radio" name="pick" value="${h.no}" required>${cap(h)}<span class="name">${nm(h)}<small>${esc(h.sexAge)}　${jn(h.jockey)}　${styleOf(lean(h.runs))}</small></span><span class="past">${h.runs.length ? h.runs.slice(0, 5).map((v) => `<i class="${v[7] < 4 ? "top" : ""}">${v[7]}</i>`).join("") : "<small>初出走</small>"}</span><b class="n">${h.odds.toFixed(1)}</b></label>`;
const score = (t) => `<table class="data duelsum"><thead><tr><th></th><th class="right">当たり</th><th class="right">500円が</th></tr></thead><tbody>${RIVALS.map(([k, name]) => `<tr class="${k}"><td>${name}</td><td class="right n">${t[k].hits}/${t[k].v.length}</td><td class="right n">${yen(t[k].back)}円</td></tr>`).join("")}</tbody></table>`;
function verdict(t) { const { me, ours, crowd } = t, best = Math.max(ours.back, crowd.back); return me.back > best ? "あなたの勝ちです" : me.back === best ? "引き分けです" : ours.back >= crowd.back ? "このサイトの予想の勝ちです" : "1番人気の勝ちです"; }

let shown = null; // 答えを見せている問題の番号
export async function quizView(day) {
  const qs = await sets(day), picks = answers(day), at = shown ?? picks.length, q = qs[at], pips = `<ol class="pips" aria-label="進み具合">${qs.map((v, i) => `<li class="${i < picks.length ? (paid(v, picks[i]) ? "hit" : "miss") : i === at ? "now" : ""}"><span class="sr">${i + 1}問目${i < picks.length ? (paid(v, picks[i]) ? " 当たり" : " 外れ") : ""}</span></li>`).join("")}</ol>`;
  const head = `<header class="quizhead"><h1>腕だめし</h1><p class="sub">${label(day)}の5問　${streak() ? `${n(streak())}日連続` : "実際にあったレースで、1着を当てる遊びです"}</p>${pips}</header>`;
  if (shown === null && picks.length === 5) { const t = tally(qs, picks), next = plus(day, 1), back = plus(day, -1); // 5問とも終わった
    return `<div class="page quiz">${head}<section class="final"><h2>${verdict(t)}</h2>${score(t)}<p class="row"><button class="btn" data-quizshare>結果を画像にする</button><button class="btn line" data-quizcopy>文字でコピーする</button></p><p class="sub" data-said role="status">単勝を100円ずつ買った場合の払戻です。${day === today() ? "次の5問は、明日の0時に出ます。" : ""}</p></section>
    <section><h2>答え合わせ</h2><ol class="recap">${qs.map((v, i) => { const w = v.r.horses.find((h) => h.finish === 1), h = v.hs.find((k) => k.no === picks[i]); return `<li><span class="sub">${esc(v.r.date.slice(0, 4))}年${+v.r.date.slice(5, 7)}月　${place(v.r)}</span><span class="who">${cap(w)}<b>${nm({ ...w, ...v.hs.find((k) => k.no === w.no) })}</b><small>1着　${w.odds.toFixed(1)}倍</small></span><span class="${paid(v, picks[i]) ? "good" : "sub"}">${paid(v, picks[i]) ? `的中 ${yen(paid(v, picks[i]))}円` : `あなたの${h.no}番は${v.r.horses.find((k) => k.no === h.no).finish}着`}</span></li>`; }).join("")}</ol></section>
    <p class="row">${day > START && answers(back).length < 5 ? `<a class="btn line" href="#quiz-${back}">${label(back)}の問題を解く</a>` : ""}${day < today() ? `<a class="btn line" href="#quiz${next === today() ? "" : `-${next}`}">${label(next)}の問題を解く</a>` : ""}</p></div>`; }
  const r = q.r, title = `<h2>${n(at + 1)}問目　${place(r)}</h2>`;
  if (shown !== null) { const pick = picks[at], got = paid(q, pick), top = r.horses.filter((h) => h.finish < 4).sort((a, b) => a.finish - b.finish).slice(0, 3), full = (h) => ({ ...h, ...q.hs.find((k) => k.no === h.no) }), of = (no) => full(r.horses.find((h) => h.no === no)); // 答え合わせ
    return `<div class="page quiz">${head}<section>${title}<p class="call ${got ? "win" : "lose"}"><b>${got ? "的中" : "外れ"}</b><span>${got ? "単勝100円が" : `${of(pick).no}番は${of(pick).finish}着`}</span>${got ? n(`${yen(got)}円`) : ""}</p>
    <div class="podium">${top.map((h) => `<div><span class="n">${h.finish}<small>着</small></span>${cap(h)}<b>${nm(full(h))}</b><small>${h.odds.toFixed(1)}倍</small></div>`).join("")}</div>
    <table class="data"><tbody>${[["あなた", pick], ["このサイトの予想", q.ours], ["1番人気", q.crowd]].map(([k, no]) => `<tr><td>${k}</td><td><span class="who">${cap(of(no))}${nm(of(no))}</span></td><td class="right n">${of(no).finish}着</td></tr>`).join("")}</tbody></table>
    <p class="sub">${esc(r.date.replaceAll("-", "/"))} ${esc(r.course)}${r.no}Rの実際の結果です。</p><p class="row"><button class="btn" data-quiznext>${at < 4 ? "次の問題へ" : "5問の結果を見る"}</button></p></section></div>`; }
  return `<div class="page quiz">${head}<form id="quiz"><section>${title}<p class="sub">1着になると思う馬を1頭選んでください。右の数字は、近走の着順（左が前走）と単勝オッズです。</p><div class="runners">${q.hs.map((h) => row(q, h)).join("")}</div></section><div class="lock"><button class="btn">この馬に決める</button></div></form></div>`;
}
export function quizPick(day, no) { const b = book.read(), a = (b[day] ??= []); if (a.length < 5) { a.push(no); shown = a.length - 1; } return book.write(b); }
export const quizNext = () => { shown = null; };
export const words = (day, t) => `買いどき競馬 腕だめし ${label(day)}\n${marks(t.me.v)} ${yen(t.me.back)}円\nこのサイトの予想 ${yen(t.ours.back)}円／1番人気 ${yen(t.crowd.back)}円`;
export async function quizShare(day) {
  const t = tally(await sets(day), answers(day)), c = await sheet(1200, 675, (g, text) => { text(`腕だめし　${label(day)}`, 56, 104, { size: 44, head: true }); text(verdict(t), 56, 180, { size: 34, color: "#65645d" });
    t.me.v.forEach((v, i) => { g.fillStyle = v ? "#4f6b2f" : "#d9d5c7"; g.beginPath(); g.roundRect(56 + i * 100, 226, 84, 84, 14); g.fill(); }); RIVALS.forEach(([k, name], i) => { const y = 400 + i * 68; text(name, 56, y, { size: 32, color: k === "me" ? "#141413" : "#65645d", weight: k === "me" ? 700 : 400 }); text(`${t[k].hits}/5`, 560, y, { size: 36, num: true, align: "right" }); text(`${yen(t[k].back)}円`, 800, y, { size: 36, num: true, align: "right", color: k === "me" ? "#a84b2b" : "#141413" }); }); });
  return send(c, `腕だめし${day}`, "買いどき競馬 腕だめし");
}
