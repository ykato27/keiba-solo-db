// 「ホーム」と「マイページ」。開いて最初に、「本気で予想」と「遊び」のどちらかを選べるようにする。
import { dataLine } from "./data.js";
import { memoSoon, memoList } from "./memo.js";
import { loadVisits, visitsLine } from "./visits.js";
import { esc, icon, more, n, cap, pct, yen, load, store, today, nm, spent, dayName, startOf } from "./util.js";
import { AREA, loadDays, loadCards, loadHorses, loadCal } from "./areas.js";
import { answers, streak, sets, tally, career } from "./quiz.js";
import { fans, fanRow, outings, choices, face, horseLink } from "./fans.js";
import { waiting, review, counted } from "./duel.js";
import { saved } from "./dress.js";
import { ledgerOk, ledgerView } from "./ledger.js";
import { startLine, nextOut } from "./play.js";
import { dailyLine } from "./daily.js";
import { plansView } from "./plans.js";
import { noticeState } from "./notice.js";
import { heldBack } from "./keep.js";

const safe = (p) => p.catch(() => "");
const cards = (area, d) => loadCards(area, d.date).catch(() => []), extra = (area, d) => Promise.all([loadHorses(area, d.date), loadCal(area)]);
// これから走るレースが残っている、いちばん近い日
export async function next(area, now = new Date()) { const ix = await loadDays(area).catch(() => null), days = (ix?.days ?? []).filter((d) => d.date >= now.toLocaleDateString("sv-SE")).reverse(); for (const day of days) { const list = (await cards(area, day)).filter((r) => startOf(r) > now && r.horses.length > 4); if (list.length) return { area, day, list }; } return null; }
// 着順まで入っている、いちばん新しい日
export async function latest(area) { const ix = await loadDays(area).catch(() => null); for (const day of (ix?.days ?? []).slice(0, 4)) { const list = (await cards(area, day)).filter((r) => r.horses.some((h) => h.finish === 1)); if (list.length) return { area, day, list }; } return null; }

// 見る順。今日のレースは発走の早い順、明日より先は重賞と後半のレース
export const order = ({ day, list }, now = today()) => (day.date === now ? [...list].sort((a, b) => startOf(a) - startOf(b)).slice(0, 5) : list.filter((r) => r.grade || r.no > 9).sort((a, b) => (a.grade ?? "G9").localeCompare(b.grade ?? "G9") || b.no - a.no).slice(0, 5).sort((a, b) => startOf(a) - startOf(b)));
async function ahead(s, context, pull) {
  await pull(s.day.date, null, s.area);
  const [info, cal] = await extra(s.area, s.day), now = s.day.date === today(), name = AREA[s.area].name, tuned = order(s).some((r) => { const b = context(r, s.day, cal, info).b; return b && b.start !== b.site; });
  return `<section><h2>${now ? `これから走る${name}競馬` : `${dayName(s.day.date)}の${name}競馬`}</h2><p class="uhead"><span>発走</span><span>レース</span><span>予想の1番手と勝つ確率</span></p><ol class="up">${order(s).map((r) => { const x = context(r, s.day, cal, info), i = x.b?.rank[0]; return `<li><a href="#${s.area}-${r.date}-${r.id}"><span class="n t">${esc(r.time)}</span><span class="what"><b>${r.grade ? `${esc(r.title)}<em>${r.grade}</em>` : `${esc(r.course)}${n(r.no)}R`}</b><small>${r.grade ? `${esc(r.course)}${r.no}R　` : r.title ? `${esc(r.title)}　` : ""}${r.surface}${r.distance}m<span class="roomy">　${r.horses.length}頭</span></small></span>${i == null ? `<small>オッズ待ち</small>` : `<span class="who">${cap(x.hs[i])}<span>${nm(x.hs[i])}<small class="n">${pct(x.b.p[i])}</small></span></span>`}</a></li>`; }).join("")}</ol>${tuned ? `<p class="sub">自分の補正を入れて計算しています。</p>` : ""}<p><a href="#${s.area}-${s.day.date}">${name}の全レースを見る</a></p></section>`;
}
async function results(s, context) {
  const [info, cal] = await extra(s.area, s.day), main = s.list.filter((r) => r.grade || r.no > 10).sort((a, b) => (a.grade ?? "G9").localeCompare(b.grade ?? "G9") || a.no - b.no).slice(0, 5), upset = s.list.map((r) => ({ r, w: r.horses.find((h) => h.finish === 1) })).sort((a, b) => (b.w.odds ?? 0) - (a.w.odds ?? 0))[0];
  return `<section><h2>${dayName(s.day.date)}の結果</h2><ol class="up done">${main.map((r) => { const x = context(r, s.day, cal, info), w = x.hs.find((h) => h.finish === 1) ?? r.horses.find((h) => h.finish === 1), i = x.b?.rank[0], f = i == null ? null : x.hs[i].finish; return `<li><a href="#${s.area}-${r.date}-${r.id}"><span class="what"><b>${r.grade ? `${esc(r.title)}<em>${r.grade}</em>` : `${esc(r.course)}${n(r.no)}R`}</b><small>${r.grade ? `${esc(r.course)} ` : ""}${r.surface}${r.distance}m</small></span><span class="who">${cap(w)}<span>${nm(w)}<small>1着　${w.odds?.toFixed(1) ?? "―"}倍</small></span></span><span class="hit ${f === 1 ? "good" : ""}">${f === 1 ? "予想的中" : f ? `予想は${f}着` : ""}</span></a></li>`; }).join("")}</ol>
  ${upset?.w.odds >= 20 ? `<p class="sub">いちばんの波乱は、<a href="#${s.area}-${s.day.date}-${upset.r.id}">${esc(upset.r.course)}${upset.r.no}R</a>の${nm(upset.w)}（単勝${upset.w.odds.toFixed(1)}倍）でした。</p>` : ""}<p><a href="#${s.area}-${s.day.date}">この日の全レースを見る</a></p></section>`;
}
async function trial() {
  const day = today(), a = answers(day), s = streak(), live = await waiting(), done = a.length === 5 ? tally(await sets(day), a).me : null;
  const go = (name, text, link) => `<li><a href="${link}"><span><b>${name}</b><small>${text}</small></span>${icon("M9 5l7 7-7 7")}</a></li>`;
  return `<section class="lead2"><h2>${done ? `今日の腕だめしは${n(done.hits)}/5的中` : "今日の腕だめし"}</h2><p>1着の馬を当てて、サイトの予想と勝負するゲームです。お金は使いません。</p>
  <ul class="games">${go("過去のレースを5問", done ? `結果を見る。次の5問は明日の0時に出ます。${s > 1 ? `${n(s)}日連続です。` : ""}` : a.length ? `${a.length + 1}問目から続けられます。` : `選ぶと、すぐ答えが出ます。${s > 1 ? `${n(s)}日連続です。` : ""}`, "#quiz")}${go("これから走る5レース", live ? "選んだレースの結果を待っています。" : "発走前に選びます。答えは、レースのあとに出ます。", "#duel")}</ul></section>`;
}
export async function fanList() {
  const all = fans(), at = (f) => f.area ?? "race", found = new Map(); await Promise.all(["race", "nar"].map(async (area) => { const list = all.filter((f) => at(f) === area); if (list.length) found.set(area, await outings(list, area)); }));
  // 走る日の新しい順。同じ日の馬は、推し馬にした日の新しい順のまま（読み終わった順にすると、開くたびに変わる）
  const rows = all.filter((f) => found.has(at(f))).map((f) => { const o = found.get(at(f)).get(f.name); return [o, fanRow(f, o, at(f))]; }).sort((a, b) => (b[0]?.day ?? "").localeCompare(a[0]?.day ?? ""));
  if (rows.length) return `<ul class="fans">${rows.map((r) => r[1]).join("")}</ul>`;
  const c = await choices().catch(() => null); return c ? `<p class="sub">推し馬にすると、次に走る日がここに出ます。${esc(c.r.title)}の人気馬から選べます。</p><ul class="fans">${c.list.map((h) => `<li><a href="${horseLink({ ...c, h })}">${cap(h)}<span class="name">${nm(h)}</span></a></li>`).join("")}</ul>` : `<p class="sub">馬の画面で「推し馬にする」を押すと、次に走る日がここに出ます。</p>`;
}
// 中央競馬が今日どうなっているか。next は、データがまだ入っていない開催日の一覧
export function status(ix, now = today()) { const days = ix?.days ?? [], next = ix?.next ?? [], later = [...days.map((d) => d.date), ...next].filter((d) => d > now).sort()[0], then = later ? `次は${dayName(later)}です。` : ""; return days.some((d) => d.date === now) ? `今日の中央競馬は終わりました。${then}` : next.includes(now) ? "今日は中央競馬の開催日です。出走馬は、まだ入っていません。" : `今日の中央競馬はありません。${then}`; }
// 今日の日付にいちばん近い、過去のG1
export function anniversary(list, now = today()) { const k = (d) => { const v = Math.abs(new Date(`2024-${d.slice(5)}T00:00`) - new Date(`2024-${now.slice(5)}T00:00`)) / 864e5; return Math.min(v, 366 - v); }; return list.filter((r) => r.date < now).sort((a, b) => k(a.date) - k(b.date) || b.date.localeCompare(a.date))[0]; }

export async function homeView(context, pull) {
  const [race, nar] = await Promise.all([next("race"), next("nar")]), ix = await load("index").catch(() => null), last = race ? null : await latest("race"), off = !race && !nar;
  const [a, b, res, quiz, liked, memo, numbers, F] = await Promise.all([race ? safe(ahead(race, context, pull)) : "", nar ? safe(ahead(nar, context, pull)) : "", last ? safe(results(last, context)) : "", safe(trial()), safe(fanList()), safe(memoSoon()), safe(dataLine()), load("forward").catch(() => null)]);
  const plans = plansView([...(race ? [] : [status(ix)]), ...nextOut(ix).filter((v) => !v.includes("もう出ています"))]), first = [race, nar].filter(Boolean).flatMap((s) => s.list.map((r) => ({ r, area: s.area }))).sort((p, q) => startOf(p.r) - startOf(q.r))[0];
  const soon = first ? `次は${first.r.date === today() ? "" : `${dayName(first.r.date)} `}${n(esc(first.r.time))} ${esc(first.r.course)}${n(first.r.no)}Rです。` : ix ? "いまは、これから走るレースがありません。" : "";
  return `<div class="page home"><h1>本気で読む。3Dで遊ぶ。</h1>
  <div class="ways"><a class="way" href="#${first ? `${first.area}-${first.r.date}` : "race"}"><span><b>本気で予想</b><span>本物のレースで、買うか見送るかを決めます。</span>${soon && `<small>${soon}</small>`}</span><span class="btn">レースを選ぶ</span></a>
  <a class="way play" href="#play"><img src="hero.webp" alt="" width="1600" height="640"><span><b>シミュレーションで遊ぶ</b><span>馬券とは関係なく、3Dや腕だめしで楽しみます。</span></span><span class="btn line">遊びを選ぶ</span></a></div>
  ${startLine()}
  <div class="split"><div>${off ? `${plans}${res}` : race ? `${a}${b}` : `${plans}${b}`}</div><div>${race ? plans : ""}${memo}${numbers}<section><h2>推し馬</h2>${liked}</section>${quiz}${off ? "" : res}</div></div>
  <section class="truth"><h2>この予想の実力</h2><p>過去5,784レースでは、どの買い方も<a href="#record">続けるとお金が減りました</a>。馬券は余裕のある金額で買ってください。</p>${dailyLine(F)}</section></div>`;
}
export async function myView(wallet) {
  const looks = saved(), worn = Object.entries(looks).filter(([k]) => !k.startsWith("@")).reverse(), used = spent(wallet), c = career(), duels = counted((await review().catch(() => [])).flatMap((d) => d.open)), visits = await loadVisits().catch(() => null), memos = await memoList().catch(() => "");
  return `<div class="page"><h1>マイページ</h1><div class="split"><div><section><h2>推し馬</h2>${await fanList()}<form class="find" id="find"><label>馬を探す<input name="word" type="search" placeholder="馬名の一部" autocomplete="off" minlength="2" required></label><button class="btn line small">探す</button></form><div data-found role="status"></div></section>
  ${memos ? `<section><h2>馬のメモ</h2>${memos}</section>` : ""}
  <section><h2>着せ替えた馬</h2>${worn.length ? `<ul class="fans">${worn.map(([name, v]) => { const body = `${face(name)}<span class="name">${nm({ name })}<small>${esc(v.from ?? "")}</small></span>`; return `<li>${LINK.test(v.at ?? "") ? `<a href="${esc(v.at)}">${body}</a>` : `<div>${body}</div>`}</li>`; }).join("")}</ul>` : `<p class="sub">まだありません。「遊ぶ」の「馬の着せ替え」で変えられます。</p>`}</section></div>
  <div><section><h2>予想のお知らせ</h2><p>${noticeState()}<a href="#notice">設定する</a></p></section>
  <section><h2>腕だめしの成績</h2>${c.days ? `<dl class="key3"><div><dt>的中</dt><dd class="n">${c.hits}/${c.days * 5}</dd></div><div><dt>3着以内</dt><dd class="n">${c.hits + c.near}/${c.days * 5}</dd></div><div><dt>サイトの予想に</dt><dd class="n">${c.won}勝${c.days - c.won - c.even}敗</dd></div></dl>${c.even ? `<p class="sub">引き分けは${c.even}日です。</p>` : ""}` : `<p class="sub">5問を解くと、成績が出ます。</p>`}${duels.length ? `<p>これから走るレースの挑戦は${n(duels.length)}レース中${n(duels.filter((v) => v.res.me === 1).length)}レース的中です。</p>` : ""}<p class="row"><a class="btn line small" href="#quiz">今日の5問</a><a class="btn line small" href="#duel">これから走る5レース</a></p></section>
  <section><h2>自分の補正の成績</h2>${ledgerView()}</section>
  <section><h2>毎回1万円の成績</h2><p>買うと決めたレースを、1万円ずつ買ったことにした成績です。<a href="#paper">成績を見る</a></p></section>
  <section><h2>今月の馬券</h2><p>${n(yen(used))}円 / 上限${n(yen(wallet.limit))}円　<a href="#money">記録と上限</a></p></section>
  <section><h2>記録の引っ越しと控え</h2>${heldBack() ? `<p>この端末の記録は、別の合言葉で使っていたものなので、サーバーに控えていません。</p><p class="row"><button class="btn line small" data-claim>いまの合言葉の記録にする</button></p>` : `<p class="sub">推し馬・腕だめし・補正・着せ替えの記録は、サーバーにも自動で控えます。端末を変えても、同じ合言葉で戻ります。</p>`}<p class="sub">収支・印・自分で組んだ買い目は、この端末の中だけにあり、長く開かないと消えることがあります。</p><p class="row"><button class="btn line small" data-backup>控えを保存する</button><label class="btn line small">控えから戻す<input type="file" accept="application/json" data-restore class="sr"></label></p><p class="sub" data-kept role="status"></p>${more("消えにくくするには", `<p class="sub">このサイトを、端末のホーム画面に追加しておくと消えにくくなります。</p>`)}</section>
  ${visitsLine(visits)}</div></div></div>`;
}
// 控え。この端末の記録を1つのファイルにまとめる
const KEYS = ["wallet", "prefs", "notes", "looks", "sound", "quiz", "duel", "fans", "faces", "tune", "ledger"];
export const backup = () => JSON.stringify({ app: "kaidoki-keiba", on: today(), data: Object.fromEntries(KEYS.map((k) => [k, localStorage.getItem(k)]).filter(([, v]) => v)) });
// 控えは、ほかの人から受け取ったファイルかもしれない。画面の作りを壊せる文字（< > "）や、外へ飛ぶ行き先を含む記録は受け取らない
const LINK = /^#(race|nar|classic)-[\w-]+$/, PHOTO = /^data:image\/jpeg;base64,[\w+/=]+$/;
// 形の違う記録は、画面を開けなくするので受け取らない
const each = (v, f) => Object.values(v).every((e) => e && typeof e === "object" && f(e)), SHAPE = { wallet: (v) => Number.isFinite(v.limit) && Array.isArray(v.bets) && each(v.bets, (b) => Number.isFinite(b.stake) && Number.isFinite(b.back) && typeof b.on === "string"), quiz: (v) => each(v, (d) => Array.isArray(d.ids) && Array.isArray(d.picks)), duel: (v) => each(v, (d) => d.picks && each(d.picks, (k) => k.area in AREA)), fans: (v) => each(v, (f) => typeof f.since === "string" && (f.last == null || Array.isArray(f.last))), looks: (v) => each(v, () => true), notes: (v) => each(v, (m) => m.marks && m.b && Array.isArray(m.cart)), tune: (v) => each(v, (g) => !Array.isArray(g) && Object.values(g).every(Number.isFinite)), ledger: ledgerOk };
const sound = (v, depth = 0) => depth < 8 && (v === null || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && v.length < 60000 && !/[<>"]/.test(v)) || (typeof v === "object" && Object.entries(v).every(([k, w]) => !/[<>"]/.test(k) && k !== "__proto__" && sound(w, depth + 1))));
export function restore(text) {
  const d = JSON.parse(text); if (d?.app !== "kaidoki-keiba" || typeof d.data !== "object" || !d.data) throw new Error("このサイトの控えではありません"); let n = 0;
  for (const k of KEYS) { if (typeof d.data[k] !== "string") continue; let v; try { v = JSON.parse(d.data[k]); } catch { continue; } if (!v || typeof v !== "object" || Array.isArray(v) || !sound(v) || !(SHAPE[k]?.(v) ?? true)) continue; if (k === "looks") for (const e of Object.values(v)) if (e && "at" in e && !LINK.test(e.at)) delete e.at; if (k === "faces" && !Object.values(v).every((f) => PHOTO.test(f))) continue; localStorage.setItem(k, JSON.stringify(v)); n++; } return n;
}
export { store };
