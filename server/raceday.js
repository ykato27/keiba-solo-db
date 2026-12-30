// 開催日の単勝オッズを、発走の30分前・10分前・5分前に記録する。Durable Object の中で、目覚まし（alarm）で動く。
//
// - 取得の決まりは keiba/download.py と同じ。1件ずつ、3秒以上空ける。403 / 429 が返ったら、その日は取得をやめる。
// - 決めた時刻を過ぎた分は取り直さない。遅れて取った値を「5分前」と呼ぶと、あとの検証が甘くなるため（keiba/snapshot.py と同じ）。
// - 最後のレースが終わったら、1日分を KV の odds/<日付> に置く。毎日の更新（keiba/cloud.py）が、それを過去の記録に足す。
const SOURCE = "https://jra.jp/JRAEN/AP/kaisai/", AGENT = "horse-racing-results-research/1.0 (automated; sequential; 3s interval)";
export const MIN = 60e3, GAP = 3000, KEEP_DAYS = 14;
export const SLOTS = { t30: [30, 20], t10: [10, 7], t05: [5, 2] }; // [何分前から, 何分前まで]
export const jst = (ms) => new Date(ms + 9 * 60 * MIN).toISOString(); // 日本時間の文字列。末尾の Z は使わない
export const postAt = (day, time) => Date.parse(`${day}T${time.padStart(5, "0")}:00+09:00`);

// 一覧のページから、レースごとの番号（回・日）を読む
export function parseRefs(html) {
  const out = {};
  for (const [, ymd, jo, kai, hi, no] of html.matchAll(/displayRunning\('SelectRunning',\s*'(\d{8})',\s*'(\d\d)',\s*'(\d\d)',\s*'(\d\d)',\s*'(\d{1,2})'\)/g)) out[`${ymd}${jo}${no.padStart(2, "0")}`] = { raceYmd: ymd, raceJoCd: jo, raceKai: kai, raceHi: hi, raceNo: no.padStart(2, "0") };
  return out;
}

// 発走前のページから、オッズの時刻・発走時刻・馬番ごとの単勝オッズを読む。結果が出た後のページは受け付けない
export function parseOdds(html) {
  const shown = html.match(/As of\s*(\d{1,2}:\d\d)/), post = html.match(/Post time\s*(\d{1,2}:\d\d)/);
  if (!shown || !post || html.includes("PAY-OFF")) return null;
  const odds = {};
  for (const row of html.split(/<tr[\s>]/i)) {
    if (!row.includes('horseno="')) continue;
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1].replace(/<[^>]*>/g, " ").trim());
    if (cells.length === 11 && /^\d+$/.test(cells[1]) && +cells[10] >= 1) odds[+cells[1]] = +cells[10]; // 取消の馬には数字がない
  }
  return Object.keys(odds).length ? { asOf: shown[1], post: post[1], odds } : null;
}

// まだ済んでいない記録を、始める時刻の順に並べる。期限を過ぎたものは入れない
export function due(plan, log, now) {
  const out = [];
  for (const r of plan.races) for (const [slot, [from, to]] of Object.entries(SLOTS)) {
    const start = r.post - from * MIN, end = r.post - to * MIN;
    if (end >= now && !log[r.id]?.some((s) => s.slot === slot)) out.push({ id: r.id, slot, start, end });
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

export class RaceDay {
  constructor(state, env, tools = {}) {
    this.box = state.storage; this.env = env;
    this.now = tools.now || Date.now; this.wait = tools.wait || ((ms) => new Promise((ok) => setTimeout(ok, ms))); this.net = tools.fetch || ((...a) => fetch(...a));
  }

  async page(path, body) {
    const last = (await this.box.get("last")) || 0, rest = last + GAP - this.now();
    if (rest > 0) await this.wait(Math.min(rest, GAP));
    try {
      const r = await this.net(SOURCE + path, { method: "POST", body: new URLSearchParams(body), headers: { "User-Agent": AGENT, "Accept-Language": "en-US,en;q=0.9" }, signal: AbortSignal.timeout(30000) });
      if (r.status === 403 || r.status === 429) throw Object.assign(new Error(`取得を拒否された（${r.status}）`), { blocked: true });
      const html = await r.text();
      if (!r.ok || html.includes("SYSTEM ERROR OCCURRED")) throw new Error(`取得できない（${r.status}）`);
      return html;
    } finally { await this.box.put("last", this.now()); }
  }

  // 今日の予定を立てる。出馬表がまだ載っていなければ、10分ごとに10時まで見直す
  async plan() {
    const day = jst(this.now()).slice(0, 10), old = await this.box.get("plan");
    if (old?.day === day) return old;
    const file = await this.env.ASSETS.fetch(new Request(`https://assets.local/data/day-${day}.json`)), cards = file.ok ? await file.json().catch(() => null) : null;
    const ahead = cards?.filter((r) => r.asOf); // 結果が入ったレースには asOf がない
    if (!ahead?.length) {
      if (+jst(this.now()).slice(11, 13) < 10) await this.box.setAlarm(this.now() + 10 * MIN);
      return null;
    }
    const refs = parseRefs(await this.page("raceSelect", { raceYmd: day.replaceAll("-", "") }));
    const plan = { day, races: ahead.filter((r) => refs[r.id]).map((r) => ({ id: r.id, post: postAt(day, r.time), ref: refs[r.id] })) };
    await this.box.put("plan", plan); await this.box.put(`log:${day}`, {});
    return plan;
  }

  async alarm() {
    let plan;
    try { plan = await this.plan(); } catch (e) { // 一覧を取れないときは、10分後にやり直す。拒否されたら、この日はやめる
      console.log(e.message); if (!e.blocked && +jst(this.now()).slice(11, 13) < 16) await this.box.setAlarm(this.now() + 10 * MIN);
      return;
    }
    if (!plan) return;
    const key = `log:${plan.day}`, log = (await this.box.get(key)) || {}, tried = {};
    for (let next; (next = due(plan, log, this.now()).find((t) => (tried[t.id + t.slot] || 0) < 2)) && next.start <= this.now();) {
      const race = plan.races.find((r) => r.id === next.id), mark = next.id + next.slot; tried[mark] = (tried[mark] || 0) + 1;
      try {
        const got = parseOdds(await this.page("running", race.ref));
        if (!got) throw new Error("発走前のページではない");
        if (this.now() > next.end) continue; // 待っている間に期限が過ぎたら、その名前では残さない
        (log[next.id] ||= []).push({ slot: next.slot, at: this.now(), asOf: got.asOf, odds: got.odds });
        const post = postAt(plan.day, got.post); if (post !== race.post) { race.post = post; await this.box.put("plan", plan); } // 発走時刻の変更に合わせる
        await this.box.put(key, log);
      } catch (e) {
        console.log(`${next.id} ${next.slot} ${e.message}`);
        if (e.blocked) { await this.finish(plan, log, e.message); return; }
      }
    }
    const rest = due(plan, log, this.now()).filter((t) => (tried[t.id + t.slot] || 0) < 2);
    if (rest.length) await this.box.setAlarm(Math.max(rest[0].start, this.now() + 1000)); else await this.finish(plan, log);
  }

  async finish(plan, log, stopped = null) {
    await this.env.STATE.put(`odds/${plan.day}`, JSON.stringify({ day: plan.day, posts: Object.fromEntries(plan.races.map((r) => [r.id, r.post])), log, ...(stopped ? { stopped } : {}) }));
    const limit = `log:${jst(this.now() - KEEP_DAYS * 24 * 60 * MIN).slice(0, 10)}`;
    for (const k of (await this.box.list({ prefix: "log:" })).keys()) if (k < limit) await this.box.delete(k);
  }

  // /start は朝の合図（8:40）、/<日付> は画面からの読み取り。朝の更新と取得が重ならないように、9時から始める
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/start") { if (!(await this.box.getAlarm())) await this.box.setAlarm(Math.max(this.now() + 1000, postAt(jst(this.now()).slice(0, 10), "9:00"))); return new Response(null, { status: 204 }); }
    if (path === "/state") { const plan = await this.box.get("plan"), today = jst(this.now()).slice(0, 10); if (plan?.day !== today) return Response.json({}); const log = (await this.box.get(`log:${today}`)) || {}, ran = plan.races.filter((r) => r.post <= this.now()); return Response.json({ day: today, due: ran.length, have: ran.filter((r) => log[r.id]?.length).length }); } // 見張り用。数だけを返す
    const day = path.slice(1), log = /^\d{4}-\d\d-\d\d$/.test(day) ? await this.box.get(`log:${day}`) : null;
    return Response.json({ day, races: Object.fromEntries(Object.entries(log || {}).map(([id, shots]) => [id, shots.map(({ slot, asOf, odds }) => ({ slot, asOf, odds }))])) });
  }
}
