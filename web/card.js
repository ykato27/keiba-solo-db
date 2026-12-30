// 出走馬の一覧、出馬表、馬の詳細
import { MARKS, inOne } from "./context.js";
import { picked } from "./desk.js";
import { star } from "./fans.js";
import { ended, soon, tunable } from "./odds.js";
import { sheet } from "./share.js";
import { pickers } from "./tune.js";
import { gist } from "./voices.js";
import { reasonView } from "./why.js";
import { memoForm } from "./memo.js";
import { esc, more, cap, nm, jn, sn, tn, kanaOf, pct, small, slash } from "./util.js";

const markBox = (h) => `<select class="mark" data-mark="${h.no}" id="m${h.no}" aria-label="${h.no}番の印">${["", ...MARKS].map((k) => `<option value="${k}" ${k === h.mark ? "selected" : ""}>${k || "−"}</option>`).join("")}</select>`;
const rec = (a) => `<span class="rec ${a.every((v) => !v) ? "none" : ""}">${a.join("-")}</span>`;
const style = (h) => { const v = h.runs.slice(0, 5).map((q) => q[12][0] / q[6]); if (v.length < 2) return "不明"; const a = v.reduce((s, c) => s + c, 0) / v.length; return a < .25 ? "前に行く" : a < .5 ? "前寄り" : a < .75 ? "後ろ寄り" : "後ろから"; };
const told = (r) => ended(r) && !r.video, came = (h) => (h.finish ? `<b class="came ${h.finish < 4 ? "in3" : ""}">${h.finish}<small>着</small></b>` : "―"); // 終わったレースは着順を並べる。名レースは、答え合わせの前に見せない
const good = (a) => { const s = a.reduce((x, y) => x + y, 0); return s ? (a[0] + a[1] + a[2] + .8) / (s + 4) : 0; };
const SORT = { no: ["馬番", (x) => (a, b) => a.no - b.no], p: ["勝つ確率", (x) => (a, b) => x.b.p[x.at.get(b.no)] - x.b.p[x.at.get(a.no)]], form: ["近走の着順", () => { const f = (h) => { const v = h.runs.slice(0, 3); return v.length ? v.reduce((s, q) => s + q[7] / q[6], 0) / v.length : 9; }; return (a, b) => f(a) - f(b); }], dist: ["この距離", () => (a, b) => good(b.rec.dist) - good(a.rec.dist)], going: ["この馬場", () => (a, b) => good(b.rec.going) - good(a.rec.going)] };
export function cardView(x) {
  const { b, r } = x, list = [...x.hs].sort(SORT[picked.sort][1](x));
  return `${told(r) ? "" : `<p class="sub">印を付けると、買い目に反映されます。</p>`}${more("印と成績の見かた", `<p class="sub">◎が軸、○▲△☆の順に相手、「消」は買い目から外します。成績は1着-2着-3着-4着以下の回数です。</p>`)}
  <label class="sort">並べ替え<select id="sort">${Object.entries(SORT).map(([k, [name]]) => `<option value="${k}" ${k === picked.sort ? "selected" : ""}>${name}</option>`).join("")}</select></label>
  <div class="scroll" style="margin-top:16px"><table class="card"><thead><tr><th class="name">馬</th>${told(r) ? `<th class="right">勝つ確率</th><th class="right">結果</th><th class="right">単勝</th><th>印</th>` : `<th>印</th><th class="right">単勝</th><th class="right">勝つ確率</th>`}<th>脚質</th><th>${r.surface}${r.distance}m前後</th><th>${r.going === "良" ? "良馬場" : "稍重より悪い馬場"}</th><th>${esc(r.course)}</th>${[1, 2, 3, 4, 5].map((i) => `<th>${i === 1 ? "前走" : `${i}走前`}</th>`).join("")}</tr></thead><tbody>
  ${list.map((h) => { const i = x.at.get(h.no); return `<tr><td class="name"><a href="${x.base}-h${h.no}">${cap(h)}<span>${nm(h)}<small>${esc(h.sexAge)} ${h.carried}kg ${jn(h.jockey)}</small></span></a></td>${((mark, odds, p) => (told(r) ? `${p}<td class="right n">${came(h)}</td>${odds}${mark}` : mark + odds + p))(`<td>${markBox(h)}</td>`, `<td class="right n">${h.odds.toFixed(1)}</td>`, `<td class="right n">${small(b.p[i])}</td>`)}<td>${style(h)}</td><td>${rec(h.rec.dist)}</td><td>${rec(h.rec.going)}</td><td>${rec(h.rec.course)}</td>
    ${[0, 1, 2, 3, 4].map((k) => { const q = h.runs[k]; return `<td class="run1 ${q?.[7] < 4 ? "top" : ""}">${q ? `<b>${q[7]}</b>${q[6]}頭 ${q[8]}人気<br>${esc(q[1])}${q[3][0]}${q[4]} ${q[5]}<br>${q[7] === 1 ? "勝ち" : `${q[11].toFixed(1)}秒差`}` : "―"}</td>`; }).join("")}</tr>`; }).join("")}</tbody></table></div>`;
}
// 着順の推移。上ほど良い着順で、3着以内の帯に入ったかを見る
function form(h) {
  const narrow = innerWidth < 600, q = h.runs.slice(0, narrow ? 7 : 10).reverse(); if (q.length < 2) return ""; const W = narrow ? 360 : 640, H = 170, x = (i) => 26 + i * (W - 52) / (q.length - 1), y = (r) => 24 + (r[7] - 1) / 15 * (H - 56);
  return `<section><h2>近走の着順</h2><svg class="trend" viewBox="0 0 ${W} ${H}" role="img" aria-label="古い順に${q.map((r) => `${r[7]}着`).join("、")}"><rect x="0" y="6" width="${W}" height="${24 + 2 / 15 * (H - 56) + 10}" rx="8" class="zone"/><polyline points="${q.map((r, i) => `${x(i)},${y(r)}`).join(" ")}"/>${q.map((r, i) => `<circle cx="${x(i)}" cy="${y(r)}" r="15" class="${r[7] < 4 ? "in" : ""}"/><text x="${x(i)}" y="${y(r) + 7}" class="${r[7] < 4 ? "in" : ""}">${r[7]}</text><text x="${x(i)}" y="${H - 4}" class="d">${slash(r[0])}</text>`).join("")}</svg><p class="sub">右端が前走、色の帯が3着以内です。</p></section>`;
}
export function horseView(x, no) {
  const i = x.at.get(no), h = x.hs[i]; if (!h) return `<p class="empty">この馬は出走しません。</p>`;
  const { b, r, m } = x, j = x.hs[(i + 1) % x.hs.length], g = x.hs[(i + x.hs.length - 1) % x.hs.length], fair = 1 / b.p[i], row = (name, a) => { const s = a.reduce((p, c) => p + c, 0); return `<tr><td>${name}</td><td class="right">${rec(a)}</td><td class="right n">${s ? pct(a[0] / s) : "―"}</td><td class="right n">${s ? pct((a[0] + a[1] + a[2]) / s) : "―"}</td></tr>`; };
  return `<div class="who2">${cap(h)}<div><h2 style="font-size:1.5rem">${nm(h)}</h2><p class="sub">${esc(h.sexAge)}　${h.carried}kg　${jn(h.jockey)}　単勝${h.odds.toFixed(1)}倍（${[...x.hs].filter((k) => k.odds < h.odds).length + 1}番人気）</p></div>${r.nar ? "" : `<a class="pose" href="${x.base}-d${h.no}"><canvas data-horse="${h.no}" aria-hidden="true"></canvas>着せ替える</a>`}</div>
  <p class="row">${star(h)}</p>${memoForm(h)}
  <div class="mine"><label>印${markBox(h)}</label><label>自分の勝率（%）<input id="mine" data-mine="${h.no}" type="number" inputmode="decimal" min="0.1" max="95" step="0.1" value="${m.mine[h.no] ?? ""}" placeholder="${(b.start[i] * 100).toFixed(1)}"></label><p class="sub" style="flex:1 1 260px">${m.mine[h.no] ? `あなたの勝率なら、単勝は${fair.toFixed(1)}倍以上で得になります。` : `空欄なら、${b.model ? "サイトの予想" : "オッズの評価"}${b.start === b.site ? "" : "に補正を入れた値"}を使います。`}</p></div>
  ${tunable(r) ? `<div class="tuneone"><h2>自分の補正</h2>${gist(x.voice?.said.get(h.no))}${pickers(h, r.course)}<p class="sub">1つにつき約2割動き、次のレースにも残ります。<a href="${x.base}-tune${h.no}">ほかの馬も直す</a></p></div>` : ""}
  <dl class="key3 ${told(r) ? "four" : ""}"><div><dt>勝つ確率</dt><dd class="n">${small(b.p[i])}</dd></div><div><dt>2着以内</dt><dd class="n">${pct(inOne(b, i, "quinella"))}</dd></div><div><dt>3着以内</dt><dd class="n">${pct(inOne(b, i, "trio"))}</dd></div>${told(r) ? `<div><dt>結果</dt><dd class="n">${came(h)}</dd></div>` : ""}</dl>
  ${reasonView(x, i)}
  ${form(h)}<div class="two"><section><h2>条件ごとの成績</h2><table class="data"><thead><tr><th>条件</th><th class="right">1-2-3-着外</th><th class="right">勝率</th><th class="right">3着内率</th></tr></thead><tbody>${row("通算", h.rec.all)}${row(r.surface, h.rec.surf)}${row(`${r.surface}${r.distance}m前後`, h.rec.dist)}${row(esc(r.course), h.rec.course)}${row(r.going === "良" ? "良馬場" : "稍重より悪い馬場", h.rec.going)}${row("今回の騎手", h.rec.jockey)}</tbody></table></section>
  <section><h2>血統と関係者</h2><dl class="facts">${[["父", h.sire && sn(h.sire)], ["母", h.dam && esc(h.dam)], ["母の父", h.damsire && sn(h.damsire)], ["脚質（近5走）", style(h)], ["調教師", h.trainer && tn(h.trainer)], ["馬主", h.owner && esc(h.owner)], ["生産者", h.breeder && esc(h.breeder)], ["前走からの間隔", h.runs[0] ? `${Math.round((new Date(x.day.date) - new Date(h.runs[0][0])) / 864e5)}日` : "初出走"]].filter(([, c]) => c).map(([a, c]) => `<div><dt>${a}</dt><dd>${c}</dd></div>`).join("")}</dl></section></div>
  <section><h2>過去${h.runs.length}走</h2>${h.runs.length ? `<div class="scroll"><table class="data past"><thead><tr><th>日付</th><th>レース</th><th class="right">着順</th>${x.sheet ? `<th class="right">指数</th><th class="right">流れ</th>` : ""}<th class="right">人気</th><th class="right">単勝</th><th class="right">タイム</th><th class="right">1着との差</th><th class="right">通過順</th><th class="right">斤量</th><th>騎手</th></tr></thead><tbody>
  ${h.runs.map((q, k) => `<tr><td class="n">${q[0].slice(2).replaceAll("-", "/")}</td><td>${esc(q[1])}${q[2]}R ${q[3]}${q[4]}m ${q[5]}</td><td class="right n ${q[7] < 4 ? "good" : ""}">${q[7]}/${q[6]}</td>${x.sheet ? `<td class="right n">${x.sheet[h.no]?.runs[k]?.[0] ?? "―"}</td><td class="right">${x.sheet[h.no]?.runs[k]?.[2] || "―"}</td>` : ""}<td class="right n">${q[8]}</td><td class="right n">${q[9] ? q[9].toFixed(1) : "―"}</td><td class="right n">${q[10] >= 60 ? `${Math.floor(q[10] / 60)}:` : ""}${(q[10] % 60).toFixed(1).padStart(4, "0")}</td><td class="right n">${q[7] === 1 ? "―" : `${q[11].toFixed(1)}秒`}</td><td class="right n">${q[12].join("-")}</td><td class="right n">${q[14].toFixed(1)}</td><td>${jn(q[13])}</td></tr>`).join("")}</tbody></table></div>` : `<p class="sub">過去の成績がありません。</p>`}</section>
  <p class="row" style="margin-top:24px"><a class="btn line small" style="text-decoration:none" href="${x.base}-h${g.no}">前の馬（${g.no}番）</a><a class="btn line small" style="text-decoration:none" href="${x.base}-h${j.no}">次の馬（${j.no}番）</a><a class="btn line small" style="text-decoration:none" href="${x.base}-card">出馬表へ戻る</a></p>`;
}

export const entryList = (x) => `<section>${(told(x.r) ? [...x.r.horses].sort((a, b) => (a.finish || 99) - (b.finish || 99)) : x.r.horses).map((h) => { const i = x.info[`${x.r.id}/${h.no}`]; return `<div class="horse2 plain">${cap(h)}<span class="name">${nm(h)}<small class="runs">${esc(h.sexAge)} ${h.carried}kg ${jn(h.jockey)}　近走 ${i?.runs.slice(0, 5).map((q) => q[7]).join(" ") || "なし"}</small></span>${h.finish ? `<span class="n">${h.finish}<small>着</small></span>` : ""}</div>`; }).join("")}</section>`;
export const oddsForm = ({ r, m, now }) => `<details ${m.odds ? "open" : ""}><summary>単勝オッズを直す</summary><form id="odds"><p class="sub">入れたオッズで、すべての買い目を計算し直します。取消の馬は空欄にしてください。</p>
  <div class="oddsgrid">${[...r.horses].sort((a, b) => a.no - b.no).map((h) => `<label>${cap(h)}<span class="sr">${nm(h)}の単勝オッズ</span><input name="${h.no}" type="number" inputmode="decimal" min="1" max="999.9" step="0.1" value="${m.odds ? m.odds[h.no] || "" : now ? now.odds[h.no]?.toFixed(1) || "" : h.odds?.toFixed(1) || ""}"></label>`).join("")}</div><p class="row"><button class="btn small">計算し直す</button>${m.odds ? `<button type="button" class="btn line small" data-reset>元に戻す</button>` : ""}</p></form></details>`;
const TIPS = ["◎", "○", "▲", "△", "△"];
export function sideHorses(x) {
  const done = told(x.r), long = !done && x.b.rank.length > 6;
  return `<section><div class="lead"><h2>出走馬</h2><a class="sub" href="${x.base}-card">出馬表で比べる</a></div><p class="hhead"><span>予想の印と馬</span><span>勝つ<wbr>確率</span><span>単勝</span><span>${done ? "結果" : "自分"}</span></p>
  <div class="field2 ${long ? "long" : ""}">${x.b.rank.map((i, k) => { const h = x.hs[i]; return `<div class="horse2"><a href="${x.base}-h${h.no}"><b class="omen">${TIPS[k] ?? ""}</b>${cap(h)}<span class="name">${nm(h)}<small class="runs">近走 ${h.runs.slice(0, 5).map((q) => q[7]).join(" ") || "なし"}</small></span></a><span class="n">${small(x.b.p[i])}</span><span class="n">${h.odds.toFixed(1)}</span>${done ? `<span class="n">${came(h)}</span>` : markBox(h)}</div>`; }).join("")}</div>${long ? `<button class="btn line small allin" data-allin>残りの${x.b.rank.length - 5}頭も見る</button>` : ""}<p class="row cardrow"><button class="btn line small" data-racecard>予想を画像にする</button><span class="sub" data-carded role="status"></span></p>${oddsForm(x)}</section>`;
}

// 予想の上位5頭を、1枚の画像にする。帽子の色は枠番の色
export async function raceCard(x) {
  const { r, b, hs } = x, name = r.name || (r.nar ? "" : r.title) || `${r.course}${r.no}R`, paint = (h) => { const e = document.createElement("span"); e.className = `num w${h.frame}`; e.hidden = true; document.body.append(e); const c = getComputedStyle(e), v = [c.backgroundColor, c.color]; e.remove(); return v; };
  return sheet(1200, 675, (g, text) => { text(name, 56, 100, { size: 48, head: true, most: 1080 }); text(`${r.date.replaceAll("-", "/")}　${r.course}${r.no}R ${r.time}発走　${r.surface}${r.distance}m　${hs.length}頭`, 56, 150, { size: 28, color: "#59635c" }); text("勝つ確率", 900, 210, { size: 24, color: "#59635c", align: "right" }); text("単勝", 1130, 210, { size: 24, color: "#59635c", align: "right" });
    b.rank.slice(0, 5).forEach((i, k) => { const h = hs[i], y = 268 + k * 68, [back, ink] = paint(h); text(MARKS[Math.min(k, 3)], 56, y, { size: 36, weight: 700, color: "#17653f" }); g.fillStyle = back; g.beginPath(); g.arc(142, y - 13, 26, 0, 7); g.fill(); g.strokeStyle = "#0003"; g.stroke(); text(h.no, 142, y - 2, { size: 30, num: true, align: "center", color: ink }); text(kanaOf(h), 190, y, { size: 36, weight: 600, most: 520 }); text(small(b.p[i]), 900, y, { size: 38, num: true, align: "right" }); text(`${h.odds.toFixed(1)}倍`, 1130, y, { size: 34, num: true, align: "right", color: "#59635c" }); });
    text(`${soon(r) ? "" : "発走後に、確定オッズで計算した値です。"}予想は利益を約束しません。馬券は20歳になってから。`, 56, 639, { size: 22, color: "#59635c" }); });
}
