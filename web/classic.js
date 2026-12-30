// 名レース。予想してから、本物の映像と払戻で答え合わせをする
import { NAME, ORDERED } from "./plan.js";
import { settle } from "./context.js";
import { all } from "./desk.js";
import { badge, toPlay } from "./mode.js";
import { inside, esc, n, icon, cap, yen, podium, topThree } from "./util.js";

export const filmButton = (id, name, thumb) => { const face = `${icon("M8 5l11 7-11 7z")}<span><b>レース映像を見る</b><small>JRA公式チャンネル（YouTube）</small></span>`;
  return inside ? `<button class="filmlink ${thumb ? "photo" : ""}" ${thumb ? `style="--p:url(https://i.ytimg.com/vi/${id}/hqdefault.jpg)"` : ""} data-film="${id}" data-name="${esc(name)}">${face}</button>` : `<a class="filmlink" href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">${face}</a>`; };
export const spoil = `<p class="sub">再生の直前に、動画の題名で勝ち馬の名前が見えることがあります。</p>`;
export function duel(x) {
  const { r, m } = x, bet = m.duel, by = new Map(r.horses.map((h) => [h.no, h]));
  const film = filmButton(r.video, r.name, bet?.open);
  const now = [...new Set((x.tickets || []).map((t) => t.t))].map((k) => `${NAME[k]}${x.tickets.filter((t) => t.t === k).length}点`).join("、"), sum = (x.tickets || []).reduce((a, t) => a + t.stake, 0);
  if (!bet) return `<div class="duel2">${film}<div class="duel"><div><h2>予想してから見る</h2><p class="sub">買い目を決めてから映像を見ると、実際の払戻で答え合わせできます。</p></div><p>${now ? `${now}、合計${yen(sum)}円` : "買い目がまだありません。下で作ると、ここで決められます。"}</p><button class="btn" data-fight ${x.tickets?.length ? "" : "disabled"}>この買い目に決める</button>${spoil}</div></div>`;
  const kinds = [...new Set(bet.bets.map((t) => t.t))], stake = bet.bets.reduce((a, t) => a + t.stake, 0);
  const mine = `<div class="mybet">${kinds.map((k) => { const ts = bet.bets.filter((t) => t.t === k); return `<div><b>${NAME[k]}</b><span class="chipsrow">${ts.slice(0, 8).map((t) => `<span class="gap">${t.nos.map((no) => cap(by.get(no))).join(ORDERED[k] ? "<b>→</b>" : "")}</span>`).join("")}${ts.length > 8 ? `<small>ほか${ts.length - 8}点</small>` : ""}</span><span class="n">${yen(ts.reduce((a, t) => a + t.stake, 0))}円</span></div>`; }).join("")}</div>`;
  if (!bet.open) return `<div class="duel2">${film}<div class="duel"><h2>決めた買い目</h2>${mine}<button class="btn" data-open>結果と払戻を見る</button>${spoil}</div></div>`;
  const won = settle(r, bet.bets), back = won.reduce((a, t) => a + t.back, 0);
  return `<div class="duel2"><div class="duel">${podium(topThree(r))}
    <p class="call ${back ? (back >= stake ? "win" : "") : "lose"}">${back ? `<b>的中</b><span>${[...new Set(won.filter((t) => t.back).map((t) => NAME[t.t]))].join("・")}</span>${n(`${yen(back)}円`)}` : `<b>外れ</b>${n(`−${yen(stake)}円`)}`}</p>${mine}
    <details><summary>このレースの払戻を見る</summary><table class="data"><tbody>${Object.keys(NAME).flatMap((k) => Object.entries(r.pay[k] || {}).map(([c, v]) => `<tr><td>${NAME[k]}</td><td><span class="gap">${c.split("-").map((no) => cap(by.get(+no))).join(ORDERED[k] ? "<b>→</b>" : "")}</span></td><td class="right n">${yen(v)}円</td></tr>`)).join("")}</tbody></table></details>
    <p class="row"><button class="btn line small" data-refight>もう一度予想する</button><a class="btn small" style="text-decoration:none" href="#classic">次の名レースへ</a></p></div>${film}</div>`;
}
export function classicList(cards) {
  const done = cards.filter((r) => all[r.id]?.duel?.open).map((r) => { const w = settle(r, all[r.id].duel.bets); return [w.reduce((a, t) => a + t.stake, 0), w.reduce((a, t) => a + t.back, 0)]; }), stake = done.reduce((a, d) => a + d[0], 0), back = done.reduce((a, d) => a + d[1], 0), years = [...new Set(cards.map((r) => r.date.slice(0, 4)))];
  return `${toPlay}${badge("play")}<h1>名レース</h1><p class="sub">買い目を決めてからJRA公式の映像を見て、実際の払戻で答え合わせできます。絵は1番人気の馬です。</p>
  ${done.length ? `<dl class="key3"><div><dt>予想したレース</dt><dd class="n">${done.length}</dd></div><div><dt>的中</dt><dd class="n">${done.filter((d) => d[1]).length}回</dd></div><div><dt>収支</dt><dd class="n ${back >= stake ? "good" : ""}">${back >= stake ? "+" : "−"}${yen(Math.abs(back - stake))}円</dd></div></dl>` : ""}
  ${years.map((y) => `<section><h2>${n(y)}年</h2><div class="posters">${cards.filter((r) => r.date.startsWith(y)).map((r) => { const d = all[r.id]?.duel, w = d?.open ? settle(r, d.bets).reduce((a, t) => a + t.back, 0) : null; return `<a class="poster ${r.surface === "芝" ? "" : "dirt"}" href="#classic-${r.id}">${d?.open && inside ? `<img src="https://i.ytimg.com/vi/${r.video}/hqdefault.jpg" alt="" loading="lazy">` : `<canvas data-poster="${r.id}" aria-hidden="true"></canvas>`}<span class="state ${w ? "" : "miss"}">${w === null ? (d ? "映像待ち" : "") : w ? `的中 ${yen(w)}円` : "外れ"}</span><b>${esc(r.name)}</b><small>${esc(r.course)} ${r.surface}${r.distance}m　${r.horses.length}頭</small></a>`; }).join("")}</div></section>`).join("")}`;
}
