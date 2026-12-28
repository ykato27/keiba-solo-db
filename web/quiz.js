// 腕だめし。検証に使い終えた実際のレースから、1日5問。全員が同じ問題を解き、このサイトの予想と1番人気に挑む。
// 点数は、単勝100円の払戻と同じ数。馬名は答えのあとに出す（名前から結果を思い出したり、調べたりできないように）
import { board } from "./plan.js";
import { lean, styleOf } from "./sim.js";
import { esc, n, cap, yen, load, store, today, nm, jn } from "./util.js";
import { sheet, send, HOME } from "./share.js";

const book = store("quiz", {}), kept = {}, START = "2026-12-28", DAY = 864e5; // 1日目。kept は、端末に保存できないときのための控え
const all = () => ({ ...book.read(), ...kept }), noon = (d) => new Date(`${d}T12:00`), plus = (d, k) => new Date(noon(d).getTime() + k * DAY).toLocaleDateString("sv-SE");
export const number = (day) => Math.round((noon(day) - noon(START)) / DAY) + 1, label = (day) => `${+day.slice(5, 7)}月${+day.slice(8)}日`;
export const answers = (day) => all()[day]?.picks ?? [];
// 今日まで（今日が途中なら昨日まで）、続けて解き終えた日数
export function streak(now = today()) { const b = all(), done = (d) => b[d]?.picks.length === 5; let d = done(now) ? now : plus(now, -1), k = 0; while (done(d)) { k++; d = plus(d, -1); } return k; }
export async function sets(day) { const [ix, R] = await Promise.all([load("index"), load("record")]), k = ((number(day) - 1) % ix.quiz + ix.quiz) % ix.quiz, q = await load(`quiz${k}`); return q.races.map((r) => question(r, q.horses, R.cal)); }
// 1問分。ours はこのサイトの予想がいちばん高い馬、crowd は1番人気
export function question(r, info, cal) {
  const hs = r.horses.map((h) => ({ runs: [], ...h, ...info[`${r.id}/${h.no}`] })).sort((a, b) => a.no - b.no), b = board(hs.map((h) => h.odds), cal, null, {}, hs.map((h) => h.edge)), top = b.p.indexOf(Math.max(...b.p)), first = hs.reduce((a, h, i) => (h.odds < hs[a].odds ? i : a), 0);
  return { r, hs, p: b.p, market: b.market, win: r.pay.win, ours: hs[top].no, crowd: hs[first].no };
}
export const paid = (q, no) => q.win[no] ?? 0;
const placed = (q, no) => { const f = q.r.horses.find((h) => h.no === no)?.finish; return f > 0 && f < 4; };
export function tally(qs, picks) { const of = (f) => { const t = qs.slice(0, picks.length), v = t.map((q, i) => paid(q, f(q, i))); return { hits: v.filter(Boolean).length, near: t.filter((q, i) => !v[i] && placed(q, f(q, i))).length, back: v.reduce((a, c) => a + c, 0), v, m: t.map((q, i) => (v[i] ? 2 : placed(q, f(q, i)) ? 1 : 0)) }; }; return { me: of((_, i) => picks[i]), ours: of((q) => q.ours), crowd: of((q) => q.crowd) }; }
export const marks = (m) => m.map((c) => "⬜🟨🟩".match(/./gu)[c]).join("");
// オッズの支持どおりに選ぶ人が、k 問以上当てる確率
export function luck(qs, k) { let d = [1]; for (const q of qs) { const w = q.hs.reduce((s, h, i) => s + (q.win[h.no] ? q.market[i] : 0), 0), e = Array(d.length + 1).fill(0); d.forEach((v, i) => { e[i] += v * (1 - w); e[i + 1] += v * w; }); d = e; } return d.slice(k).reduce((a, c) => a + c, 0); }
// 通算。解き終えた日だけを数える
export const career = () => { const v = Object.values(all()).filter((d) => d.picks.length === 5 && d.score), sum = (k) => v.reduce((a, d) => a + d.score[k], 0); return { days: v.length, hits: sum("hits"), near: sum("near"), won: v.filter((d) => d.score.back > d.score.ours).length, even: v.filter((d) => d.score.back === d.score.ours).length }; };

const RIVALS = [["me", "あなた"], ["ours", "このサイトの予想"], ["crowd", "1番人気"]];
const place = (r) => `${r.title ? `${esc(r.title)}（${n(r.grade)}）　` : ""}${esc(r.course)} ${r.surface}${n(r.distance)}m　${esc(r.going)}　${n(r.horses.length)}頭`;
export const past = (h) => `<span class="lastfew">${h.runs?.length ? h.runs.slice(0, 5).map((v) => `<i class="${v[7] < 4 ? "top" : ""}">${v[7]}</i>`).join("") : "<small>初出走</small>"}</span>`;
const row = (h) => `<label class="runner"><input type="radio" name="pick" value="${h.no}" required>${cap(h)}<span class="name">${jn(h.jockey)}<small>${esc(h.sexAge)}　${h.carried}kg　${styleOf(lean(h.runs))}</small></span>${past(h)}<b class="n">${h.odds.toFixed(1)}</b></label>`;
const score = (t) => `<table class="data duelsum"><thead><tr><th></th><th class="right">的中</th><th class="right">3着以内</th><th class="right">点数</th></tr></thead><tbody>${RIVALS.map(([k, name]) => `<tr class="${k}"><td>${name}</td><td class="right n">${t[k].hits}/${t[k].v.length}</td><td class="right n">${t[k].hits + t[k].near}/${t[k].v.length}</td><td class="right n">${yen(t[k].back)}</td></tr>`).join("")}</tbody></table>`;
export function verdict({ me, ours, crowd }) { const best = Math.max(ours.back, crowd.back); return me.back > best ? "サイトの予想と1番人気に勝ちました" : me.back > ours.back ? "サイトの予想に勝ちました" : me.back === ours.back ? "サイトの予想と引き分けました" : me.hits ? "サイトの予想に負けました" : me.near ? `的中なし。${me.near}頭が3着以内でした` : "的中なし。次は当たります".replace("次は当たります", "明日また挑戦できます"); }

export const rooms = (now) => `<nav class="views" aria-label="腕だめしの種類"><a href="#quiz" ${now === "quiz" ? 'aria-current="page"' : ""}>過去の5問</a><a href="#duel" ${now === "duel" ? 'aria-current="page"' : ""}>本番の5レース</a></nav>`;
let shown = null; // 答えを見せている問題の番号
export async function quizView(day) {
  const qs = await sets(day), ids = qs.map((q) => q.r.id), was = all()[day], moved = was && was.ids.join() !== ids.join(), picks = moved ? [] : answers(day), open = shown !== null && shown < picks.length, at = Math.min(open ? shown : picks.length, 4), q = qs[at], done = tally(qs, picks);
  const pips = `<ol class="pips" aria-label="進み具合">${qs.map((_, i) => `<li class="${i < picks.length ? ["miss", "near", "hit"][done.me.m[i]] : i === at ? "now" : ""}">${i < picks.length ? `<span aria-hidden="true">${"×△○"[done.me.m[i]]}</span>` : ""}<span class="sr">${i + 1}問目${i < picks.length ? [" 外れ", " 3着以内", " 的中"][done.me.m[i]] : ""}</span></li>`).join("")}</ol>`;
  const head = `<header class="quizhead"><h1>腕だめし</h1>${rooms("quiz")}<p class="sub">${label(day)}の5問${streak() > 1 ? `　${n(streak())}日連続` : ""}</p>${pips}</header>`;
  if (!open && picks.length === 5) { const t = done, next = plus(day, 1), back = plus(day, -1), rare = luck(qs, t.me.hits); // 5問とも終わった
    return `<div class="page quiz">${head}<section class="final"><h2>${verdict(t)}</h2>${score(t)}${t.me.hits ? `<p>オッズの支持どおりに選ぶ人が${n(t.me.hits)}問以上当てるのは、100回に約${n(Math.max(1, Math.round(rare * 100)))}回です。</p>` : ""}<p class="row"><button class="btn" data-quizshare>結果を画像にする</button><button class="btn line" data-quizcopy>文字でコピーする</button></p><p class="sub" data-said role="status">点数は、単勝100円の払戻と同じ数です。${day === today() ? "次の5問は、明日の0時に出ます。" : ""}</p></section>
    <section><h2>答え合わせ</h2><ol class="recap">${qs.map((v, i) => { const w = v.hs.find((h) => h.finish === 1), h = v.hs.find((k) => k.no === picks[i]); return `<li><span class="sub">${esc(v.r.date.slice(0, 4))}年${+v.r.date.slice(5, 7)}月　${place(v.r)}</span><span class="who">${cap(w)}<b>${nm(w)}</b><small>1着　${w.odds.toFixed(1)}倍</small></span><span class="${paid(v, picks[i]) ? "good" : "sub"}">${paid(v, picks[i]) ? `的中 ${yen(paid(v, picks[i]))}点` : `あなたの${h.no}番 ${nm(h)}は${h.finish}着`}</span></li>`; }).join("")}</ol></section>
    <p class="row"><a class="btn line" href="#duel">本番の5レースに挑む</a>${day > START && answers(back).length < 5 ? `<a class="btn line" href="#quiz-${back}">${label(back)}の問題を解く</a>` : ""}${day < today() ? `<a class="btn line" href="#quiz${next === today() ? "" : `-${next}`}">${label(next)}の問題を解く</a>` : ""}</p></div>`; }
  const r = q.r, title = `<h2>${n(at + 1)}問目　${place(r)}</h2>`, of = (no) => q.hs.find((h) => h.no === no);
  if (open) { const pick = of(picks[at]), got = paid(q, pick.no), top = q.hs.filter((h) => h.finish > 0 && h.finish < 4).sort((a, b) => a.finish - b.finish).slice(0, 3); // 答え合わせ
    return `<div class="page quiz">${head}<section>${title}<p class="call ${got ? "win" : "lose"}"><b>${got ? "的中" : pick.finish < 4 ? "惜しい" : "外れ"}</b><span>${pick.no}番 ${nm(pick)}は${pick.finish}着</span>${got ? n(`${yen(got)}点`) : ""}</p>
    <div class="podium">${top.map((h) => `<div><span class="n">${h.finish}<small>着</small></span>${cap(h)}<b>${nm(h)}</b><small>${h.odds.toFixed(1)}倍</small></div>`).join("")}</div>
    <table class="data"><tbody>${[["あなた", pick], ["このサイトの予想", of(q.ours)], ["1番人気", of(q.crowd)]].map(([k, h]) => `<tr><td>${k}</td><td><span class="who">${cap(h)}<span>${nm(h)}</span></span></td><td class="right n">${h.finish}着</td></tr>`).join("")}</tbody></table>
    <p class="sub">${esc(r.date.replaceAll("-", "/"))} ${esc(r.course)}${r.no}Rの実際の結果です。</p><p class="row"><button class="btn" data-quiznext>${at < 4 ? "次の問題へ" : "5問の結果を見る"}</button></p></section></div>`; }
  return `<div class="page quiz">${head}${moved ? `<p class="sub">問題が入れ替わったので、もう一度解けます。</p>` : ""}<form id="quiz" data-day="${day}" data-at="${at}"><section>${title}<p class="sub">実際にあったレースです。1着になると思う馬を1頭選んでください。馬名は、答えのあとに出ます。</p><fieldset class="runners"><legend class="sr">1着の馬</legend><p class="rhead" aria-hidden="true"><span>馬番と騎手</span><span>近走（左が前走）</span><span>単勝</span></p>${q.hs.map(row).join("")}</fieldset></section><div class="lock"><button class="btn" disabled>1頭選んでください</button></div></form></div>`;
}
// 答えを記録する。開いたまま日付が変わっても、出した日の、出した問題の答えにする
export async function quizPick(day, at, no) {
  const qs = await sets(day), ids = qs.map((q) => q.r.id), was = all()[day], d = was && was.ids.join() === ids.join() ? was : { ids, picks: [] }; if (d.picks.length !== at || at > 4) return true;
  d.picks.push(no); shown = at; if (d.picks.length === 5) { const t = tally(qs, d.picks); d.score = { hits: t.me.hits, near: t.me.near, back: t.me.back, ours: t.ours.back }; } kept[day] = d; return book.write({ ...book.read(), [day]: d });
}
export const quizNext = () => { shown = null; };
export const words = (day, t) => `競馬の腕だめし ${+day.slice(5, 7)}/${+day.slice(8)}　${marks(t.me.m)}　${t.me.hits}/5的中（サイトの予想は${t.ours.hits}/5）\n同じ5問に挑戦: ${HOME}/#quiz-${day}`;
export async function quizShare(day) {
  const t = tally(await sets(day), answers(day)), tone = ["#a3a196", "#c9962e", "#4f6b2f"], c = await sheet(1200, 675, (g, text) => { text(`競馬の腕だめし　${label(day)}`, 56, 100, { size: 40, head: true }); text(`${t.me.hits}`, 56, 330, { size: 190, num: true, color: "#a84b2b" }); text("/5 的中", 190, 330, { size: 60, head: true });
    t.me.m.forEach((v, i) => { const x = 560 + i * 112; g.fillStyle = tone[v]; g.beginPath(); g.roundRect(x, 206, 96, 96, 16); g.fill(); text("×△○"[v], x + 48, 276, { size: 56, weight: 700, color: "#fff", align: "center" }); });
    text(`サイトの予想は${t.ours.hits}/5、1番人気は${t.crowd.hits}/5`, 56, 440, { size: 34, color: "#65645d" }); text("あなたは何問当たる？", 56, 520, { size: 44, head: true }); });
  return send(c, `腕だめし${day}`, words(day, t), `#quiz-${day}`);
}
