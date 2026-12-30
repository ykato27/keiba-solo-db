// 馬のメモ。サーバーに合言葉ごとに残るので（server/paper.js）、端末を変えても見える。その馬が次に走るときに、レースとホームに出す
import { AREA } from "./areas.js";
import { horseLink, outings } from "./fans.js";
import { cap, dayName, esc, names, nm, startOf } from "./util.js";

const LONG = 200, FRESH = 6e5, drafts = {}; let book = null, at = 0, dropped = null; // drafts は書きかけ、dropped は最後に消したメモ
// book は読んであるメモ。{馬名: メモ}。読めなければ null
const take = (list) => { at = Date.now(); book = Object.fromEntries(list.map((m) => [m.name, m])); return book; };
export async function loadMemos() { if (book && Date.now() - at < FRESH) return book; const r = await fetch("memos"); if (!r.ok) throw new Error(`メモ（${r.status}）`); return take((await r.json()).list); }
export async function keepMemo(h, text) {
  const kana = names.horse[h.name] ?? h.kana, r = await fetch("memos", { method: "PUT", body: JSON.stringify({ name: h.name, text, ...(kana ? { kana } : {}) }) }), v = await r.json().catch(() => ({})); if (!r.ok) throw new Error(v.error ?? "通信できませんでした。"); take(v.list); delete drafts[h.name];
}
export const draft = (h, text) => { drafts[h.name] = text; };
export async function dropMemo(name) { const was = book?.[name]; await keepMemo({ name }, ""); dropped = was; } // 消してすぐなら戻せる
export async function backMemo() { const m = dropped; dropped = null; if (m) await keepMemo(m, m.text); }
export const memoOf = (h) => book?.[h.name]?.text ?? "";
export const memoLine = (h) => { const t = memoOf(h); return t ? `<p class="memoline">${esc(t)}</p>` : ""; };
export const memoForm = (h) => (book ? `<form class="memo" id="memo" data-memo="${h.no}"><label for="memotext">次に走るときのメモ</label><textarea id="memotext" name="text" rows="2" maxlength="${LONG}" placeholder="例: 出遅れ。距離が延びたら見直す">${esc(drafts[h.name] ?? memoOf(h))}</textarea><p class="row"><button class="btn line small">メモを残す</button><span class="sub" role="status">同じ合言葉で見られます。</span></p></form>` : "");
const row = (m, o) => `<li><a href="${o ? horseLink(o) : ""}">${cap(o.h)}<span class="name">${nm(m)}<small>${dayName(o.day)} ${esc(o.r.course)}${o.r.no}R ${esc(o.r.time)}</small></span></a><p class="memoline">${esc(m.text)}</p></li>`;
async function outs() { const list = Object.values(await loadMemos()); return list.length ? Promise.all(list.length ? Object.keys(AREA).map(async (area) => [...await outings(list, area)].map(([name, o]) => [name, { ...o, area }])) : []).then((v) => new Map(v.flat())) : new Map(); }
const ahead = (o) => o && !o.h.finish && startOf({ date: o.day, time: o.r.time }) > new Date();
export async function memoSoon() { // ホーム。メモした馬がこれから走るときだけ出す
  const near = await outs(), list = Object.values(book ?? {}).filter((m) => ahead(near.get(m.name))); return list.length ? `<section><h2>メモした馬が走ります</h2><ul class="chased memos">${list.map((m) => row(m, near.get(m.name))).join("")}</ul></section>` : "";
}
export async function memoList() { // マイページ
  const near = await outs(), list = Object.values(book ?? {}); const undo = dropped ? `<p class="row" role="status"><span>${nm(dropped)}のメモを消しました。</span><button class="btn line small" data-rememo>元に戻す</button></p>` : "";
  if (!list.length) return undo || `<p class="sub">馬のページでメモを残すと、次に走るときにここへ出ます。</p>`;
  return `${undo}<ul class="chased memos">${list.map((m) => { const o = near.get(m.name); return ahead(o) ? row(m, o) : `<li>${o ? `<a href="${horseLink(o)}"><span class="name">${nm(m)}</span></a>` : `<span class="name">${nm(m)}</span>`}<p class="memoline">${esc(m.text)}</p><button class="btn line small" data-unmemo="${esc(m.name)}">消す</button></li>`; }).join("")}</ul>`;
}
