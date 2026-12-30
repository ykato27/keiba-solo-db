// 「買う」と決めたレースを、毎回1万円ずつ買ったことにした記録。合言葉を渡した人ごとに Durable Object を1つ使うので、ほかの人の記録とは混ざらない。
//
// - 決められるのも、取り消せるのも、発走の前だけ。時刻はサーバーが見るので、結果を見てから足したり消したりはできない。
// - 1レースに残るのは1件。発走の前に決め直したら、新しい方だけを残す。
// - サイトを開いた日も、同じ所に1人1行で残す（/seen）。日付だけで、時刻・見たページ・操作は残さない。
// - 馬のメモ（memos）も、同じ人ごとの場所に置く。
// - 知らせの送り先（push）も、受け取ると決めた人の分だけ、同じ所に置く。鍵は、人の記録とは別の1つに置く。
// - 推し馬などの端末の記録の控え（kept）も、同じ人ごとの場所に置く。収支は置かない。
// - 結果は画面用のデータ（day-・nar-）から読んで採点し、採点の結果も残す。地方のデータは30日で消えるため。
import { AIMS, ORDERED, SIZE } from "../web/plan.js";
import { FLAT } from "../web/stake.js";
import { KEPT, MOST, markOf } from "../web/mark.js";
import { postAt } from "./raceday.js";
import { DEVICES, endpointOf, makeKeys, ring } from "./push.js";

export const OWNER = "me"; // サイトを作った人の記号。みんなの開いた日を見られるのは、この人だけ。worker.js から値を export すると Cloudflare で起動しないので、ここに置く
const FILE = { race: "day-", nar: "nar-" }, LOST = 14 * 864e5; // 14日たっても結果が出ないレースは、中止とみなして返還にする
const sum = (a) => a.reduce((x, y) => x + y, 0), money = (v) => Number.isInteger(v) && v >= 100 && v % 100 === 0;
class Refused extends Error {}
const must = (ok, why) => { if (!ok) throw new Refused(why); };

// 画面から届いた記録を確かめ、残す形にする
export function read(v, r) {
  const has = new Set(r.horses.map((h) => h.no)), wrong = "記録の形が違います。", p = Object.entries(v?.p ?? {});
  must(v && (v.way === "judge" || (v.way === "aim" && AIMS.includes(v.aim))) && typeof v.own === "boolean" && typeof v.asOf === "string" && /^[\d:/ ]{0,12}$/.test(v.asOf), wrong);
  must(Array.isArray(v.bets) && v.bets.length && v.bets.every((b) => Object.hasOwn(SIZE, b?.t) && money(b.stake) && Array.isArray(b.nos) && b.nos.length === SIZE[b.t] && new Set(b.nos).size === b.nos.length && b.nos.every((no) => has.has(no))), wrong);
  const bets = v.bets.map(({ t, nos, stake }) => ({ t, nos: ORDERED[t] ? nos : [...nos].sort((a, b) => a - b), stake }));
  must(new Set(bets.map((b) => b.t + b.nos.join("-"))).size === bets.length, wrong); must(sum(bets.map((b) => b.stake)) === FLAT, `1レースの合計は${FLAT}円にしてください。`);
  must(p.length && p.every(([no, q]) => has.has(+no) && Array.isArray(q) && q.length === 2 && q[0] >= 0 && q[0] <= 1 && q[1] >= 1) && Math.abs(sum(p.map(([, q]) => q[0])) - 1) < .02, wrong);
  const top = r.horses.find((h) => h.no === +p.reduce((a, b) => (b[1][0] > a[1][0] ? b : a))[0]);
  return { way: v.way, ...(v.way === "aim" ? { aim: v.aim, cover: v.cover === true } : {}), own: v.own, asOf: v.asOf, bets, p: v.p, top: who(top) };
}
const who = ({ no, frame, name, kana }) => ({ no, frame, name, ...(kana ? { kana } : {}) });

// 1レースの採点。結果がまだなら null。paid は買い目ごとの払戻で、返還（取消・除外の馬を含むか、その券種が売られなかった）は null
export function settle(r, bets) {
  const first = r.horses.filter((h) => h.finish === 1); if (!first.length || !r.pay?.win) return null;
  const paid = bets.map(({ t, nos, stake }) => (!r.pay[t] || nos.some((no) => r.out?.includes(no)) ? null : Math.round((r.pay[t][nos.join("-")] || 0) * stake / 100)));
  return { paid, stake: sum(bets.map((b, i) => (paid[i] === null ? 0 : b.stake))), back: sum(paid), win: first.map(who) };
}

// 馬のメモ。1頭に1つ、合言葉ごとに残す。端末を変えても同じものが見える
const MEMOS = 300, LONG = 200;
export function readMemo(v) {
  const name = v?.name, text = typeof v?.text === "string" ? v.text.replace(/\r\n?/g, "\n").trim() : null;
  must(typeof name === "string" && name.length > 0 && name.length <= 60 && !/[\u0000-\u001f]/.test(name) && text !== null, "メモの形が違います。"); must([...text].length <= LONG, `メモは${LONG}文字までです。`);
  return { name, text, ...(typeof v.kana === "string" && v.kana !== name && /^[ァ-ヶー・]{1,20}$/.test(v.kana) ? { kana: v.kana } : {}) };
}

export class Paper {
  constructor(state, env, tools = {}) { this.box = state.storage; this.env = env; this.now = tools.now || Date.now; this.net = tools.fetch || ((...a) => fetch(...a)); }

  // その日のレース。データがない日は空、読めないときは null
  async cards(area, day) {
    const file = await this.env.ASSETS.fetch(new Request(`https://assets.local/data/${FILE[area]}${day}.json`)); if (file.status === 404) return [];
    return file.ok ? file.json().catch(() => null) : null;
  }

  async close() { // 結果が出たレースを採点する。何度動かしても同じになる
    const all = await this.box.list({ prefix: "bet:" }), wait = [...all].filter(([, k]) => !k.res && k.post < this.now()), days = new Map();
    for (const [key, k] of wait) {
      const at = `${k.area} ${k.day}`; if (!days.has(at)) days.set(at, await this.cards(k.area, k.day)); const cards = days.get(at); if (!cards) continue;
      const r = cards.find((q) => q.id === k.id), res = (r && settle(r, k.bets)) || (this.now() - k.post > LOST ? { void: true, paid: k.bets.map(() => null), stake: 0, back: 0, win: [] } : null);
      if (res) { k.res = res; await this.box.put(key, k); }
    }
    return [...all.values()].sort((a, b) => b.post - a.post || b.id.localeCompare(a.id));
  }

  // サイトを開いた日（日本の日付）。今日の分は、何度開いても1つ
  async seen(add) {
    const days = (await this.box.get("seen")) ?? [], day = new Date(this.now() + 324e5).toISOString().slice(0, 10); if (add && !days.includes(day)) await this.box.put("seen", [...days, day].sort());
    return add ? null : days;
  }

  // GET・PUT /kept。端末の記録の控え。was は、送る端末が見ていた版の印。ほかの端末が先に書いていたら、上書きせずに、いまの中身を返す
  async kept(request) {
    if (request.method === "GET") return Response.json({ data: Object.fromEntries((await Promise.all(KEPT.map(async (k) => [k, await this.box.get(`kept:${k}`)]))).filter(([, t]) => t)) });
    const v = await request.json().catch(() => null), good = () => { try { const o = JSON.parse(v.text); return o && typeof o === "object" && !Array.isArray(o); } catch { return false; } };
    if (!KEPT.includes(v?.k) || typeof v.text !== "string" || v.text.length > MOST || !good()) return Response.json({ error: "記録の形が違います。" }, { status: 400 });
    const now = await this.box.get(`kept:${v.k}`); if (markOf(now) !== v.was) return Response.json({ text: now ?? "" }, { status: 409 });
    await this.box.put(`kept:${v.k}`, v.text); return Response.json({ ok: true });
  }

  // 送り主の証明の鍵。同時に頼まれても、先に置いた方だけを使う
  async keys() { const had = await this.box.get("keys"); if (had) return had; const made = await makeKeys(), now = await this.box.get("keys"); if (now) return now; await this.box.put("keys", made); return made; }

  // GET・PUT・DELETE /push は、知らせを受け取る端末。POST /push は、day の知らせを、まだ送っていない端末に送る
  async push(request) {
    const all = (await this.box.get("push")) ?? [];
    if (request.method === "GET") return Response.json({ list: all.map((d) => d.to) });
    const v = await request.json().catch(() => null);
    if (request.method === "POST") {
      const done = await Promise.all(all.map(async (d) => { if (d.last >= v.day) return [d.to, "had"]; try { return [d.to, await ring(this.net, v.keys, d.to, this.now())]; } catch { return [d.to, "failed"]; } })), of = Object.fromEntries(done);
      const now = (await this.box.get("push")) ?? []; await this.box.put("push", now.filter((d) => of[d.to] !== "gone").map((d) => (of[d.to] === "sent" ? { ...d, last: v.day } : d))); return Response.json({ sent: done.filter(([, r]) => r === "sent").length, failed: done.filter(([, r]) => r === "failed").length });
    }
    const to = endpointOf(v); if (!to) return Response.json({ error: "この端末では、お知らせを受け取れません。" }, { status: 409 }); const rest = all.filter((d) => d.to !== to);
    await this.box.put("push", request.method === "PUT" ? [...rest, all.find((d) => d.to === to) ?? { to, last: "" }].slice(-DEVICES) : rest); return Response.json({ on: request.method === "PUT" });
  }

  // GET・PUT /memos。中身が空なら、そのメモを消す
  async memos(request) {
    try {
      if (request.method === "PUT") {
        const m = readMemo(await request.json().catch(() => null)), key = `memo:${m.name}`;
        if (!m.text) await this.box.delete(key);
        else { must(await this.box.get(key) || (await this.box.list({ prefix: "memo:" })).size < MEMOS, `メモは${MEMOS}頭までです。マイページで古いメモを消してください。`); await this.box.put(key, { ...m, at: this.now() }); }
      }
      return Response.json({ list: [...(await this.box.list({ prefix: "memo:" })).values()].sort((a, b) => b.at - a.at || (a.name < b.name ? -1 : 1)) });
    } catch (e) { if (e instanceof Refused) return Response.json({ error: e.message }, { status: 409 }); throw e; }
  }

  // GET・POST /seen、GET・PUT /memos、/push、GET /keys、GET /list、PUT・DELETE /<race か nar>/<日付>/<レースの番号>
  async fetch(request) {
    const [, area, day, id] = new URL(request.url).pathname.split("/"); if (area === "seen") return Response.json({ days: await this.seen(request.method === "POST") }); if (area === "memos") return this.memos(request); if (area === "push") return this.push(request); if (area === "kept") return this.kept(request); if (area === "keys") return Response.json(await this.keys()); if (area === "list") return Response.json({ list: await this.close() });
    try {
      const r = (await this.cards(area, day))?.find((q) => q.id === id); must(r, "レースが見つかりません。"); const post = postAt(day, r.time); must(this.now() < post && !r.horses.some((h) => h.finish), "発走時刻を過ぎたので、変えられません。");
      if (request.method === "DELETE") { await this.box.delete(`bet:${id}`); return Response.json({ kept: null }); }
      const kept = { id, area, day, time: r.time, place: `${r.course}${r.no}R`, post, at: this.now(), ...read(await request.json().catch(() => null), r) };
      await this.box.put(`bet:${id}`, kept); return Response.json({ kept });
    } catch (e) { if (e instanceof Refused) return Response.json({ error: e.message }, { status: 409 }); throw e; }
  }
}
