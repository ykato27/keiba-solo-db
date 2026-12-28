// 本番の5レース。これから走る実際のレースで1着を選び、結果が入ったら自動で答え合わせをする。
// 選んだ時点の、このサイトの予想と1番人気も一緒に残し、あとから変わったオッズで書き換えない
import { esc, n, cap, load, store, today, nm, jn, yen } from "./util.js";
import { rooms, past } from "./quiz.js";

const book = store("duel", {}), kept = {}, all = () => ({ ...book.read(), ...kept }), at = (r) => new Date(`${r.date}T${r.time.padStart(5, "0")}`), dayOf = (d) => `${+d.slice(5, 7)}月${+d.slice(8)}日`;
const PRE = { race: ["index", "day-", "horses-"], nar: ["nar-index", "nar-", "nar-horses-"] };
// 5レースの選び方。重賞、そのあとは遅い時刻のレースから
export const five = (cards) => cards.filter((r) => r.horses.length > 4).sort((a, b) => (a.grade ?? "G9").localeCompare(b.grade ?? "G9") || b.no - a.no || at(b) - at(a)).slice(0, 5).sort((a, b) => at(a) - at(b));
// これから走る開催日。中央を優先し、なければ地方。残りが少ない日は、選べるレースがあるうちだけ出す
export async function stage(now = new Date()) {
  for (const area of ["race", "nar"]) { const ix = await load(PRE[area][0]).catch(() => null), days = (ix?.days ?? []).filter((d) => d.date >= now.toLocaleDateString("sv-SE")).reverse(); for (const d of days) { const cards = five(await load(PRE[area][1] + d.date).catch(() => [])); if (cards.some((r) => at(r) > now)) return { area, day: d, cards }; } } return null;
}
const result = (r, k) => { const w = r.horses.filter((h) => h.finish === 1); if (!w.length) return null; const f = (no) => r.horses.find((h) => h.no === no)?.finish ?? null, pay = (no) => (f(no) === 1 ? r.pay?.win?.[no] ?? 0 : 0); return { win: w[0], me: f(k.no), ours: f(k.ours), pay: pay(k.no), paid: pay(k.ours) }; };
// 選んだレースの答え合わせ。まだ結果がないレースは waiting に入る
export async function review() {
  const out = []; for (const [day, d] of Object.entries(all()).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 10)) { const cards = await load(PRE[d.area][1] + day).catch(() => []), rows = Object.entries(d.picks).map(([id, k]) => { const r = cards.find((c) => c.id === id); return r && { r, k, res: result(r, k) }; }).filter(Boolean); if (rows.length) out.push({ day, area: d.area, rows, open: rows.filter((v) => v.res) }); } return out;
}
export const waiting = () => Object.entries(all()).some(([d, v]) => d === today() && Object.keys(v.picks).length);
export function pick(day, area, id, no, ours, crowd) { const b = all(), d = (b[day] ??= { area, picks: {} }); d.picks[id] = { no, ours, crowd }; kept[day] = d; return book.write({ ...book.read(), [day]: d }); }

export async function duelView(context, now = new Date()) {
  const s = await stage(now), head = `<header class="quizhead"><h1>腕だめし</h1>${rooms("duel")}</header>`; let body = `<section><h2>いま選べるレースはありません</h2><p class="sub">出走馬は、中央は前日の夜、地方は当日の朝に入ります。</p></section>`;
  if (s) { const [info, cal] = await Promise.all([load(PRE[s.area][2] + s.day.date).catch(() => ({})), s.area === "nar" ? fetch("nar.json").then((q) => q.json()) : load("record").then((v) => v.cal)]), mine = all()[s.day.date]?.picks ?? {};
    body = `<section><h2>${dayOf(s.day.date)}の${s.area === "nar" ? "地方競馬" : "中央競馬"}</h2><p class="sub">これから走る5レースで、1着の馬を選んでください。発走時刻で締め切り、結果は${s.area === "nar" ? "翌日の朝" : "その日の夕方"}に入ります。</p><div class="duels">${s.cards.map((r) => { const x = context(r, s.day, cal, info); if (!x.b) return ""; const top = x.hs[x.b.rank[0]], first = x.hs.reduce((a, h) => (h.odds < a.odds ? h : a)), k = mine[r.id], h = k && x.hs.find((v) => v.no === k.no), shut = at(r) <= now;
      return `<details name="duel"><summary><span class="n t">${esc(r.time)}</span><span class="what"><b>${esc(r.course)}${n(r.no)}R${r.title ? `　${esc(r.title)}` : ""}</b><small>${r.surface}${r.distance}m　${x.hs.length}頭</small></span><span class="who">${h ? `${cap(h)}<span>${nm(h)}</span>` : `<small>${shut ? "締め切り" : "まだ選んでいません"}</small>`}</span></summary>${shut ? `<p class="sub">発走時刻を過ぎました。</p>` : `<fieldset class="runners" data-duel="${r.id}" data-day="${s.day.date}" data-area="${s.area}" data-ours="${top.no}" data-crowd="${first.no}"><legend class="sr">${esc(r.course)}${r.no}Rの1着の馬</legend>${x.hs.map((v) => `<label class="runner"><input type="radio" name="d${r.id}" value="${v.no}" ${k?.no === v.no ? "checked" : ""}>${cap(v)}<span class="name">${nm(v)}<small>${jn(v.jockey)}</small></span>${past(v)}<b class="n">${v.odds.toFixed(1)}</b></label>`).join("")}</fieldset>`}</details>`; }).join("")}</div><p class="sub" data-said role="status">選ぶとすぐ保存します。発走までは選び直せます。</p></section>`; }
  const old = (await review()).filter((d) => d.open.length), sum = old.flatMap((d) => d.open), hits = (k) => sum.filter((v) => v.res[k] === 1).length;
  return `<div class="page quiz">${head}${body}${old.length ? `<section><h2>答え合わせ</h2><dl class="key3"><div><dt>あなた</dt><dd class="n">${hits("me")}/${sum.length}</dd></div><div><dt>サイトの予想</dt><dd class="n">${hits("ours")}/${sum.length}</dd></div><div><dt>あなたの点数</dt><dd class="n">${yen(sum.reduce((a, v) => a + v.res.pay, 0))}</dd></div></dl><ol class="recap">${old.flatMap((d) => d.open.map(({ r, k, res }) => `<li><span class="sub">${dayOf(d.day)} <a href="#${d.area}-${d.day}-${r.id}">${esc(r.course)}${r.no}R</a></span><span class="who">${cap(res.win)}<b>${nm(res.win)}</b><small>1着　${res.win.odds?.toFixed(1) ?? "―"}倍</small></span><span class="${res.me === 1 ? "good" : "sub"}">${res.me === 1 ? `的中 ${yen(res.pay)}点` : `あなたの${k.no}番は${res.me ? `${res.me}着` : "出走せず"}`}　予想の${k.ours}番は${res.ours ? `${res.ours}着` : "出走せず"}</span></li>`)).join("")}</ol></section>` : ""}</div>`;
}
