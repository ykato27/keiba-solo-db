// 予想の根拠。1頭ごとの「この確率になった理由」と、ガイドの「AIは何を見ているか」。
// 数字は keiba/why.py が作る。h.why は、下の KINDS の順に、オッズの評価とのずれ（対数の千分の一）を並べたもの。
import { cap, esc, n, nm, pct, small } from "./util.js";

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
  const head = `<h2>この確率になった理由</h2><p class="move">${n(pct(was, 1))}<small>オッズの評価</small><i aria-hidden="true">→</i>${n(pct(now, 1))}<small>サイトの予想</small></p>`, more = `<p><a href="#how">AIは何を見ているか</a></p>`;
  if (r.nar) return `<section class="reason">${head}<p>${LEAD[turn(was, now)]}。左は単勝オッズだけの評価、右は馬単や3連単など、ほかの券種の売れ方も合わせた値です。地方競馬では、近走や騎手の成績は使っていません。</p>${more}</section>`;
  const all = parts(h); if (!all) return `<section class="reason">${head}<p>${LEAD[turn(was, now)]}。どのデータで動いたかの内訳は、このレースには残っていません。</p>${more}</section>`;
  const big = all.filter((p) => Math.abs(p.by) >= LEAST), rest = all.filter((p) => !big.includes(p)), most = Math.max(...all.map((p) => Math.abs(p.by)), .05), up = big.find((p) => p.by > 0), down = big.find((p) => p.by < 0);
  return `<section class="reason">${head}<p>${LEAD[turn(was, now)]}。${up ? `いちばん上げたのは「${up.name}」` : ""}${up && down ? "、" : ""}${down ? `いちばん下げたのは「${down.name}」` : ""}${up || down ? "です。" : "どのデータも、ほとんど動かしていません。"}</p>
  ${big.length ? list(big, most) : ""}${rest.length ? `<p class="sub">${rest.map((p) => p.name).join("、")}は、ほとんど影響していません（1%未満）。</p>` : ""}
  <p class="sub">＋10%は、そのデータを見たことで、勝つ見込みが1.1倍になったという意味です。同じレースの馬の平均と比べた値です。AIが何に反応したかを示すもので、勝ち負けの原因とは限りません。</p>${more}</section>`;
}

// レースの中で、オッズと見方が大きく違う馬。上と下を2頭ずつまで
export function gapView(x) {
  const { b, hs, r } = x; if (!b.model) return "";
  const rows = hs.map((h, i) => ({ h, was: b.market[i], now: b.site[i], by: b.site[i] / b.market[i] - 1 })).filter((v) => Math.max(v.was, v.now) >= .03 && Math.abs(v.by) >= .05).sort((p, q) => q.by - p.by), pick = [...rows.filter((v) => v.by > 0).slice(0, 2), ...rows.filter((v) => v.by < 0).slice(-2)];
  const why = (v) => { const p = parts(v.h)?.find((q) => q.by * v.by > 0 && Math.abs(q.by) >= LEAST); return p ? `主に「${p.name}」` : ""; };
  return `<section class="gaps"><h2>オッズと見方が違う馬</h2>${pick.length ? `<p class="sub">${r.nar ? "単勝オッズだけの評価と、ほかの券種の売れ方も合わせた予想の差です。" : "オッズの評価と、過去の成績を合わせた予想の差です。"}馬を押すと${pick.every((v) => parts(v.h)) ? "理由を" : "詳しく"}見られます。</p><ul>${pick.map((v) => `<li><a href="${x.base}-h${v.h.no}">${cap(v.h)}<span class="name">${nm(v.h)}<small>${why(v)}</small></span><span class="n">${small(v.was)} → <b class="${v.by > 0 ? "plus" : "minus"}">${small(v.now)}</b></span></a></li>`).join("")}</ul>` : `<p class="sub">このレースでは、どの馬もオッズとほぼ同じ見方です。</p>`}<p><a href="#how">AIは何を見ているか</a></p></section>`;
}

// ---- ガイド。I は experiments/influence.py が測った数字（influence.json）-------------------------------
const lift = (v) => `${v < 0 ? "−" : ""}${Math.abs(effect(v) * 100).toFixed(1)}%`; // 勝った馬に付けた確率が、何%高くなったか
export function howView(I) {
  const total = Object.values(I.groups).reduce((s, g) => s + g.columns, 0), all = KINDS.map(([key, name, what]) => ({ name, what, ...I.groups[key] })).sort((a, b) => b.move - a.move), most = all[0].move, clear = all.filter((g) => g.ci[0] > 0).sort((a, b) => b.gain - a.gain), vague = all.filter((g) => !clear.includes(g));
  return `<div class="page how"><header><h1>AIは何を見て<wbr>予想しているか</h1><p class="intro">土台は単勝オッズです。AIは、過去のレースの成績を見て、オッズの評価を少しだけ直します。直す幅は、勝つ見込みが5%以上の馬の半分で${pct(I.shift[0])}以内です。</p></header>
  <div class="split"><div><section class="prose"><h2>予想ができるまで（中央競馬）</h2><ol>
    <li><b>オッズを確率に直す。</b><br>単勝オッズは、馬券を買う人みんなの評価で、いちばん大きな手がかりです。1番人気の馬は、${pct(I.hit.market)}のレースで勝ちます。</li>
    <li><b>過去の成績から、オッズの見落としを探す。</b><br>1頭につき約${Math.round(total / 10) * 10}項目を、同じレースの馬と比べます。その日より前のレースの結果だけを使います。</li>
    <li><b>見落としの分だけ、確率を上げ下げする。</b><br>例えばオッズの評価が10%の馬を1.1倍に見直すと、約11%になります。</li></ol></section>
  <section><h2>どのデータが、どれだけ影響するか</h2><p class="sub">${I.period[0].slice(0, 4)}年${+I.period[0].slice(5, 7)}月〜${I.period[1].slice(0, 4)}年${+I.period[1].slice(5, 7)}月の平地${I.races.toLocaleString("ja-JP")}レースを、それより前のレースだけで学んだAIに予想させ、確定したオッズと馬場で測りました。「動かす幅」は、そのデータを見ることで、1頭の勝つ見込みが平均で何%上か下に動くかです。</p>
  <ul class="kindlist">${all.map((g) => `<li><h3>${g.name}</h3><p class="wide"><i style="--v:${(g.move / most * 100).toFixed(1)}"></i>${n(`±${pct(g.move, 1)}`)}</p><p class="sub">${g.what}</p></li>`).join("")}</ul></section></div>
  <div><section class="prose"><h2>動かした結果、当たりやすくなったか</h2><p>勝った馬に付けた確率は、オッズだけの予想より平均で${lift(I.gain)}高くなりました。10%の馬なら${(10 * Math.exp(I.gain)).toFixed(1)}%になる差です（95%の範囲は${lift(I.gain_ci[0])}〜${lift(I.gain_ci[1])}）。良くなってはいますが、わずかです。</p>
  <p>${clear.length ? `内訳を見ると、上積みが見えたのは${clear.map((g) => `「${g.name}」（${lift(g.gain)}）`).join("、")}です。${vague.length ? `${vague.map((g) => `「${g.name}」`).join("、")}は、確率を動かしてはいますが、当たりやすくなったとまでは言えません。` : ""}10のまとまりを同時に見ているので、1つずつの差は目安です。` : "データごとに分けると差が小さく、どれが役に立ったとまでは言えません。"}</p>
  <p>予想の1番手が勝った割合は${pct(I.hit.model, 1)}、1番人気が勝った割合は${pct(I.hit.market, 1)}でした。この期間のレースは予想の改良にも使ったので、実際より良く見えている可能性があります。続けて買うと減ることは、<a href="#record">検証の結果</a>で確かめられます。</p></section>
  <section class="prose"><h2>AIが見ていないもの</h2><ul><li>馬体重とその増減、パドックでの様子</li><li>調教の内容</li><li>調教師や騎手のコメント。G1など大きなレースでは要点を読めるので、感じたことを「補正」で足せます</li><li>当日の天気と馬場。馬場は2日前までの開催から借り（なければ良）、天気は晴れとして計算します</li><li>同じ日の、前のレースの傾向</li></ul></section>
  <section class="prose"><h2>信じるか、自分で直すかの目安</h2><dl>
    <div><dt>理由に納得できるとき</dt><dd>そのままの予想を使います。馬のページの「この確率になった理由」で、何が上げ下げしたかを見られます。</dd></div>
    <div><dt>AIが見ていないことを知っているとき</dt><dd>自分で直す意味があります。馬・騎手・競馬場の「補正」で上げ下げするか、馬のページの「自分の勝率」に見込みを入れます。</dd></div>
    <div><dt>AIがもう見ていることで直したいとき</dt><dd>中央競馬では、近走の着順、この競馬場での着順、騎手などが、すでに予想に入っています。さらに足すと、同じ理由を二重に数えることになります。</dd></div></dl></section>
  <section class="prose"><h2>地方競馬は、オッズだけで予想します</h2><p>単勝に加えて、馬単・3連単・馬連・ワイド・3連複の売れ方を合わせて計算します。5年分の成績を足しても正確さはほとんど変わらなかったので、近走や騎手の成績は使っていません。</p><p><a href="#guide">買い方と計算のしかたを見る</a></p></section></div></div></div>`;
}
