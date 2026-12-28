export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const pct = (v, d = 0) => `${(v * 100).toFixed(d)}%`;
export const yen = (v) => Math.round(v).toLocaleString("ja-JP");
export const n = (v) => `<span class="n">${v}</span>`;
// 日本語の名前。馬は Wikidata（CC0）、騎手は Wikipedia の読みから引く。ない馬は英語の登録名のまま出す
export const names = { horse: {}, jockey: {} }, namesReady = typeof fetch === "function" && typeof document === "object" ? fetch("names.json").then((r) => (r.ok ? r.json() : {})).then((v) => Object.assign(names, v)).catch(() => {}) : null;
export const kanaOf = (h) => h.kana ?? names.horse[h.name] ?? h.name, nm = (h) => esc(kanaOf(h)), jn = (j) => esc(names.jockey[j] ?? j);
export const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
export const cap = (h) => `<span class="num w${h.frame}">${h.no}</span>`;
const cache = {};
export const load = (f) => (cache[f] ??= fetch(`data/${f}.json`).then((r) => { if (!r.ok) throw new Error(`${f}（${r.status}）`); return r.json(); }).catch((e) => { delete cache[f]; throw e; }));
export const store = (key, base) => ({ // この端末の中だけに保存する
  read() { try { return { ...base, ...JSON.parse(localStorage.getItem(key) || "{}") }; } catch { return { ...base }; } },
  write(v) { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } },
});
export const today = () => new Date().toLocaleDateString("sv-SE");
export const spent = (w) => w.bets.filter((b) => b.on.startsWith(today().slice(0, 7))).reduce((a, b) => a + b.stake, 0);
