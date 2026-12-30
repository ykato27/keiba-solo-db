// 「予想」の画面。買うか見送るか、ねらう倍率に合わせた買い目、その理由
import { propose, NAME, AIMS } from "./plan.js";
import { RULE, decide, within, flowOf } from "./stake.js";
import { combo, inOne } from "./context.js";
import { wallet, want, canCover, picked } from "./desk.js";
import { early, ended, soon } from "./odds.js";
import { what } from "./pages.js";
import { fate, numbers } from "./tickets.js";
import { esc, more, n, icon, nm, pct, small, yen, times, startOf, roomOf, podium, topThree } from "./util.js";

// ---- 買うか、見送るか。決まりは experiments/stake.yaml で、単勝だけで決める ------------------------------
// 判定に渡す値。30分前からのオッズの下落は、自分でオッズを入れていないときだけ使う
export function callOf({ b, hs, r, now, m }) { const first = early(r), flow = first && now && !m.odds ? flowOf(hs.map((h) => first[h.no]), b.odds) : null; return { odds: b.odds, market: b.market, edge: b.p.map((v, i) => Math.log(v / b.market[i])), flow }; }
// ◎（勝つ確率が1番の馬）を買わないときの、その理由。◎も買うときと、理由を言い切れないときは空
export function passed({ b, hs, axis }, { picks, ev }, rule) {
  const i = b.rank[0], [low, high] = rule.odds, o = hs[i].odds; if (picks.some((q) => q.i === i)) return "";
  const why = o < low || o > high ? `オッズが${o.toFixed(1)}倍で、買う対象の${low}〜${high}倍から外れています。` : ev[i] < rule.need ? `オッズが見合いません（100円あたり${Math.floor(ev[i] * 100)}円。買うのは${yen(rule.need * 100)}円以上）。` : ""; // 切り捨てて、線と同じ金額に見えないようにする
  return why && `<p style="margin-bottom:8px">いちばん勝ちそうなのは${axis == null ? "◎の" : ""}${hs[i].no}番（${small(b.p[i])}）ですが、${why}</p>`;
}
export function verdict(x) {
  const { b, hs, r } = x; if (!b.model && !b.own) return null; const w = wallet.read(), room = soon(r) ? roomOf(w) : Infinity; if (room < 100) return null;
  const bank = w.limit, { picks, top, ev } = decide(callOf(x), bank, x.rule), buy = within(picks, room), cut = buy.reduce((a, q) => a + q.stake, 0) < picks.reduce((a, q) => a + q.stake, 0), back = (v) => `${yen(v * 100)}円`;
  const left = x.now ? (startOf(r) - startOf({ date: r.date, time: x.now.asOf })) / 6e4 : 1e3, yet = soon(r) && startOf(r) > new Date() && left > 10 && !x.m.odds, wait = yet ? `<p class="sub">発走の5分前のオッズで、もう一度判定します。</p>` : "";
  if (!buy.length) return { buy: false, html: `<div class="verdict"><h2>${yet ? "今のところ見送り" : "このレースは見送り"}</h2><p class="sub">${picks.length ? `条件に合う馬はいますが、上限${yen(bank)}円では100円でも賭けすぎです。` : top < 0 ? "1.5〜50倍の馬がいません。" : `いちばん高い${hs[top].no}番でも、100円が平均${back(ev[top])}になる計算です。${back(x.rule.need)}以上の馬がいれば買います。`}</p>${wait}</div>` };
  return { buy: true, html: `<div class="verdict"><h2>${yet ? "今のところ単勝を買う" : "単勝を買う"}</h2><header class="tick"><span></span><span>購入</span><span>100円あたり</span></header><ul>${buy.map((q) => `<li class="tick">${combo(x, { t: "win", key: `${q.i}` })}<span class="n">${yen(q.stake)}<small>円</small></span><b class="n">${back(q.ev).slice(0, -1)}<small>円</small></b></li>`).join("")}</ul>${passed(x, { picks, ev }, { ...RULE, ...x.rule })}<p class="sub">この買い方で勝てることは、まだ確かめられていません。</p>${wait}${more("金額の見かた", `<p class="sub">「100円あたり」は、100円買うと平均で戻る見込みの金額です。勝つ確率を控えめに見て、締切までにオッズが下がる分も見込むので、確率×オッズより小さくなります。購入の金額は、1か月の上限${yen(bank)}円をもとに計算し${cut ? `、今月の残り${yen(room)}円に収まるように減らし` : ""}ました。</p>`)}</div>` };
}

// ---- 終わったレースの答え合わせ。確率は確定オッズで計算した値なので、そう書く -----------------------------
export function outcome(x) {
  const { r, hs, b } = x; if (r.video || !ended(r)) return ""; const top = topThree(r); if (top.length < 3) return ""; const full = (h) => hs.find((k) => k.no === h.no) ?? h, i = b.rank[0], pick = hs[i], pay = r.pay?.win?.[pick.no];
  return `<section class="outcome">${podium(top.map(full))}
  <p class="call ${pick.finish === 1 ? "win" : "lose"}"><span>${x.m.odds || b.typed ? "あなたの値での◎" : "予想の◎"}　${pick.no}番 ${nm(pick)}<small>勝つ確率${small(b.p[i])}</small></span><b>${pick.finish === 1 ? "1着 的中" : pick.finish ? `${pick.finish}着` : "着順なし"}</b>${pay ? n(`${yen(pay)}円`) : ""}</p></section>`;
}

// ---- おすすめ ---------------------------------------------------------------
export function autoView(x, judge) {
  const { b, r } = x, live = soon(r), room = roomOf(wallet.read()), cap100 = Math.floor(room / 100) * 100;
  if (live && room < 100) return `<h2>今月の上限まで使いました</h2><p class="sub">来月になるか、上限を変えるまで、買い目は出しません。<a href="#money">記録と上限を見る</a></p>`;
  const budget = live ? Math.min(want.budget, cap100) : want.budget, cover = want.cover && canCover(), p = propose(b, { aim: want.aim, cover, budget, axis: x.axis, prefer: x.prefer, drop: x.drop });
  const m = p.compare.find((c) => c.legs[0].t === picked.type) || p.best;
  const ask = `<div class="ask2"><p class="lab">ねらう倍率</p><div class="seg aims" role="radiogroup" aria-label="何倍以上をねらうか">${AIMS.map((a) => `<label><input type="radio" name="aim" value="${a}" ${a === want.aim ? "checked" : ""}>${a === 1 ? "1倍〜" : `${a}倍〜`}</label>`).join("")}</div>
    <p class="lab">予算（円）</p><div class="line1 money2"><label class="sr" for="budget">このレースの予算（円）</label><input id="budget" type="number" inputmode="numeric" min="100" max="1000000" step="100" value="${want.budget}"><div class="chips" role="group" aria-label="よく使う予算">${[500, 1000, 3000, 10000].map((v) => `<button data-budget="${v}" aria-pressed="${v === want.budget}">${yen(v)}</button>`).join("")}</div></div>
    ${canCover() ? `<label class="switch"><input type="checkbox" id="cover" ${want.cover ? "checked" : ""}>外れを減らす「押さえ」を付ける</label>` : ""}${budget < want.budget ? `<p class="sub">今月の残りが${yen(room)}円なので、${yen(budget)}円で計算しています。</p>` : ""}</div>`;
  const shut = !x.r.video && (judge && !judge.buy || ended(r)), wrap = (html) => (shut ? `<details class="fold sell" data-sell ${picked.sell ? "open" : ""}><summary>${ended(r) ? "この予想で買い目を組んでみる" : "それでも買う場合の買い目"}</summary><section>${html}</section></details>` : judge?.buy ? `<div class="other"><h2>自分で倍率をねらう場合</h2><p class="sub">サイトの判定とは別の、買い目の例です。</p></div>${html}` : html);
  if (!m) return wrap(`${ask}<h2>この条件に合う買い目がありません</h2><p class="sub">ねらう倍率か印を変えてください。</p>`);
  const lead = m.legs[0], own = m !== p.best; x.tickets = m.tickets;
  const legs = m.legs.map((l, i) => { const row = (t) => `<li class="tick">${combo(x, t)}<span class="n">${yen(t.stake)}<small>円</small></span><b class="n">${yen(t.stake * b.pay(t.t, t.key))}<small>円</small></b></li>`;
    return `<div class="leg"><header class="tick"><h3>${NAME[l.t]}${m.legs.length > 1 ? `<small>${i ? (cover ? "押さえ" : "2つ目") : "本線"}</small>` : ""}<small class="mean">${what[l.t]}</small></h3><span>購入</span><span>当たると</span></header><ul>${l.tickets.slice(0, 5).map(row).join("")}</ul>${l.tickets.length > 5 ? `<details><summary>残り${l.tickets.length - 5}点</summary><ul>${l.tickets.slice(5).map(row).join("")}</ul></details>` : ""}</div>`; }).join("");
  return wrap(`${ask}<div class="lead"><h2>${own ? `${NAME[picked.type]}だけで買う場合` : "ねらう倍率に合わせた買い目"}</h2>${own ? `<button class="btn line small" data-type="">元の買い目に戻す</button>` : ""}</div>
    <p class="sub">買い続けると、戻ったのは82〜90%でした（中央の過去5,784レース）。</p>${legs}${fate(m)}
    <p class="row" style="margin-top:16px"><button class="btn ${x.r.video ? "line" : ""} small" data-save="${esc(`${x.r.course}${x.r.no}R ${m.legs.map((l) => NAME[l.t]).join("＋")}`)}" data-stake="${m.total}">収支に記録</button><button class="btn line small" data-copy>自分で直す</button><span class="sub saved" role="status"></span></p>
    <details class="fold"><summary>期待値を見る</summary>${numbers(x, m)}</details>
    ${own ? "" : `<details class="fold"><summary>この買い目にした理由</summary>${why(x, p, cover)}</details>`}
    <details class="fold" ${own ? "open" : ""}><summary>ほかの券種と比べる</summary><section><p class="sub">押すと、その券種だけの買い目に変わります。</p><p class="phead"><span>券種</span><span>${times(want.aim)}の確率</span><span>点数と払戻の見込み</span></p>
    ${p.compare.map((c) => { const l = c.legs[0], w = c.tickets.map((t) => t.stake * b.pay(t.t, t.key)), lo = Math.min(...w), hi = Math.max(...w); return `<button class="pick" data-type="${l.t}" aria-pressed="${m === c || (!own && m.legs.length === 1 && l.t === lead.t)}"><b>${NAME[l.t]}</b>${n(c.at[want.aim] < .0005 ? "0%" : small(c.at[want.aim]))}<span class="sub">${c.tickets.length}点、当たると<wbr><span class="nb">約${yen(lo)}${hi - lo > 99 ? "〜" : "円"}</span>${hi - lo > 99 ? `<wbr><span class="nb">${yen(hi)}円</span>` : ""}</span>${icon("M5 12l5 5 9-10")}</button>`; }).join("")}</section></details>`);
}

// おすすめの理由。そのレースの数字だけで説明する
function why(x, p, cover) {
  const { b, hs } = x, m = p.best, l = m.legs[0], a = hs[l.axis], top = b.rank.slice(0, 3).reduce((s, i) => s + b.p[i], 0), first = b.p[b.rank[0]], shape = first >= .42 ? "1頭が抜けた、堅めのレース" : first < .24 ? "力の差が小さい、混戦のレース" : "上位と下位の差がはっきりした、標準的なレース";
  const bars = (list, on) => { const max = Math.max(...list.map(([, v]) => v), .001); return `<div class="bars">${list.map(([name, v], i) => `<span class="${i === on ? "on" : ""}">${name}</span><i style="--v:${(v / max * 100).toFixed(1)}"></i>${n(v < .0005 ? "0%" : small(v))}`).join("")}</div>`; };
  const types = p.compare.map((c) => [NAME[c.legs[0].t], c.at[want.aim], c.legs[0].t]).sort((u, v) => v[1] - u[1]), widths = p.widths.map((w) => [w.legs[0].m > 1 ? `相手${w.legs[0].m}頭` : l.t === "win" || l.t === "place" ? "1点" : "相手1頭", w.at[want.aim], w.legs[0].m]);
  const rival = p.rival && hs[p.rival.legs[0].axis], best = [...widths].sort((u, v) => v[1] - u[1])[0];
  return `<section><div class="why">
    <div><h3>レースの形</h3><p>${shape}です。勝つ確率は1番手が${pct(first)}、上位3頭の合計で${pct(top)}です。</p></div>
    <div><h3>軸は${a.no}番 ${esc(a.name)}</h3><p>勝つ確率が${small(b.p[l.axis])}、3着以内が${pct(inOne(b, l.axis, "trio"))}です。${x.axis != null ? "あなたが◎を付けた馬を軸にしています。" : rival ? `${rival.no}番 ${esc(rival.name)}を軸にした案とも比べ、${times(want.aim)}になる確率（${small(m.at[want.aim])}と${small(p.rival.at[want.aim])}）${cover ? "と元が取れる確率を合わせて" : "が"}${cover ? "、" : ""}こちらが${cover ? "上でした。" : "高くなりました。"}` : ""}</p></div>
    <div><h3>${m.legs.length > 1 ? "本線" : "券種"}は${NAME[l.t]}</h3><p>1つの券種だけに${yen(want.budget)}円を使って、${times(want.aim)}になる確率です。${m.legs.length > 1 ? `ここでは${m.legs.map((q) => `${NAME[q.t]}に${yen(q.money)}円`).join("、")}と分け、${cover ? `${times(want.aim)}になる確率は${small(m.at[want.aim])}ですが、代わりに${pct(m.at[1])}の確率で元が取れるようにしています。` : `確率を${small(m.at[want.aim])}にしています。`}` : ""}</p>${bars(types, types.findIndex((t) => t[2] === l.t))}</div>
    ${widths.length > 1 ? `<div><h3>相手の頭数</h3><p>${NAME[l.t]}だけに使った場合、${best[0]}で${times(want.aim)}の確率がいちばん高くなります。相手を増やすと当たりやすくなりますが、1点あたりの金額が減り、ねらう倍率に届きにくくなります。</p>${bars(widths, widths.findIndex((w) => w[2] === l.m))}</div>` : ""}
    ${x.drop.length ? `<div><h3>外した馬</h3><p>${x.drop.map((i) => `${hs[i].no}番`).join("、")}は「消」の印なので、相手に入れていません。</p></div>` : ""}</div></section>`;
}
