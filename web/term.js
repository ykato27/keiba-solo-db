// 言葉の補足。「?」の付いた言葉を押すと、そのすぐそばに説明が出る。ほかの所を押すか、もう一度押すか、Escで閉じる。
const WORDS = {
  odds: ["オッズの評価", "馬券を買う人みんなの見方です。単勝オッズを、1着になる確率に直しました。人気の馬ほど高くなります。"],
  site: ["サイトの予想", "このサイトのAIの見方です。オッズの評価を、過去の成績で上げ下げした、1着になる確率です。"],
  local: ["サイトの予想", "このサイトの計算です。オッズの評価に、ほかの券種の売れ方も合わせた、1着になる確率です。"],
};
export const term = (key) => `<button type="button" class="term" data-term="${key}" aria-expanded="false">${WORDS[key][0]}<span aria-hidden="true">?</span></button>`;

let box = null, from = null; // 説明の箱と、押した言葉
export function closeTerm() { if (!from) return; from.setAttribute("aria-expanded", "false"); from.removeAttribute("aria-describedby"); from = null; box.hidden = true; }
function show(b) {
  closeTerm(); from = b; b.setAttribute("aria-expanded", "true"); b.setAttribute("aria-describedby", box.id); box.textContent = WORDS[b.dataset.term][1]; box.hidden = false;
  // 言葉の下に出す。画面の端からはみ出さず、下に入らなければ上に出す
  const at = b.getBoundingClientRect(), wide = document.documentElement.clientWidth, bar = document.querySelector(".tabs").getBoundingClientRect().top, floor = bar > innerHeight / 2 ? bar : innerHeight, gap = 4;
  box.style.left = `${Math.max(16, Math.min(at.left, wide - 16 - box.offsetWidth)) + scrollX}px`; box.style.top = `${(at.bottom + box.offsetHeight > floor && at.top > box.offsetHeight + gap ? at.top - box.offsetHeight + gap : at.bottom - gap) + scrollY}px`;
}
export function mountTerms() {
  box = Object.assign(document.createElement("div"), { className: "hint", id: "hint", hidden: true }); box.setAttribute("role", "status"); document.body.append(box);
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-term]"); if (b && b !== from) show(b); else if (b || !e.target.closest(".hint")) closeTerm(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeTerm(); }); addEventListener("resize", closeTerm);
  document.addEventListener("focusout", (e) => { if (e.target === from && e.relatedTarget) closeTerm(); });
}
