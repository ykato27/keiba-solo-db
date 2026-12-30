// 画面のテストの相手になるサイト。本番と同じ server/worker.js をそのまま動かし、合言葉・CSP・配り方も本番と同じにする。
// 外につながる所（保存場所、直前オッズの記録）だけを、作りもののデータに替える。使い方: node e2e/site.mjs（合言葉は test）
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import worker, { Paper, sign } from "../server/worker.js";
import { HOME } from "../web/move.js";
import { check } from "../scripts/check-data.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), WEB = path.join(HERE, "..", "web"), PORT = +process.env.PORT || 8790, tmp = fs.mkdtempSync(path.join(os.tmpdir(), "keiba-e2e-")), DATA = path.join(tmp, "data");
const TYPE = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".webp": "image/webp", ".mp3": "audio/mpeg" };
execFileSync(process.execPath, [path.join(HERE, "data.mjs"), WEB, DATA]);
const seen = check(DATA), bad = [...seen.bad, ...seen.nar, ...seen.note]; if (bad.length) throw new Error(`テストのデータの形が、本物と違う\n${bad.join("\n")}`);

const inside = (root, name) => { const f = path.join(root, path.normalize(name)); return f.startsWith(root + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : null; };
const live = (kind) => ({ idFromName: (n) => n, get: () => ({ fetch: async (u) => { const f = inside(DATA, `${kind}${new URL(u).pathname.slice(1).replace("/", "-")}.json`); return new Response(f ? fs.readFileSync(f) : '{"races":{},"shots":[]}'); } }) });
// 毎回1万円の記録。本物の部品（server/paper.js）を、保存場所だけ Map に替えて動かす。昨日の1レースを、採点前の記録として入れておく（1着の馬に6,000円、2着の馬に4,000円）
const PEOPLE = { me: "test", ...Object.fromEntries(["iphone", "android", "pc"].flatMap((p) => [[p, `test-${p}`], [`${p}b`, `test-${p}-friend`], [`${p}c`, `test-${p}-kept`]])) }, papers = new Map(), DAY = "2026-12-29", NOW = Date.parse(`${DAY}T11:03:00+09:00`);
const old = JSON.parse(fs.readFileSync(path.join(DATA, "day-2026-12-28.json"), "utf8"))[1], at = (k) => old.horses.find((h) => h.finish === k), slim = ({ no, frame, name }) => ({ no, frame, name });
const past = { id: old.id, area: "race", day: old.date, time: old.time, place: `${old.course}${old.no}R`, post: NOW - 7e7, at: NOW - 8e7, way: "judge", own: false, asOf: "15:35", bets: [1, 2].map((k) => ({ t: "win", nos: [at(k).no], stake: k === 1 ? 6000 : 4000 })), p: Object.fromEntries(old.horses.map((h) => [h.no, [1 / old.horses.length, h.odds]])), top: slim(at(2)) };
const store = () => { const kept = new Map([[`bet:${past.id}`, past], ["seen", ["2026-11-25", "2026-12-08", "2026-12-20"]]]); return { get: async (k) => kept.get(k), put: async (k, v) => void kept.set(k, structuredClone(v)), delete: async (k) => kept.delete(k), list: async ({ prefix }) => new Map([...kept].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, structuredClone(v)])) }; };
const SECRET = "s".repeat(64), env = {
  SECRET, WORDS: JSON.stringify(Object.fromEntries(await Promise.all(Object.entries(PEOPLE).map(async ([name, word]) => [name, await sign(SECRET, `word:${word}`)])))), LOGIN_LIMIT: { limit: async () => ({ success: true }) },
  ASSETS: { fetch: async (q) => { const p = decodeURIComponent(new URL(q.url).pathname), f = p.startsWith("/data/") ? inside(DATA, p.slice(6)) : inside(WEB, p === "/" ? "index.html" : p); return f ? new Response(fs.readFileSync(f), { headers: { "Content-Type": TYPE[path.extname(f)] || "application/octet-stream" } }) : new Response("", { status: 404 }); } },
  STATE: { get: async () => null }, RACEDAY: live("live-"), NARDAY: live("nar-live-"),
  PAPER: { idFromName: (n) => n, get: (n) => { if (!papers.has(n)) papers.set(n, new Paper({ storage: store() }, env, { now: () => NOW })); return papers.get(n); } },
};
// ログインの印（__Host-）は https でしか残らないので、その場で作った証明書を使う
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-keyout", path.join(tmp, "key.pem"), "-out", path.join(tmp, "cert.pem")], { stdio: "ignore" });
https.createServer({ key: fs.readFileSync(path.join(tmp, "key.pem")), cert: fs.readFileSync(path.join(tmp, "cert.pem")) }, async (q, s) => {
  try {
    const parts = []; for await (const c of q) parts.push(c); const headers = new Headers(); for (const [k, v] of Object.entries(q.headers)) if (!k.startsWith(":")) headers.set(k, String(v));
    const r = await worker.fetch(new Request(HOME + q.url, { method: q.method, headers, ...(parts.length ? { body: Buffer.concat(parts) } : {}) }), env); // 本番のURLへの通信として渡す
    s.writeHead(r.status, Object.fromEntries(r.headers)); s.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { console.error(e); s.writeHead(500); s.end(); }
}).listen(PORT, "127.0.0.1", () => console.log(`https://localhost:${PORT}`));
for (const k of ["SIGINT", "SIGTERM"]) process.on(k, () => process.exit()); process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
