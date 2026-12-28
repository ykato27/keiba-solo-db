// 「今日」と「マイページ」。開いて最初に、今日できることと、推し馬の予定を見せる。
import { esc, n, cap, pct, yen, load, store, today, nm, kanaOf, spent } from "./util.js";
import { answers, streak, sets, tally, label } from "./quiz.js";
import { fans, fanRow, outings } from "./fans.js";
import { saved } from "./dress.js";

const week = (d) => "日月火水木金土"[new Date(`${d}T00:00`).getDay()], dayOf = (d) => `${+d.slice(5, 7)}月${+d.slice(8)}日（${week(d)}）`, at = (r) => new Date(`${r.date}T${r.time.padStart(5, "0")}`);
// レース1つ分の行。中心に見る馬は、このサイトの予想がいちばん高い馬
const raceRow = (r, area, pick) => `<li><a href="#${area}-${r.date}-${r.id}"><span class="n t">${esc(r.time)}</span><span class="what"><b>${esc(r.course)}${n(r.no)}R</b><small>${r.title ? `${esc(r.title)}　` : ""}${r.surface}${r.distance}m　${r.horses.length}頭</small></span>${pick ? `<span class="who">${cap(pick.h)}<span>${nm(pick.h)}<small class="n">${pct(pick.p)}</small></span></span>` : ""}</a></li>`;
async function board(area, day, context, count) { // これから走るレースを、早い順に。中央は大きなレースを優先する
  const pre = area === "nar" ? "nar-" : "", [cards, info, R] = await Promise.all([load(`${area === "nar" ? "nar-" : "day-"}${day.date}`), load(`${pre}horses-${day.date}`), area === "nar" ? fetch("nar.json").then((q) => q.json()) : load("record").then((v) => v.cal)]);
  const now = new Date(), next = cards.filter((r) => at(r) > now && r.horses.length > 4).sort((a, b) => at(a) - at(b)), list = area === "race" && day.date !== today() ? [...next].filter((r) => r.grade || r.no > 9).sort((a, b) => (a.grade ?? "G9").localeCompare(b.grade ?? "G9") || b.no - a.no || at(a) - at(b)).slice(0, count) : next.slice(0, count);
  return { left: next.length, rows: list.map((r) => { const x = context(r, day, R, info), i = x.b ? x.b.p.indexOf(Math.max(...x.b.p)) : -1; return raceRow(r, area, i >= 0 ? { h: x.hs[i], p: x.b.p[i] } : null); }) };
}
const races = (title, sub, b, href, more) => `<section><h2>${title}</h2><p class="sub">${sub}</p><ol class="up">${b.rows.join("")}</ol><p><a class="sub" href="${href}">${more}</a></p></section>`;
// 終わった開催日の、主なレースの勝ち馬と、このサイトがいちばん高く見た馬の着順
async function results(day, context) {
  const [cards, info, R] = await Promise.all([load(`day-${day.date}`), load(`horses-${day.date}`), load("record")]), list = cards.filter((r) => r.grade || r.no === 11 || r.no === 12).sort((a, b) => (a.grade ?? "G9").localeCompare(b.grade ?? "G9") || a.no - b.no).slice(0, 5);
  return `<section><h2>${dayOf(day.date)}の主なレース</h2><ol class="up done">${list.map((r) => { const x = context(r, day, R.cal, info), w = x.hs.find((h) => h.finish === 1), i = x.b ? x.b.p.indexOf(Math.max(...x.b.p)) : -1; return w ? `<li><a href="#race-${r.date}-${r.id}"><span class="what"><b>${r.title ? esc(r.title) : `${esc(r.course)}${n(r.no)}R`}</b><small>${r.title ? `${esc(r.course)} ` : ""}${r.surface}${r.distance}m</small></span><span class="who">${cap(w)}<span>${nm(w)}<small>1着　${w.odds.toFixed(1)}倍</small></span></span><small>${i >= 0 ? `予想の1番手は${x.hs[i].finish}着` : ""}</small></a></li>` : ""; }).join("")}</ol><p><a class="sub" href="#race-${day.date}">この日の全レースを見る</a></p></section>`;
}
async function running(context) {
  const now = today(), [ix, nar] = await Promise.all([load("index").catch(() => ({ days: [] })), load("nar-index").catch(() => ({ days: [] }))]), jra = ix.days.filter((d) => d.date >= now).at(-1), local = nar.days.filter((d) => d.date >= now).at(-1), out = [];
  if (jra) { const b = await board("race", jra, context, 4).catch(() => null); if (b?.rows.length) out.push(races(jra.date === now ? "次の中央競馬" : `${dayOf(jra.date)}の中央競馬`, jra.date === now ? `今日の残りは${b.left}レースです。` : `${b.left}レースの予想が出ています。`, b, `#race-${jra.date}`, "中央の全レースを見る")); }
  if (local) { const b = await board("nar", local, context, 4).catch(() => null); if (b?.rows.length) out.push(races(local.date === now ? "次の地方競馬" : `${dayOf(local.date)}の地方競馬`, local.date === now ? `今日の残りは${b.left}レースです。` : `${b.left}レースが予定されています。`, b, `#nar-${local.date}`, "地方の全レースを見る")); }
  if (!out.length) { const d = ix.days[0], l = nar.days[0]; out.push(`<section><h2>今日のレースは終わりました</h2><p class="sub">次の出走馬は、前日の夜から当日の朝にかけて入ります。</p>${l ? `<p><a href="#nar-${l.date}">地方競馬 ${dayOf(l.date)}の結果を見る</a></p>` : ""}</section>`); if (d) out.push(await results(d, context)); }
  return out.join("");
}
async function trial() {
  const day = today(), a = answers(day), s = streak(); if (a.length === 5) { const t = tally(await sets(day), a); return `<section class="lead2"><h2>今日の腕だめし</h2><p>5問中${n(t.me.hits)}問的中、500円が${n(yen(t.me.back))}円になりました。${s > 1 ? `${n(s)}日連続です。` : ""}</p><p class="row"><a class="btn line" href="#quiz">結果を見る</a></p></section>`; }
  return `<section class="lead2"><h2>今日の腕だめし</h2><p>実際にあった5レースで、1着の馬を当てます。相手は、このサイトの予想と1番人気です。${s ? `いま${n(s)}日連続です。` : ""}</p><p class="row"><a class="btn" href="#quiz">${a.length ? `${a.length + 1}問目から続ける` : "5問を解く"}</a></p></section>`;
}
const none = `<p class="sub">馬の画面で「推し馬にする」を押すと、次に走る日がここに出ます。</p>`;
export async function fanList() { const all = fans(), rows = []; for (const area of ["race", "nar"]) { const list = all.filter((f) => (f.area ?? "race") === area); if (!list.length) continue; const o = await outings(list, area); rows.push(...list.map((f) => fanRow(f, o.get(f.name), area))); } return rows.length ? `<ul class="fans">${rows.join("")}</ul>` : none; }
// 今日の日付にいちばん近い、過去のG1
export function anniversary(cards, now = today()) { const k = (d) => { const a = new Date(`2024-${d.slice(5)}T00:00`), b = new Date(`2024-${now.slice(5)}T00:00`), v = Math.abs(a - b) / 864e5; return Math.min(v, 366 - v); }, past = cards.filter((r) => r.date < now); return past.sort((a, b) => k(a.date) - k(b.date) || b.date.localeCompare(a.date))[0]; }

export async function homeView(context) {
  const [cards, up, quiz, liked] = await Promise.all([load("classic"), running(context), trial(), fanList()]), big = anniversary([...cards]);
  return { posters: big ? [big] : [], html: `<div class="page home"><header><p class="sub">${dayOf(today())}</p><h1>今日の競馬</h1></header><div class="split"><div>${up}</div><div>${quiz}<section><h2>推し馬</h2>${liked}</section>
  ${big ? `<section><h2>この時期の名レース</h2><a class="poster wide2 ${big.surface === "芝" ? "" : "dirt"}" href="#classic-${big.id}"><canvas data-poster="${big.id}" aria-hidden="true"></canvas><b>${n(big.date.slice(0, 4))} ${esc(big.name)}</b><small>${esc(big.course)} ${big.surface}${big.distance}m　予想してから、公式の映像で答え合わせ</small></a></section>` : ""}</div></div>
  <section class="truth"><h2>この予想の実力</h2><p>過去5,784レースで試すと、どの買い方も、続けると使った金額より減りました。予想は楽しみのために使い、馬券は余裕のある金額で買ってください。<a href="#record">検証の結果を見る</a></p></section></div>` };
}
export async function myView(wallet) {
  const looks = saved(), worn = Object.entries(looks).filter(([k]) => !k.startsWith("@")), used = spent(wallet), book = store("quiz", {}).read(), done = Object.values(book).filter((v) => v.length === 5).length;
  return `<div class="page"><h1>マイページ</h1><p class="sub">記録はすべてこの端末の中だけに残ります。</p><div class="split"><div><section><h2>推し馬</h2>${await fanList()}</section>
  <section><h2>着せ替えた馬</h2>${worn.length ? `<ul class="fans">${worn.map(([name, v]) => { const body = `<span class="name">${nm({ name, kana: v.kana })}<small>${esc(v.from ?? "")}</small></span>`; return `<li>${v.at ? `<a href="${esc(v.at)}">${body}</a>` : `<div>${body}</div>`}</li>`; }).join("")}</ul>` : `<p class="sub">まだありません。レースの「走らせる」から、馬と騎手の姿を変えられます。</p>`}</section></div>
  <div><section><h2>腕だめし</h2>${done ? `<dl class="key3"><div><dt>解き終えた日</dt><dd class="n">${done}</dd></div><div><dt>連続</dt><dd class="n">${streak()}日</dd></div></dl>` : ""}<p><a href="#quiz">今日の5問へ</a></p></section>
  <section><h2>今月の馬券</h2><p>上限${yen(wallet.limit)}円のうち、${yen(used)}円を使いました。<a href="#money">記録と上限を見る</a></p></section>
  <section><h2>予想について</h2><ul class="links"><li><a href="#record">予想の実績と検証の結果</a></li><li><a href="#guide">買い方の考え方と用語</a></li></ul></section></div></div></div>`;
}
