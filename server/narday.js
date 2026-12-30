// 地方競馬の直前オッズを、発走の30分前・10分前・5分前の分だけ残す。公式サイトの「データダウンロード機能」の当日ファイルだけを使う。
//
// - 当日ファイルは2分に1回までと決められているので、125秒以上空ける。1回で全場・全レースが入っているため、時刻の重なるレースはまとめて残す。
// - 403 / 429 が返ったら、その日は取得をやめる。取得元の決まりの詳細は keiba/nar/fetch.py。
// - オッズの時刻は書かれていないので、取った時刻を残す。値は2分ごとの更新なので、最大で2分ほど古い。
import { KEEP_DAYS, MIN, due, jst, postAt } from "./raceday.js";
import { unzip } from "./zip.js";
import { shares } from "../web/pools.js";

const SOURCE = "https://www.keiba.go.jp/KeibaWeb/DataDownload/OddsDataDownload?type=daily", AGENT = "horse-racing-results-research/1.0 (automated; sequential; 2min interval)";
export const GAP = 125e3;
// keiba/nar/parse.py と同じ番号
export const CODE = { 門別: "36", 盛岡: "40", 水沢: "41", 浦和: "42", 船橋: "43", 大井: "44", 川崎: "45", 金沢: "46", 笠松: "47", 名古屋: "48", 園田: "50", 姫路: "51", 高知: "54", 佐賀: "55" };
const BET = { 複勝: "place", 馬複: "quinella", 馬単: "exacta", ワイド: "wide", "３連複": "trio", "３連単": "trifecta" }, ORDERED = new Set(["exacta", "trifecta"]);

// 全場のオッズのうち、want のレースだけを読む。{ レースの番号: { win: {馬番: オッズ}, pool: {券種: {"1-2": オッズ}} } }
export function parseDay(csv, day, want) {
  const ymd = day.replaceAll("-", ""), out = {};
  for (const line of csv.split("\n")) {
    const c = line.split(","), code = CODE[c[0]]; if (!code || c[1] !== ymd) continue;
    const id = `${ymd}${code}${c[2].padStart(2, "0")}`, odds = +c[7]; if (!want.has(id) || !(odds > 0)) continue;
    const r = (out[id] ??= { win: {}, pool: {} }); if (c[3] === "単勝") { r.win[+c[4]] = odds; continue; }
    const bet = BET[c[3]]; if (!bet) continue;
    const nos = [c[4], c[5], c[6]].filter(Boolean).map(Number); if (!ORDERED.has(bet)) nos.sort((a, b) => a - b);
    (r.pool[bet] ??= {})[nos.join("-")] = odds;
  }
  return out;
}

export class NarDay {
  constructor(state, env, tools = {}) { this.box = state.storage; this.env = env; this.now = tools.now || Date.now; this.net = tools.fetch || ((...a) => fetch(...a)); }

  async plan() { // 予定は、朝の更新が作った出馬表（nar-<日付>.json）から立てる
    const day = jst(this.now()).slice(0, 10), old = await this.box.get("plan"); if (old?.day === day) return old;
    const file = await this.env.ASSETS.fetch(new Request(`https://assets.local/data/nar-${day}.json`)), cards = file.ok ? await file.json().catch(() => null) : null;
    if (!cards?.length) return null;
    const plan = { day, races: cards.map((r) => ({ id: r.id, post: postAt(day, r.time) })) }; await this.box.put("plan", plan); return plan;
  }
  async log(plan) { const out = {}; for (const [k, v] of await this.box.list({ prefix: `shot:${plan.day}:` })) out[k.split(":")[2]] = v; return out; }

  async alarm() {
    const plan = await this.plan();
    if (!plan) { if (+jst(this.now()).slice(11, 13) < 12) await this.box.setAlarm(this.now() + 15 * MIN); return; } // 出馬表がまだなら、昼まで見直す
    const log = await this.log(plan), now = due(plan, log, this.now()).filter((t) => t.start <= this.now()), last = (await this.box.get("last")) || 0, first = !(await this.box.get(`now:${plan.day}`));
    if ((now.length || first) && this.now() - last >= GAP) { // 朝の1回目は、全レースの途中のオッズを画面に出すために取る
      await this.box.put("last", this.now());
      try {
        const r = await this.net(SOURCE, { headers: { "User-Agent": AGENT }, signal: AbortSignal.timeout(60000) });
        if (r.status === 403 || r.status === 429) return this.finish(plan, log, `取得を拒否された（${r.status}）`);
        if (!r.ok) throw new Error(`取得できない（${r.status}）`);
        const ahead = new Set(plan.races.filter((q) => q.post > this.now()).map((q) => q.id)), got = parseDay(await unzip(new Uint8Array(await r.arrayBuffer()), (n) => n.endsWith("odds.csv")), plan.day, ahead);
        const seen = (await this.box.get(`now:${plan.day}`)) || {}; for (const [id, q] of Object.entries(got)) { q.share = shares(q.win, q.pool); if (Object.keys(q.win).length) seen[id] = { at: this.now(), win: q.win, share: q.share }; }
        await this.box.put(`now:${plan.day}`, seen);
        for (const t of now) if (got[t.id] && Object.keys(got[t.id].win).length) { (log[t.id] ||= []).push({ slot: t.slot, at: this.now(), ...got[t.id] }); await this.box.put(`shot:${plan.day}:${t.id}`, log[t.id]); }
      } catch (e) { console.log(`地方のオッズ ${e.message}`); }
    }
    const rest = due(plan, log, this.now()); if (!rest.length) return this.finish(plan, log);
    await this.box.setAlarm(Math.max(rest[0].start, ((await this.box.get("last")) || 0) + GAP, this.now() + 1000));
  }

  async finish(plan, log, stopped = null) {
    await this.env.STATE.put(`nar-odds/${plan.day}`, JSON.stringify({ day: plan.day, posts: Object.fromEntries(plan.races.map((r) => [r.id, r.post])), log, ...(stopped ? { stopped } : {}) }), { expirationTtl: 30 * 86400 }); // 1日分が数MBになるので、30日で消す。採点に使う分は、朝の更新が小さくして残す
    const limit = jst(this.now() - KEEP_DAYS * 24 * 60 * MIN).slice(0, 10); for (const prefix of ["shot:", "now:"]) for (const k of (await this.box.list({ prefix })).keys()) if (k.split(":")[1] < limit) await this.box.delete(k);
  }

  // /start は朝の合図、/<日付> は全レースの最新の単勝と、ほかの券種の売れ方、/<日付>/<レースの番号> は1レースの全券種
  async fetch(request) {
    const [, day, id] = new URL(request.url).pathname.split("/");
    if (day === "start") { if (!(await this.box.getAlarm())) await this.box.setAlarm(this.now() + 1000); return new Response(null, { status: 204 }); }
    if (day === "state") { const plan = await this.box.get("plan"), today = jst(this.now()).slice(0, 10); if (plan?.day !== today) return Response.json({}); const now = (await this.box.get(`now:${today}`)) || {}, ran = plan.races.filter((r) => r.post <= this.now()); return Response.json({ day: today, due: ran.length, have: ran.filter((r) => now[r.id]).length }); } // 見張り用。数だけを返す
    if (!/^\d{4}-\d\d-\d\d$/.test(day)) return Response.json({ races: {} });
    if (id) return Response.json({ day, shots: (await this.box.get(`shot:${day}:${id}`)) || [] });
    const now = (await this.box.get(`now:${day}`)) || {}; return Response.json({ day, races: Object.fromEntries(Object.entries(now).map(([k, q]) => [k, { asOf: jst(q.at).slice(11, 16), odds: q.win, share: q.share }])) });
  }
}
