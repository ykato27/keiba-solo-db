// 「毎回1万円」。買うと決めたレースを、予想どおりに1万円ずつ買ったことにして残し、続けるとどうなるかを見る。
// 記録はサーバーにあり（server/paper.js）、合言葉ごとに分かれる。実際に買った記録（収支）とは混ぜない。
import { NAME, ORDERED, propose } from "./plan.js";
import { FLAT, flat } from "./stake.js";
import { AREA, areaOf } from "./areas.js";
import { canCover, want } from "./desk.js";
import { nosOf } from "./context.js";
import { soon } from "./odds.js";
import { cap, esc, more, n, nm, pct, slash, startOf, times, yen } from "./util.js";

const FRESH = 6e5, COST = `${yen(FLAT)}円`, fix = (v) => +v.toFixed(5), sum = (a) => a.reduce((x, y) => x + y, 0);
let book = null, at = 0; // 読んである記録。読めなければ null
export async function loadPaper(fresh = false) {
  if (!fresh && book && Date.now() - at < FRESH) return book;
  const r = await fetch("paper/list"); if (!r.ok) throw new Error(`記録（${r.status}）`); at = Date.now(); return (book = (await r.json()).list);
}

// way は買い方。judge はサイトの判定した単勝、aim はねらう倍率に合わせた買い目。買う馬がなければ null
export function planOf(x, call, way) {
  const { b } = x, marked = x.axis != null || x.prefer.length > 0 || x.drop.length > 0, cover = want.cover && canCover();
  const tickets = way === "judge" ? flat(call, x.rule).map((q) => ({ t: "win", key: `${q.i}`, stake: q.stake })) : propose(b, { aim: want.aim, cover, budget: FLAT, axis: x.axis, prefer: x.prefer, drop: x.drop }).best?.tickets ?? [];
  if (!tickets.length) return null;
  return { way, ...(way === "aim" ? { aim: want.aim, cover } : {}), own: b.own || !!x.m.odds || (way === "aim" && marked), asOf: x.m.odds ? "" : x.now?.asOf || x.r.asOf || "", bets: nosOf(x, tickets), p: Object.fromEntries(x.hs.map((h, i) => [h.no, [fix(b.p[i]), h.odds]])) };
}

// 残す・取り消す。うまくいかなければ、その理由を投げる
async function send(r, method, body) {
  const q = await fetch(`paper/${areaOf(r)}/${r.date}/${r.id}`, { method, body: body && JSON.stringify(body) }), v = await q.json().catch(() => ({})); if (!q.ok) throw new Error(v.error ?? "通信できませんでした。");
  book = [...(v.kept ? [v.kept] : []), ...(book ?? []).filter((k) => k.id !== r.id)];
}
export async function keepPaper(x, call, way) { const plan = planOf(x, call, way); if (!plan) throw new Error("この条件に合う買い目がありません。"); return send(x.r, "PUT", plan); }
export const dropPaper = (x) => send(x.r, "DELETE");

const legs = (k) => Object.keys(NAME).map((t) => [t, k.bets.map((b, i) => ({ ...b, paid: k.res?.paid[i] })).filter((b) => b.t === t)]).filter(([, list]) => list.length).map(([t, list]) => `<li><b>${NAME[t]}</b> ${list.map((b) => `<span class="leg1">${b.nos.join(ORDERED[t] ? "→" : "-")}${b.nos.length > 1 ? "" : "番"} ${yen(b.stake)}円${b.paid ? `<b class="plus">（払戻${yen(b.paid)}円）</b>` : b.paid === null ? "（返還）" : ""}</span>`).join("、")}</li>`).join("");
const gain = (v) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${yen(Math.abs(v))}円`, tone = (v) => (v > 0 ? "plus" : v < 0 ? "minus" : "");

// レースの画面に出す欄
export function paperBox(x, call) {
  if (!book) return ""; const { r, b } = x, k = book.find((q) => q.id === r.id), open = soon(r) && startOf(r) > new Date(), link = `<a href="#paper">これまでの成績</a>`;
  if (k) return `<section class="paper"><h2>${k.res ? (k.res.void ? "このレースは返還" : `1万円の結果は${n(gain(k.res.back - k.res.stake))}`) : "1万円買ったことにしました"}</h2><ul>${legs(k)}</ul><p class="sub">${k.res ? "" : open ? "結果が出たら、自動で採点します。" : "結果を待っています。"}${link}</p>${open ? `<p class="row"><button class="btn line small" data-unpaper>取り消す</button></p>` : ""}</section>`;
  if (!open || !(b.model || b.own)) return ""; const judge = planOf(x, call, "judge");
  return `<section class="paper"><h2>毎回1万円で試す</h2><p class="sub">${judge ? "" : "サイトの判定は見送りです。"}お金は使わず、買ったことにして成績を残します。${link}</p><p class="row">${judge ? `<button class="btn line small" data-paper="judge">判定どおり単勝を1万円</button>` : ""}<button class="btn line small" data-paper="aim">${times(want.aim)}の買い目を1万円</button></p></section>`;
}

// 採点の済んだ記録の合計。返還の分は、使った金額に入れない
export function tally(list) {
  const done = list.filter((k) => k.res?.stake > 0), stake = sum(done.map((k) => k.res.stake)), back = sum(done.map((k) => k.res.back)); return { races: done.length, hits: done.filter((k) => k.res.back > 0).length, stake, back };
}
const row = (name, t) => `<tr><td>${name}</td><td class="right n">${yen(t.races)}</td><td class="right n">${yen(t.hits)}</td><td class="right n">${pct(t.back / t.stake, 1)}</td><td class="right n ${tone(t.back - t.stake)}">${gain(t.back - t.stake)}</td></tr>`;
const table = (head, rows) => { const some = rows.filter(([, t]) => t?.races); return some.length ? `<div class="scroll"><table class="data sums"><thead><tr><th>${head}</th><th class="right">レース</th><th class="right">的中</th><th class="right">回収率</th><th class="right">差</th></tr></thead><tbody>${some.map((v) => row(...v)).join("")}</tbody></table></div>` : ""; };
const line = (k) => {
  const { res } = k, diff = res && res.back - res.stake, p = k.p[k.top.no][0];
  return `<li><span class="sub">${slash(k.day)} <a href="#${k.area}-${k.day}-${k.id}">${esc(k.place)}</a>　${k.way === "judge" ? "判定どおり" : times(k.aim)}${k.own ? "・自分の見立て入り" : ""}</span>${k.bets.length < 4 ? `<ul class="bought"><li><small>買った馬券</small></li>${legs(k)}</ul>` : ""}<span class="who"><small>予想の◎</small>${cap(k.top)}<b>${nm(k.top)}</b><small>${pct(p)}</small></span>
  ${res?.win.length ? `<span class="who"><small>1着</small>${res.win.map((h) => `${cap(h)}<b>${nm(h)}</b>${k.p[h.no] ? `<small>${pct(k.p[h.no][0])}</small>` : ""}`).join("")}</span>` : ""}<span class="n sumup ${res ? tone(diff) : ""}">${!res ? "結果待ち" : res.void || !res.stake ? "返還" : gain(diff)}</span>${k.bets.length < 4 ? "" : `<details><summary>買った馬券${k.bets.length}点</summary><ul>${legs(k)}</ul></details>`}</li>`;
};
export function paperView(list, F) {
  const t = tally(list), by = (f) => tally(list.filter(f)), site = table("主催", [["中央", F?.even], ["地方", F?.nar?.even]]), wait = list.filter((k) => !k.res).length, rows = list.map(line);
  return `<div class="page"><h1>毎回1万円の成績${t.races ? `<span class="n big ${tone(t.back - t.stake)}">${gain(t.back - t.stake)}</span>` : ""}</h1><p class="sub">買うと決めたレースを、発走前の予想どおりに${COST}ずつ買ったことにした成績です。記録は合言葉ごとに分かれています。</p>
  <div class="split"><div><section>${t.races ? `<dl class="key3"><div><dt>買ったレース</dt><dd class="n">${yen(t.races)}</dd></div><div><dt>的中</dt><dd class="n">${yen(t.hits)}</dd></div><div><dt>回収率</dt><dd class="n">${pct(t.back / t.stake, 1)}</dd></div></dl>` : `<p>${wait ? "" : "まだ記録がありません。<a href=\"#race\">レースを選び</a>、「毎回1万円で試す」から残せます。"}</p>`}${wait ? `<p class="sub">結果を待っているのは${wait}レースです。</p>` : ""}
    <p class="sub">数百レースまでは、運の差が大きく出ます。過去の検証では、どの買い方も<a href="#record">続けると減りました</a>。</p></section>
    ${t.races ? `<section><h2>買い方ごと</h2>${table("買い方", [["判定どおり", by((k) => k.way === "judge")], ["倍率ねらい", by((k) => k.way === "aim")], ...(new Set(list.map((k) => k.area)).size > 1 ? Object.entries(AREA).map(([a, v]) => [v.name, by((k) => k.area === a)]) : [])])}</section>` : ""}
    ${site ? `<section><h2>サイトの判定を全部買うと</h2><p class="sub">「買う」と出た全レースを、5分前のオッズで${COST}ずつ買った場合です。</p>${site}</section>` : ""}${more("計算のしかた", `<p class="sub">払戻は確定した金額です。取消・除外の馬を含む買い目と、中止になったレースは返還とし、使った金額に入れません。決めるのも取り消すのも、発走の前だけできます。</p>`)}</div>
  <div>${rows.length ? `<section><h2>レースごと</h2><ol class="recap papers">${rows.slice(0, 30).join("")}</ol>${rows.length > 30 ? `<details class="fold"><summary>前の${rows.length - 30}レース</summary><ol class="recap papers">${rows.slice(30).join("")}</ol></details>` : ""}</section>` : ""}</div></div></div>`;
}
