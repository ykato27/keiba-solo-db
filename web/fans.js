// 推し馬。端末の中だけに残す
import { esc, cap, store, load, nm, icon, today } from "./util.js";
const book = store("fans", {});
export const fans = () => Object.entries(book.read()).map(([name, v]) => ({ name, ...v })).sort((a, b) => b.since.localeCompare(a.since)), isFan = (h) => h.name in book.read();
// 印は、次に見たときに前走や成績も出せるよう、いま分かっている事を一緒に残す
export function cheer(h, area) { const b = book.read(); if (h.name in b) delete b[h.name]; else b[h.name] = { kana: h.kana, area, since: today(), look: { coat: h.coat, silk: h.silk, stable: h.stable, sexAge: h.sexAge }, last: h.runs?.[0]?.slice(0, 8) }; return book.write(b); }
export const star = (h, x) => `<button class="fan" data-fan="${h.no}" aria-pressed="${isFan(h)}">${icon("M12 20s-7-4.500-7-10a4 4 0 0 1 7-2.600A4 4 0 0 1 19 10c0 5.500-7 10-7 10z")}<span>${isFan(h) ? "推し馬" : "推し馬にする"}</span></button>`;
// 推し馬が、近い開催日のどこに出るか。ahead は、これから走る日（新しい順）
export async function outings(list, area) {
  const ix = await load(area === "nar" ? "nar-index" : "index").catch(() => ({ days: [] })), near = ix.days.slice(0, 8), out = new Map();
  for (const d of near) { const cards = await load(`${area === "nar" ? "nar-" : "day-"}${d.date}`).catch(() => []); for (const r of cards) for (const h of r.horses) if (list.some((f) => f.name === h.name) && !out.has(h.name)) out.set(h.name, { r, h, day: d.date }); if (out.size === list.length) break; }
  return out;
}
export const fanRow = (f, o, area) => { const link = o ? `#${area}-${o.day}-${o.r.id}` : null, body = `<span class="name">${nm(f)}<small>${o ? `${+o.day.slice(5, 7)}/${+o.day.slice(8)} ${esc(o.r.course)}${o.r.no}R ${o.h.finish ? `${o.h.finish}着` : `${esc(o.r.time)}発走　単勝${o.h.odds?.toFixed(1) ?? "―"}倍`}` : f.last ? `前走 ${esc(f.last[0].slice(2).replaceAll("-", "/"))} ${esc(f.last[1])} ${f.last[7]}着` : "出走の予定はまだありません"}</small></span>`; return `<li>${link ? `<a href="${link}-h${o.h.no}">${cap(o.h)}${body}</a>` : `<div>${body}</div>`}<button class="fan" data-unfan="${esc(f.name)}" aria-pressed="true" aria-label="${nm(f)}を推し馬から外す">${icon("M12 20s-7-4.500-7-10a4 4 0 0 1 7-2.600A4 4 0 0 1 19 10c0 5.500-7 10-7 10z")}</button></li>`; };
