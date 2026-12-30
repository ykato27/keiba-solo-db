// 「データ」。毎日の更新が自動で作る集計（keiba/stats.py）を、馬場の傾向・コース別の成績・出走馬の見比べで見せる。
// どれも過去の結果を数えたもので、サイトの予想には使っていない。1つのまとまりは [出走数, 1着, 3着以内, 人気との比]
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
// z は、普段のコースとのずれが偶然の幅の何倍か。1.5倍までは「いつもどおり」とする
const LEAN = [["front", "前", "後ろ", "前が有利", "後ろが有利"], ["inner", "内", "外", "内が有利", "外が有利"]], SURE = 1.5;
const dot = (v, most) => Math.round(50 + Math.max(-1, Math.min(1, v / most)) * 46);
const meter = (left, right, at, say, on) => `<div class="lean ${on ? "on" : ""}"><span>${left}</span><i style="--at:${at}%" aria-hidden="true"></i><span>${right}</span><b>${say}</b></div>`;
export const leanOf = (z, front, back) => (z == null ? "レース不足" : z <= -SURE ? front : z >= SURE ? back : "いつもどおり");
const ground = (p) => {
  const mean = p.fast.reduce((a, b) => a + b, 0) / p.fast.length, quick = Math.abs(mean) >= .3;
  return `<li><h3>${esc(p.course)} ${p.surface}<small>${p.days.map((d, i) => `${slash(d)} ${[...new Set(p.going[i].map((g) => GOING[g] ?? g))].join("→")}`).join("　")}</small></h3>
  ${LEAN.map(([k, l, r, a, b]) => meter(l, r, p[k] == null ? 50 : dot(p[k], 4), leanOf(p[k], a, b), Math.abs(p[k] ?? 0) >= SURE)).join("")}${meter("遅い", "速い", dot(mean, 1.5), quick ? `${Math.abs(mean).toFixed(1)}秒${mean > 0 ? "速い" : "遅い"}` : "ふつう", quick)}
  <p class="sub">1番人気は${p.fav[0]}レースで${p.fav[1]}勝、3着以内${p.fav[2]}回</p></li>`;
};
const chased = (h) => `<li><a href="#race-${h.day}-${h.id}-h${h.no}">${cap(h)}<span class="name">${nm(h)}<small>${slash(h.day)} ${esc(h.place)} ${esc(h.trip)}</small></span><span class="did"><b class="n">${h.finish}<small>着</small></b><small>${h.behind.toFixed(1)}秒差</small></span></a></li>`;
const coming = (h) => `<li><a href="#race-${h.day}-${h.id}-h${h.no}">${cap(h)}<span class="name">${nm(h)}<small>${dayName(h.day)} ${esc(h.place)}</small></span><span class="did"><b class="n">${esc(h.time)}</b></span></a></li>`;
const board = (name, rows, kind) => `<table class="data tight"><thead><tr><th>${name}</th><th class="right">1着</th><th class="right">3着以内</th><th class="right">出走</th></tr></thead><tbody>${rows.map(([k, all, win, in3]) => `<tr><td>${WHO[kind][1](k)}</td><td class="right n">${win}</td><td class="right n">${rate([all, win, in3])}</td><td class="right n">${yen(all)}</td></tr>`).join("")}</tbody></table>`;

export async function dataView() {
  const d = await load("data"), w = d.weeks[picks.week] ?? d.weeks[0], years = Object.keys(d.leaders).sort().reverse(), year = years.includes(picks.year) ? picks.year : years[0], place = picks.place ?? w.places[0]?.course ?? PLACES[0];
  const trips = (s) => d.courses.filter((c) => c[1] === place && c[2] === s).sort((a, b) => a[3] - b[3]).map(([key, , , far]) => `<a class="btn line small" href="#course-${key}">${far}m</a>`).join("");
  return `<div class="page numbers"><div class="top3">${listTop("data")}</div><h1>データ</h1>
  <div class="split"><div><section><h2>馬場の傾向</h2>${seg("開催", "week", d.weeks.map((v, i) => [i, `${slash(v.from)}${v.to === v.from ? "" : `〜${v.to.slice(0, 7) === v.from.slice(0, 7) ? +v.to.slice(8) : slash(v.to)}`}`]), d.weeks.indexOf(w))}
    <ul class="grounds">${w.places.map(ground).join("")}</ul>${more("見かた", `<p class="sub">1〜3着の馬の4コーナーの位置と馬番を、そのコースの普段と比べています。偶然でも起こるくらいの差は「いつもどおり」です。時計は、クラスと距離の差をならした、1000mあたりの差です。</p>`)}</section></div>
  <div>${d.soon.length ? `<section><h2>追い上げた馬の次のレース</h2><ul class="chased">${d.soon.map(coming).join("")}</ul></section>` : ""}
    <section><h2>追い上げた馬</h2><p class="sub">前の馬が止まらない流れで、後ろから1秒差以内に来た馬です。</p>${w.again.length ? `<ul class="chased">${w.again.map(chased).join("")}</ul>` : `<p>この開催にはいません。</p>`}${more("次のレースの成績", `<p class="sub">過去${yen(d.flow.n)}頭が次のレースで3着以内に入った割合は${pct(d.flow.in3, 1)}で、同じ人気の馬の平均は${pct(d.flow.exp, 1)}でした。差は小さく、買えば得になるという意味ではありません。</p>`)}</section></div></div>
  <div class="split"><div><section id="courses"><h2>コース別の成績</h2><div class="wrap" role="group" aria-label="競馬場">${PLACES.map((p) => `<button data-pick="place:${p}" aria-pressed="${p === place}">${p}</button>`).join("")}</div>${["芝", "ダート"].map((s) => { const list = trips(s); return list ? `<h3 class="lab">${s}</h3><div class="row">${list}</div>` : ""; }).join("")}</section></div>
  <div><section id="leaders"><h2>勝ち星の順位</h2>${seg("年", "year", years.map((y) => [y, `${y}年`]), year)}${seg("順位の種類", "people", ["jockey", "trainer", "sire"].map((k) => [k, WHO[k][0]]), picks.people)}${board(WHO[picks.people][0], d.leaders[year][picks.people].slice(0, 10), picks.people)}<p class="sub">${slash(d.until)}までの、障害を除く中央のレースです。</p></section></div></div></div>`;
}

// ---- コース別 ------------------------------------------------------------------
const clock = (s) => `${s >= 60 ? `${Math.floor(s / 60)}:` : ""}${(s % 60).toFixed(1).padStart(4, "0")}`;
const sums = (head, rows, name = esc) => `<div class="scroll"><table class="data tight rates"><thead><tr><th>${head}</th><th class="right">3着以内</th><th class="right">勝率</th><th class="right">人気比</th><th class="right">出走</th></tr></thead><tbody>${rows.map(([k, ...v]) => `<tr class="${few(v)}"><td>${name(k)}</td><td class="right n share" style="--v:${v[0] ? Math.round(v[2] / v[0] * 100) : 0}%"><span>${rate(v)}</span></td><td class="right n">${v[0] ? pct(v[1] / v[0]) : "―"}</td><td class="right n ${v[3] >= 1.15 ? "over" : ""}">${v[3]?.toFixed(2) ?? "―"}</td><td class="right n">${yen(v[0])}</td></tr>`).join("")}</tbody></table></div>`;
export async function courseView(key) {
  const c = await load(`course-${key}`), head = WHO[picks.who];
  return `<div class="page numbers"><a class="back" href="#data">${icon("M15 5l-7 7 7 7")}データ</a><h1>${esc(c.course)} ${c.surface}${n(c.distance)}m</h1><p class="sub">${c.from.slice(0, 4)}年${+c.from.slice(5, 7)}月から${yen(c.races)}レース、平均${c.field}頭</p>
  <div class="split"><div><section><h2>枠</h2>${sums("枠", c.gate, (k) => `<span class="num w${k}">${k}</span>`)}</section><section><h2>4コーナーの位置</h2>${sums("位置", c.style)}<p class="sub">逃げは先頭、先行は前から3分の1、差しは3分の2までの馬です。</p></section><section><h2>人気</h2>${sums("人気", c.fav)}</section></div>
  <div><section><h2>人と血統</h2>${seg("種類", "who", Object.entries(WHO).map(([k, [name]]) => [k, name]), picks.who)}${sums(head[0], c[picks.who], head[1])}</section>
    ${c.times.length ? `<section><h2>勝ち時計（良馬場）</h2><table class="data tight"><thead><tr><th>クラス</th><th class="right">真ん中</th><th class="right">最速</th><th class="right">レース</th></tr></thead><tbody>${c.times.map(([k, m, mid, best]) => `<tr><td>${k}${/^\d/.test(k) ? "クラス" : ""}</td><td class="right n">${clock(mid)}</td><td class="right n">${clock(best)}</td><td class="right n">${m}</td></tr>`).join("")}</tbody></table></section>` : ""}
    <section><h2>前走から</h2>${sums("間隔", c.rest)}${sums("距離", c.trip)}</section></div></div>${counting()}</div>`;
}
const counting = () => more("数え方", `<p class="sub">直近5年の、障害を除く中央のレースです。「人気比」は、3着以内の数を、同じ人気の馬の平均と比べた倍率です。1.00なら人気どおりで、2026年の12月20日までは比べる対象に入れていません。${FEW}走より少ない行は薄くしています。</p>`);

// ---- 出走馬の見比べ ---------------------------------------------------------------
const cell = (v) => (v ? { v: v[0] >= FEW ? v[2] / v[0] : null, html: `${rate(v)}<small>${v[2]}/${v[0]}</small>`, thin: v[0] < FEW } : { v: null, html: "―", thin: true });
const best = (h, s, kind) => { const list = s.runs.filter((q, i) => q[0] != null && h.runs[i]?.[3] === kind).map((q) => q[0]); return list.length ? Math.max(...list) : null; };
const past = (h, s, i, kind) => { const q = s.runs[i]; return { v: q?.[0] != null && h.runs[i]?.[3] === kind ? q[0] : null, html: q?.[0] ?? "―", thin: q?.[0] == null || h.runs[i]?.[3] !== kind }; };
const TABLE = {
  index: { name: "指数", say: (r) => `走破タイムから出した速さです。古馬1勝クラスの上位が80で、薄い数字は${r.surface === "芝" ? "ダート" : "芝"}のレースです。`, under: (h) => esc(h.sexAge), cols: (r) => [["5走の最高", (h, s) => { const v = best(h, s, r.surface); return { v, html: v ?? "―", thin: v == null }; }], ...["前走", "2走前", "3走前", "4走前", "5走前"].map((t, i) => [t, (h, s) => past(h, s, i, r.surface)])] },
  level: { name: "前走", say: () => "「その後」は、前走で一緒に走った馬のうち、次のレースで3着以内に入った数です。", under: (h) => { const q = h.runs[0]; return q ? `${esc(q[1])}${q[3]}${q[4]}m` : "初出走"; }, cols: () => [["着順", (h) => { const q = h.runs[0]; return { v: q ? -q[7] : null, html: q ? `${q[7]}着<small>${q[7] === 1 ? "勝ち" : `${q[11].toFixed(1)}秒差`}</small>` : "―", plain: true }; }], ["その後", (h, s) => { const q = s.runs[0]; return q?.[2] ? { v: q[2] >= 5 ? q[4] / q[2] : null, html: `${pct(q[4] / q[2])}<small>${q[4]}/${q[2]}</small>`, thin: q[2] < 5 } : { v: null, html: "―", thin: true }; }], ["流れ", (h, s) => ({ v: s.runs[0]?.[1] || null, html: s.runs[0]?.[1] ? "追い上げ" : "―", thin: !s.runs[0]?.[1], plain: true })]] },
  jockey: { name: "騎手", say: () => "3着以内に入った割合です。", under: (h) => jn(h.jockey), cols: (r) => [[`${r.course}${r.surface}`, (h, s) => cell(s.jc)], ["近1年", (h, s) => cell(s.j1)], ["この厩舎と", (h, s) => cell(s.jt)]] },
  blood: { name: "血統", say: (r) => `父と母の父の産駒が、${r.surface}で3着以内に入った割合です。`, under: (h) => sn(h.sire), cols: (r) => [["父 この距離", (h, s) => cell(s.sb)], [`父 ${r.course}`, (h, s) => cell(s.sc)], ["父 道悪", (h, s) => cell(s.sw)], ["母の父 この距離", (h, s) => ({ ...cell(s.db), title: h.damsire })]] },
  barn: { name: "厩舎", say: () => "3着以内に入った割合です。「この間隔」は、前走から今回までと同じくらい空けたときの成績です。", under: (h) => tn(h.trainer), cols: (r) => [[`${r.course}${r.surface}`, (h, s) => cell(s.tc)], ["この間隔", (h, s) => cell(s.tr)], ["間隔", (h, s) => ({ v: null, html: s.rest ?? "初出走", plain: true, thin: !s.rest })]] },
};
// 近走の4コーナーの位置から見た、前からの並び
const ZONES = [["前", .25], ["前寄り", .5], ["後ろ寄り", .75], ["後ろ", 9]];
export const spotOf = (h) => { const v = h.runs.slice(0, 5).map((q) => q[12].at(-1) / q[6]); return v.length < 2 ? null : v.reduce((a, b) => a + b, 0) / v.length; };
function lineup(hs) {
  const at = hs.map((h) => [h, spotOf(h)]), rest = at.filter(([, v]) => v == null), known = at.filter(([, v]) => v != null).sort((a, b) => a[1] - b[1]); let from = -1;
  const zones = ZONES.map(([name, to]) => { const list = known.filter(([, v]) => v >= from && v < to); from = to; return [name, list]; });
  return `<section class="ranks"><h2>隊列の見込み</h2><ol>${[...zones, ...(rest.length ? [["不明", rest]] : [])].map(([name, list]) => `<li><span>${name}</span><span class="caps">${list.map(([h]) => cap(h)).join("") || "―"}</span></li>`).join("")}</ol><p class="sub">近5走の4コーナーの位置の平均です。</p></section>`;
}
export function sheetView(x) {
  const { r, sheet } = x; if (!sheet) return `<p class="empty">この日の見比べは、まだありません。</p><p><a href="#data">データの一覧</a></p>`;
  const kind = TABLE[picks.by], cols = kind.cols(r), none = { runs: [] }, rows = x.hs.map((h) => ({ h, cells: cols.map(([, f]) => f(h, sheet[h.no] ?? none)) })), sort = Math.min(picks.sort, cols.length), value = (v) => v ?? -1e9;
  const top = cols.map((_, i) => { const v = rows.map((q) => q.cells[i]).filter((c) => c.v != null && !c.plain).map((c) => c.v).sort((a, b) => b - a); return v.length > 3 ? v[2] : Infinity; }); // 上位3頭に色を付ける
  if (sort) rows.sort((a, b) => value(b.cells[sort - 1].v) - value(a.cells[sort - 1].v) || a.h.no - b.h.no);
  return `<section class="sheet"><h2 class="sr">出走馬の見比べ</h2>${seg("見比べるもの", "by", Object.entries(TABLE).map(([k, v]) => [k, v.name]), picks.by)}<p class="sub">${kind.say(r)}</p>
  <div class="scroll"><table class="card compare"><thead><tr><th class="name" ${sort ? "" : 'aria-sort="ascending"'}><button data-pick="sort:0">馬番順</button></th>${cols.map(([t], i) => `<th class="right" ${sort === i + 1 ? 'aria-sort="descending"' : ""}><button data-pick="sort:${i + 1}">${esc(t)}</button></th>`).join("")}</tr></thead><tbody>
  ${rows.map(({ h, cells }) => `<tr><td class="name"><a href="${x.base}-h${h.no}">${cap(h)}<span>${nm(h)}<small>${kind.under(h)}</small></span></a>${memoLine(h)}</td>${cells.map((c, i) => `<td class="right n ${c.thin ? "thin" : ""} ${c.plain ? "word" : ""} ${c.v != null && !c.plain && c.v >= top[i] ? "best" : ""}">${c.html}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
  <p class="sub">色付きは、この列の上位3頭です。見出しを押すと並べ替えます。</p></section>${lineup(x.hs)}
  <p class="row"><a class="btn line small" href="#course-${courseKey(r)}">${esc(r.course)}${r.surface}${r.distance}mの成績</a><a class="btn line small" href="#data">馬場の傾向</a></p>${more("数え方", `<p class="sub">このレースより前の、直近5年の結果だけを数えています。${FEW}回より少ない割合は薄くし、色を付けません。指数には、コースの内回りと外回りの違い、斤量、流れの速さは入っていません。</p>`)}`;
}
// 選んだものを覚える。戻り値は、描き直したあとに選ぶボタン
export function choose(text) { const [key, v] = text.split(":"); if (key === "by") picks.sort = v === "level" ? 2 : 1; picks[key] = ["week", "sort"].includes(key) ? +v : v; return `[data-pick="${text}"]`; }
export const loadSheet = (date) => load(`sheet-${date}`).catch(() => null);
// ホームに出す入口
export async function dataLine() { const d = await load("data").catch(() => null); if (!d) return ""; return `<section><h2>データ</h2><ul class="games"><li><a href="#data"><span><b>馬場の傾向とコース別の成績</b><small>${slash(d.until)}の結果まで入っています。${d.soon.length ? `前走で追い上げた馬が${d.soon.length}頭出ます。` : ""}</small></span>${icon("M9 5l7 7-7 7")}</a></li></ul></section>`; }
