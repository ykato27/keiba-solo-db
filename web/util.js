export const inside = typeof location === "undefined" || !/claude/.test(location.hostname); // 見本の置き場所では、ほかのサイトの映像を中で再生できない
// 詳しい説明は、押した人にだけ見せる
export const more = (name, html) => `<details class="more"><summary>${name}</summary>${html}</details>`;
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const pct = (v, d = 0) => `${(v * 100).toFixed(d)}%`;
export const small = (v) => pct(v, v > 0 && v < .1 ? 1 : 0); // 10%未満は、小数1桁まで
export const yen = (v) => Math.round(v).toLocaleString("ja-JP");
export const times = (a) => (a === 1 ? "1倍以上" : `${a}倍以上`);
export const n = (v) => `<span class="n">${v}</span>`;
// 日本語の名前。馬は Wikidata（CC0）、騎手は Wikipedia の読みから引く。ない馬は英語の登録名のまま出す
export const names = { horse: {}, jockey: {}, sire: {}, trainer: {} }, namesReady = typeof fetch === "function" && typeof document === "object" ? fetch("names.json", { signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.json() : {})).then((v) => Object.assign(names, v)).catch(() => {}) : null;
export const kanaOf = (h) => names.horse[h.name] ?? h.kana ?? h.name, nm = (h) => esc(kanaOf(h)), jn = (j) => esc(names.jockey[j] ?? j), sn = (s) => esc(names.sire[s] ?? s), tn = (t) => esc(names.trainer[t] ?? t);
export const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
export const toPlay = `<a class="back" href="#play">${icon("M15 5l-7 7 7 7")}遊ぶ</a>`;
export const toGuide = toPlay.replace("#play", "#start").replace("遊ぶ", "ガイドライン");
export const cap = (h) => `<span class="num w${h.frame}">${h.no}</span>`;
// 一度読んだデータは持っておく。日ごとに変わる一覧と、これから走る日の分は、10分たったら取り直す
const cache = new Map(), FRESH = 6e5;
export const load = (f) => { const had = cache.get(f), moving = /^(nar-)?index$|^(forward|data)$/.test(f) || f.includes(today()); if (had && !(moving && Date.now() - had.at > FRESH)) return had.value; const value = fetch(`data/${f}.json`).then((r) => { if (!r.ok) throw new Error(`${f}（${r.status}）`); return r.json(); }).catch((e) => { cache.delete(f); throw e; }); cache.set(f, { at: Date.now(), value }); return value; };
export const forget = (list) => list.forEach((f) => cache.delete(f)); // 次に load したとき、読み直す
export const store = (key, base) => ({ // この端末の中だけに保存する
  read() { try { return { ...base, ...JSON.parse(localStorage.getItem(key) || "{}") }; } catch { return { ...base }; } },
  write(v) { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } },
});
export const today = () => new Date().toLocaleDateString("sv-SE");
// 日付は "2026-12-28"、時刻は "9:50" の形で届く
export const monthDay = (d) => `${+d.slice(5, 7)}月${+d.slice(8)}日`, slash = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
export const dayName = (d) => `${monthDay(d)}（${"日月火水木金土"[new Date(`${d}T00:00`).getDay()]}）`;
export const startOf = ({ date, time }) => new Date(`${date}T${time.padStart(5, "0")}`);
export const spent = (w) => w.bets.filter((b) => b.on.startsWith(today().slice(0, 7))).reduce((a, b) => a + b.stake, 0);
export const roomOf = (w) => Math.max(0, w.limit - spent(w)); // 今月、あといくら買えるか
// 結果の1〜3着
export const podium = (hs) => `<div class="podium">${hs.map((h) => `<div><span class="n">${h.finish}<small>着</small></span>${cap(h)}<b>${nm(h)}</b><small>${h.odds?.toFixed(1) ?? "―"}倍</small></div>`).join("")}</div>`;
export const topThree = (r) => r.horses.filter((h) => h.finish > 0 && h.finish < 4).sort((a, b) => a.finish - b.finish).slice(0, 3);
// iPhoneは、確かめの画面で「ダウンロード」を押してから中身を読むので、すぐには片付けない
export function saveFile(name, blob) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3e5); }
