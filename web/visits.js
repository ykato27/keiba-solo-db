// 開いた日。合言葉ごとに、サイトを開いた日だけを数える（server/paper.js）。見たページや操作は送らない。
// 目標の「4週のうち3週以上開いた人」を、月ごとに出す。
import { stops } from "./daily.js";
import { esc, n, slash, today } from "./util.js";

const DAY = 864e5, at = (d) => Date.parse(`${d}T00:00Z`), text = (t) => new Date(t).toISOString().slice(0, 10), GOAL = 3;
export const monday = (d) => text(at(d) - ((new Date(at(d)).getUTCDay() + 6) % 7) * DAY);
export const monthOf = (d) => text(at(monday(d)) + 3 * DAY).slice(0, 7); // 月をまたぐ週は、木曜日のある月に入れる。日数の多い方の月になる
export function weeksOf(month) { // その月の週。月曜日の日付で表す
  const list = []; for (let t = at(monday(`${month}-01`)); text(t).slice(0, 7) <= month; t += 7 * DAY) if (monthOf(text(t)) === month) list.push(text(t)); return list;
}
export const countIn = (days, weeks) => weeks.map((w) => days.filter((d) => monday(d) === w).length); // 週ごとの、開いた日数
export const often = (days, weeks) => countIn(days, weeks).filter(Boolean).length >= GOAL;

// 開いたことを、1日に1回だけ知らせる。裏で読み込まれただけのときは、見えるまで待つ
let told = null, sent = null;
export function tellOpen() {
  const d = today(); if (document.hidden || sent === d) return told; sent = d;
  return (told = fetch("seen", { method: "POST", signal: AbortSignal.timeout(2000) }).then((r) => { if (!r.ok) throw new Error(); }).catch(() => { sent = null; })); // 送れなければ、次に見えたときに送り直す
}
export async function loadVisits() { await tellOpen(); const r = await fetch("seen", { signal: AbortSignal.timeout(2000) }); if (!r.ok) throw new Error(`開いた日（${r.status}）`); return r.json(); }

const RULE = "合言葉ごとに、サイトを開いた日を数えています。どのページを見たかは記録しません。";
export function visitsLine(v) { // マイページに出す欄。読めないときも、数えていることは出す
  const days = v?.people[0]?.days.filter((d) => d.startsWith(today().slice(0, 7))).length;
  return `<section><h2>開いた日</h2>${v && !v.owner ? `<p>今月は${n(days)}日開きました。</p>` : ""}<p class="sub">${RULE}${v?.owner ? "" : "日数は、サイトを作った人も見ます。"}</p>${v?.owner ? `<p><a href="#visits">みんなの開いた日を見る</a></p>` : ""}</section>`;
}
function monthTable(month, friends, me, now) {
  const weeks = weeksOf(month), row = (name, days) => `<tr><td>${name}</td>${countIn(days, weeks).map((c, i) => `<td class="right n">${c || (weeks[i] > now ? "" : "–")}</td>`).join("")}</tr>`;
  const at = weeks.indexOf(monday(now)) + 1; // 途中の月は、いま何週目かを添える
  return `${friends.length ? `<p>${weeks.length}週のうち${GOAL}週以上開いた友人は、${friends.length}人中<b class="n">${friends.filter((p) => often(p.days, weeks)).length}</b>人です。${at ? `いまは${at}週目です。` : ""}</p>` : ""}<div class="scroll"><table class="data visits"><thead><tr><th>名前</th>${weeks.map((w) => `<th class="right n">${slash(w)}〜</th>`).join("")}</tr></thead><tbody>${friends.map((p) => row(esc(p.id), p.days)).join("")}${me ? row("自分", me.days) : ""}</tbody></table></div>`;
}
// 目標の「レースがあるのに予想が載らない日」。月は暦のまま数える
const stopLine = (F, month) => { const { days, missed } = stops(F, month); return days ? `<p>レースのあった${n(days)}日のうち、予想が載らなかった日は<b class="n">${missed.length}</b>日です。${missed.length ? `（${missed.map(slash).join("、")}）` : ""}</p>` : ""; };
export function visitsView({ owner, people }, now = today(), F = null) {
  const me = people.find((p) => p.id === "me" || !owner), friends = people.filter((p) => p !== me), months = [...new Set([now, ...people.flatMap((p) => p.days)].map(monthOf))].sort().reverse(), name = (m) => `${m.slice(0, 4)}年${+m.slice(5)}月`;
  return `<div class="page"><h1>開いた日</h1><p class="sub">${RULE}</p>
  <section><h2>${name(months[0])}</h2>${owner && !friends.length ? `<p>友人の合言葉は、まだありません。</p>` : ""}${monthTable(months[0], friends, me, now)}${owner ? stopLine(F, months[0]) : ""}<p class="sub">数字は、月曜から日曜までに開いた日数です。月をまたぐ週は、日数の多い方の月に入れます。</p></section>
  ${months.slice(1).map((m) => `<details class="fold"><summary>${name(m)}</summary>${monthTable(m, friends, me, now)}${owner ? stopLine(F, m) : ""}</details>`).join("")}</div>`;
}
