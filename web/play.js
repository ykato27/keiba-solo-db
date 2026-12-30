// 「遊ぶ」と「はじめての方へ」のページ
import { esc, icon, n, load, store, monthDay, dayName, startOf, today } from "./util.js";
import { loadCards } from "./areas.js";
import { anniversary, next } from "./home.js";
import { answers, streak } from "./quiz.js";

const row = (name, text, link) => `<li><a href="${link}"><span><b>${name}</b><small>${text}</small></span>${icon("M9 5l7 7-7 7")}</a></li>`;
export async function playView() {
  const [list, race] = await Promise.all([load("classic").catch(() => []), next("race").catch(() => null)]), big = anniversary([...list]), fav = big && [...big.horses].sort((a, b) => a.odds - b.odds)[0], soon = race && race.list.filter((r) => r.horses.some((h) => h.odds)).sort((a, b) => (a.grade ?? "G9").localeCompare(b.grade ?? "G9") || b.no - a.no)[0], done = answers(today()).length, run = streak();
  return `<div class="page play"><h1>遊ぶ</h1><p class="sub">馬券とは関係ありません。</p>
  ${big ? `<section class="show"><a href="#classic-${big.id}-run"><img src="hero.webp" alt="" width="1600" height="640"><span><b>3Dシミュレーション</b><span>${n(big.date.slice(0, 4))}年の${esc(big.name)}の馬が走ります。結果は毎回変わります。</span></span><span class="btn">走らせる</span></a>${soon ? `<p><a href="#race-${soon.date}-${soon.id}-run">${monthDay(soon.date)}の${esc(soon.title || `${soon.course}${soon.no}R`)}で走らせる</a></p>` : ""}</section>` : ""}
  <ul class="games">${big ? row("1,000回走らせる", "どの馬が何回勝つか。雨や逃げの「もしも」も試せます。", `#classic-${big.id}-worlds`) + row("AIの実況席", "2人のAIの話を聞いて、1頭を応援します。", `#classic-${big.id}-booth`) + row("馬の着せ替え", "毛色や勝負服を選びます。", `#classic-${big.id}-d${fav.no}`) : ""}${row("予言の生中継", "1回だけのレースを、全員が同じ時刻に見ます。", "#oracle")}${row("腕だめし", done === 5 ? "今日の5問は解き終えました。" : done ? `${done + 1}問目から続けられます。` : `過去の5問か、これから走る5レースの1着を当てます。${run > 1 ? `${n(run)}日連続です。` : ""}`, "#quiz")}${row("名レース", "過去のG1を予想し、映像で答え合わせします。", "#classic")}${row("ファンファーレ集", "競馬場の曲を聞けます。", "#fanfare")}</ul></div>`;
}

const seen = store("start", { hide: false });
export const hideStart = () => seen.write({ hide: true });
export const startLine = () => (seen.read().hide ? "" : `<aside class="startline"><a href="#start"><span>はじめての方へ（予想の時刻と見かた）</span></a><button data-hide-start aria-label="「はじめての方へ」の案内を閉じる">閉じる</button></aside>`);
const STEPS = [["「買う」か「見送り」かを見る", "レースを開くと、いちばん上に出ます。多くのレースは見送りです。"], ["勝つ確率を見る", "確率の高い順に◎○▲△です。馬を押すと、理由が出ます。"], ["買うときは、予算を決める", "予算を選ぶと、買い目の例が出ます。馬券は、JRAなどの公式の窓口で買います。"]];
const WORDS = [["勝つ確率", "そのレースで1着になる見込みです。30%なら、同じ条件で10回走って3回ほど勝つ計算です。"], ["単勝とオッズ", "単勝は1着の馬を当てる馬券です。オッズは当たったときの倍率で、5.0なら100円が500円になります。"], ["見送り", "買わないという判定です。平均で戻る見込みの額が、決めた線に届かないときに出ます。"], ["中央と地方", "中央はJRAが主に土日に開く競馬、地方は大井や名古屋などで平日も開かれる競馬です。"], ["補正", "馬・騎手・競馬場を自分で上げ下げして、勝つ確率に反映する機能です。使わなくても予想は見られます。"]];
// いつ予想が出るか。時刻は docs/DEPLOY.md の毎日の更新（20:15、8:40、17:45）に、載り終わるまでの時間を足したもの
const TIMES = [["予想が出る", "前日の夜8時半ごろ", "当日、最初の発走の30分前から"], ["新しくなる", "当日の朝9時ごろと、発走の30分前から", "発走の30分前から"], ["結果が出る", "その日の夕方6時ごろ", "翌日の朝9時ごろ"]];
// 中央競馬の、今日からの予想がもう出ている日と、次に出る日時。next は、載せた最後の日より後の開催日
export function nextOut(ix, now = today(), hour = new Date().getHours()) {
  const on = (d) => `<span class="nb">${dayName(d)}</span>`, have = (ix?.days ?? []).map((d) => d.date).filter((d) => d >= now).sort(), wait = (ix?.next ?? []).filter((d) => d >= now && !have.includes(d)).sort()[0], eve = wait && new Date(new Date(`${wait}T12:00`) - 864e5).toLocaleDateString("sv-SE");
  const late = wait && (wait === now || (eve === now && hour > 20)); // 出る時刻を過ぎている
  return [have.length && `${have.map((d) => `<a href="#race-${d}">${on(d)}</a>`).join("と")}の中央競馬の予想は、もう出ています。`, wait && (late ? `${on(wait)}の中央競馬の予想は、まだ入っていません。` : `${on(wait)}の中央競馬の予想は、${eve === now ? "今夜" : `${on(eve)}の夜`}8時半ごろに出ます。`)].filter(Boolean);
}
// 地方競馬の、今日の予想が出始める時刻。cards は今日の全レース
export function localOut(cards, now = new Date()) {
  const at = cards.map((r) => startOf(r).getTime()); if (!at.length || Math.max(...at) < now) return []; const from = new Date(Math.min(...at) - 18e5);
  return [from > now ? `今日の地方競馬の予想は、<span class="nb">${from.getHours()}時${from.getMinutes() ? `${from.getMinutes()}分` : ""}ごろ</span>から順に出ます。` : `今日の<a href="#nar-${cards[0].date}">地方競馬の予想</a>は、順に出ています。`];
}
export async function startLoad() { const [ix, cards] = await Promise.all([load("index").catch(() => null), loadCards("nar", today()).catch(() => [])]); return startView([...nextOut(ix), ...localOut(cards)]); }
export const startView = (news = []) => `<div class="page"><h1>ガイドライン</h1>
  <section class="when"><h2>いつ予想が出るか</h2>${news.map((v) => `<p>${v}</p>`).join("")}<table class="data"><thead><tr><th></th><th>中央競馬<small>主に土日</small></th><th>地方競馬<small>平日も</small></th></tr></thead><tbody>${TIMES.map(([a, ...v]) => `<tr><th scope="row">${a}</th>${v.map((t) => `<td><p>${t}</p></td>`).join("")}</tr>`).join("")}</tbody></table></section>
  <div class="split"><div><section class="prose"><h2>予想の見かた</h2><ol>${STEPS.map(([a, b]) => `<li><b>${a}</b><br>${b}</li>`).join("")}</ol><p>予想どおりに買い続けても、過去5,784レースでは<a href="#record">お金が減りました</a>。</p><p><a class="btn" href="#race">レースを選ぶ</a></p></section></div><div><section><h2>よく出る言葉</h2>${WORDS.map(([a, b]) => `<details class="fold"><summary>${a}</summary><p class="sub">${b}</p></details>`).join("")}</section></div></div>
  <section><h2>もっと詳しく</h2><ul class="games">${row("AIは何を見ているか", "予想の作り方と、AIが見ていないもの。", "#how")}${row("予想の実績", "続けて買うと、いくら戻ったか。", "#record")}${row("買い方と用語", "券種の違いと、計算のしかた。", "#guide")}</ul></section></div>`;
