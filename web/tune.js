// 自分の補正。馬・騎手・競馬場の3つを、それぞれ3択で選ぶと、勝つ確率に反映する。印や自分の勝率と違い、次のレースにも残る。
// サイトの予想そのもの（成績の採点、腕だめしの相手）は変えない。
import { picked } from "./desk.js";
import { esc, cap, jn, nm, pct, store } from "./util.js";
import { gist } from "./voices.js";

// 1つ選ぶと動かす幅（対数）。約2割。競馬場は、過去の着順で分けた馬の予想とのずれが1割前後に収まるので、これより大きくしない。馬と騎手も、幅をそろえる
export const STEP = .2;
const UPDOWN = ["下げる", "そのまま", "上げる"];
// 補正の項目。key がないとき（騎手がまだ決まっていないなど）は、選べず、効かない。key は端末に残すときの名前で、horse3 と jockey3 は、前にあった−5〜＋5の補正（OLD）と混ざらないように分けてある
export const KINDS = {
  horse3: { name: () => "馬", key: (h) => h.name, words: UPDOWN },
  jockey3: { name: () => "騎手", key: (h) => h.jockey, words: UPDOWN },
  course: { name: (course) => course, key: (h, course) => `${h.name}/${course}`, words: ["苦手", "ふつう", "得意"] },
};
const kinds = Object.keys(KINDS), OLD = ["horse", "jockey", "pair"], book = store("tune", {});
export const tunes = () => book.read(), saveTunes = (all) => book.write(all);
export const levelOf = (all, kind, h, course) => { const key = KINDS[kind].key(h, course); return key ? Math.sign(Math.round(+all[kind]?.[key]) || 0) : 0; };
// 馬ごとの補正（対数）。1つも付いていなければ null
export function pulls(hs, course, all = tunes()) { const v = hs.map((h) => kinds.reduce((s, k) => s + levelOf(all, k, h, course), 0) * STEP); return v.some(Boolean) ? v : null; }
export function choose(kind, h, course, to, all = tunes()) { const key = KINDS[kind].key(h, course), group = { ...all[kind] }; if (!key) return all; if (to) group[key] = Math.sign(to); else delete group[key]; return { ...all, [kind]: group }; }
export const forget = (hs, course, all = tunes()) => hs.reduce((a, h) => kinds.reduce((b, k) => choose(k, h, course, 0, b), a), all);
export const chosen = (hs, course, all = tunes()) => hs.some((h) => kinds.some((k) => levelOf(all, k, h, course)));
export const hasOld = (all = tunes()) => OLD.some((k) => Object.keys(all[k] ?? {}).length);
export const dropOld = (all = tunes()) => Object.fromEntries(Object.entries(all).filter(([k]) => !OLD.includes(k)));

// 選ぶときの手がかり。中央では、どれもサイトの予想に入っている成績なので、そこから分からないことを足してもらう
const top3 = (a) => a[0] + a[1] + a[2], sum = (a) => a.reduce((x, y) => x + y, 0);
export function clue(kind, h, course) {
  if (!h.rec) return "";
  if (kind === "horse3") return h.runs?.length ? `近走の着順 ${h.runs.slice(0, 5).map((r) => r[7]).join("・")}` : "走った記録はなし";
  if (kind === "jockey3") { const n = sum(h.rec.jockey); return `${jn(h.jockey)}、${n ? `この馬で3着以内は${n}回中${top3(h.rec.jockey)}回` : "この馬に乗った記録はなし"}`; }
  const n = sum(h.rec.course), m = sum(h.rec.all) - n, here = n ? `3着以内は${n}回中${top3(h.rec.course)}回` : "走った記録はなし";
  return m ? `${here}、ほかの競馬場で${m}回中${top3(h.rec.all) - top3(h.rec.course)}回` : here;
}
const at = (course) => (kind) => esc(KINDS[kind].name(course));
export const pickers = (h, course, all = tunes()) => `<div class="pick3">${kinds.filter((k) => KINDS[k].key(h, course)).map((k) => { const label = at(course)(k), now = levelOf(all, k, h, course); return `<div><p><b>${label}</b><small>${clue(k, h, course)}</small></p><div class="seg" role="group" aria-label="${h.no}番の${label}の補正">${KINDS[k].words.map((w, i) => `<button data-level="${i - 1}" data-kind="${k}" data-no="${h.no}" id="l${h.no}${k}${i}" aria-pressed="${now === i - 1}">${w}</button>`).join("")}</div></div>`; }).join("")}</div>`;
const tags = (h, course, all) => kinds.map((k) => { const v = levelOf(all, k, h, course); return v && `<span class="${v > 0 ? "plus" : "minus"}">${at(course)(k)} ${KINDS[k].words[v + 1]}</span>`; }).filter(Boolean).join("");

export function tuneView(x, open, kept = "") { // kept は、発走前に残した予想の説明（ledger.js）
  const { b, hs, r } = x, all = tunes(), small = (v) => pct(v, 1), course = r.course;
  if (!open) return `<h2>自分の補正</h2><p class="sub">補正は、これから走るレースの予想にだけ反映します。結果を知ってから直すと、当たったように見えてしまうためです。</p>`;
  const order = b.site.map((_, i) => i).sort((i, j) => b.site[j] - b.site[i]), show = picked.horse === undefined ? (hs.find((h) => h.no === x.tuning) ?? hs[order[0]]).no : picked.horse; // 開いておく馬。選んでいなければ、リンクで指した馬か、いちばん上の馬
  return `<div class="lead tunehead"><h2>自分の補正</h2>${chosen(hs, course, all) ? `<button class="btn line small" data-untune>すべて戻す</button>` : ""}</div>
<<<<<<< HEAD
  <p class="sub">馬を押して、馬・騎手・${esc(course)}の3つを選ぶと、予想と買い目を計算し直します。1つ選ぶごとに、勝つ確率が10%の馬なら約12%か約8%になります。選んだことは次のレースにも残り、騎手は、その騎手が乗るすべての馬に効きます。</p>
  <details><summary>選ぶときのコツ</summary><p class="sub">過去の着順、騎手の成績、競馬場ごとの成績は、サイトの予想に入っています。それだけでは分からない理由がある所だけを選んでください。補正すると当たりやすくなるかは、まだ分かっていません。</p></details>
  ${kept && `<p class="sub">${kept}</p>`}${hasOld(all) ? `<p class="sub mineon">以前の、数字で付けた補正（馬・騎手・相性）は、予想に入れていません。必要なら3択で選び直してください。<button class="btn line small" data-unold>以前の補正を消す</button></p>` : ""}
  <div class="adjust">${order.map((i) => { const h = hs[i], was = b.site[i], now = b.p[i], mark = tags(h, course, all); return `<details name="tune" data-tuning="${h.no}" ${h.no === show ? "open" : ""}><summary>${cap(h)}<span class="name">${nm(h)}<small>${mark || jn(h.jockey)}</small></span><span class="n was">${small(was)}${Math.abs(now - was) >= 5e-4 ? ` → <b class="${!mark ? "" : now > was ? "plus" : "minus"}">${small(now)}</b>` : ""}</span></summary>${gist(x.voice?.said.get(h.no))}${pickers(h, course, all)}</details>`; }).join("")}</div>`;
=======
  <p class="sub">馬を押すと、馬・騎手・${esc(course)}を3択で直せます。1つ選ぶごとに、勝つ確率が10%の馬なら約12%か約8%になります。次のレースにも残り、騎手は、その騎手が乗るすべての馬に効きます。</p>
  <details><summary>選ぶときのコツ</summary><p class="sub">${r.nar ? "地方のサイトの予想は、オッズだけから計算しています。人気に表れていない" : "過去の着順、騎手の成績、競馬場ごとの成績は、サイトの予想に入っています。それだけでは分からない"}理由がある所だけを選んでください。補正すると当たりやすくなるかは、まだ分かっていません。「すべて戻す」は、ここに出ている馬と騎手の補正を、ほかのレースの分も含めて消します。</p></details>
  ${hasOld(all) ? `<p class="sub mineon">以前の、数字で付けた補正（馬・騎手・相性）は、予想に入れていません。必要なら3択で選び直してください。<button class="btn line small" data-unold>以前の補正を消す</button></p>` : ""}
  <div class="adjust">${order.map((i) => { const h = hs[i], was = b.site[i], now = b.p[i], mark = tags(h, course, all); return `<details name="tune" data-tuning="${h.no}" ${h.no === show ? "open" : ""}><summary>${cap(h)}<span class="name">${nm(h)}<small>${mark || jn(h.jockey)}</small></span><span class="n was">${small(was)}${Math.abs(now - was) >= 5e-4 ? ` → <b class="${!mark ? "" : now > was ? "plus" : "minus"}">${small(now)}</b>` : ""}</span></summary>${pickers(h, course, all)}</details>`; }).join("")}</div>${kept && `<p class="sub" style="margin-top:16px">${kept}</p>`}`;
>>>>>>> origin/claude/project-thread-4se6g8
}
