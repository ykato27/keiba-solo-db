// 陣営のコメントの要点（server/voices.js が、G1などの前に作る）を読み、レースの馬と結び付ける
import { tunable } from "./odds.js";
import { cap, esc, more, jn, nm, pct } from "./util.js";

let had = null;
const flat = (name) => name.toLowerCase().replace(/[^a-z]/g, "");
export async function loadVoices(now = Date.now()) { // 読めないときは、要点なしで続ける
  if (had && now - had.at < 6e5) return had.list;
  const list = await fetch("voices", { signal: AbortSignal.timeout(2000) }).then((r) => (r.ok ? r.json() : [])).catch(() => []); had = { at: now, list: Array.isArray(list) ? list : [] }; return had.list;
}
// 記事は出走の数日前に載る。日付が近く、記事の馬の半分以上が出ているレースのものとみなす
export function voiceOf(r, list) {
  for (const a of list) {
    if (!a?.horses) continue;
    const gap = (new Date(r.date) - new Date(a.day)) / 864e5, by = new Map(Object.entries(a.horses).map(([name, v]) => [flat(name), v])); if (gap < 0 || gap > 5) continue;
    const said = new Map(r.horses.filter((h) => by.has(flat(h.name))).map((h) => [h.no, by.get(flat(h.name))])); if (said.size >= 3 && said.size >= by.size / 2) return { url: a.url, said };
  }
  return null;
}
export const gist = (v) => !v ? "" : `<dl class="gist">${v.good ? `<div><dt class="plus">前向き</dt><dd>${esc(v.good)}</dd></div>` : ""}${v.worry ? `<div><dt class="minus">心配</dt><dd>${esc(v.worry)}</dd></div>` : ""}</dl>`;
// 馬ごとの要点。読んで感じたことは、その馬の「自分の補正」で予想に反映する
export function voiceView(x) {
  const { hs, b, voice, r } = x, open = tunable(r); if (!voice) return `<p class="empty">コメントはありません。G1などの大きなレースだけ、2日ほど前から載ります。</p>`;
  const said = b.site.map((_, i) => i).filter((i) => voice.said.has(hs[i].no)).sort((i, j) => b.site[j] - b.site[i]);
  return `<h2>調教師と騎手のコメント</h2>
  <p class="sub">英語の記事を、AIが短く言いかえました。まちがいが混ざることがあり、サイトの予想には入れていません。${/^https:\/\/japanracing\.jp\//.test(voice.url) ? `<a href="${esc(voice.url)}" target="_blank" rel="noopener noreferrer">元の記事</a>` : ""}</p>
  ${more("予想に入れない理由", `<p class="sub">過去の大レース213回で試しましたが、予想が良くなるとは確かめられませんでした。${open ? "気になる馬は「予想に反映」から、自分で上げ下げできます。" : ""}</p>`)}
  <ol class="voices">${said.map((i) => { const h = hs[i]; return `<li><div class="horse2 plain">${cap(h)}<span class="name">${nm(h)}<small>${jn(h.jockey)}　勝つ確率${pct(b.p[i], 1)}</small></span>${open ? `<a class="btn line small" href="${x.base}-tune${h.no}" aria-label="${nm(h)}を予想に反映">予想に反映</a>` : ""}</div>${gist(voice.said.get(h.no))}</li>`; }).join("")}</ol>`;
}
