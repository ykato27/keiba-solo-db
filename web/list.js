// レースの一覧。開催日と競馬場を選ぶ
import { AREA } from "./areas.js";
import { all } from "./desk.js";
import { firstOf } from "./context.js";
import { ended } from "./odds.js";
import { cap, esc, n, icon, dayName, pct, startOf } from "./util.js";

const feel = (r) => { const s = r.horses.map((h) => 1 / h.odds), top = Math.max(...s) / s.reduce((a, b) => a + b, 0); return top >= .42 ? "堅め" : top < .24 ? "混戦" : ""; };
const months = (days) => Object.entries(Object.groupBy(days, (d) => `${+d.date.slice(0, 4)}年${+d.date.slice(5, 7)}月`));
// いちばん上の切り替え。中央と地方のレースと、集計のページ
export const listTop = (now) => `<div class="seg areas" role="group" aria-label="中央・地方・データの切り替え">${Object.entries(AREA).map(([k, v]) => `<button data-area="${k}" aria-pressed="${k === now}">${v.name}</button>`).join("")}<a href="#data" ${now === "data" ? 'aria-current="page"' : ""}>データ</a></div>`;
export const coursesOf = (cards) => [...new Set(cards.map((r) => r.course))];
// 終わったレースは、予想の1番手とその勝つ確率、実際の着順を並べる
const answer = (r, cal) => { const v = firstOf(r, cal); return v ? `<span class="was"><span class="sr">予想の◎と勝つ確率、結果</span>${cap(v.h)}<span class="n">${pct(v.p)}</span>${v.h.finish ? `<b class="n came ${v.h.finish < 4 ? "in3" : ""}">${v.h.finish}<small>着</small></b>` : `<b class="n">―</b>`}</span>` : `<span class="feel">${r.horses.length < 5 ? "5頭未満" : "オッズなし"}</span>`; };
// now は開いているレース、area と place は見ている主催と競馬場
export function listView({ area, place, days, day, cards, now, cal }) {
  const at = days.indexOf(day), here = cards.filter((r) => r.course === place), done = here.some(ended);
  const step = (d, label, p) => (d ? `<a href="#${area}-${d.date}" aria-label="${label}">${icon(p)}</a>` : `<span aria-hidden="true">${icon(p)}</span>`);
  return `${listTop(area)}
  <div class="day"><h1><label><span class="sr">開催日</span><select data-day>${months(days).map(([m, list]) => `<optgroup label="${m}">${list.map((d) => `<option value="${d.date}" ${d === day ? "selected" : ""}>${dayName(d.date)}</option>`).join("")}</optgroup>`).join("")}</select></label></h1><div class="step">${step(days[at + 1], "前の開催日", "M15 5l-7 7 7 7")}${step(days[at - 1], "次の開催日", "M9 5l7 7-7 7")}</div></div>
  <div class="seg" role="group" aria-label="競馬場">${coursesOf(cards).map((c) => `<button data-place="${esc(c)}" aria-pressed="${c === place}">${esc(c)}</button>`).join("")}</div>
  ${done ? `<p class="washead"><span>レース</span><span class="was"><span>◎の勝つ確率</span><span>結果</span></span></p>` : ""}<ol class="races">${here.map((r) => `<li><a ${ended(r) ? 'class="over"' : ""} href="#${area}-${day.date}-${r.id}" ${r === now ? 'aria-current="true"' : ""}><span class="n no">${r.no}</span>${ended(r) ? "" : `<span class="n t">${esc(r.time)}</span>`}<span class="dist ${r.surface === "芝" ? "" : "dirt"}">${r.surface}${n(r.distance)}m${ended(r) && r.grade ? `<small>${esc(r.title)}</small>` : ""}</span>${ended(r) ? answer(r, cal) : `<span class="feel">${r.grade ? `<b>${esc(r.title)}</b> ` : ""}${startOf(r) < new Date() ? "発走済み" : all[r.id]?.cart.length ? "買い目あり" : Object.keys(all[r.id]?.marks || {}).length ? "印あり" : r.grade ? "" : feel(r)}</span>`}</a></li>`).join("")}</ol>${here.some((r) => !ended(r) && startOf(r) > new Date() && feel(r)) ? `<p class="sub feels">「堅め」は1頭に人気が集まるレース、「混戦」は人気が割れているレースです。</p>` : ""}`;
}
