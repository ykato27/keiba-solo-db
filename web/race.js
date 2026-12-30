// レース1つの画面。見出しと切り替えを出し、選んだ表示を中に入れる
import { areaOf } from "./areas.js";
import { callOf, verdict, outcome, autoView } from "./advice.js";
import { buildView } from "./build.js";
import { cardView, horseView, entryList, oddsForm, sideHorses } from "./card.js";
import { duel, filmButton } from "./classic.js";
import { dressView } from "./dress.js";
import { keptLine } from "./ledger.js";
import { paperBox } from "./paper.js";
import { runView, foretold } from "./live.js";
import { worldsView } from "./worlds.js";
import { boothView } from "./booth.js";
import { ended, soon, tunable } from "./odds.js";
import { tuneView } from "./tune.js";
import { voiceView } from "./voices.js";
import { gapView } from "./why.js";
import { sheetView } from "./data.js";
import { esc, n, icon, monthDay, slash, startOf, toPlay } from "./util.js";

// いま出ている予想が、いつのオッズと馬場で計算した値か
const NEXT = "発走の30分前から更新します。";
function basis({ r, m, now }) {
  if (!soon(r) && m.odds) return "あなたが入れたオッズで計算した値です。"; // 終わったあとに直しても、サイトの予想だったようには見せない
  if (!soon(r)) return r.nar ? `発走前の最後のオッズ${r.last?.share ? "（単勝とほかの券種）" : "（単勝）"}で計算した値です。近走や騎手の成績と、結果は使っていません。` : r.early ? "発走前に出した予想に、確定オッズを当てはめた値です。着順は使わず、競走中止・失格の馬は除いています。" : "前日までの成績と確定オッズから、レースのあとに計算した値です。着順は使わず、競走中止・失格の馬は除いています。";
  const odds = m.odds ? "オッズは、あなたが入れた値です。" : `オッズは${now ? "今日" : `${slash(r.asOfDay)} `}${esc(now?.asOf || r.asOf)}時点です。`, started = startOf(r) < new Date();
  if (r.nar) return "予想はオッズだけで計算し、近走や騎手の成績は使っていません。" + (started ? `発走時刻を過ぎました。結果は翌日の朝に入ります。${odds}` : `${odds}${NEXT}`);
  return `${started ? `発走時刻を過ぎました。結果はまだ取り込んでいません。${odds}` : `${odds}${now ? "" : NEXT}`}馬場は${r.goingFrom ? `${slash(r.goingFrom)}と同じ${esc(r.going)}` : "良"}、天気は晴れとしています。`;
}
const PANEL = { auto: forecast, build: buildView, card: cardView, data: sheetView, voice: voiceView, tune: (x) => tuneView(x, tunable(x.r), keptLine(x.r)), run: runView, worlds: worldsView, booth: boothView, d: dressView, h: horseView };
const panel = (x, view) => (PANEL[view] ?? PANEL[view[0]])(x, +view.slice(1));
function forecast(x) {
  const judge = x.r.video || ended(x.r) ? null : verdict(x), front = (outcome(x) || judge?.html || "") + (x.r.film && !x.r.video ? `<div class="onefilm">${filmButton(x.r.film, `${x.r.course}${x.r.no}R`)}</div>` : "") + (x.r.video ? "" : paperBox(x, callOf(x)));
  const say = x.voice ? `<p class="voiceline"><a href="${x.base}-voice">調教師と騎手のコメント（${x.voice.said.size}頭）</a></p>` : "";
  return `${say}<div class="cols">${front ? `<div class="c1">${front}</div>` : ""}<div class="c2">${sideHorses(x)}</div><div class="c3">${gapView(x)}${autoView(x, judge)}</div></div>`;
}

// view は、URLの最後に付く表示の名前。h と d のあとの数字は馬番
export function raceView(x, view = "auto", message = "") {
  if (/^tune\d/.test(view)) { x.tuning = +view.slice(4); view = "tune"; } // 馬番を付けると、その馬を開いて見せる
  const { r, day, hs, b } = x, tab = /^h\d/.test(view) ? "card" : /^d\d/.test(view) ? "run" : view;
  const near = x.mates ?? [], at = near.indexOf(r), keep = ["card", "data", "build", "tune", "run"].includes(view) ? `-${view}` : "", hop = (q, label, d) => (q ? `<a href="#${areaOf(r)}-${day.date}-${q.id}${keep === "-tune" && !tunable(q) ? "" : keep}" aria-label="${label} ${esc(q.course)}${q.no}R">${icon(d)}</a>` : `<span aria-hidden="true">${icon(d)}</span>`);
  const hops = near.length > 1 ? `<div class="step hops">${hop(near[at - 1], "前のレース", "M15 5l-7 7 7 7")}<b class="n">${r.no}R</b>${hop(near[at + 1], "次のレース", "M9 5l7 7-7 7")}</div>` : ""; // 狭い画面では一覧が出ないので、同じ競馬場の前後へ直接移れるようにする
  const head = `<div class="topline">${r.video && tab === "run" ? toPlay : `<a class="back" href="${r.video ? "#classic" : `#${areaOf(r)}-${day.date}`}">${icon("M15 5l-7 7 7 7")}${r.video ? "名レース一覧" : "レース一覧"}</a>`}${hops}</div><h1>${r.video ? `${n(r.date.slice(0, 4))} ${esc(r.name)}` : `${esc(r.course)}${n(r.no)}R${r.title && !r.nar ? `　${esc(r.title)}` : ""}`}</h1><p class="sub">${r.video ? `${monthDay(r.date)} ${esc(r.course)}　` : ""}${esc(r.time)}発走　${r.surface}${r.distance}m　${r.asOf ? `${esc(r.going)}（見込み）` : esc(r.going)}　${hs.length || r.horses.length}頭${r.title && r.nar ? `　${esc(r.title)}` : ""}</p>`;
  if (!b) return `${head}${r.nar && r.horses.length > 4 ? `<p class="sub ended">${!soon(r) ? "このレースのオッズは残っていません。" : startOf(r) < new Date() ? "発走時刻を過ぎました。結果は翌日の朝に入ります。" : "オッズはまだ入っていません。最初のレースの30分前ごろから入ります。"}</p>${entryList(x)}` : `<p class="empty">出走馬が5頭より少ないため、買い目を計算できません。</p>${oddsForm(x)}`}`;
  const mine = Object.keys(x.m.mine).length, quiet = r.video || ["card", "data", "run", "worlds", "booth", "tune", "voice"].includes(tab); // quiet は、オッズの説明を出さない表示
  const body = panel(x, view); // 映像との勝負（duel）は、ここで決まる買い目 x.tickets を読むので、先に作る
  const scene = r.video && ["auto", "build"].includes(view) ? `<div id="real">${duel(x)}</div>` : "";
  const sim = ["run", "worlds", "booth"].includes(tab) && !r.nar, link = (name, h, on) => `<a href="${x.base}${h}" ${on ? 'aria-current="page"' : ""}>${name}</a>`;
  // いちばん上で「予想」と「シミュレーション」を分ける。地方には3Dがないので、分けずに出す
  const side = r.nar ? "" : `<nav class="seg sides" aria-label="予想とシミュレーションの切り替え">${link(r.video ? "予想して答え合わせ" : "本気で予想", "", !sim)}${link("シミュレーション", "-run", sim)}</nav>`;
  const note = r.video && !sim ? `<p class="sub">予想してから、映像で答え合わせします。</p>` : "";
  const views = sim ? `<nav class="views" aria-label="シミュレーションの表示">${link("3Dで走らせる", "-run", tab === "run")}${link("1,000回走らせる", "-worlds", tab === "worlds")}${link("AIの実況席", "-booth", tab === "booth")}</nav>` : `<nav class="views" aria-label="予想の表示">${[["auto", "サイトの予想", ""], ["card", "出馬表", "-card"], ...(r.nar || r.video ? [] : [["data", "データ", "-data"]]), ...(x.voice ? [["voice", "コメント", "-voice"]] : []), ...(tunable(r) ? [["tune", "補正", "-tune"]] : []), ["build", "買い目を組む", "-build"]].map(([k, name, h]) => link(name, h, k === tab)).join("")}</nav>`;
  return `${head}${side}${note}${views}
  ${quiet ? "" : `<p class="sub ended">${basis(x)}</p>`}<p class="note" role="status">${message}</p>${tab === "run" && foretold(r.id) ? "" : x.over ? `<p class="bad" style="margin-bottom:12px">自分の勝率の合計が100%以上になっているため、入れた勝率を使わずに計算しています。</p>` : mine ? `<p class="sub mineon">自分の勝率を${mine}頭に入れて計算しています。<button class="btn line small" data-unmine>入れた勝率を消す</button></p>` : ""}${b.start !== b.site && tab !== "tune" && !(tab === "run" && foretold(r.id)) ? `<p class="sub mineon">自分の補正を入れて計算しています。<a href="${x.base}-tune">補正を見る</a></p>` : ""}${scene}${body}`;
}
