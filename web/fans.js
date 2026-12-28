// 推し馬。端末の中だけに残す
import { esc, cap, store, load, nm, names, icon, today } from "./util.js";
const book = store("fans", {}), faces = store("faces", {}), HEART = icon("M12 20s-7-4.500-7-10a4 4 0 0 1 7-2.600A4 4 0 0 1 19 10c0 5.500-7 10-7 10z");
export const fans = () => Object.entries(book.read()).map(([name, v]) => ({ name, ...v })).sort((a, b) => b.since.localeCompare(a.since)), isFan = (h) => h.name in book.read();
// 日本語名は、分かるときだけ残す（あとから名前が分かった馬が、英語のまま残らないように）
export function cheer(h, area) { const b = book.read(); b[h.name] = { ...(names.horse[h.name] ? {} : h.kana && h.kana !== h.name ? { kana: h.kana } : {}), area, since: today(), last: h.runs?.[0]?.slice(0, 8) }; return book.write(b); }
export function leave(name) { const b = book.read(), was = b[name]; delete b[name]; return book.write(b) ? was : null; }
export function back(name, was) { const b = book.read(); b[name] = was; return book.write(b); }
const inside = (on) => `${HEART}<span>${on ? "推し馬" : "推し馬にする"}</span>`;
export const star = (h) => `<button type="button" class="fan" data-fan="${h.no}" aria-pressed="${isFan(h)}">${inside(isFan(h))}</button>`;
export function press(b, on) { b.setAttribute("aria-pressed", on); b.innerHTML = inside(on); }

// 小さな絵。着せ替えの画面と馬の画面で撮った物を、新しい順に60頭分だけ残す
export function portrait(name, canvas) { try { const c = document.createElement("canvas"); c.width = 192; c.height = 128; const g = c.getContext("2d"), k = Math.max(192 / canvas.width, 128 / canvas.height); g.fillStyle = "#ecebe4"; g.fillRect(0, 0, 192, 128); g.drawImage(canvas, (192 - canvas.width * k) / 2, (128 - canvas.height * k) / 2, canvas.width * k, canvas.height * k); const f = faces.read(); delete f[name]; f[name] = c.toDataURL("image/jpeg", .8); faces.write(Object.fromEntries(Object.entries(f).slice(-60))); } catch { /* 絵がなくても、名前で出す */ } }
export const face = (name) => { const f = faces.read()[name]; return /^data:image\/jpeg;base64,/.test(f ?? "") ? `<img class="face" src="${esc(f)}" alt="" width="96" height="64">` : `<span class="face none" aria-hidden="true">${HEART}</span>`; };

// 近い開催日の出走馬。新しい日から8日分をまとめて読む
async function near(area, count = 8) { const pre = area === "nar" ? "nar-" : "day-", ix = await load(area === "nar" ? "nar-index" : "index").catch(() => ({ days: [] })); return Promise.all(ix.days.slice(0, count).map(async (d) => ({ day: d.date, area, cards: await load(pre + d.date).catch(() => []) }))); }
export async function outings(list, area) { const out = new Map(); for (const { day, cards } of await near(area)) for (const r of cards) for (const h of r.horses) if (!out.has(h.name) && list.some((f) => f.name === h.name)) out.set(h.name, { r, h, day }); return out; }
export async function search(word) { // 馬名の一部で探す
  const w = word.trim().toLowerCase(), k = w.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 96)), out = new Map(); if (w.length < 2) return []; for (const { day, area, cards } of (await Promise.all([near("race"), near("nar", 4)])).flat()) for (const r of cards) for (const h of r.horses) { const ja = names.horse[h.name] ?? h.name; if (!out.has(h.name) && (h.name.toLowerCase().includes(w) || ja.includes(k))) out.set(h.name, { r, h, day, area }); } return [...out.values()].slice(0, 12);
}
export async function choices() { // いちばん新しい重賞の、人気の5頭
  for (const { day, cards } of await near("race")) { const r = cards.filter((c) => c.grade).sort((a, b) => a.grade.localeCompare(b.grade))[0]; if (r) return { r, day, list: [...r.horses].filter((h) => h.odds).sort((a, b) => a.odds - b.odds).slice(0, 5) }; } return null;
}
export const horseLink = (o) => `#${o.area ?? "race"}-${o.day}-${o.r.id}-h${o.h.no}`;
const when = (o) => `${+o.day.slice(5, 7)}/${+o.day.slice(8)} ${esc(o.r.title ?? `${o.r.course}${o.r.no}R`)}`;
export const fanRow = (f, o, area) => { const body = `${face(f.name)}<span class="name">${nm(f)}<small>${o ? `${when(o)}　${o.h.finish ? `${o.h.finish}着` : `${esc(o.r.time)}発走${o.h.odds ? `　単勝${o.h.odds.toFixed(1)}倍` : ""}`}` : f.last ? `前走 ${esc(f.last[0].slice(2).replaceAll("-", "/"))} ${esc(f.last[1])} ${+f.last[7]}着` : "近い開催には出ていません"}</small></span>`, ahead = o && !o.h.finish && new Date(`${o.day}T${o.r.time.padStart(5, "0")}`) > new Date();
  return `<li>${o ? `<a href="${horseLink({ ...o, area })}">${body}</a>` : `<div>${body}</div>`}${ahead ? `<button class="btn line small" data-ics="${esc(JSON.stringify([kana(f), o.day, o.r.time, `${o.r.course}${o.r.no}R`]))}">予定に入れる</button>` : ""}<button class="fan" data-unfan="${esc(f.name)}" aria-pressed="true" aria-label="${nm(f)}を推し馬から外す">${HEART}</button></li>`; };
const kana = (f) => names.horse[f.name] ?? f.kana ?? f.name;
// 発走の時刻を、端末のカレンダーに入れるファイル
export function calendar([name, day, time, place]) { const t = day.replaceAll("-", ""), [h, m] = time.split(":").map(Number), hm = (k) => `${String(Math.floor(k / 60)).padStart(2, "0")}${String(k % 60).padStart(2, "0")}00`, at = h * 60 + m, safe = (s) => s.replace(/[\\;,]/g, "\\$&").replace(/[\r\n]/g, " "); return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//kaidoki-keiba//JA", "BEGIN:VEVENT", `UID:${t}-${encodeURIComponent(name)}@kaidoki-keiba`, `DTSTAMP:${t}T000000Z`, `DTSTART;TZID=Asia/Tokyo:${t}T${hm(at)}`, `DTEND;TZID=Asia/Tokyo:${t}T${hm(at + 10)}`, `SUMMARY:${safe(name)} 発走（${safe(place)}）`, "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-PT15M", `DESCRIPTION:${safe(name)}`, "END:VALARM", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n"); }
