// 自分の補正。馬・騎手・馬と騎手の相性に段階を付けると、勝つ確率に反映する。印や自分の勝率と違い、次に走るレースにも残る。
// サイトの予想そのもの（成績の採点、腕だめしの相手）は変えない。
import { esc, cap, jn, nm, pct, store } from "./util.js";

export const STEP = .1, MOST = 5; // 1段階で、勝つ見込みがほかの馬に比べて約1割変わる
export const KINDS = { horse: ["馬", (h) => h.name], jockey: ["騎手", (h) => h.jockey], pair: ["相性", (h) => `${h.name}/${h.jockey}`] };
const book = store("tune", {}), level = (v) => Math.max(-MOST, Math.min(MOST, Math.round(+v) || 0));
export const tunes = () => book.read();
export const stepOf = (all, kind, h) => level(all[kind]?.[KINDS[kind][1](h)]);
// 馬ごとの補正（対数）。1つも付いていなければ null
export function pulls(hs, all = tunes()) { const v = hs.map((h) => Object.keys(KINDS).reduce((s, k) => s + stepOf(all, k, h), 0) * STEP); return v.some((x) => Math.abs(x) > 1e-9) ? v : null; }
export function shift(kind, h, by, all = tunes()) { const key = KINDS[kind][1](h), to = level(stepOf(all, kind, h) + by), group = { ...all[kind] }; if (to) group[key] = to; else delete group[key]; return { ...all, [kind]: group }; }
export function forget(hs, all = tunes()) { return Object.fromEntries(Object.keys(KINDS).map((k) => { const off = new Set(hs.map(KINDS[k][1])); return [k, Object.fromEntries(Object.entries(all[k] ?? {}).filter(([name]) => !off.has(name)))]; })); }
export const saveTunes = (all) => book.write(all);

const sign = (v) => (v > 0 ? `＋${v}` : v < 0 ? `−${-v}` : "0");
export const steppers = (h, all = tunes()) => `<div class="steps">${Object.entries(KINDS).map(([k, [label]]) => { const v = stepOf(all, k, h), about = `${h.no}番の${label}`; return `<div role="group" aria-label="${about}の補正"><span>${label}</span><button data-tune-by="-1" data-kind="${k}" data-no="${h.no}" id="t${k}${h.no}d" aria-label="${about}を下げる" ${v <= -MOST ? "disabled" : ""}>−</button><b class="n ${v > 0 ? "plus" : v < 0 ? "minus" : ""}">${sign(v)}</b><button data-tune-by="1" data-kind="${k}" data-no="${h.no}" id="t${k}${h.no}u" aria-label="${about}を上げる" ${v >= MOST ? "disabled" : ""}>＋</button></div>`; }).join("")}</div>`;
export function tuneView(x, open, kept = "") { // kept は、発走前に残した予想の説明（ledger.js）
  const { b, hs } = x, all = tunes(), small = (v) => pct(v, 1);
  if (!open) return `<h2>自分の補正</h2><p class="sub">補正は、これから走るレースの予想にだけ反映します。結果を知ってから直すと、当たったように見えてしまうためです。</p>`;
  return `<div class="lead"><h2>自分の補正</h2>${pulls(hs, all) ? `<button class="btn line small" data-untune>この${hs.length}頭の補正を消す</button>` : ""}</div>
  <p class="sub">1段階で、勝つ見込みが約1割変わります。騎手の補正はその騎手が乗るすべての馬に、馬と相性の補正は次のレースにも残ります。騎手の力や馬との相性は、サイトの予想にもある程度入っています。それでも足りないと思う分だけを付けてください。</p>${kept && `<p class="sub">${kept}</p>`}
  <ol class="adjust">${b.site.map((_, i) => i).sort((i, j) => b.site[j] - b.site[i]).map((i) => { const h = hs[i], was = b.site[i], now = b.p[i]; return `<li><div class="horse2 plain">${cap(h)}<span class="name">${nm(h)}<small>${jn(h.jockey)}${h.rec?.jockey?.some((v) => v) ? `　この馬で${h.rec.jockey.map(esc).join("-")}` : "　この馬は初めて"}</small></span><span class="n was">${small(was)}${Math.abs(now - was) >= 5e-4 ? ` → <b class="${now > was ? "plus" : "minus"}">${small(now)}</b>` : ""}</span></div>${steppers(h, all)}</li>`; }).join("")}</ol>`;
}
