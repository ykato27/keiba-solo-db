// 自分の補正。馬ごとに、今回の競馬場が得意か苦手かを選ぶと、勝つ確率に反映する。印や自分の勝率と違い、その馬が次に同じ競馬場で走るときにも残る。
// サイトの予想そのもの（成績の採点、腕だめしの相手）は変えない。
import { esc, cap, nm, pct, store } from "./util.js";

// 得意・苦手で動かす幅（対数）。約2割。競馬場ごとの過去の着順で分けた馬は、予想とのずれが1割前後に収まるので、これより大きくしない
export const STEP = .2, CHOICES = [[-1, "苦手", "m"], [0, "ふつう", "z"], [1, "得意", "p"]];
const book = store("tune", {}), keyOf = (h, course) => `${h.name}/${course}`, OLD = ["horse", "jockey", "pair"]; // OLD は、2026-12-30まであった馬・騎手・相性の補正。予想には使わない
export const tunes = () => book.read(), saveTunes = (all) => book.write(all);
export const feel = (all, h, course) => Math.sign(Math.round(+all.course?.[keyOf(h, course)]) || 0);
// 馬ごとの補正（対数）。1つも付いていなければ null
export function pulls(hs, course, all = tunes()) { const v = hs.map((h) => feel(all, h, course) * STEP); return v.some(Boolean) ? v : null; }
export function choose(h, course, to, all = tunes()) { const group = { ...all.course }; if (to) group[keyOf(h, course)] = Math.sign(to); else delete group[keyOf(h, course)]; return { ...all, course: group }; }
export const forget = (hs, course, all = tunes()) => hs.reduce((a, h) => choose(h, course, 0, a), all);
export const hasOld = (all = tunes()) => OLD.some((k) => Object.keys(all[k] ?? {}).length);
export const dropOld = (all = tunes()) => Object.fromEntries(Object.entries(all).filter(([k]) => !OLD.includes(k)));

export const picker = (h, course, all = tunes()) => `<div class="seg feel3" role="group" aria-label="${h.no}番は${esc(course)}が">${CHOICES.map(([v, name, id]) => `<button data-feel="${v}" data-no="${h.no}" id="f${h.no}${id}" aria-pressed="${feel(all, h, course) === v}">${name}</button>`).join("")}</div>`;
// 選ぶときの手がかり。この競馬場と、ほかの競馬場で、3着以内に入った回数
export function clue(h, course) {
  if (!h.rec) return ""; const sum = (a) => a.reduce((x, y) => x + y, 0), top = (a) => a[0] + a[1] + a[2], here = h.rec.course, n = sum(here), m = sum(h.rec.all) - n;
  const place = n ? `3着以内は${esc(course)}で${n}回中${top(here)}回` : `${esc(course)}での記録はなし`;
  return m ? `<span>${place}、</span><span>ほかで${m}回中${top(h.rec.all) - top(here)}回</span>` : place;
}
export function tuneView(x, open, kept = "") { // kept は、発走前に残した予想の説明（ledger.js）
  const { b, hs, r } = x, all = tunes(), small = (v) => pct(v, 1), at = esc(r.course);
  if (!open) return `<h2>自分の補正</h2><p class="sub">補正は、これから走るレースの予想にだけ反映します。結果を知ってから直すと、当たったように見えてしまうためです。</p>`;
  return `<div class="lead tunehead"><h2>${at}が得意な馬、苦手な馬</h2>${pulls(hs, r.course, all) ? `<button class="btn line small" data-untune>すべて戻す</button>` : ""}</div>
  <p class="sub">選ぶと、勝つ確率が10%の馬なら、得意で約12%、苦手で約8%になり、予想と買い目を計算し直します。過去の着順はサイトの予想に入っています。急な坂や右回りが合いそうなど、着順では分からない理由がある馬だけを選んでください。その馬が次に${at}で走るときにも残ります。</p>${kept && `<p class="sub">${kept}</p>`}${hasOld(all) ? `<p class="sub mineon">以前に付けた馬・騎手・相性の補正は、予想に入れるのをやめました。発走前のレースに残していた、以前の補正の予想も、記録から外しています。<button class="btn line small" data-unold>以前の補正を消す</button></p>` : ""}
  <ol class="adjust">${b.site.map((_, i) => i).sort((i, j) => b.site[j] - b.site[i]).map((i) => { const h = hs[i], was = b.site[i], now = b.p[i]; return `<li><div class="horse2 plain">${cap(h)}<span class="name">${nm(h)}<small class="clue">${clue(h, r.course)}</small></span><span class="n was">${small(was)}${Math.abs(now - was) >= 5e-4 ? ` → <b class="${!feel(all, h, r.course) ? "" : now > was ? "plus" : "minus"}">${small(now)}</b>` : ""}</span></div>${picker(h, r.course, all)}</li>`; }).join("")}</ol>`;
}
