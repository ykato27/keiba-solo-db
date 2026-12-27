// 前のURLで端末に残した記録（収支・印・着せ替えなど）を、新しいURLへ引き継ぐ。
// 記録はURLの # より後ろに入れて渡すので、サーバーには送られない。
export const HOME = "https://kaidoki-keiba.pages.dev", OLD = "https://kaidoki-keiba.y-kato930.workers.dev"; // OLD は、記録を受け取ってよい相手
const KEYS = ["wallet", "prefs", "notes", "looks", "sound"], MOST = 1_500_000;
const plain = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
// 画面にそのまま出る値もあるので、HTMLとして働く文字を含む記録は取り込まない
const safe = (v) => (typeof v === "string" ? v.length <= 300 && !/[<>"`]/.test(v) : Array.isArray(v) ? v.every(safe) : plain(v) ? Object.entries(v).every(([k, w]) => k !== "__proto__" && safe(k) && safe(w)) : true);

export function pack(storage) { // 記録がなければ null
  const all = {}; for (const k of KEYS) { const v = storage.getItem(k); if (v) all[k] = v; }
  if (!Object.keys(all).length) return null;
  let s = ""; for (const b of new TextEncoder().encode(JSON.stringify(all))) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
export function adopt(text, storage) { // 新しいURLにすでにある記録は、上書きしない
  let all; try { all = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0)))); } catch { return; }
  if (!plain(all)) return;
  for (const k of KEYS) {
    if (typeof all[k] !== "string" || storage.getItem(k) !== null) continue;
    try { const v = JSON.parse(all[k]); if (plain(v) && safe(v) && (k !== "wallet" || v.bets === undefined || Array.isArray(v.bets))) storage.setItem(k, all[k]); } catch { /* 壊れた記録は引き継がない */ }
  }
}
export function next(place, storage, from = "") { // 次に開くURL。記録を渡せないか、受け取れなければ null
  if (place.origin === HOME) { const at = new URLSearchParams(place.hash.slice(1)), d = at.get("d"); if (d) { if (from !== `${OLD}/`) return null; adopt(d, storage); } return `${HOME}/${at.get("h") ? `#${at.get("h")}` : ""}`; }
  const d = pack(storage); if (!d) return `${HOME}/${place.hash}`; if (d.length > MOST) return null;
  return `${HOME}/move#${new URLSearchParams({ d, h: place.hash.slice(1) })}`;
}

if (typeof document !== "undefined") {
  // 開いた側のサイトから操作できる状態では、途中で中身を差し替えられるので、記録を受け取らない
  let to; try { to = next(location, localStorage, window.opener ? "" : document.referrer); } catch { to = `${HOME}/`; }
  if (to) location.replace(to); else document.querySelector("p").textContent = "この端末の記録を引き継げませんでした。記録は前のURLに残っています。";
}
