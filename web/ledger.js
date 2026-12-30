// 補正した予想の記録と採点。発走前に、サイトの予想と補正した予想を1組にして残し、結果が出たら、勝ち馬に高い確率を付けていたのはどちらかを比べる。
// 決まりは experiments/tune.yaml。記録はこの端末の中だけにあり、サイトの予想と、その採点には使わない。
import { AREA, areaOf, loadCal, loadCards, loadDays } from "./areas.js";
import { context } from "./context.js";
import { pull, tunable } from "./odds.js";
import { pulls } from "./tune.js";
import { cap, esc, monthDay, n, nm, pct, slash, startOf, store, today } from "./util.js";

const SURE = 20, TRY_DAYS = 35; // 判定に使う比。結果を取りに行くのは、地方のデータが消える30日を少し過ぎるまで
const book = store("ledger", {}), CLEAN = { marks: {}, mine: {}, odds: null, real: {} }; // 自分のオッズ・勝率・印を使わないで計算する
const fix = (v) => +v.toFixed(6), sum = (a) => a.reduce((x, y) => x + y, 0), begin = (k) => startOf({ date: k.day, time: k.time });

// 発走前のレースの予想を残す。補正が付いていなければ、残してあった分を消す。発走時刻を過ぎたレースには触らない
export function jot(cards, day, cal, now = new Date()) {
  const all = book.read(); let moved = false;
  for (const r of cards) {
    if (!tunable(r) || startOf(r) <= now) continue;
    const x = pulls(r.horses, r.course) && context(r, day, cal, {}, CLEAN); if (x && !x.b) continue; // オッズを待っている
    if (!x || x.b.start === x.b.site) { if (all[r.id]) { delete all[r.id]; moved = true; } continue; }
    const k = { by: "three", area: areaOf(r), day: r.date, time: r.time, place: `${r.course}${r.no}R`, on: x.now ? r.date : r.asOfDay ?? r.date, at: x.now?.asOf ?? r.asOf ?? "", p: Object.fromEntries(x.hs.map((h, i) => [h.no, [fix(x.b.site[i]), fix(x.b.start[i])]])) };
    if (JSON.stringify(k) !== JSON.stringify(all[r.id])) { all[r.id] = k; moved = true; }
  }
  return !moved || book.write(all);
}

// 1レースの採点。結果がまだなら null、勝ち馬が記録になければ { out: true }
export function judge(r, k) {
  const first = r.horses.filter((h) => h.finish === 1); if (!first.length) return null; if (first.some((h) => !k.p[h.no])) return { out: true };
  const ran = r.horses.filter((h) => h.finish > 0 && k.p[h.no]), all = [0, 1].map((j) => sum(ran.map((h) => k.p[h.no][j]))), share = (h, j) => k.p[h.no][j] / all[j];
  const hit = [0, 1].map((j) => ran.reduce((a, h) => (share(h, j) > share(a, j) ? h : a)).finish === 1), w = first[0];
  return { ratio: +(sum(first.map((h) => share(h, 1) / share(h, 0))) / first.length).toFixed(5), site: fix(share(w, 0)), mine: fix(share(w, 1)), hit, win: { no: w.no, frame: w.frame, name: w.name } };
}
// 結果が入ったレースを採点して、採点の結果だけを残す。地方のデータは30日で消えるので、あとから計算し直さない
export async function close(now = new Date()) {
  const wait = Object.entries(book.read()).filter(([, k]) => !k.res && begin(k) < now && now - begin(k) < TRY_DAYS * 864e5), found = {};
  await Promise.all([...new Set(wait.map(([, k]) => `${k.area} ${k.day}`))].map(async (v) => { for (const r of await loadCards(...v.split(" ")).catch(() => [])) found[r.id] = r; }));
  const all = book.read(); let moved = false;
  for (const [id] of wait) { const k = all[id], res = k && !k.res && found[id] && judge(found[id], k); if (res) { const { p, ...rest } = k; all[id] = { ...rest, res }; moved = true; } }
  return !moved || book.write(all);
}

// 開いていない日や、もう一方の主催のレースも残す。画面を描いたあとと、1分ごとに動く
let busy = false;
export async function keepUp() {
  if (busy) return; busy = true;
  try {
    for (const area of Object.keys(AREA)) for (const day of (await loadDays(area).catch(() => null))?.days ?? []) {
      if (day.date < today()) continue; const cards = await loadCards(area, day.date).catch(() => []), had = book.read(); if (!cards.some((r) => had[r.id] || pulls(r.horses, r.course))) continue;
      await pull(day.date, null, area); jot(cards, day, await loadCal(area));
    }
    await close();
  } catch { /* 通信が切れているときは、次の機会に残す */ } finally { busy = false; }
}

// 発走の順に比を掛け、先に20倍か1/20に届いた方を判定にする。by は補正のしかたで、three は馬・騎手・競馬場の3択、course はその前の競馬場だけの3択（幅が同じなので続けて数える）。
// その前の−5〜＋5の補正の記録には by がないので、混ぜずに数える（old）
export function total(all = book.read(), old = false) {
  const rows = Object.entries(all).map(([id, k]) => ({ id, ...k })).filter((k) => !k.by === old).sort((a, b) => begin(a) - begin(b) || a.id.localeCompare(b.id)), done = rows.filter((k) => k.res && !k.res.out); let log = 0, call = null;
  for (const k of done) { log += Math.log(k.res.ratio); if (!call && Math.abs(log) >= Math.log(SURE)) call = log > 0 ? "mine" : "site"; }
  return { done, wait: rows.filter((k) => !k.res), ratio: Math.exp(log), mean: done.length ? Math.exp(log / done.length) - 1 : 0, call, hits: [0, 1].map((j) => done.filter((k) => k.res.hit[j]).length) };
}

// 控えから戻すとき、形の違う記録を受け取らないための確かめ
const isChance = (v) => Number.isFinite(v) && v >= 0 && v <= 1, isPair = (v) => Array.isArray(v) && v.length === 2;
export const ledgerOk = (v) => Object.values(v).every((k) => k && [undefined, "course", "three"].includes(k.by) && k.area in AREA && /^\d{4}-\d\d-\d\d$/.test(k.day) && /^\d{1,2}:\d\d$/.test(k.time) && [k.place, k.on, k.at].every((s) => typeof s === "string") && (k.res ? k.res.out === true || (k.res.ratio > 0 && isChance(k.res.site) && isChance(k.res.mine) && isPair(k.res.hit) && !!k.res.win) : !!k.p && Object.values(k.p).every((q) => isPair(q) && q.every(isChance))));

const clock = (k) => `${k.on === k.day ? "" : `${slash(k.on)} `}${esc(k.at)}のオッズ`;
export function keptLine(r, now = new Date()) { // 「補正」の画面に出す、このレースの記録の状態
  const k = book.read()[r.id], link = `<a href="#my">これまでの成績</a>`;
  if (startOf(r) <= now) return k ? `発走時刻を過ぎました。発走前に残した予想（${clock(k)}）で採点します。このあと補正を変えても、残した予想は変わりません。${link}` : "発走時刻を過ぎました。発走前に補正した予想を残していないので、このレースは採点しません。";
  return k ? `補正した予想を、${clock(k)}で残しました。発走までは、オッズか補正が変わるたびに入れ替えます。結果が出たら、サイトの予想と比べます。${link}` : "補正で確率が変わると、発走前の予想をこの端末に残し、結果が出たらサイトの予想と比べます。";
}
const far = (v) => (v >= 100 ? "100以上" : v < .01 ? "0.01未満" : v.toFixed(v < 1 ? 2 : 1));
export function ledgerView(now = new Date()) { // マイページに出す成績
  const all = book.read(), { done, ratio, mean, call, hits, wait: ours } = total(all), old = total(all, true), wait = [...ours, ...old.wait], lost = wait.filter((k) => now - begin(k) >= TRY_DAYS * 864e5).length, ahead = wait.length - lost, shift = Math.abs(mean * 100).toFixed(1), waiting = `${ahead ? `<p class="sub">結果を待っているのは${ahead}レースです。</p>` : ""}${lost ? `<p class="sub">結果を取れなかったのは${lost}レースです。地方競馬の結果は、30日以内にこのサイトを開くと取り込みます。</p>` : ""}`;
  const before = old.done.length ? `<p class="sub">以前の、数字で付けた補正は${old.done.length}レースで採点し、自分の的中は${old.hits[1]}、サイトの的中は${old.hits[0]}でした。いまの成績には混ぜていません。</p>` : "";
  if (!done.length) return `<p class="sub">レースの「補正」で馬・騎手・競馬場を選ぶと、発走前の予想をこの端末に残し、結果が出たらサイトの予想と比べます。</p>${waiting}${before}`;
  const say = call === "mine" ? "補正した予想の方が当たる、と言えるだけの差が付きました。ただし、馬券で勝てるとは限りません。" : call === "site" ? "補正しない方が当たる、と言えるだけの差が付きました。" : `まだ、どちらが当たるとは言えません。判定の値は${far(ratio)}です。先に20になれば補正した方、0.05になれば補正しない方が当たる、と判定します。補正が正しくても、1レースに1か所ずつなら700〜1,900レースかかる見込みです。`;
  return `<dl class="key3"><div><dt>採点したレース</dt><dd class="n">${done.length}</dd></div><div><dt>自分の的中</dt><dd class="n">${hits[1]}</dd></div><div><dt>サイトの的中</dt><dd class="n">${hits[0]}</dd></div></dl>
  <p style="margin-top:12px">${shift === "0.0" ? "勝った馬に付けた確率は、補正してもほとんど変わっていません。" : `勝った馬に付けた確率は、補正すると1レースあたり平均で${n(shift)}%${mean > 0 ? "高く" : "低く"}なりました。`}</p><p class="sub">${say}</p>${waiting}${before}
  <details class="fold"><summary>レースごとに見る</summary><section><p class="sub">勝った馬に付けた確率です。左がサイトの予想、右が補正した予想です。</p><ol class="recap">${done.slice(-20).reverse().map(({ id, area, day, place, res: v }) => `<li><span class="sub">${monthDay(day)} <a href="#${area}-${day}-${id}">${esc(place)}</a></span><span class="who">${cap(v.win)}<b>${nm(v.win)}</b></span><span class="n">${pct(v.site, 1)} → <b class="${v.ratio > 1 ? "plus" : v.ratio < 1 ? "minus" : ""}">${pct(v.mine, 1)}</b></span></li>`).join("")}</ol></section></details><p class="sub">残すのは、発走前に最後にこのサイトを開いていたときの予想です。自分の勝率と、自分で入れたオッズは使いません。</p>`;
}
