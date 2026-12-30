// 本番の5レース。これから走る実際のレースで1着を選び、結果が入ったら自動で答え合わせをする。
// 選んだ時点の、このサイトの予想と1番人気も一緒に残し、あとから変わったオッズで書き換えない
import { esc, n, cap, store, today, nm, jn, yen, monthDay, startOf, toPlay } from "./util.js";
import { AREA, loadDays, loadCards, loadHorses, loadCal } from "./areas.js";
import { rooms, past } from "./quiz.js";

const book = store("duel", {}), kept = {}, all = () => ({ ...book.read(), ...kept });
// 5レースの選び方。重賞、そのあとは遅い時刻のレースから
export const five = (cards) => cards.filter((r) => r.horses.length > 4).sort((a, b) => (a.grade ?? "G9").localeCompare(b.grade ?? "G9") || b.no - a.no || startOf(b) - startOf(a)).slice(0, 5).sort((a, b) => startOf(a) - startOf(b));
// これから走る開催日。中央を優先し、なければ地方。残りが少ない日は、選べるレースがあるうちだけ出す
export async function stage(now = new Date()) {
  for (const area of ["race", "nar"]) { const ix = await loadDays(area).catch(() => null), days = (ix?.days ?? []).filter((d) => d.date >= now.toLocaleDateString("sv-SE")).reverse(); for (const d of days) { const cards = five(await loadCards(area, d.date).catch(() => [])); if (cards.some((r) => startOf(r) > now)) return { area, day: d, cards }; } } return null;
}
export const score = (r, k) => { const w = r.horses.filter((h) => h.finish === 1); if (!w.length) return null; const f = (no) => r.horses.find((h) => h.no === no)?.finish ?? null, pay = (no) => (f(no) === 1 ? r.pay?.win?.[no] ?? 0 : 0); return { win: w[0], me: f(k.no), ours: f(k.ours), pay: pay(k.no), paid: pay(k.ours) }; };
// 選んだレースの答え合わせ。open は結果が入ったレース。同じ日に中央と地方の両方を選べるので、主催は1つずつ持つ
export async function review(count = 10) {
  return (await Promise.all(Object.entries(all()).sort((a, b) => b[0].localeCompare(a[0])).slice(0, count).map(async ([day, d]) => { const picks = Object.entries(d.picks), cards = Object.fromEntries(await Promise.all([...new Set(picks.map(([, k]) => k.area))].map(async (a) => [a, await loadCards(a, day).catch(() => [])]))); const rows = picks.map(([id, k]) => { const r = cards[k.area].find((c) => c.id === id); return r && { r, k, day, area: k.area, res: score(r, k) }; }).filter(Boolean).sort((a, b) => startOf(a.r) - startOf(b.r)); return { day, rows, open: rows.filter((v) => v.res) }; }))).filter((d) => d.rows.length);
}
export const counted = (rows) => rows.filter((v) => v.res.me != null); // 出走を取り消した馬は、当たりにも外れにも数えない
export const waiting = async () => (await review(2)).some((d) => d.day === today() && d.open.length < d.rows.length);
// 選んだ馬を残す。発走時刻を過ぎていたら残さず、"late" を返す
export function pick(day, area, id, time, no, ours, crowd, now = new Date()) { if (startOf({ date: day, time }) <= now) return "late"; const b = all(), d = (b[day] ??= { picks: {} }); d.picks[id] = { area, no, ours, crowd }; if (book.write({ ...book.read(), [day]: d })) { delete kept[day]; return "saved"; } kept[day] = d; return "lost"; } // kept は、端末に保存できないときだけ使う。残すと、ほかの端末から届いた分を古い記録で消す

export async function duelView(context, pull, now = new Date()) {
  const s = await stage(now); if (s) await pull(s.day.date, null, s.area); const head = `<header class="quizhead">${toPlay}<h1>腕だめし</h1>${rooms("duel")}</header>`; let body = `<section><h2>いま選べるレースはありません</h2><p class="sub">出走馬は、中央は前日の夜、地方は当日の朝に入ります。</p></section>`;
  if (s) { const [info, cal] = await Promise.all([loadHorses(s.area, s.day.date).catch(() => ({})), loadCal(s.area)]), mine = all()[s.day.date]?.picks ?? {};
    body = `<section><h2>${monthDay(s.day.date)}の${AREA[s.area].name}競馬</h2><p class="sub">1着の馬を選んでください。結果は${s.area === "nar" ? "翌日の朝" : "その日の夕方"}に入ります。</p><div class="duels">${s.cards.map((r) => { const x = context(r, s.day, cal, info), shut = startOf(r) <= now, k = mine[r.id], ready = !!x.b, top = ready && x.hs[x.b.site.indexOf(Math.max(...x.b.site))], first = ready && x.hs.reduce((a, h) => (h.odds < a.odds ? h : a)), h = k && (x.hs.find((v) => v.no === k.no) ?? (ready ? null : r.horses.find((v) => v.no === k.no)));
      return `<details name="duel"><summary><span class="n t">${esc(r.time)}</span><span class="what"><b>${esc(r.course)}${n(r.no)}R${r.title ? `　${esc(r.title)}` : ""}</b><small>${r.surface}${r.distance}m　${r.horses.length}頭</small></span><span class="who">${h ? `${cap(h)}<span>${nm(h)}</span>` : `<small>${shut ? "締め切り" : k ? "取消です。選び直せます" : ready ? "まだ選んでいません" : "オッズ待ち"}</small>`}</span></summary>${shut ? `<p class="sub">発走時刻を過ぎました。</p>` : !ready ? `<p class="sub">オッズが入ると選べます。地方競馬のオッズは、最初のレースの30分前ごろから入ります。</p>` : `<fieldset class="runners" data-duel="${r.id}" data-day="${s.day.date}" data-area="${s.area}" data-time="${esc(r.time)}" data-ours="${top.no}" data-crowd="${first.no}"><legend class="sr">${esc(r.course)}${r.no}Rの1着の馬</legend>${x.hs.map((v) => `<label class="runner"><input type="radio" name="d${r.id}" value="${v.no}" ${k?.no === v.no ? "checked" : ""}>${cap(v)}<span class="name">${nm(v)}<small>${jn(v.jockey)}</small></span>${past(v)}<b class="n">${v.odds.toFixed(1)}</b></label>`).join("")}</fieldset>`}</details>`; }).join("")}</div><p class="sub" data-said role="status">選ぶとすぐ保存します。発走までは選び直せます。</p></section>`; }
  const old = (await review()).filter((d) => d.open.length), sum = counted(old.flatMap((d) => d.open)), hits = (k) => sum.filter((v) => v.res[k] === 1).length;
  return `<div class="page quiz">${head}${body}${old.length ? `<section><h2>答え合わせ</h2><dl class="key3"><div><dt>あなた</dt><dd class="n">${hits("me")}/${sum.length}</dd></div><div><dt>サイトの予想</dt><dd class="n">${hits("ours")}/${sum.length}</dd></div><div><dt>あなたの点数</dt><dd class="n">${yen(sum.reduce((a, v) => a + v.res.pay, 0))}</dd></div></dl><ol class="recap">${old.flatMap((d) => d.open.map(({ r, k, res, area }) => `<li><span class="sub">${monthDay(d.day)} <a href="#${area}-${d.day}-${r.id}">${esc(r.course)}${r.no}R</a></span><span class="who">${cap(res.win)}<b>${nm(res.win)}</b><small>1着　${(res.win.odds ?? r.last?.odds?.[res.win.no])?.toFixed(1) ?? "―"}倍</small></span><span class="${res.me === 1 ? "good" : "sub"}">${res.me === 1 ? `的中 ${yen(res.pay)}点` : res.me ? `あなたの${k.no}番は${res.me}着` : `あなたの${k.no}番は出走せず（数えません）`}　予想の${k.ours}番は${res.ours ? `${res.ours}着` : "出走せず"}</span></li>`)).join("")}</ol></section>` : ""}</div>`;
}
