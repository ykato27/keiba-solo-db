// 「買い目を組む」の画面。券種と買い方を選び、組んだ買い目を直す
import { analyse, allot, expand, NAME, SIZE, ORDERED } from "./plan.js";
import { horsesOf, nosOf } from "./context.js";
import { fate, numbers, saveBox } from "./tickets.js";
import { esc, n, cap, nm, pct, small, yen } from "./util.js";

const WAYS = { nagashi: "流し", box: "ボックス", formation: "フォーメーション" };
function columns({ t, way }) {
  if (SIZE[t] === 1) return ["選ぶ"]; if (way === "box") return ["選ぶ"]; if (way === "nagashi") return ["軸", "相手"];
  return ORDERED[t] ? ["1着", "2着", "3着"].slice(0, SIZE[t]) : ["1頭目", "2頭目", "3頭目"].slice(0, SIZE[t]);
}
const about = { nagashi: "軸の馬と、選んだ相手との組み合わせをすべて買います。", box: "選んだ馬どうしの組み合わせをすべて買います。軸を決めきれないときに使います。", formation: "列ごとに馬を選び、その組み合わせをすべて買います。流しより細かく絞れます。" };
const keysOf = (x) => expand(x.m.b.t, x.m.b.way, x.m.b.sel.map((s) => s.map((no) => x.at.get(no)).filter((i) => i != null)), x.m.b.multi);

export function buildView(x) {
  const { b, hs, m } = x, f = m.b, cols = columns(f), keys = keysOf(x), cost = keys.length * 100, single = SIZE[f.t] === 1;
  const chance = keys.length ? analyse(b, keys.map((key) => ({ t: f.t, key, stake: 100 }))).any : 0;
  const cart = m.cart.map((l) => ({ ...l, tickets: l.tickets.map((t) => ({ ...t, key: t.nos.map((no) => x.at.get(no)) })).filter((t) => !t.key.includes(undefined)).map((t) => ({ ...t, key: t.key.join("-") })) }));
  const tickets = (x.tickets = cart.flatMap((l) => l.tickets).filter((t) => t.stake > 0)), sum = tickets.length ? analyse(b, tickets) : null;
  const low = sum ? cart.flatMap((l) => l.tickets).filter((t) => t.stake > 0 && t.stake * b.pay(t.t, t.key) < sum.total).length : 0;
  return `<div class="cols"><div><h2>買い目を作る</h2>
    <p class="lab">券種</p><div class="wrap" role="group" aria-label="券種">${Object.keys(NAME).map((t) => `<button data-bt="${t}" aria-pressed="${t === f.t}">${NAME[t]}</button>`).join("")}</div>
    ${single ? "" : `<p class="lab">買い方</p><div class="wrap" role="group" aria-label="買い方">${Object.entries(WAYS).map(([k, v]) => `<button data-way="${k}" aria-pressed="${k === f.way}">${v}</button>`).join("")}</div><p class="sub" style="margin-top:8px">${about[f.way]}${f.way === "nagashi" && f.t === "trio" ? "軸は2頭まで選べます。" : ""}</p>`}
    ${f.way === "nagashi" && ORDERED[f.t] ? `<label class="switch"><input type="checkbox" id="multi" ${f.multi ? "checked" : ""}>マルチ（軸が1着でなくても当たる）</label>` : ""}
    <p class="row" style="margin-top:12px"><button class="btn line small" data-fill>印から選ぶ</button><button class="btn line small" data-clear>選択を消す</button></p>
    <table class="grid"><thead><tr><th style="text-align:left">馬</th><th class="right">単勝</th>${cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>
    ${hs.map((h) => `<tr><td><span class="who">${cap(h)}<span>${h.mark ? `${h.mark} ` : ""}${nm(h)}</span></span></td><td class="n">${h.odds.toFixed(1)}</td>${cols.map((c, i) => `<td class="c"><label><span class="sr">${h.no}番を${c}に</span><input type="checkbox" data-sel="${i}" value="${h.no}" id="s${i}-${h.no}" ${f.sel[i].includes(h.no) ? "checked" : ""}></label></td>`).join("")}</tr>`).join("")}</tbody></table>
    <div class="pair" style="margin-top:16px"><label>金額（円）<input id="bmoney" type="number" inputmode="numeric" min="100" step="100" value="${f.money}"></label><label>配り方<select id="how"><option value="level" ${f.how === "level" ? "selected" : ""}>払戻をそろえる</option><option value="even" ${f.how === "even" ? "selected" : ""}>同じ金額ずつ</option></select></label></div>
    <div class="addbar"><p>${keys.length ? `${n(keys.length)}点、当たる確率${n(small(chance))}${cost > f.money ? `<br><span class="bad sub">最低${yen(cost)}円が必要です</span>` : ""}` : `<span class="sub">馬を選ぶと点数が出ます</span>`}</p><button class="btn" data-add ${keys.length && cost <= f.money ? "" : "disabled"}>買い目に入れる</button></div></div>
  <div><section id="cart"><div class="lead"><h2>組んだ買い目</h2>${cart.length ? `<button class="btn line small" data-empty>すべて消す</button>` : ""}</div>
    ${cart.length ? `<p class="sub">金額とオッズは直せます。JRAの画面で見たオッズを入れると、払戻と期待値を計算し直します。</p>` : `<p class="sub">まだありません。馬を選んで追加するか、「サイトの予想」の買い目を「自分で直す」で写して直せます。券種の違う買い目も重ねられます。</p>`}
    ${cart.map((l, i) => `<div class="part"><header><h3>${NAME[l.t]}</h3><span class="sub">${l.way === "1点" ? "1点" : `${esc(l.way)}（${l.tickets.length}点）`}</span><button class="btn line small" style="margin-left:auto" data-drop="${i}">外す</button></header>
      <div class="edit h"><span>組み合わせ</span><span>金額（円）</span><span>オッズ</span><span>払戻</span></div>
      ${l.tickets.slice(0, 40).map((t, j) => { const id = `${t.t}:${t.nos.join("-")}`, pay = b.pay(t.t, t.key); return `<div class="edit"><span class="gap">${horsesOf(x, t.key).map(cap).join(ORDERED[t.t] ? "<b>→</b>" : "")}</span><input id="k${i}-${j}" data-stake-at="${i}/${j}" type="number" inputmode="numeric" min="0" step="100" value="${t.stake}" aria-label="${id}の金額"><input id="o${i}-${j}" ${t.t === "win" ? "disabled" : ""} data-real="${id}" type="number" inputmode="decimal" min="1" step="0.1" value="${m.real[id] || (t.t === "win" ? pay : "")}" placeholder="約${pay.toFixed(1)}" aria-label="${id}の実際のオッズ"><span class="n ${sum && t.stake * pay < sum.total ? "bad" : ""}">${yen(t.stake * pay)}<small>期待値${pct(b.prob[t.t].get(t.key) * b.fair(t.t, t.key))}</small></span></div>`; }).join("")}
      ${l.tickets.length > 40 ? `<p class="sub" style="margin-top:8px">ほかに${l.tickets.length - 40}点あります。計算には全点を含めています。</p>` : ""}</div>`).join("")}
    ${sum ? `${numbers(x, sum)}${low ? `<p class="bad" style="margin-top:12px;font-size:.9375rem">${low}点は、それだけが当たっても使った${yen(sum.total)}円を下回ります（トリガミ）。</p>` : ""}${fate(sum)}${saveBox(x, sum)}` : ""}</section></div></div>`;
}

// ---- 操作。m はそのレースのメモ、m.b は組みかけの選択 ----
export const pack = (x, legs) => legs.map((l) => ({ t: l.t, way: l.way, tickets: nosOf(x, l.tickets) }));
const only = (m) => (m.b.way !== "nagashi" || SIZE[m.b.t] === 1 ? 99 : m.b.t === "trio" ? 2 : 1); // 選べる軸の数
export function choose({ b }, col, no, on) {
  const list = b.sel[col], drop = (from) => { const at = from.indexOf(no); if (at >= 0) from.splice(at, 1); };
  if (!on) return drop(list);
  if (col === 0) while (list.length >= only({ b })) list.shift();
  list.push(no);
  if (b.way === "nagashi" && SIZE[b.t] > 1) drop(b.sel[col ? 0 : 1]); // 同じ馬を、軸と相手の両方には置かない
}
export const clear = ({ b }) => { b.sel = [[], [], []]; };
export function setWay(m, way) { m.b.way = way; clear(m); }
export function setKind({ b }, t) { // 頭数が変わらない券種どうしなら、選んだ馬を残す
  if (SIZE[t] !== SIZE[b.t] || b.way === "nagashi") b.sel[0] = b.sel[0].slice(0, SIZE[t] > 1 && b.way === "nagashi" ? 1 : 99);
  b.t = t;
}
// 印から選ぶ。印がなければ false
export function fill(x) {
  const { b } = x.m, no = (i) => x.hs[i].no, axis = x.axis != null ? [no(x.axis)] : [], rest = x.prefer.map(no); if (!axis.length && !rest.length) return false;
  b.sel = SIZE[b.t] === 1 || b.way === "box" ? [[...axis, ...rest], [], []] : b.way === "nagashi" ? [axis, rest, []] : [axis, rest.slice(0, 2), rest]; return true;
}
// 選んだ馬を買い目に入れる。金額が足りなければ false
export function add(x) {
  const { b, cart } = x.m, tickets = allot(x.b, b.t, keysOf(x), b.money, b.how); if (!tickets) return false;
  cart.push(...pack(x, [{ t: b.t, way: SIZE[b.t] === 1 ? "単独" : WAYS[b.way] + (b.multi && b.way === "nagashi" && ORDERED[b.t] ? "・マルチ" : ""), tickets }])); clear(x.m); return true;
}
