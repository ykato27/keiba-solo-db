// 日本語の文を、言葉の途中で折り返さない。Chrome は app.css の word-break:auto-phrase だけでできる。
// Safari にはまだないので、文節の切れ目に <wbr> を入れ、それ以外では折り返さないようにする（html.phrased）。
const KANA = "ぁ-ん", HEAD = "一-龠々ァ-ヴA-Za-z0-9「『（◎○▲△☆", END = "、。」』）！？";
// 動詞の途中や、続けて1語になる所（買い目、見送り、着せ替え、組み合わせ）は切らない。迷う所は切らない側に倒す
const STEM = "いりみきちしびぎえせけげめれべて", TAIL = "目方合替負上下込直出付戻返始続物手消越継終着立分明違換当取切除過止根";
const CUT = new RegExp(`(?<=[${END}])(?![${END}\\s]|$)|(?<=[${KANA}])(?<![おごっ]|(?:推し|勝ち)(?=馬))(?<![${STEM}](?=[${TAIL}]))(?=[${HEAD}])|(?<=[はがをにでもとの])(?=[おご][一-龠])`, "u");
export const phrases = (text) => text.split(CUT);

const TEXT = "p, li, h1, h2, h3, dt, dd, small, .sub, .hint, .way, .show, .startline a", SKIP = "button, .btn, label, select, svg, .n, .nb, .num, .name, .stage, .towers, [data-player]";
// Safari は「（ のすぐ後ろでも折り返すので、かっこで始まる文節は1つに包む
const whole = (v) => (/^[「『（]/.test(v) && v.length < 13 ? Object.assign(document.createElement("span"), { className: "nb", textContent: v }) : v);
function mark(root) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), list = []; while (walk.nextNode()) list.push(walk.currentNode);
  for (const node of list) {
    const box = node.parentElement; if (node.data.length < 8 || !box?.closest(TEXT) || box.closest(SKIP)) continue;
    const parts = phrases(node.data); if (parts.length > 1 && !/flex|grid/.test(getComputedStyle(box).display)) node.replaceWith(...parts.flatMap((v, i) => (i ? [document.createElement("wbr"), whole(v)] : [whole(v)])));
  }
}
// 描き直すたびに入れ直す。入れた <wbr> で呼ばれても、分けた文はもう分かれないので、そこで止まる
export function keepPhrases(roots) {
  if (CSS.supports("word-break", "auto-phrase")) return; document.documentElement.classList.add("phrased");
  const eye = new MutationObserver((seen) => { for (const m of seen) for (const e of m.addedNodes) if (e.isConnected && e.nodeName !== "WBR") mark(e.nodeType === 3 ? e.parentElement : e); });
  for (const root of roots) { mark(root); eye.observe(root, { childList: true, subtree: true }); }
}
