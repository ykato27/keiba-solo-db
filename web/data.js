// 「データ」。毎日の更新が自動で作る集計（keiba/stats.py）を、馬場の傾向・コース別の成績・出走馬の見比べで見せる。
// どれも過去の結果を数えたもので、サイトの予想には使っていない。1つのまとまりは [出走数, 1着, 3着以内, 人気との比, 偶然と言いにくい高さなら1]
import { listTop } from "./list.js";
import { memoLine } from "./memo.js";
import { cap, dayName, esc, icon, jn, load, more, n, nm, pct, sn, slash, tn, yen } from "./util.js";

const GOING = { "Firm": "良", "Good to Firm": "良", "Good": "稍重", "Yielding": "重", "Soft": "不良", "Standard": "良", "Muddy": "重", "Sloppy": "不良" };
const PLACES = ["札幌", "函館", "福島", "新潟", "東京", "中山", "中京", "京都", "阪神", "小倉"], FEW = 20; // これより少ない数の割合は、薄く出し、上位の印も付けない
const WHO = { jockey: ["騎手", jn], sire: ["種牡馬", sn], damsire: ["母の父", sn], trainer: ["厩舎", tn] };
export const picks = { week: 0, place: null, who: "jockey", year: null, people: "jockey", by: "index", sort: 0 }; // 画面で選んでいるもの
export const courseKey = (r) => `${String(PLACES.indexOf(r.course) + 1).padStart(2, "0")}${r.surface === "芝" ? "t" : "d"}${r.distance}`;
const seg = (name, key, list, now) => `<div class="seg" role="group" aria-label="${name}">${list.map(([v, text]) => `<button data-pick="${key}:${v}" aria-pressed="${`${v}` === `${now}`}">${text}</button>`).join("")}</div>`;
const rate = (v) => (v[0] ? pct(v[2] / v[0]) : "―"), few = (v) => (v[0] < FEW ? "few" : "");

// ---- 馬場の傾向 ---------------------------------------------------------------
// 日ごとに出す。土曜と日曜で傾向が続くとは言えないので、「前が有利」のような判定はせず、数えた頭数と、そのコースの普段の頭数を並べる
export const paceOf = (v) => (v == null ? "―" : Math.abs(v) < .3 ? "ふつう" : `${Math.abs(v).toFixed(1)}秒${v > 0 ? "速い" : "遅い"}`);
const versus = ([k, all, usual]) => (all ? `<b>${k}</b>/${all}頭<i class="duo" style="--v:${Math.round(k / all * 100)}%;--u:${Math.round(usual / all * 100)}%" aria-hidden="true"></i><small>普段${Math.round(usual)}頭</small>` : "―");
const GROUND = [["馬場と時計<small>1000mあたり</small>", (d) => `${[...new Set(d.going.map((g) => GOING[g] ?? g))].join("→")}<small>${d.fast == null ? "レース不足" : `時計は${paceOf(d.fast)}`}</small>`], ["最終コーナー5番手以内<small>3着以内の馬</small>", (d) => versus(d.top5)], ["1〜4枠<small>3着以内の馬</small>", (d) => versus(d.low)], ["1番人気", (d) => (d.fav ? `<b>${d.fav[1]}</b>勝/${d.fav[0]}レース<small>3着以内${d.fav[2]}回</small>` : "―<small>集計しない期間</small>")]];
const ground = (p) => `<li><h3>${esc(p.course)} ${p.surface}</h3><table class="data ground"><thead><tr><th><span class="sr">見るもの</span></th>${p.days.map((d) => `<th>${dayName(d.day)}</th>`).join("")}</tr></thead><tbody>${GROUND.map(([name, f]) => { return `<tr><th>${name}</th>${p.days.map((d) => `<td>${f(d)}</td>`).join("")}</tr>`; }).join("")}</tbody></table></li>`;
const chased = (h) => `<li><a href="#race-${h.day}-${h.id}-h${h.no}">${cap(h)}<span class="name">${nm(h)}<small>${slash(h.day)} ${esc(h.place)} ${esc(h.trip)}</small></span><span class="did"><b class="n">${h.finish}<small>着</small></b><small>${h.behind.toFixed(1)}秒差</small></span></a></li>`;
const coming = (h) => `<li><a href="#race-${h.day}-${h.id}-h${h.no}">${cap(h)}<span class="name">${nm(h)}<small>${dayName(h.day)} ${esc(h.place)}</small></span><span class="did"><b class="n">${esc(h.time)}</b></span></a></li>`;
const board = (name, rows, kind) => `<table class="data tight"><thead><tr><th>${name}</th><th class="right">1着</th><th class="right">3着以内</th><th class="right">出走</th></tr></thead><tbody>${rows.map(([k, all, win, in3]) => `<tr><td>${WHO[kind][1](k)}</td><td class="right n">${win}</td><td class="right n">${rate([all, win, in3])}</td><td class="right n">${yen(all)}</td></tr>`).join("")}</tbody></table>`;

export async function dataView() {
  const d = await load("data"), w = d.weeks[picks.week] ?? d.weeks[0], years = Object.keys(d.leaders).sort().reverse(), year = years.includes(picks.year) ? picks.year : years[0], place = picks.place ?? w.places[0]?.course ?? PLACES[0];
  const trips = (s) => d.courses.filter((c) => c[1] === place && c[2] === s).sort((a, b) => a[3] - b[3]).map(([key, , , far]) => `<a class="btn line small" href="#course-${key}">${far}m</a>`).join("");
  return `<div class="page numbers"><div class="top3">${listTop("data")}</div><h1>データ</h1>
  <nav class="row jumps" aria-label="この画面の中を移る">${[["ground", "馬場"], ["chased", "追い上げた馬"], ["courses", "コース"], ["leaders", "順位"]].map(([k, name]) => `<button class="btn line small" data-jump="${k}">${name}</button>`).join("")}</nav>
  <section id="ground"><h2>馬場の傾向</h2>${seg("開催", "week", d.weeks.map((v, i) => [i, `${slash(v.from)}${v.to === v.from ? "" : `〜${v.to.slice(0, 7) === v.from.slice(0, 7) ? +v.to.slice(8) : slash(v.to)}`}`]), d.weeks.indexOf(w))}
    <ul class="grounds">${w.places.map(ground).join("")}</ul>${more("見かた", `<p class="sub">縦の線が、そのコースの普段です。1日の差は偶然も大きく、次の日も続くとは限りません。時計は、クラスとコースの差をならして比べています。</p>`)}</section>
  <div class="split"><div>${d.soon.length ? `<section><h2>追い上げた馬の次のレース</h2><ul class="chased">${d.soon.map(coming).join("")}</ul></section>` : ""}
    <section id="chased"><h2>追い上げた馬</h2><p class="sub">前の馬が止まらない流れで、後ろから1秒差以内に来た馬です。</p>${w.again.length ? `<ul class="chased">${w.again.map(chased).join("")}</ul>` : `<p>この開催にはいません。</p>`}${d.flow.n ? more("次のレースの成績", `<p class="sub">過去${yen(d.flow.n)}頭が次のレースで3着以内に入った割合は${pct(d.flow.in3, 1)}で、同じ人気の馬の平均は${pct(d.flow.exp, 1)}でした。差は小さく、買えば得になるという意味ではありません。</p>`) : ""}</section>
    <section id="courses"><h2>コース別の成績</h2><div class="wrap" role="group" aria-label="競馬場">${PLACES.map((p) => `<button data-pick="place:${p}" aria-pressed="${p === place}">${p}</button>`).join("")}</div>${["芝", "ダート"].map((s) => { const list = trips(s); return list ? `<h3 class="lab">${s}</h3><div class="row">${list}</div>` : ""; }).join("")}</section></div>
  <div><section id="leaders"><h2>勝ち星の順位</h2>${seg("年", "year", years.map((y) => [y, `${y}年`]), year)}${seg("順位の種類", "people", ["jockey", "trainer", "sire"].map((k) => [k, WHO[k][0]]), picks.people)}${board(WHO[picks.people][0], d.leaders[year][picks.people].slice(0, 10), picks.people)}<p class="sub">${slash(d.until)}までの、障害を除く中央のレースです。</p></section></div></div></div>`;
}

// ---- コース別 ------------------------------------------------------------------
const BOTH = ["04t2000", "08t1400", "08t1600"]; // 同じ距離に内回りと外回りがあるコース。結果のページに区別がない
const clock = (s) => `${s >= 60 ? `${Math.floor(s / 60)}:` : ""}${(s % 60).toFixed(1).padStart(4, "0")}`;
const sums = (head, rows, name = esc) => `<div class="scroll"><table class="data tight rates"><thead><tr><th>${head}</th><th class="right">3着以内</th><th class="right">勝率</th><th class="right">人気比</th><th class="right">出走</th></tr></thead><tbody>${rows.map(([k, ...v]) => `<tr class="${few(v)}"><td>${name(k)}</td><td class="right n share" style="--v:${v[0] ? Math.round(v[2] / v[0] * 100) : 0}%"><span>${rate(v)}</span></td><td class="right n">${v[0] ? pct(v[1] / v[0]) : "―"}</td><td class="right n ${v[4] ? "over" : ""}">${v[3]?.toFixed(2) ?? "―"}</td><td class="right n">${yen(v[0])}</td></tr>`).join("")}</tbody></table></div>`;
let from = null; // レースから来たときの戻り先
export async function courseView(key, x) {
  if (x) from = { key, href: `${x.base}-data`, name: x.r.title || `${x.r.course}${x.r.no}R` }; const back = from?.key === key ? from : { href: "#data", name: "データ" };
  const c = await load(`course-${key}`), head = WHO[picks.who];
  return `<div class="page numbers"><a class="back" href="${back.href}">${icon("M15 5l-7 7 7 7")}${esc(back.name)}</a><h1>${esc(c.course)} ${c.surface}${n(c.distance)}m</h1><p class="sub">${c.from.slice(0, 4)}年${+c.from.slice(5, 7)}月から${yen(c.races)}レース、平均${c.field}頭${c.pace ? `。前半3F ${c.pace[0].toFixed(1)}秒、後半3F ${c.pace[1].toFixed(1)}秒（中央値）` : ""}</p><p class="sub">人気比は1.00で人気どおり。色付きは、偶然とは言いにくい差です。</p>${BOTH.includes(key) ? `<p class="sub">内回りと外回りを合わせた数字です。</p>` : ""}
  <div class="split"><div><section><h2>枠</h2>${sums("枠", c.gate, (k) => `<span class="num w${k}">${k}</span>`)}</section><section><h2>脚質</h2>${sums("脚質", c.style)}<p class="sub">最初のコーナーでの位置です。逃げは先頭、先行は前から3分の1、差しは3分の2までの馬です。</p></section><section><h2>人気</h2>${sums("人気", c.fav)}</section></div>
  <div><section><h2>人と血統</h2>${seg("種類", "who", Object.entries(WHO).map(([k, [name]]) => [k, name]), picks.who)}${sums(head[0], c[picks.who], head[1])}</section>
    ${c.times.length ? `<section><h2>勝ち時計（良馬場）</h2><table class="data tight"><thead><tr><th>クラス</th><th class="right">中央値</th><th class="right">最速</th><th class="right">レース</th></tr></thead><tbody>${c.times.map(([k, m, mid, best]) => `<tr><td>${k}${/^\d/.test(k) ? "クラス" : ""}</td><td class="right n">${clock(mid)}</td><td class="right n">${clock(best)}</td><td class="right n">${m}</td></tr>`).join("")}</tbody></table></section>` : ""}
    <section><h2>前走から</h2>${sums("間隔", c.rest)}${sums("距離", c.trip)}</section></div></div>${counting()}</div>`;
}
const counting = () => more("数え方", `<p class="sub">障害を除く中央のレースです。人気比は、3着以内の数を、同じ人気の馬の平均で割った値です。${FEW}走より少ない行は薄くしています。2026年の1月から12月20日までは、人気の成績を集計していません。</p>`);

// ---- 出走馬の見比べ ---------------------------------------------------------------
const cell = (v) => (v ? { v: v[0] >= FEW ? v[2] / v[0] : null, html: `${rate(v)}<small>${v[2]}/${v[0]}</small>`, thin: v[0] < FEW } : { v: null, html: "―", thin: true });
const best = (h, s, kind) => { const list = s.runs.filter((q, i) => q[0] != null && h.runs[i]?.[3] === kind).map((q) => q[0]); return list.length ? Math.max(...list) : null; };
const past = (h, s, i, kind) => { const q = s.runs[i]; return { v: q?.[0] != null && h.runs[i]?.[3] === kind ? q[0] : null, html: q?.[0] ?? "―", thin: q?.[0] == null || h.runs[i]?.[3] !== kind }; };
const TABLE = {
  index: { name: "指数", say: (r) => `走破タイムから出した速さで、80が古馬1勝クラスの上位です。薄い字は${r.surface === "芝" ? "ダート" : "芝"}戦。`, under: (h, s) => `${esc(h.sexAge)}${s.off ? `　前走${s.off.what}` : ""}`, cols: (r, x) => [["5走の最高", (h, s) => { const v = best(h, s, r.surface); return { v, html: v ?? "―", thin: v == null }; }], ...["前走", "2走前", "3走前", "4走前", "5走前"].slice(0, Math.max(1, ...x.hs.map((h) => Math.min(5, h.runs.length)))).map((t, i) => [t, (h, s) => past(h, s, i, r.surface)])] },
  level: { name: "前走", say: () => "「次走」は、前走の相手が次のレースで3着以内に入った割合です。", under: (h, s) => { const q = h.runs[0]; return s.off ? `${slash(s.off.day)} ${esc(s.off.place)}${s.off.jump ? " 障害" : ""}` : q ? `${slash(q[0])} ${esc(q[1])}${q[3]}${q[4]}m` : "中央の出走なし"; }, cols: () => [["着順", (h, s) => { const q = h.runs[0]; return s.off ? { v: null, html: s.off.finish ? `${s.off.finish}着` : "中止", plain: true } : { v: q ? -q[7] : null, html: q ? `${q[7]}着<small>${q[7] === 1 ? "勝ち" : `${q[11].toFixed(1)}秒差`}</small>` : "―", plain: true }; }], ["流れ", (h, s) => { const q = s.off ? null : s.runs[0]; return { v: q ? { 速い: 2, ふつう: 1, 遅い: 0 }[q[2]] ?? null : null, html: q?.[2] ? `${q[2]}${q[1] ? "<small>追い上げ</small>" : ""}` : "―", thin: !q?.[2], plain: true }; }], ["次走", (h, s) => { const q = s.off ? null : s.next; return q?.[0] ? { v: q[0] >= 5 ? q[2] / q[0] : null, html: `${pct(q[2] / q[0])}<small>${q[2]}/${q[0]}</small>`, thin: q[0] < 5 } : { v: null, html: q ? "まだ" : "―", thin: true, plain: true }; }]] },
  jockey: { name: "騎手", say: () => "3着以内に入った割合です。", under: (h) => jn(h.jockey), cols: (r) => [[`${r.course}${r.surface}`, (h, s) => cell(s.jc)], ["近1年", (h, s) => cell(s.j1)], ["この厩舎と", (h, s) => cell(s.jt)]] },
  blood: { name: "血統", say: (r) => `父と母の父の産駒が、${r.surface}で3着以内に入った割合です。`, under: (h) => sn(h.sire), cols: (r) => [["父 この距離", (h, s) => cell(s.sb)], [`父 ${r.course}`, (h, s) => cell(s.sc)], ["父 道悪", (h, s) => cell(s.sw)], ["母の父 この距離", (h, s) => ({ ...cell(s.db), title: h.damsire })]] },
  barn: { name: "厩舎", say: () => "3着以内に入った割合です。「この間隔」は、前走から今回までと同じくらい空けたときの成績です。", under: (h) => tn(h.trainer), cols: (r) => [[`${r.course}${r.surface}`, (h, s) => cell(s.tc)], ["この間隔", (h, s) => cell(s.tr)], ["間隔", (h, s) => ({ v: s.gap ?? null, html: gapOf(s.gap), plain: true, thin: s.gap == null })]] },
};
export const gapOf = (d) => (d == null ? "―" : d < 14 ? "連闘" : `中${Math.floor(d / 7) - 1}週`);
// 近走の、最初のコーナーの位置から見た、前からの並び
const ZONES = [["前", .25], ["前寄り", .5], ["後ろ寄り", .75], ["後ろ", 9]];
export const spotOf = (h) => { const v = h.runs.slice(0, 5).map((q) => q[12][0] / q[6]); return v.length < 2 ? null : v.reduce((a, b) => a + b, 0) / v.length; };
function lineup(hs) {
  const at = hs.map((h) => [h, spotOf(h)]), rest = at.filter(([, v]) => v == null), known = at.filter(([, v]) => v != null).sort((a, b) => a[1] - b[1]); let from = -1;
  const zones = ZONES.map(([name, to]) => { const list = known.filter(([, v]) => v >= from && v < to); from = to; return [name, list]; });
  return `<section class="ranks"><h2>隊列の見込み</h2><ol>${[...zones, ...(rest.length ? [["不明", rest]] : [])].map(([name, list]) => `<li><span>${name}</span><span class="caps">${list.map(([h]) => cap(h)).join("") || "―"}</span></li>`).join("")}</ol><p class="sub">近5走の、最初のコーナーの位置の平均です。</p></section>`;
}
export function sheetView(x) {
  const { r, sheet } = x; if (!sheet) return `<p class="empty">この日の見比べはありません。</p><p><a href="#data">データの一覧</a></p>`;
  const kind = TABLE[picks.by], cols = kind.cols(r, x), none = { runs: [] }, rows = x.hs.map((h) => ({ h, cells: cols.map(([, f]) => f(h, sheet[h.no] ?? none)) })), sort = Math.min(picks.sort, cols.length), value = (v) => v ?? -1e9;
  const top = cols.map((_, i) => { const v = rows.map((q) => q.cells[i]).filter((c) => c.v != null && !c.plain).map((c) => c.v).sort((a, b) => b - a); return v.length > 3 ? v[2] : Infinity; }); // 上位3頭に色を付ける
  if (sort) rows.sort((a, b) => value(b.cells[sort - 1].v) - value(a.cells[sort - 1].v) || a.h.no - b.h.no);
  return `<section class="sheet"><h2 class="sr">出走馬の見比べ</h2>${seg("見比べるもの", "by", Object.entries(TABLE).map(([k, v]) => [k, v.name]), picks.by)}<p class="sub">${kind.say(r)}${picks.by === "level" ? "" : "●は上位3頭です。"}</p>
  <div class="scroll"><table class="card compare"><thead><tr><th class="name" ${sort ? "" : 'aria-sort="ascending"'}><button data-pick="sort:0">馬番順</button></th>${cols.map(([t], i) => `<th class="right" ${sort === i + 1 ? 'aria-sort="descending"' : ""}><button data-pick="sort:${i + 1}">${esc(t)}</button></th>`).join("")}</tr></thead><tbody>
  ${rows.map(({ h, cells }) => `<tr><td class="name"><a href="${x.base}-h${h.no}">${cap(h)}<span>${nm(h)}<small>${kind.under(h, sheet[h.no] ?? none)}</small></span></a>${memoLine(h)}</td>${cells.map((c, i) => `<td class="right n ${c.thin ? "thin" : ""} ${c.plain ? "word" : ""} ${c.v != null && !c.plain && c.v >= top[i] ? "best" : ""}">${c.html}</td>`).join("")}</tr>`).join("")}</tbody></table></div></section>${lineup(x.hs)}
  <p class="row"><a class="btn line small" href="#course-${courseKey(r)}">${esc(r.course)}${r.surface}${r.distance}mの成績</a><a class="btn line small" href="#data">馬場の傾向</a></p>${more("数え方", `<p class="sub">このレースより前の5年を数え、${FEW}回より少ない割合は薄くしています。地方と海外のレースは入っていません。指数には、内回りと外回り、斤量、流れの違いを入れていません。「流れ」は、前半3Fと後半3Fの差がコースの普段より1秒以上ちがうかで分けています。</p>`)}`;
}
// 選んだものを覚える。戻り値は、描き直したあとに選ぶボタン
export function choose(text) { const [key, v] = text.split(":"); if (key === "by") picks.sort = v === "level" ? 0 : 1; picks[key] = ["week", "sort"].includes(key) ? +v : v; return `[data-pick="${text}"]`; }
export const loadSheet = (date) => load(`sheet-${date}`).catch(() => null);
// ホームに出す入口
export async function dataLine() { const d = await load("data").catch(() => null); if (!d) return ""; return `<section><h2>データ</h2><ul class="games"><li><a href="#data"><span><b>馬場の傾向とコース別の成績</b><small>${slash(d.until)}の結果まで入っています。${d.soon.length ? `前走で追い上げた馬が${d.soon.length}頭出ます。` : ""}</small></span>${icon("M9 5l7 7-7 7")}</a></li></ul></section>`; }
