// 「遊ぶ」と「はじめての方へ」のページ
import { esc, icon, n, load, store, monthDay, today } from "./util.js";
import { anniversary, next } from "./home.js";
import { answers, streak } from "./quiz.js";

const row = (name, text, link) => `<li><a href="${link}"><span><b>${name}</b><small>${text}</small></span>${icon("M9 5l7 7-7 7")}</a></li>`;
export async function playView() {
  const [list, race] = await Promise.all([load("classic").catch(() => []), next("race").catch(() => null)]), big = anniversary([...list]), fav = big && [...big.horses].sort((a, b) => a.odds - b.odds)[0], soon = race && race.list.filter((r) => r.horses.some((h) => h.odds)).sort((a, b) => (a.grade ?? "G9").localeCompare(b.grade ?? "G9") || b.no - a.no)[0], done = answers(today()).length, run = streak();
  return `<div class="page play"><h1>遊ぶ</h1><p class="sub">馬券とは関係ありません。ここで何をしても、サイトの予想は変わりません。</p>
  ${big ? `<section class="show"><a href="#classic-${big.id}-run"><img src="hero.webp" alt="" width="1600" height="640"><span><b>3Dシミュレーション</b><span>${n(big.date.slice(0, 4))}年の${esc(big.name)}の馬が走ります。勝つ確率の高い馬ほど勝ちやすく、結果は毎回変わります。</span></span><span class="btn">走らせる</span></a>${soon ? `<p><a href="#race-${soon.date}-${soon.id}-run">${monthDay(soon.date)}の${esc(soon.title || `${soon.course}${soon.no}R`)}で走らせる</a></p>` : ""}</section>` : ""}
  <ul class="games">${big ? row("1,000回走らせる", "同じレースを1,000回走らせ、勝った馬ごとに玉を積みます。雨や逃げの「もしも」も試せます。", `#classic-${big.id}-worlds`) + row("AIの実況席", "堅実派と穴ねらい、2人のAIの話を聞いて1頭を選び、実況つきで走らせます。", `#classic-${big.id}-booth`) + row("馬の着せ替え", "毛色や勝負服を選び、その姿で走らせます。", `#classic-${big.id}-d${fav.no}`) : ""}${row("予言の生中継", "AIが1回だけ走らせるレースを、全員が同じ時刻に見ます。あとで本物の結果と比べます。", "#oracle")}${row("腕だめし", done === 5 ? "今日の5問は解き終えました。" : done ? `${done + 1}問目から続けられます。` : `過去の5レースで、1着の馬を当てます。毎日変わります。${run > 1 ? `${n(run)}日連続です。` : ""}`, "#quiz")}${row("名レース", "過去のG1を予想して、公式の映像で答え合わせをします。", "#classic")}${row("ファンファーレ集", "競馬場で流れる曲を聞けます。", "#fanfare")}</ul></div>`;
}

const seen = store("start", { hide: false });
export const hideStart = () => seen.write({ hide: true });
export const startLine = () => (seen.read().hide ? "" : `<aside class="startline"><a href="#start">はじめての方へ</a><button data-hide-start aria-label="「はじめての方へ」の案内を閉じる">閉じる</button></aside>`);
const STEPS = [["「買う」か「見送り」かを見る", "レースを開くと、いちばん上に判定が出ます。見込みのある馬がいないレースは「見送り」です。多くのレースは見送りになります。"], ["勝つ確率を見る", "出走馬は、勝つ確率の高い順に並びます。◎○▲△は、サイトの予想の順番です。馬を押すと、その確率になった理由が出ます。"], ["買うときは、予算を決める", "ねらう倍率と予算を選ぶと、買い目の例が出ます。馬券はここでは買えません。JRAなどの公式の窓口で買います。"]];
const WORDS = [["勝つ確率", "そのレースで1着になる見込みです。30%なら、同じ条件で10回走って3回ほど勝つ計算です。"], ["単勝とオッズ", "単勝は1着の馬を当てる馬券です。オッズは当たったときの倍率で、5.0なら100円が500円になります。"], ["見送り", "買わないという判定です。平均して戻る見込みの額が、決めた線に届かないときに出ます。"], ["中央と地方", "中央はJRAが主に土日に開く競馬、地方は大井や名古屋などで平日も開かれる競馬です。"], ["補正", "馬・騎手・競馬場について、サイトの予想より上か下かを自分で選び、勝つ確率に反映する機能です。使わなくても予想は見られます。"]];
export const startView = () => `<div class="page"><h1>はじめての方へ</h1><p class="sub">「予想」の見かたです。「遊ぶ」は、説明を読まなくても始められます。</p>
  <div class="split"><div><section class="prose"><h2>予想の見かた</h2><ol>${STEPS.map(([a, b]) => `<li><b>${a}</b><br>${b}</li>`).join("")}</ol><p>予想どおりに買い続けても、過去5,784レースでは使った金額より減りました。<a href="#record">検証の結果を見る</a></p><p><a class="btn" href="#race">レースを選ぶ</a></p></section></div><div><section><h2>よく出る言葉</h2><dl class="prose words">${WORDS.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join("")}</dl><p><a href="#how">AIは何を見て予想しているか</a></p><p><a href="#guide">券種と計算のしかたを詳しく見る</a></p></section></div></div></div>`;
