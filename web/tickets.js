// 買い目の見込み。おすすめと、自分で組んだ買い目の両方で使う
import { NAME } from "./plan.js";
import { wallet } from "./desk.js";
import { esc, pct, small, yen, roomOf } from "./util.js";

export function fate(m) {
  const { 1: one, 3: three, 10: ten } = m.at, v = [1 - m.any, m.any - one, one - three, three - ten, ten], name = ["外れ（0円）", "1倍未満", "1〜3倍", "3〜10倍", "10倍以上"], css = [0, 4, 1, 2, 3], color = ["--line", null, "--r1", "--r2", "--r3"];
  const show = v.map((_, i) => i).filter((i) => !i || v[i] >= (i === 1 ? .005 : .0005));
  return `<div class="fate"><h2>${yen(m.total)}円はどうなるか</h2><div class="strip" aria-hidden="true">${show.map((i) => (v[i] > 1e-4 ? `<i class="f${css[i]}" style="flex:${v[i]} 0 0"></i>` : "")).join("")}</div>
    <ul>${show.map((i) => `<li style="--c:${color[i] ? `var(${color[i]})` : "light-dark(#efc3bd,#6e2f2a)"}"><b class="n">${small(v[i])}</b>${name[i]}</li>`).join("")}</ul></div>`;
}
export function numbers(x, m) {
  const roi = m.mean / m.total, one = new Set(m.tickets.map((t) => t.t)).size === 1 && !["place", "wide"].includes(m.tickets[0].t), synth = one ? 1 / m.tickets.reduce((s, t) => s + 1 / x.b.pay(t.t, t.key), 0) : null;
  return `<dl class="key3"><div><dt>当たる確率</dt><dd class="n">${small(m.any)}</dd></div><div><dt>${synth ? "合成オッズ" : "買い目"}</dt><dd class="n">${synth ? `${synth.toFixed(1)}倍` : `${m.tickets.length}点`}</dd></div><div><dt>期待値</dt><dd class="n ${roi > 1 ? "good" : ""}">${pct(roi)}</dd></div></dl>
  <p class="sub" style="margin-top:8px">${x.b.own ? `あなたの${x.b.typed ? "勝率" : "補正"}が正しければ、${yen(m.total)}円は平均${yen(m.mean)}円で戻ります。${x.b.typed ? "勝率" : "補正"}が外れていれば、期待値も外れます。` : x.b.model ? `予想どおりなら、${yen(m.total)}円は平均${yen(m.mean)}円で戻る計算です。過去の検証では、予想の期待値は実際より高めに出ました。100%を超えていても、利益が出るとは限りません。` : roi > 1 ? "入力したオッズが、単勝オッズから見た確率より高いため、期待値が100%を超えています。入力に誤りがないか確かめてください。" : `平均では${yen(m.mean)}円が戻る計算です。オッズどおりの確率で計算しているので、自分の見立てを入れないかぎり、期待値はほぼ払戻率のままです。`}</p>`;
}
export const saveBox = (x, m) => { const room = roomOf(wallet.read()); return `<div class="save"><button class="btn line" data-save="${esc(`${x.r.course}${x.r.no}R ${[...new Set(m.tickets.map((t) => NAME[t.t]))].join("＋")}`)}" data-stake="${m.total}">この買い目を収支に記録する</button><p class="sub">${room < m.total ? `<span class="bad">今月の残りは${yen(room)}円です。この買い目では上限を超えます。</span>` : "記録だけで、馬券の購入はできません。"}</p></div>`; };
