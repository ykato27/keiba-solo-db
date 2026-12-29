export const inside = typeof location === "undefined" || !/claude/.test(location.hostname); // 見本の置き場所では、ほかのサイトの映像を中で再生できない
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const pct = (v, d = 0) => `${(v * 100).toFixed(d)}%`;
export const yen = (v) => Math.round(v).toLocaleString("ja-JP");
export const n = (v) => `<span class="n">${v}</span>`;
// 日本語の名前。馬は Wikidata（CC0）、騎手は Wikipedia の読みから引く。ない馬は英語の登録名のまま出す
export const names = { horse: {}, jockey: {} }, namesReady = typeof fetch === "function" && typeof document === "object" ? fetch("names.json", { signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.json() : {})).then((v) => Object.assign(names, v)).catch(() => {}) : null;
export const kanaOf = (h) => names.horse[h.name] ?? h.kana ?? h.name, nm = (h) => esc(kanaOf(h)), jn = (j) => esc(names.jockey[j] ?? j);
export const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
export const cap = (h) => `<span class="num w${h.frame}">${h.no}</span>`;
// 一度読んだデータは持っておく。日ごとに変わる一覧と、これから走る日の分は、10分たったら取り直す
const cache = new Map(), FRESH = 6e5;
export const load = (f) => { const had = cache.get(f), moving = /^(nar-)?index$|^forward$/.test(f) || f.includes(today()); if (had && !(moving && Date.now() - had.at > FRESH)) return had.value; const value = fetch(`data/${f}.json`).then((r) => { if (!r.ok) throw new Error(`${f}（${r.status}）`); return r.json(); }).catch((e) => { cache.delete(f); throw e; }); cache.set(f, { at: Date.now(), value }); return value; };
export const store = (key, base) => ({ // この端末の中だけに保存する
  read() { try { return { ...base, ...JSON.parse(localStorage.getItem(key) || "{}") }; } catch { return { ...base }; } },
  write(v) { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } },
});
export const today = () => new Date().toLocaleDateString("sv-SE");
export const spent = (w) => w.bets.filter((b) => b.on.startsWith(today().slice(0, 7))).reduce((a, b) => a + b.stake, 0);
