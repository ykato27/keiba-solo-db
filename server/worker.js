// 競馬アプリの見本を、合言葉を知っている人にだけ配る。
// WORDS は最初に決めた人（scripts/set-words.mjs）、WORD_○○ はあとから1人ずつ足した人、OFF_○○ は止めた人（scripts/invite.mjs）。
// 設定が1つでも抜けていれば、何も見せずに 503 を返す。
import { HOME } from "../web/move.js";
import { OWNER } from "./paper.js";
import { collect, shown } from "./voices.js";
import { again, eve } from "./keeper.js";
export { RaceDay } from "./raceday.js"; // 開催日の直前オッズを記録する（中央）
export { NarDay } from "./narday.js"; // 同じく、地方競馬
export { Paper } from "./paper.js"; // 毎回1万円買ったことにした記録

const HEADERS = {
  "Content-Security-Policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://i.ytimg.com; frame-src https://www.youtube-nocookie.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Opener-Policy": "same-origin", // ほかのサイトに別ウィンドウで開かれても、操作されないようにする
  "X-Robots-Tag": "noindex, nofollow",
  "Strict-Transport-Security": "max-age=31536000",
  "Cross-Origin-Resource-Policy": "same-origin", // ほかのサイトの画面に、画像や部品として読み込ませない
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()", // 使わない機能は、画面の中の部品にも使わせない
};
const COOKIE = "__Host-keiba", DAYS = 30, RENEW = 29, enc = new TextEncoder();
const hex = (b) => [...new Uint8Array(b)].map((v) => v.toString(16).padStart(2, "0")).join("");

export async function sign(key, text) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(text)));
}
function same(a, b) { // 途中で打ち切らず、最後まで比べる
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// 回数を数える単位。IPv6 は1つの回線が大量の番号を使えるので、前半（/64）でまとめる
export function origin(ip) {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.toLowerCase().split("::"), a = head ? head.split(":") : [], b = tail ? tail.split(":") : [];
  const all = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  return all.slice(0, 4).map((v) => v.replace(/^0+(?=.)/, "")).join(":");
}

// 届いた文を、上限の文字数まで読む。長さの申告（Content-Length）がなくても、上限を超えた所で読むのをやめて null を返す
async function take(request, most) {
  const cap = most * 4, parts = []; if (Number(request.headers.get("Content-Length")) > cap) return null; let size = 0; const from = request.body?.getReader(); // UTF-8 は1文字が4バイトまで
  while (from) { const { done, value } = await from.read(); if (done) break; if ((size += value.length) > cap) { await from.cancel(); return null; } parts.push(value); }
  const text = await new Blob(parts).text(); return text.length > most ? null : text;
}
// ほかのサイトの画面から送られた書き込みか。ブラウザが必ず付ける印で見分ける。印のない古いブラウザは、ログインの印の SameSite が守る
const foreign = (request) => !["same-origin", "none", null].includes(request.headers.get("Sec-Fetch-Site"));
const caller = (request) => origin(request.headers.get("CF-Connecting-IP") || "unknown");

const reply = (status, body, type = "text/plain", extra = {}) => new Response(body, { status, headers: { ...HEADERS, "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store", ...extra } });
const page = (note = "") => `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>合言葉を入力</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:light-dark(#fff,#131714);font:16px/1.6 "Hiragino Sans","Noto Sans JP",sans-serif;color:light-dark(#141816,#eef3ef)}form{width:min(340px,calc(100vw - 32px));display:grid;gap:16px}h1{font-size:1.625rem;line-height:1.4;margin:0}label{font-size:.875rem;display:grid;gap:6px}input{font:inherit;min-height:48px;padding:8px 12px;border:1px solid light-dark(#b9c4bc,#4d5851);border-radius:8px;background:light-dark(#fff,#1e2521);color:inherit}button{font:inherit;font-weight:700;min-height:50px;border:0;border-radius:8px;background:light-dark(#17653f,#7fcd9f);color:light-dark(#fff,#131714)}small{font-size:.875rem;color:light-dark(#56615a,#a9b5ad)}p{margin:0;color:light-dark(#a11d1d,#ff9a8f);font-size:.9375rem}:focus-visible{outline:3px solid light-dark(#17653f,#7fcd9f);outline-offset:2px}</style>
<form method="post" action="/login"><h1>合言葉を入れてください</h1><label>合言葉<input name="word" type="password" autocomplete="current-password" required autofocus></label>${note ? `<p role="alert">${note}</p>` : ""}<button>入る</button><small>合言葉ごとに、サイトを開いた日を数え、作った人が見ます。どのページを見たかは記録しません。</small></form></html>`;

// 前のURLから移る途中の画面。端末の記録を move.js が引き継ぐ
const moving = (old) => reply(200, `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>もしも競馬</title><noscript><meta http-equiv="refresh" content="0;url=${HOME}/"></noscript><p>新しいURLへ移動しています。</p><p><a href="${HOME}/">${HOME}/</a></p><script type="module" src="/move.js"></script></html>`, "text/html", old ? { "Referrer-Policy": "origin" } : {}); // 新しいURLが、前のURLから来たことを確かめられるようにする
async function asset(request, env, cache) {
  const response = await env.ASSETS.fetch(request), headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(HEADERS)) headers.set(k, v);
  headers.set("Cache-Control", cache);
  return new Response(response.body, { status: response.status, headers });
}

function config(env) { // { 記号: 合言葉のハッシュ }。招待した人の分は「その人だけの鍵.ハッシュ」
  try { const words = JSON.parse(env.WORDS); for (const [k, v] of Object.entries(env)) { const id = /^WORD_([a-z]+)$/.exec(k)?.[1]; if (!id || id === OWNER) continue; delete words[id]; if (/^[0-9a-f]{64}\.[0-9a-f]{64}$/.test(v)) words[id] = v; } // WORDS に同じ記号があっても、前の合言葉は使わせない
    for (const k of Object.keys(env)) if (k.startsWith("OFF_") && k !== `OFF_${OWNER}`) delete words[k.slice(4)];
    return env.SECRET?.length >= 32 && env.LOGIN_LIMIT && Object.keys(words).length ? words : null; } catch { return null; }
}
const pass = async (env, words, name, now) => { const until = now + DAYS * 864e5; return `${COOKIE}=${name}.${until}.${await sign(env.SECRET, `session:${name}:${until}:${words[name]}`)}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`; }; // ログインの印
async function member(request, env, words, now) { // 入っている人の名前と、印の期限。入っていなければ null
  const raw = (request.headers.get("Cookie") || "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1), [name, until, mark] = (raw || "").split(".");
  if (!mark || !Object.hasOwn(words, name) || !(Number(until) > now)) return null;
  // 合言葉のハッシュも署名に含めるので、合言葉を変えるか消すと、その人のログインはすぐ無効になる
  return same(mark, await sign(env.SECRET, `session:${name}:${until}:${words[name]}`)) ? { name, until: +until } : null;
}

// 時刻の合図（wrangler.jsonc の crons）で、更新の処理を始めさせる。処理そのものは Workers Builds の中で動く（keiba/cloud.py）
async function wake(env) {
  if (!env.HOOK) throw new Error("HOOK が未設定のため、更新を始められない");
  const response = await fetch(env.HOOK, { method: "POST" });
  if (!response.ok) throw new Error(`更新を始められない（${response.status}）`);
}

const data = async (env, name) => { try { return await (await env.ASSETS.fetch(new Request(`https://assets.local/data/${name}.json`))).json(); } catch { return null; } };
// 毎日の更新が動いたか。見張り（scripts/watch.mjs）が合言葉なしで読むので、時刻と日付だけを出し、レースの中身は出さない
async function health(env) {
  const state = async (box) => { try { const { day, due, have } = await (await ask(box, "/state")).json(); return day ? { day, due, have } : null; } catch { return null; } }; // 今日の直前オッズの記録。発走したレースの数と、そのうちオッズを取れた数
  const [ran, race, nar, live, local] = await Promise.all([env.STATE.get("health", "json").catch(() => null), data(env, "index"), data(env, "nar-index"), state(env.RACEDAY), state(env.NARDAY)]);
  return reply(200, JSON.stringify({ at: ran?.at ?? null, ok: ran?.ok ?? null, trouble: ran?.trouble ?? [], race: race?.days?.[0]?.date ?? null, next: race?.next?.[0] ?? null, nar: nar?.days?.[0]?.date ?? null, live: { race: live, nar: local } }), "application/json");
}

// 毎回1万円買ったことにした記録（paper.js）。だれの記録かは、ログインの印の名前だけで決める
const paper = (env, name, path, init) => env.PAPER.get(env.PAPER.idFromName(`member:${name}`)).fetch(new Request(`https://paper.local${path}`, init));
async function bets(request, env, name, path) {
  if (request.method === "GET" && path === "/list") return reply(200, await (await paper(env, name, path)).text(), "application/json");
  if (!["PUT", "DELETE"].includes(request.method) || !/^\/(race|nar)\/\d{4}-\d\d-\d\d\/\d{12}$/.test(path)) return reply(405, "この操作はできません。");
  const body = request.method === "PUT" ? await take(request, 20000) : undefined; if (body === null) return reply(413, "入力が長すぎます。");
  const r = await paper(env, name, path, { method: request.method, body }); return reply(r.status, await r.text(), "application/json");
}

// 開いた日。数えるのは画面が見えたときの知らせ（POST）だけ。友人に返すのは、自分の分だけ
async function visits(request, env, name, words) {
  if (request.method === "POST") return (await paper(env, name, "/seen", { method: "POST" })).ok ? reply(204, null) : reply(502, "記録できませんでした。");
  if (request.method !== "GET") return reply(405, "この操作はできません。");
  const owner = name === OWNER, ids = owner ? Object.keys(words) : [name];
  const people = await Promise.all(ids.map(async (id) => { const r = await paper(env, id, "/seen"); return r.ok && { id, days: (await r.json()).days }; }));
  return people.every(Boolean) ? reply(200, JSON.stringify({ owner, people }), "application/json") : reply(502, "読めませんでした。");
}

async function memos(request, env, name) {
  if (request.method !== "GET" && request.method !== "PUT") return reply(405, "この操作はできません。");
  const body = request.method === "PUT" ? await take(request, 3000) : undefined; if (body === null) return reply(413, "入力が長すぎます。");
  const r = await paper(env, name, "/memos", { method: request.method, body }); return reply(r.status, await r.text(), "application/json");
}

// 端末の記録の控え。X-Who は、その記録がだれのものか。同じ端末で別の合言葉に入り直したとき、前の人の記録を混ぜない
async function kept(request, env, name) {
  if (request.method === "GET") return reply(200, JSON.stringify({ who: name, ...(await (await paper(env, name, "/kept")).json()) }), "application/json");
  if (request.method !== "PUT") return reply(405, "この操作はできません。"); if (request.headers.get("X-Who") !== name) return reply(409, JSON.stringify({ who: name }), "application/json");
  const body = await take(request, 5e5); if (body === null) return reply(413, "入力が長すぎます。"); const r = await paper(env, name, "/kept", { method: "PUT", body }); return reply(r.status, await r.text(), "application/json");
}

// 週末の予想の知らせ。送り先は、受け取ると決めた本人の分だけを読み書きできる
const keys = async (env) => (await env.PAPER.get(env.PAPER.idFromName("keys:push")).fetch(new Request("https://paper.local/keys"))).json();
async function push(request, env, name) {
  if (request.method === "GET") { const { list } = await (await paper(env, name, "/push")).json(); return reply(200, JSON.stringify({ key: (await keys(env)).open, list }), "application/json"); }
  if (!["PUT", "DELETE"].includes(request.method)) return reply(405, "この操作はできません。");
  const body = await take(request, 3000); if (body === null) return reply(413, "入力が長すぎます。"); const r = await paper(env, name, "/push", { method: request.method, body }); return reply(r.status, await r.text(), "application/json");
}

const MORNING = "40 23 * * *", NIGHT = "*/30 0,9,12,16-19 * * *"; // 8:40の合図と、見回り（9時・18時・21時台）と夜の学習（1:00〜4:30）の合図。wrangler.jsonc の crons と同じ文字にする
// 夜の学習（keiba/study.py）。することが残っているときだけ起こす。何もない夜は、無料枠の時間を使わない
async function study(env) { if ((await env.STATE.get("study", "json"))?.todo) await wake(env); }
// 見回り。止まった更新をやり直し、予想が載った夜には知らせを送る
async function patrol(env, now) {
  const [ran, race, nar] = await Promise.all([env.STATE.get("health", "json"), data(env, "index"), data(env, "nar-index")]);
  if (again(ran, { next: race?.next?.[0], nar: nar?.days?.[0]?.date ?? "" }, now)) return wake(env);
  const day = eve(race?.days ?? [], now); if (!day) return; const body = JSON.stringify({ day, keys: await keys(env) });
  const bad = (await Promise.allSettled(Object.keys(config(env) ?? {}).map((name) => paper(env, name, "/push", { method: "POST", body })))).find((r) => r.status === "rejected"); if (bad) throw bad.reason;
}
const ask = (box, path) => box.get(box.idFromName("odds")).fetch(`https://odds.local${path}`);

export default {
  async scheduled(event, env) {
    if (event.cron === NIGHT) return new Date(event.scheduledTime).getUTCHours() < 16 ? patrol(env, event.scheduledTime) : study(env);
    const jobs = [wake(env), collect(env), ...Object.keys(config(env) ?? {}).map((name) => paper(env, name, "/list"))]; // 画面を開かない人の記録も、地方の結果が消える前に採点する
    if (event.cron === MORNING) jobs.push(ask(env.RACEDAY, "/start"), ask(env.NARDAY, "/start"));
    const bad = (await Promise.allSettled(jobs)).find((r) => r.status === "rejected"); if (bad) throw bad.reason; // 片方が失敗しても、もう片方は動かす
  },
  async fetch(request, env) {
    const words = config(env), url = new URL(request.url), now = Date.now();
    if (!words) return reply(503, "合言葉が未設定のため、表示を止めています。");
    const read = request.method === "GET" || request.method === "HEAD", old = url.origin !== HOME;
    if (read && url.pathname === "/move.js") return asset(request, env, "no-store"); // 記録を移すだけの部品なので、合言葉の前でも配る
    if (read && url.pathname === (old ? "/" : "/move")) return moving(old);
    if (old) return reply(read ? 301 : 303, "", "text/plain", { Location: read ? HOME + url.pathname + url.search : `${HOME}/` });
    if (!read && foreign(request)) return reply(403, "ほかのサイトからの操作は受け付けません。");
    if (read && url.pathname === "/health") return (await env.LOGIN_LIMIT.limit({ key: `health:${caller(request)}` })).success ? health(env) : reply(429, "1分待ってから開いてください。"); // 合言葉なしで開けるので、くり返し開いて無料枠を使い切られないようにする
    if (url.pathname === "/login" && request.method === "POST") {
      // 接続元ごとに数える。全体で数えると、誰かの間違いでほかの人まで入れなくなる
      if (!(await env.LOGIN_LIMIT.limit({ key: `ip:${caller(request)}` })).success) return reply(429, page("間違いが続いたため、止めています。1分待ってから入れてください。"), "text/html");
      const form = await take(request, 2000); if (form === null) return reply(413, "入力が長すぎます。");
      const word = (new URLSearchParams(form).get("word") ?? "").normalize("NFKC").trim(), mark = await sign(env.SECRET, `word:${word}`);
      const sent = /[a-z2-9]{4}(-[a-z2-9]{4}){2}/.exec(word.toLowerCase())?.[0] ?? word; // 招待の文から写したとき、前後の文字や先頭の大文字が混ざっていても通す
      let found = null; for (const [name, saved] of Object.entries(words)) { const [key, own] = saved.split("."); if (same(own ? await sign(key, `word:${sent}`) : mark, own ?? saved)) found = name; }
      if (!found) return reply(403, page("合言葉が違います。"), "text/html");
      return reply(303, "", "text/plain", { Location: "/", "Set-Cookie": await pass(env, words, found, now) });
    }
    const who = await member(request, env, words, now), name = who?.name; if (!name) return url.pathname === "/" || url.pathname === "/login" ? reply(401, page(), "text/html") : reply(401, "合言葉が必要です。");
    if (url.pathname === "/seen") return visits(request, env, name, words);
    if (url.pathname.startsWith("/paper/")) return bets(request, env, name, url.pathname.slice(6));
    if (url.pathname === "/memos") return memos(request, env, name);
    if (url.pathname === "/push") return push(request, env, name);
    if (url.pathname === "/kept") return kept(request, env, name);
    if (!read) return reply(405, "この操作はできません。");
    const live = url.pathname.match(/^\/(live|nar)(\/\d{4}-\d\d-\d\d(?:\/\d{12})?)$/); if (live) return reply(200, await (await ask(live[1] === "nar" ? env.NARDAY : env.RACEDAY, live[2])).text(), "application/json"); // 直前オッズ。中央は /live、地方は /nar
    if (url.pathname === "/voices") return reply(200, await shown(env), "application/json"); // 陣営のコメントの要点
    if (url.pathname === "/" && who.until - now < RENEW * 864e5) { const r = await asset(request, env, "private, no-cache"); r.headers.append("Set-Cookie", await pass(env, words, name, now)); return r; } // 開くたびに期限を延ばす。30日より長く開かなかった人だけ、合言葉を入れ直す
    return asset(request, env, url.pathname.startsWith("/fonts/") ? "private, max-age=604800" : "private, no-cache");
  },
};
