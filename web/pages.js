import { NAME, RATE } from "./plan.js";
import { esc, pct, yen, spent } from "./util.js";

// 発走前に決めた「買い・見送り」の、紙の上の成績（scripts/forward.mjs）
const trialView = (F, name) => (F?.races ? `<section><h2>発走前の判定の成績（${name}）</h2><p class="sub">${F.since.replaceAll("-", "/")}から${yen(F.races)}レースを、発走の5分前のオッズで判定し、100円ずつ買ったものとして採点しました。</p>
  ${F.bets ? `<dl class="key3"><div><dt>買い</dt><dd class="n">${yen(F.bets)}点</dd></div><div><dt>的中</dt><dd class="n">${yen(F.hits)}点</dd></div><div><dt>回収率</dt><dd class="n">${pct(F.back / F.stake, 1)}</dd></div></dl>` : `<p>すべて見送りでした。</p>`}
  <p class="sub" style="margin-top:8px">${F.ready ? "点数がたまったので、次の検証に進みます。この数字だけで、勝てる買い方だとは言えません。" : "勝てる買い方かどうかは、まだ分かりません。数千点たまるまで、判断できない見込みです。"}</p></section>` : "");

export const recordView = (R, F) => `<div class="page"><h1>どの買い方も、<wbr>続けると減りました</h1>
  <p class="sub">${R.period[0]}〜${R.period[1]}の平地${yen(R.races)}レースすべてで、${yen(R.budget)}円ずつ「ねらう倍率に合わせた買い目」を買った場合を、実際の払戻で計算しました。予想は、それぞれのレースより前の成績だけで作っています。印や自分の勝率は入れていません。確定オッズを使っているため、実際に買うときより少し有利な条件です。</p>
  <div class="split"><div><section><h2>使った金額のうち、戻ってきた割合</h2><p class="sub">丸が回収率、横線が95%の範囲です。100%を超えると利益が出ます。</p><div data-chart></div></section></div><div>
  <section><h2>予想が「割安」と見た馬券だけを買うと</h2><p class="sub">期待値が100%以上と出た組み合わせだけを、100円ずつ買った場合です。いちばん良い単勝でも、100%には届きませんでした。</p><div data-value></div></section>
  <section><h2>確率の見込みは合っていたか</h2><p class="sub">ねらった倍率に届いた割合を、買う前の見込みと比べました。</p><div class="scroll"><table class="data"><thead><tr><th>ねらい</th><th class="right">見込み</th><th class="right">実際</th><th class="right">当たった割合</th></tr></thead><tbody>${R.rows.map((o) => `<tr><td>${o.aim === 1 ? "元を取る" : `${o.aim}倍以上`}${o.cover ? "＋押さえ" : ""}</td><td class="right n">${pct(o.est.aimed, 1)}</td><td class="right n">${pct(o.aimed, 1)}</td><td class="right n">${pct(o.hit, 1)}</td></tr>`).join("")}</tbody></table></div></section></div></div>
  <div class="split"><div>${trialView(F, "中央")}</div><div>${trialView(F?.nar, "地方")}</div></div>
  <section class="prose"><h2>この数字の読み方</h2><p>過去の成績を加えた予想は、オッズだけの予想より少し正確でした。同じ10通りの買い方をオッズだけの予想で試すと76.0〜83.7%で、どの買い方でも今の予想の方が上です。それでも、馬券は売上の20〜30%が引かれてから払い戻されるため、その分を取り返すところまでは届いていません。</p><p>予想の改良では、この期間のレースを何度も使っています。そのため、実際の力より良く見えている可能性があります。</p></section></div>`;

export function moneyView(w) {
  const used = spent(w), rate = w.limit ? used / w.limit : 1, stake = w.bets.reduce((a, b) => a + b.stake, 0), back = w.bets.reduce((a, b) => a + b.back, 0);
  return `<div class="page"><div class="split"><div><h1>今月の残り<span class="n big">${yen(Math.max(0, w.limit - used))}円</span></h1><div class="meter ${rate >= 1 ? "over" : ""}"><i style="width:${Math.min(100, rate * 100)}%"></i></div><p class="sub">上限${yen(w.limit)}円のうち、${yen(used)}円を使いました。</p>
  <form class="form" id="limit"><label>1か月の上限（円）<input name="limit" type="number" inputmode="numeric" min="0" step="100" value="${w.limit}" required></label><button class="btn line small">上限を変える</button></form></div>
  <section><h2>買った記録</h2>${w.bets.length ? `<p class="sub">合計で${yen(stake)}円を使い、${yen(back)}円が戻りました。差は${back >= stake ? "+" : "−"}${yen(Math.abs(back - stake))}円、回収率は${pct(stake ? back / stake : 0)}です。</p><table class="data"><thead><tr><th>内容</th><th class="right">購入</th><th class="right">払戻</th><th></th></tr></thead><tbody>${w.bets.map((b, i) => `<tr><td>${esc(b.memo)}<br><span class="sub">${esc(b.on.slice(5).replace("-", "/"))}</span></td><td class="right n">${yen(b.stake)}</td><td class="right"><input type="number" inputmode="numeric" min="0" step="10" value="${b.back}" style="width:84px" data-back="${i}" aria-label="${esc(b.memo)}の払戻額"></td><td class="right"><button class="btn line small" data-del="${i}">消す</button></td></tr>`).join("")}</tbody></table>` : `<p class="sub">まだ記録がありません。「買い目」の画面から記録できます。</p>`}<p class="sub">記録はこの端末の中だけに保存されます。</p></section></div></div>`;
}

export const what = { win: "1着の馬", place: "3着以内の馬（7頭以下は2着以内）", quinella: "1着と2着の組み合わせ", wide: "3着以内に入る2頭", exacta: "1着と2着を順番どおり", trio: "1〜3着の組み合わせ", trifecta: "1〜3着を順番どおり" };
const words = [["軸と相手", "いちばん信頼する馬を軸、組み合わせる馬を相手と呼びます。軸が外れると、流した買い目はすべて外れます。"], ["本線と押さえ", "本線は利益をねらう買い目、押さえは元を取るための買い目です。押さえを付けるときは、本線を2頭以上の組み合わせから選びます。外れは減りますが、大きく戻る確率も下がります。"], ["流し・ボックス・フォーメーション", "流しは軸から相手へ、ボックスは選んだ馬どうしをすべて、フォーメーションは着順や列ごとに馬を決めて買います。軸に自信があれば流し、決めきれなければボックスが向いています。"], ["トリガミ", "当たっても、払戻が使った金額を下回ることです。点数を増やしすぎると起こります。"], ["合成オッズ", "複数の点を、どれが当たっても同じ払戻になるように買ったときの、全体のオッズです。5点で合成4.0倍なら、4.0倍の1点を買うのと同じ見返りです。"], ["期待値", "使った金額のうち、平均して戻る割合です。当たる確率×オッズで計算し、100%を超える買い目だけが、続けて得になります。"]];
export const guideView = () => `<div class="page"><h1>買い方の考え方</h1>
  <div class="split"><div><section class="prose"><h2>決める順番</h2><ol><li><b>どの馬が来るか。</b>「出馬表」で近走や距離の成績を比べ、印を付けます。</li><li><b>どれくらい来るか。</b>自信のある馬だけ、自分の勝率を入れます。オッズの勝率より高いと思う馬が、買う理由になります。</li><li><b>何倍をねらうか。</b>倍率を上げるほど、当たる回数は減ります。</li><li><b>どの券種で買うか。</b>「おすすめ」が全券種を比べます。自分で決めたいときは「自分で組む」を使います。</li><li><b>発走の前に確かめる。</b>実際のオッズを入れ、期待値とトリガミを見ます。</li></ol></section>
  <section class="prose"><h2>計算のしかた</h2><p>勝つ確率は、単勝オッズの評価を出発点に、過去の成績から見たずれを足して計算します。近走の速さ、相手の強さ、騎手や調教師の力、ラップの形、馬場の偏りなどを使っています。2023年の名レースには予想がないので、オッズだけで計算します。</p><p>地方競馬の勝つ確率は、単勝・馬単・3連単・馬連・ワイド・3連複の売れ方を合わせて計算します。過去の成績を足しても、正確さはほとんど変わらなかったので使っていません。</p><p>自分の勝率を入れた馬はその値を使い、残りの馬で残りの確率を分けます。</p><p>中央競馬の単勝以外の配当は推定です。過去の実際の配当は推定から上下に20〜30%ほどばらついたので、確率にはそのばらつきも入れています。地方競馬は、発走の30分前から実際のオッズを使います。</p><p>馬体重、調教、各馬の上がり3ハロンは、いまのデータの取得元にないため表示していません。</p></section></div>
  <div><section><h2>用語</h2><dl class="prose" style="margin-top:12px">${words.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join("")}</dl></section>
  <section><h2>券種と払戻率</h2><p class="sub">払戻率は、売上のうち当たった人に戻る割合です。中央競馬の値で、地方競馬は競馬場ごとに少し違います。</p><table class="data"><thead><tr><th>券種</th><th>当たる条件</th><th class="right">払戻率</th></tr></thead><tbody>${Object.keys(RATE).map((t) => `<tr><td><b>${NAME[t]}</b></td><td>${what[t]}</td><td class="right n">${pct(RATE[t], 1)}</td></tr>`).join("")}</tbody></table><p class="sub" style="margin-top:8px">枠連とWIN5は扱っていません。</p></section></div></div></div>`;
