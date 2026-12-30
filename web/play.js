// 「遊ぶ」と「はじめての方へ」。サイトを「本気で予想」と「遊び」の2つに分け、いまどちらにいるかを同じ形の札で示す
import { esc, n, load, store, monthDay, today } from "./util.js";
import { anniversary, next } from "./home.js";
import { answers, streak } from "./quiz.js";

const tile = (id, name, text, link, button, more = "") => `<section class="game" id="${id}"><h2>${name}</h2><p>${text}</p><p class="row"><a class="btn line" href="${link}">${button}</a>${more}</p></section>`;
export async function playView() {
  const [list, race] = await Promise.all([load("classic").catch(() => []), next("race").catch(() => null)]), big = anniversary([...list]), fav = big && [...big.horses].sort((a, b) => a.odds - b.odds)[0], soon = race && [...race.list].sort((a, b) => (a.grade ?? "G9").localeCompare(b.grade ?? "G9") || b.no - a.no)[0], done = answers(today()).length, run = streak();
  return `<div class="page play"><header><h1>遊ぶ</h1><p class="intro">馬券とは関係なく楽しむ場所です。ここで何をしても、サイトの予想は変わりません。</p></header>
  ${big ? `<section class="show"><a class="hero" href="#classic-${big.id}-run"><img src="hero.webp" alt="" width="1600" height="640"><span><b>3Dシミュレーション</b><span class="btn">走らせてみる</span></span></a>
  <p>実在の競馬場を、3Dの馬が走ります。勝つ確率の高い馬ほど勝ちやすく、結果は走らせるたびに変わります。実際の結果を当てるものではありません。</p><p class="sub">走るのは、${n(big.date.slice(0, 4))}年の${esc(big.name)}の出走馬です。${soon ? `<a href="#race-${soon.date}-${soon.id}-run">${monthDay(soon.date)}の${esc(soon.title || `${soon.course}${soon.no}R`)}で走らせる</a>こともできます。` : ""}</p></section>` : ""}
  <div class="games">${big ? tile("thousand", "1,000回走らせる", "同じレースを1,000回走らせ、勝った馬ごとに玉を積みます。雨が降ったら、逃げたら、も試せます。", `#classic-${big.id}-worlds`, "走らせてみる") + tile("dress", "馬の着せ替え", "毛色、メンコ、勝負服などを選び、その姿のまま3Dで走らせます。", `#classic-${big.id}-d${fav.no}`, "着せ替える") : ""}
  ${tile("daily", "腕だめし", `馬名を隠した過去の5レースで、1着の馬を当てます。問題は毎日変わります。${run > 1 ? `いま${n(run)}日連続です。` : ""}`, "#quiz", done === 5 ? "今日の結果を見る" : done ? `${done + 1}問目から続ける` : "今日の5問を解く", `<a href="#duel">これから走るレースで挑む</a>`)}
  ${tile("great", "名レース", "過去のG1を予想してから、公式の映像と実際の払戻で答え合わせをします。", "#classic", "レースを選ぶ")}
  ${tile("tunes", "ファンファーレ集", "中央と地方の競馬場で流れる曲を、選んで聞けます。", "#fanfare", "曲を選ぶ")}</div></div>`;
}

const seen = store("start", { hide: false });
export const hideStart = () => seen.write({ hide: true });
export const startLine = () => (seen.read().hide ? "" : `<aside class="startline"><p><b>はじめての方へ</b>予想の見かたと、言葉の意味を1ページにまとめました。</p><p class="row"><a href="#start">使い方を見る</a><button data-hide-start>閉じる</button></p></aside>`);
const STEPS = [["「予想」でレースを選ぶ", "中央か地方、日付、競馬場の順に選びます。いま予想が出ているのは、出走馬とオッズが入ったレースです。"], ["「買う」か「見送り」かを見る", "レースを開くと、いちばん上に判定が出ます。見込みのある馬がいないレースは「見送り」です。多くのレースは見送りになります。"], ["勝つ確率を見る", "出走馬は、勝つ確率の高い順に並びます。◎○▲△は、サイトの予想の順番です。"], ["買うときは、予算を決める", "ねらう倍率と予算を選ぶと、買い目の例が出ます。馬券はここでは買えません。JRAなどの公式の窓口で買います。"]];
const WORDS = [["勝つ確率", "そのレースで1着になる見込みです。30%なら、同じ条件で10回走って3回ほど勝つ計算です。"], ["単勝・オッズ", "単勝は1着の馬を当てる馬券です。オッズは当たったときの倍率で、5.0なら100円が500円になります。"], ["見送り", "買わないという判定です。平均して戻る見込みの額が、決めた線に届かないときに出ます。"], ["中央・地方", "中央はJRAが主に土日に開く競馬、地方は大井や名古屋などで平日も開かれる競馬です。"], ["補正", "自分の考えで、馬や騎手の評価を上げ下げする機能です。使わなくても予想は見られます。"]];
export const startView = () => `<div class="page"><header><h1>はじめての方へ</h1><p class="intro">このサイトでできることは2つです。どちらから始めてもかまいません。</p></header>
  <div class="two2"><section><h2>本気で予想</h2><p>これから走る本物のレースについて、勝つ確率と、買うか見送るかを見ます。</p><p><a class="btn" href="#race">レースを選ぶ</a></p></section><section><h2>シミュレーションなどで遊ぶ</h2><p>3Dで馬を走らせたり、過去のレースで腕だめしをしたりします。お金は使いません。</p><p><a class="btn line" href="#play">遊びを選ぶ</a></p></section></div>
  <div class="split"><div><section class="prose"><h2>予想の見かた</h2><ol>${STEPS.map(([a, b]) => `<li><b>${a}</b><br>${b}</li>`).join("")}</ol></section></div><div><section><h2>よく出る言葉</h2><dl class="prose words">${WORDS.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join("")}</dl><p><a href="#guide">券種と計算のしかたを詳しく見る</a></p></section></div></div>
  <section class="truth"><h2>予想は利益を約束しません</h2><p>過去5,784レースで試すと、どの買い方も、続けると使った金額より減りました。余裕のある金額で楽しんでください。<a href="#record">検証の結果を見る</a></p></section></div>`;
