// 前のURLで端末に残した記録（収支・印・着せ替えなど）を、新しいURLへ引き継ぐ。
// 記録はURLの # より後ろに入れて渡すので、サーバーには送られない。
export const HOME = "https://kaidoki-keiba.pages.dev";
const KEYS = ["wallet", "prefs", "notes", "looks", "sound"], MOST = 1_500_000;
const plain = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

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
    try { const v = JSON.parse(all[k]); if (plain(v) && (k !== "wallet" || v.bets === undefined || Array.isArray(v.bets))) storage.setItem(k, all[k]); } catch { /* 壊れた記録は引き継がない */ }
  }
}
export function next(place, storage) { // 次に開くURL。記録が大きすぎて渡せなければ null
  if (place.origin === HOME) { const at = new URLSearchParams(place.hash.slice(1)); adopt(at.get("d") || "", storage); return `${HOME}/${at.get("h") ? `#${at.get("h")}` : ""}`; }
  const d = pack(storage); if (!d) return `${HOME}/${place.hash}`; if (d.length > MOST) return null;
  return `${HOME}/move#${new URLSearchParams({ d, h: place.hash.slice(1) })}`;
}

if (typeof document !== "undefined") {
  let to; try { to = next(location, localStorage); } catch { to = `${HOME}/`; }
  if (to) location.replace(to); else document.querySelector("p").textContent = "この端末の記録が大きすぎるため、新しいURLへ引き継げません。記録はこのURLに残っています。";
}
