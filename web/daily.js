// 毎日の記録。発走前に出した予想を、オッズだけの予想（1番人気）と同じレースで比べる。もとの数字は scripts/forward.mjs の daily。
import { AREA } from "./areas.js";
import { more, n, pct, slash, yen } from "./util.js";

const SURE = 3, LEAST = 10; // 毎日見る数字なので、偶然で「上」と言わないように、普通より厳しい線にする
export function total(days = []) {
  const sum = (f) => days.reduce((a, d) => a + f(d), 0), gap = days.filter((d) => d.n).map((d) => d.like[0] - d.like[1]), all = gap.reduce((a, v) => a + v, 0), wide = Math.sqrt(gap.reduce((a, v) => a + v * v, 0));
  const races = sum((d) => d.n), z = wide ? all / wide : 0; return { races, ours: sum((d) => d.ours), crowd: sum((d) => d.crowd), like: [0, 1].map((k) => (races ? Math.exp(sum((d) => d.like[k]) / races) : 0)), better: gap.length < LEAST || Math.abs(z) < SURE ? 0 : Math.sign(z) };
}
// レースがあったのに、中央か地方のどちらかの予想が1つも載らなかった日。{ days: レースのあった日の数, missed: [日付] }
export function stops(F, month) {
  const all = [...(F?.daily ?? []), ...(F?.nar?.daily ?? [])].filter((d) => d.d.startsWith(month) && d.ran); return { days: new Set(all.map((d) => d.d)).size, missed: [...new Set(all.filter((d) => !d.told).map((d) => d.d))].sort() };
}
const WORD = { 0: "どちらが正確かは、まだ言えません。", 1: "いまのところ、サイトの予想の方が正確です。", [-1]: "いまのところ、オッズだけの予想の方が正確です。" };
const row = (d) => `<tr><td class="n">${slash(d.d)}</td>${d.told ? `<td class="right n">${d.n}</td><td class="right n">${d.n ? d.ours : "–"}</td><td class="right n">${d.n ? d.crowd : "–"}</td>` : `<td class="right n">0</td><td class="right" colspan="2">予想なし</td>`}</tr>`;
const table = (list) => `<table class="data daily"><thead><tr><th>日</th><th class="right">レース</th><th class="right">サイトの◎</th><th class="right">1番人気</th></tr></thead><tbody>${list.map(row).join("")}</tbody></table>`;
function side(name, days) {
  if (!days?.length) return ""; const t = total(days);
  return `<div><h3>${name}</h3>${t.races ? `<dl class="key3"><div><dt>比べたレース</dt><dd class="n">${yen(t.races)}</dd></div><div><dt>サイトの◎が1着</dt><dd class="n">${yen(t.ours)}</dd></div><div><dt>1番人気が1着</dt><dd class="n">${yen(t.crowd)}</dd></div></dl><p>${WORD[t.better]}</p>` : ""}${table(days.slice(0, 7))}${days.length > 7 ? `<details class="fold"><summary>前の${days.length - 7}日</summary>${table(days.slice(7))}</details>` : ""}
  ${t.races ? more("正確さの比べ方", `<p class="sub">1着の馬に、前もって何%の確率を付けていたかで比べます。平均は、サイトの予想が${pct(t.like[0], 1)}、オッズだけの予想が${pct(t.like[1], 1)}です。日ごとの差が偶然では出にくい大きさになるまで、どちらが上とは書きません。</p>`) : ""}</div>`;
}
export const dailyView = (F) => (F?.daily?.length || F?.nar?.daily?.length ? `<section id="daily"><h2>毎日の記録</h2><p class="sub">発走前に出した予想を、オッズだけの予想（1番人気）と同じレースで比べます。負けた日も、予想が載らなかった日も残します。</p><div class="split"><div>${side(AREA.race.name, F.daily)}</div><div>${side(AREA.nar.name, F.nar?.daily)}</div></div></section>` : "");
// ホームに出す1文
export function dailyLine(F) { const got = [[AREA.race.name, F?.daily], [AREA.nar.name, F?.nar?.daily]].map(([name, d]) => [name, total(d)]).filter(([, t]) => t.races); return got.length ? `<p>発走前の予想で1着を当てたのは、${got.map(([name, t]) => `<span class="nb">${name}${n(yen(t.races))}レース中${n(yen(t.ours))}回</span>（<span class="nb">1番人気は${n(yen(t.crowd))}回</span>）`).join("、")}です。<a href="#record">毎日の記録を見る</a></p>` : ""; }
