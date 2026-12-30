// 予想の根拠。1頭ごとの「この確率になった理由」と、ガイドの「AIは何を見ているか」。
// 数字は keiba/why.py が作る。h.why は、下の KINDS の順に、オッズの評価とのずれ（対数の千分の一）を並べたもの。
import { term } from "./term.js";
import { cap, more, n, nm, pct, small, toGuide } from "./util.js";

// [keiba/why.py の名前, 画面の名前, 見ているデータ]
export const KINDS = [
  ["odds", "今回のオッズの形", "人気の順位、1番人気の強さ、頭数。人気馬や大穴が、オッズの通りに勝つかどうかの癖を直します。"],
  ["fit", "距離と馬場の相性", "同じ芝・ダートや近い距離での速さ、この競馬場や道悪での着順、前走からの距離の変化、瞬発力と持久力のどちらが合うか。"],
  ["speed", "近走の速さと着順", "走破タイムを距離と馬場で直した速さ、1着との差、着順、終いの脚の推定、勝率。"],
  ["power", "馬の地力", "強い相手と走ったか、弱い相手と走ったかをそろえて、着差から求めた馬の力。"],
  ["crowd", "これまでの人気", "過去のレースで何番人気だったか、人気より上に来たか、いつもの人気と今回の人気の差。"],
  ["jockey", "騎手", "騎手の成績と力、この競馬場や距離での成績、同じ馬に乗ったときの結果、乗り替わり。"],
  ["stable", "調教師・馬主", "調教師、馬主、生産者それぞれの成績、休み明けやクラスごとの調教師の成績。"],
  ["blood", "血統", "父と母の父の、距離や馬場ごとの成績と、きょうだいの成績。"],
  ["run", "枠順・脚質・展開", "競馬場と距離ごとの枠順の有利不利、前に行く馬か、過去のレースで流れに恵まれたか。"],
  ["state", "年齢・斤量・間隔", "年齢と性別、背負う重さ、前走からの日数、クラスの上がり下がり、出走を取り消したことがあるか。"],
];
const LEAST = .01; // これより小さい影響は「ほぼなし」とまとめる
export const effect = (v) => Math.exp(v) - 1;
export const sign = (v) => `${v < 0 ? "−" : "＋"}${Math.abs(v * 100).toFixed(0)}%`;
export const parts = (h) => (h.why?.length === KINDS.length ? h.why.map((v, i) => ({ name: KINDS[i][1], by: effect(v / 1000) })).sort((a, b) => Math.abs(b.by) - Math.abs(a.by)) : null);

const row = ({ name, by }, most) => `<li><span>${name}</span><i class="${by < 0 ? "fall" : "rise"}" style="--v:${(Math.abs(by) / most * 50).toFixed(1)}"></i>${n(sign(by))}</li>`;
const list = (rows, most) => `<ul class="push">${rows.map((p) => row(p, most)).join("")}</ul>`;
// 予想がオッズの評価からどちらへ動いたか。前後の値が画面で同じに見えるときは「ほぼ同じ」とする
const turn = (was, now) => (pct(was, 1) === pct(now, 1) || Math.abs(now / was - 1) < .02 ? 0 : now > was ? 1 : -1);
const LEAD = { 1: "オッズより高く見ています", 0: "オッズとほぼ同じ見方です", "-1": "オッズより低く見ています" };

export function reasonView(x, i) {
  const { b, r } = x, h = x.hs[i], was = b.market[i], now = b.site[i]; if (!b.model) return "";
  const head = `<h2>この確率になった理由</h2><p class="move">${n(pct(was, 1))}<small>${term("odds")}</small><i aria-hidden="true">→</i>${n(pct(now, 1))}<small>${term(r.nar ? "local" : "site")}</small></p>`, guide = `<p><a href="#how">AIは何を見ているか</a></p>`;
  if (r.nar) return `<section class="reason">${head}<p>${LEAD[turn(was, now)]}。</p><p class="sub">ほかの券種の売れ方も合わせた値です。近走や騎手の成績は使っていません。</p>${guide}</section>`;
  const all = parts(h); if (!all) return `<section class="reason">${head}<p>${LEAD[turn(was, now)]}。内訳は、このレースには残っていません。</p>${guide}</section>`;
  const big = all.filter((p) => Math.abs(p.by) >= LEAST), rest = all.filter((p) => !big.includes(p)), most = Math.max(...all.map((p) => Math.abs(p.by)), .05);
  return `<section class="reason">${head}<p>${LEAD[turn(was, now)]}。${big.length ? "" : "どのデータも、ほとんど動かしていません。"}</p>
  ${big.length ? list(big, most) : ""}<p class="sub">＋10%は、1.1倍という意味です。勝ち負けの原因とは限りません。</p>${more("数字の見かた", `<p class="sub">そのデータを見たことで、勝つ見込みが何倍になったかです。同じレースの馬の平均と比べています。${rest.length ? `${rest.map((p) => p.name).join("、")}は、影響が1%未満です。` : ""}</p>`)}${guide}</section>`;
}

// レースの中で、オッズと見方が大きく違う馬。上と下を2頭ずつまで
export function gapView(x) {
  const { b, hs } = x; if (!b.model) return "";
  const rows = hs.map((h, i) => ({ h, was: b.market[i], now: b.site[i], by: b.site[i] / b.market[i] - 1 })).filter((v) => Math.max(v.was, v.now) >= .03 && Math.abs(v.by) >= .05).sort((p, q) => q.by - p.by), pick = [...rows.filter((v) => v.by > 0).slice(0, 2), ...rows.filter((v) => v.by < 0).slice(-2)];
  const why = (v) => { const p = parts(v.h)?.find((q) => q.by * v.by > 0 && Math.abs(q.by) >= LEAST); return p ? `主に「${p.name}」` : ""; };
  return `<section class="gaps"><h2>オッズと見方が違う馬</h2>${pick.length ? `<p class="sub">左が${term("odds")}、右が${term(x.r.nar ? "local" : "site")}です。</p><ul>${pick.map((v) => `<li><a href="${x.base}-h${v.h.no}">${cap(v.h)}<span class="name">${nm(v.h)}<small>${why(v)}${v.h.finish && !x.r.video ? ` 結果${v.h.finish}着` : ""}</small></span><span class="n">${small(v.was)} → <b class="${v.by > 0 ? "plus" : "minus"}">${small(v.now)}</b></span></a></li>`).join("")}</ul>` : `<p class="sub">どの馬もオッズとほぼ同じ見方です。</p>`}</section>`;
}

// ---- ガイド。I は experiments/influence.py が測った数字（influence.json）-------------------------------
const lift = (v) => `${v < 0 ? "−" : ""}${Math.abs(effect(v) * 100).toFixed(1)}%`; // 勝った馬に付けた確率が、何%高くなったか
export function howView(I) {
  const total = Object.values(I.groups).reduce((s, g) => s + g.columns, 0), all = KINDS.map(([key, name, what]) => ({ name, what, ...I.groups[key] })).sort((a, b) => b.move - a.move), most = all[0].move, clear = all.filter((g) => g.ci[0] > 0).sort((a, b) => b.gain - a.gain), vague = all.filter((g) => !clear.includes(g));
  const some = (g) => g.map((v) => `「${v.name}」`).join("、"), when = `${I.period[0].slice(0, 4)}年${+I.period[0].slice(5, 7)}月〜${I.period[1].slice(0, 4)}年${+I.period[1].slice(5, 7)}月`;
  return `<div class="page how"><header>${toGuide}<h1>AIは何を見て<wbr>予想しているか</h1><p class="intro">土台は単勝オッズです。AIは、過去の成績を見て少しだけ直します。</p></header>
  <div class="split"><div><section><h2>直し方の例</h2><p class="move">${n("10%")}<small>${term("odds")}</small><i aria-hidden="true">→</i>${n("11%")}<small>${term("site")}</small></p>${more("予想ができるまで", `<ol><li>単勝オッズを確率に直します。オッズは馬券を買う人みんなの評価で、いちばん大きな手がかりです。</li><li>1頭につき約${Math.round(total / 10) * 10}項目の成績を、同じレースの馬と比べます。その日より前の結果だけを使います。</li><li>オッズの見落としの分だけ、確率を上げ下げします。勝つ見込みが5%以上の馬の半分は、直す幅が${pct(I.shift[0])}以内です。</li></ol>`)}</section>
  <section><h2>どのデータが影響するか</h2><p class="sub">1頭の勝つ見込みを、平均で上下に何%動かすかです。押すと、見ている中身が出ます。</p>
  <div class="kindlist">${all.map((g) => `<details name="kind"><summary><span>${g.name}</span><i style="--v:${(g.move / most * 100).toFixed(1)}"></i>${n(`±${pct(g.move, 1)}`)}</summary><p class="sub">${g.what}</p></details>`).join("")}</div>
  ${more("測り方", `<p class="sub">${when}の平地${I.races.toLocaleString("ja-JP")}レースを、それより前のレースだけで学んだAIに予想させ、確定したオッズと馬場で測りました。</p>`)}</section></div>
  <div><section><h2>当たりやすくなったか</h2><dl class="key3"><div><dt>AIの1番手が勝った</dt><dd class="n">${pct(I.hit.model, 1)}</dd></div><div><dt>1番人気が勝った</dt><dd class="n">${pct(I.hit.market, 1)}</dd></div></dl><p class="after">良くなっていますが、わずかです。続けて買うと<a href="#record">お金は減りました</a>。</p><p class="sub">この期間のレースは改良にも使ったので、実際より良く見えている可能性があります。</p>
  ${more("データごとの効き目", `<p class="sub">勝った馬に付けた確率は、オッズだけの予想より平均で${lift(I.gain)}高くなりました。10%の馬なら${(10 * Math.exp(I.gain)).toFixed(1)}%になる差です（95%の範囲は${lift(I.gain_ci[0])}〜${lift(I.gain_ci[1])}）。</p><p class="sub">${clear.length ? `上積みが見えたのは${clear.map((g) => `「${g.name}」（${lift(g.gain)}）`).join("、")}です。${vague.length ? `${some(vague)}は、当たりやすくなったとまでは言えません。` : ""}10のまとまりを同時に見ているので、1つずつの差は目安です。` : "データごとに分けると差が小さく、どれが役に立ったとまでは言えません。"}</p>`)}</section>
  <section><h2>AIが見ていないもの</h2><ul class="unseen"><li>馬体重とパドック</li><li>調教</li><li>調教師や騎手のコメント</li><li>当日の天気と馬場</li><li>同じ日の前のレース</li></ul>${more("馬場と天気の扱い", `<p class="sub">馬場は2日前までの開催から借り（なければ良）、天気は晴れとして計算します。</p>`)}</section>
  <section><h2>自分で直すかの目安</h2><dl class="advise"><div><dt>AIが見ていないことを知っている</dt><dd class="plus">直す</dd></div><div><dt>AIがもう見ている（中央の近走や騎手など）</dt><dd>直さない</dd></div><div><dt>理由に納得できる</dt><dd>直さない</dd></div></dl><p class="sub">直すときは、レースの「補正」か、馬のページの「自分の勝率」を使います。</p></section>
  <section><h2>地方競馬は、オッズだけで予想</h2><p class="sub">近走や騎手の成績は使いません。</p>${more("使わない理由", `<p class="sub">単勝に加えて、馬単・3連単・馬連・ワイド・3連複の売れ方を合わせて計算します。5年分の成績を足しても、正確さはほとんど変わりませんでした。</p>`)}<p><a href="#guide">買い方と計算のしかた</a></p></section></div></div></div>`;
}
