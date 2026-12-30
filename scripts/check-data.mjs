// 画面用のデータ（web/data）を、公開の前に点検する。見つけたことは、3つに分ける。
//   bad  中央のデータが壊れている、結果を先に知っている。失敗（1）で終わり、前の版が公開されたまま残る
//   nar  地方のデータの問題。中央まで止めないよう、公開は続ける（終わりの番号は3。見張りが知らせる）
//   note 本物にも起こりうる、画面が扱えること。書き出すだけ。ただし、これから走る日と、いちばん新しい終わった日で、同じことが半分を超えるレース（3つ以上）に起きていたら、壊れたとみなす。もっと前の日は、直らないまま止め続けないよう、書き出すだけ
// 使うのは2か所。毎日の更新（keiba/cloud.py の publish）は本物のデータに、画面のテスト（e2e/）は作りもののデータに使うので、両方の形がそろう。
// 使い方: node scripts/check-data.mjs [フォルダ]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DAY = /^\d{4}-\d\d-\d\d$/, BETS = ["win", "place", "quinella", "wide", "exacta", "trio", "trifecta"], RUN = 15, RECORDS = ["all", "surf", "dist", "course", "going", "jockey"];
const count = (v) => Number.isInteger(v) && v >= 0, some = (v) => Number.isFinite(v) && v > 0, text = (v) => typeof v === "string" && v.length > 0;

export function checkRace(r, { nar = false, date, note = [] } = {}) {
  const bad = [], tell = (ok, what) => { if (!ok) note.push(what); }, need = (ok, what) => { if (!ok) bad.push(what); }, hs = Array.isArray(r.horses) ? r.horses : [];
  need(/^\d{12}$/.test(r.id) && r.id.startsWith(String(r.date).replaceAll("-", "")), "番号と日付が合わない"); need(!date || r.date === date, "ほかの日のレースが混ざっている");
  need(text(r.course) && some(r.no) && /^\d{1,2}:\d\d$/.test(r.time) && some(r.distance), "競馬場・番号・発走時刻・距離のどれかがない");
  need(["芝", "ダート"].includes(r.surface) && ["良", "稍重", "重", "不良"].includes(r.going), "芝ダートか馬場の値が違う");
  need(hs.length > 1, "出走馬がいない"); need(new Set(hs.map((h) => h.no)).size === hs.length, "馬番が重なっている");
  for (const h of hs) {
    need(count(h.no) && h.no > 0 && h.frame >= 1 && h.frame <= 8 && text(h.name), `${h.no}番の馬番・枠番・名前`);
    need(h.odds === undefined ? nar : h.odds >= 1, `${h.no}番のオッズが${h.odds}`);
    need(h.edge === undefined || (Number.isFinite(h.edge) && Math.abs(h.edge) < 5), `${h.no}番の予想が${h.edge}`);
    tell(h.finish === undefined || (count(h.finish) && h.finish > 0), `${h.no}番の着順が${h.finish}`);
  }
  const told = hs.filter((h) => h.edge !== undefined).length; tell(!told || told === hs.length, `予想のない馬が${hs.length - told}頭いる`); // 予想を出したあとにオッズの付いた馬で起こる。画面は、そのレースの予想を使わない
  const pay = r.pay ?? {}; tell(Object.keys(pay).every((k) => BETS.includes(k)) && Object.values(pay).every((v) => Object.values(v).every(some)), "払戻の券種か金額");
  tell(r.out === undefined || (Array.isArray(r.out) && r.out.every((no) => count(no) && !hs.some((h) => h.no === no && h.finish))), "取消・除外の馬が、走ったことになっている");
  if (pay.win) tell(Object.keys(pay.win).every((no) => hs.some((h) => h.no === +no && h.finish === 1)), "単勝の払戻が、1着の馬と合わない");
  return bad;
}

// 馬ごとの近走。そのレースの日より後の成績が混ざると、結果を知って予想したことになる
export function checkHorses(cards, info) {
  const bad = [];
  for (const r of cards) for (const h of r.horses) {
    const v = info[`${r.id}/${h.no}`], at = `${r.id}/${h.no}`; if (!v) { bad.push(`${at} の近走がない`); continue; }
    if ("owner" in v || "breeder" in v) bad.push(`${at} に馬主か生産者の名前が入っている`);
    if (!Array.isArray(v.runs) || v.runs.some((q) => q.length !== RUN || !DAY.test(q[0]))) bad.push(`${at} の近走の形`); else if (v.runs.some((q) => q[0] >= r.date)) bad.push(`${at} の近走に、このレースの日以後の成績がある`);
    if (!RECORDS.every((k) => v.rec?.[k]?.length === 4 && v.rec[k].every(count))) bad.push(`${at} の条件ごとの成績`);
  }
  return bad;
}

// 「データ」の集計（keiba/stats.py）。予想とは別なので、おかしくても公開は止めず、書き出すだけ
export function checkNumbers(read, days) {
  const note = [], need = (ok, what) => { if (!ok) note.push(what); }, tally = (v) => Array.isArray(v) && v.length >= 4 && v.slice(0, 3).every(count) && v[1] <= v[2] && v[2] <= v[0] && (v[3] === null || v[3] >= 0), d = read("data"); if (!d) return ["データの集計: ファイルがない"];
  need(DAY.test(d.until) && d.weeks?.length > 0 && d.weeks.every((w) => w.places.length && w.places.every((p) => p.days.length && p.days.every((q) => DAY.test(q.day) && q.top5.length === 3 && q.low.length === 3))), "馬場の傾向の形");
  need(d.weeks?.every((w) => w.places.every((p) => p.days.every((q) => !q.fav || q.day < "2026-01-01" || q.day > "2026-12-20"))), "見せない期間（2026-01-01〜12-20）の人気の成績が入っている");
  for (const [key] of d.courses ?? []) { const c = read(`course-${key}`); need(c && ["gate", "style", "fav", "rest", "trip", "jockey", "sire", "damsire", "trainer"].every((k) => c[k]?.every(([, ...v]) => tally(v))), `course-${key} の形`); }
  for (const { date } of days.slice(0, 40)) { const s = read(`sheet-${date}`), info = read(`horses-${date}`) ?? {}; if (!s) { note.push(`sheet-${date} がない`); continue; } need(Object.entries(s).every(([id, hs]) => Object.entries(hs).every(([no, h]) => !info[`${id}/${no}`] || h.runs.length === Math.min(10, info[`${id}/${no}`].runs.length))), `sheet-${date} の近走の数が、出馬表と合わない`); }
  return note.map((v) => `データの集計: ${v}`);
}

export function check(dir) {
  const bad = [], nar = [], note = [], isNar = (file) => file.startsWith("nar-"), say = (file, list, to = isNar(file) ? nar : bad) => list.forEach((v) => to.push(`${file}: ${v}`));
  const read = (name) => { try { return JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), "utf8")); } catch (e) { say(name, [e.code === "ENOENT" ? "ファイルがない" : `読めない（${e.message}）`]); return null; } };
  const group = (name, cards, info, more) => { if (!cards || !info) return; if (!cards.length) say(name, ["レースが1つもない"]); if (new Set(cards.map((r) => r.id)).size !== cards.length) say(name, ["同じレースが2つある"]); const often = {}; for (const r of cards) { const small = []; say(`${name} ${r.id}`, checkRace(r, { ...more, note: small })); say(`${name} ${r.id}`, small, note); for (const k of new Set(small.map((v) => v.replace(/\d+|null|undefined/g, "")))) often[k] = (often[k] ?? 0) + 1; } if (more.fresh) say(name, Object.entries(often).filter(([, n]) => n >= 3 && n > cards.length / 2).map(([k, n]) => `${n}レースで同じ問題: ${k}`)); say(name, checkHorses(cards, info)); };
  let races = 0;
  for (const [index, day, horses, local] of [["index", "day-", "horses-", false], ["nar-index", "nar-", "nar-horses-", true]]) {
    if (local && !fs.existsSync(path.join(dir, "nar-index.json"))) continue; // 地方は、始める前と手元の書き出しではないことがある
    try {
      const ix = read(index), days = ix?.days?.map((d) => d.date) ?? []; if (ix && !days.length) say(index, ["開催日が1つもない"]); if (days.some((d, i) => !DAY.test(d) || (i && d >= days[i - 1]))) say(index, ["開催日が新しい順に並んでいない"]);
      for (const { date, ahead } of ix?.days ?? []) {
        const cards = read(day + date); group(day + date, cards, read(horses + date), { nar: local, date, fresh: ahead || date === ix.days.find((d) => !d.ahead)?.date }); races += cards?.length ?? 0;
        if (cards && ahead && !local) { const left = cards.filter((r) => r.asOf); if (!left.length) say(day + date, ["これから走る日なのに、発走前のレースがない"]); else if (!left.some((r) => r.horses.some((h) => h.edge))) say(day + date, ["予想が1つも入っていない"]); }
      }
      if (!local) for (let k = 0; k < (ix?.quiz ?? 0); k++) { const q = read(`quiz${k}`); if (q) { if (q.races.length !== 5) say(`quiz${k}`, ["5問ない"]); for (const r of q.races) if (!r.horses.some((h) => h.finish === 1)) say(`quiz${k}`, [`${r.id} に1着の馬がいない`]); } }
    } catch (e) { say(index, [`点検の途中で止まった（${e.message}）`]); } // レースの形そのものが違うとき
  }
  group("classic", read("classic"), read("classic-horses"), {});
  const record = read("record"), forward = read("forward"); if (record && !(some(record.cal?.b) && record.rows?.length)) say("record", ["実績か、確率の係数がない"]); if (forward) for (const o of [forward, forward.nar]) if (!(Number.isFinite(o?.rule?.s) && o.rule.s >= 0 && Number.isFinite(o.rule.a) && Number.isFinite(o.rule.g))) say("forward", ["買うかを決める値がない"]); for (const [name, o] of [["中央", forward], ["地方", forward?.nar]]) if (o?.daily && !o.daily.every((d) => DAY.test(d.d) && d.d > "2026-12-20" && [d.ran, d.told, d.n, d.ours, d.crowd].every(count) && d.told <= d.ran && d.n <= d.told && d.ours <= d.n && d.crowd <= d.n && d.like?.every(Number.isFinite))) note.push(`forward: ${name}の毎日の記録の形`);
  const pace = read("pace"); if (pace && !(some(pace.front) && pace.early?.length === 4 && pace.late?.length === 4 && ["芝", "ダート"].every((k) => Number.isFinite(pace.crowd?.[k]) && ["短", "中", "長"].every((d) => ["良", "稍重", "重"].every((g) => Number.isFinite(pace.edge?.[`${k}/${d}/${g}`])))) && pace.par && pace.laps)) say("pace", ["シミュレーションの係数が足りない"]);
  { const quiet = (name) => { try { return JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), "utf8")); } catch { return null; } }; try { note.push(...checkNumbers(quiet, quiet("index")?.days ?? [])); } catch (e) { note.push(`データの集計: 点検の途中で止まった（${e.message}）`); } }
  return { bad, nar, note, races };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { bad, nar, note, races } = check(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "web", "data"));
  for (const [title, list] of [["問題が見つかった。公開しない", bad], ["地方のデータに問題がある。公開は続ける", nar], ["気になる所（公開は続ける）", note]]) if (list.length) { console.log(`データの点検: ${title}（${list.length}件）`); list.slice(0, 20).forEach((v) => console.log(` ${v}`)); }
  console.log(`${races}レースを点検した`); process.exitCode = bad.length ? 1 : nar.length ? 3 : 0;
}
