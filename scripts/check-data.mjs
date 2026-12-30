// 画面用のデータ（web/data）を、公開の前に点検する。1つでもおかしければ失敗で終わり、前の版が公開されたまま残る。
// 使うのは2か所。毎日の更新（keiba/cloud.py の publish）は本物のデータに、画面のテスト（e2e/）は作りもののデータに使うので、両方の形がそろう。
// 使い方: node scripts/check-data.mjs [フォルダ]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DAY = /^\d{4}-\d\d-\d\d$/, BETS = ["win", "place", "quinella", "wide", "exacta", "trio", "trifecta"], RUN = 15, RECORDS = ["all", "surf", "dist", "course", "going", "jockey"];
const count = (v) => Number.isInteger(v) && v >= 0, some = (v) => Number.isFinite(v) && v > 0, text = (v) => typeof v === "string" && v.length > 0;

export function checkRace(r, { nar = false, date } = {}) {
  const bad = [], need = (ok, what) => { if (!ok) bad.push(what); }, hs = Array.isArray(r.horses) ? r.horses : [];
  need(/^\d{12}$/.test(r.id) && r.id.startsWith(String(r.date).replaceAll("-", "")), "番号と日付が合わない"); need(!date || r.date === date, "ほかの日のレースが混ざっている");
  need(text(r.course) && some(r.no) && /^\d{1,2}:\d\d$/.test(r.time) && some(r.distance), "競馬場・番号・発走時刻・距離のどれかがない");
  need(["芝", "ダート"].includes(r.surface) && ["良", "稍重", "重", "不良"].includes(r.going), "芝ダートか馬場の値が違う");
  need(hs.length > 1, "出走馬がいない"); need(new Set(hs.map((h) => h.no)).size === hs.length, "馬番が重なっている");
  for (const h of hs) {
    need(count(h.no) && h.no > 0 && h.frame >= 1 && h.frame <= 8 && text(h.name), `${h.no}番の馬番・枠番・名前`);
    need(h.odds === undefined ? nar : h.odds >= 1, `${h.no}番のオッズが${h.odds}`);
    need(h.edge === undefined || (Number.isFinite(h.edge) && Math.abs(h.edge) < 5), `${h.no}番の予想が${h.edge}`);
    need(h.finish === undefined || (count(h.finish) && h.finish > 0), `${h.no}番の着順が${h.finish}`);
  }
  const told = hs.filter((h) => h.edge !== undefined).length; need(!told || told === hs.length, `予想のない馬が${hs.length - told}頭いる`); // 1頭でも欠けると、画面はレース全体の予想を使わなくなる
  const pay = r.pay ?? {}; need(Object.keys(pay).every((k) => BETS.includes(k)) && Object.values(pay).every((v) => Object.values(v).every(some)), "払戻の券種か金額");
  if (pay.win) need(Object.keys(pay.win).every((no) => hs.some((h) => h.no === +no && h.finish === 1)), "単勝の払戻が、1着の馬と合わない");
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

export function check(dir) {
  const bad = [], say = (file, list) => list.forEach((v) => bad.push(`${file}: ${v}`));
  const read = (name) => { try { return JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), "utf8")); } catch (e) { say(name, [e.code === "ENOENT" ? "ファイルがない" : `読めない（${e.message}）`]); return null; } };
  const group = (name, cards, info, more) => { if (!cards || !info) return; if (!cards.length) say(name, ["レースが1つもない"]); if (new Set(cards.map((r) => r.id)).size !== cards.length) say(name, ["同じレースが2つある"]); for (const r of cards) say(`${name} ${r.id}`, checkRace(r, more)); say(name, checkHorses(cards, info)); };
  let races = 0;
  for (const [index, day, horses, nar] of [["index", "day-", "horses-", false], ["nar-index", "nar-", "nar-horses-", true]]) {
    if (nar && !fs.existsSync(path.join(dir, "nar-index.json"))) continue; // 地方は、始める前と手元の書き出しではないことがある
    const ix = read(index), days = ix?.days?.map((d) => d.date) ?? []; if (ix && !days.length) say(index, ["開催日が1つもない"]); if (days.some((d, i) => !DAY.test(d) || (i && d >= days[i - 1]))) say(index, ["開催日が新しい順に並んでいない"]);
    for (const { date, ahead } of ix?.days ?? []) {
      const cards = read(day + date); group(day + date, cards, read(horses + date), { nar, date }); races += cards?.length ?? 0;
      if (cards && ahead && !nar) { const left = cards.filter((r) => r.asOf); if (!left.length) say(day + date, ["これから走る日なのに、発走前のレースがない"]); else if (!left.some((r) => r.horses.some((h) => h.edge))) say(day + date, ["予想が1つも入っていない"]); }
    }
    if (!nar) for (let k = 0; k < (ix?.quiz ?? 0); k++) { const q = read(`quiz${k}`); if (q) { if (q.races.length !== 5) say(`quiz${k}`, ["5問ない"]); for (const r of q.races) if (!r.horses.some((h) => h.finish === 1)) say(`quiz${k}`, [`${r.id} に1着の馬がいない`]); } }
  }
  group("classic", read("classic"), read("classic-horses"), {});
  const record = read("record"), forward = read("forward"); if (record && !(some(record.cal?.b) && record.rows?.length)) say("record", ["実績か、確率の係数がない"]); if (forward) for (const o of [forward, forward.nar]) if (!(some(o?.rule?.s) && Number.isFinite(o.rule.a) && Number.isFinite(o.rule.g))) say("forward", ["買うかを決める値がない"]);
  const pace = read("pace"); if (pace && !(some(pace.front) && pace.early?.length === 4 && pace.late?.length === 4 && ["芝", "ダート"].every((k) => Number.isFinite(pace.crowd?.[k]) && ["短", "中", "長"].every((d) => ["良", "稍重", "重"].every((g) => Number.isFinite(pace.edge?.[`${k}/${d}/${g}`])))) && pace.par && pace.laps)) say("pace", ["シミュレーションの係数が足りない"]);
  return { bad, races };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { bad, races } = check(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "web", "data"));
  if (bad.length) { console.error(`データの点検で${bad.length}件の問題が見つかった。公開しない`); bad.slice(0, 20).forEach((v) => console.error(` ${v}`)); process.exit(1); }
  console.log(`データの点検に通った（${races}レース）`);
}
