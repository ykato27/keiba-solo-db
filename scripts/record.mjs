// 実績の画面の数字を作る。画面と同じ計算（web/plan.js）で全レースの「おすすめ」を買い、実際の払戻で精算する。
// 使い方: node scripts/record.mjs（先に uv run python -m keiba.export を行う）
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { board, propose, NAME } from "../web/plan.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), DATA = process.env.KEIBA_DATA_DIR || path.join(os.homedir(), "data", "keiba-solo-db"), BUDGET = 1000;
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8").replace(/\bNaN\b/g, "null")), // Pythonが書いたNaNは、JSONでは読めない
  cal = read(path.join(ROOT, "web", "cal.json"));

function run({ aim, cover }) {
  const o = { aim, cover, n: 0, back: 0, hit: 0, one: 0, aimed: 0, est: [0, 0, 0], days: {} };
  for (const r of read(path.join(DATA, "record_input.json"))) {
    if (r.no.length < 5) continue;
    const { best } = propose(board(r.odds, cal, null, {}, r.edge), { aim, cover, budget: BUDGET }); if (!best) continue;
    const back = best.tickets.reduce((s, t) => s + t.stake / 100 * (r.pay[t.t]?.[t.key.split("-").map((i) => r.no[+i]).join("-")] || 0), 0);
    o.n++; o.back += back; o.hit += back > 0; o.one += back >= BUDGET; o.aimed += back >= BUDGET * aim;
    [best.any, best.at[1], best.at[aim]].forEach((v, i) => (o.est[i] += v));
    const d = (o.days[r.d] ??= [0, 0]); d[0] += BUDGET; d[1] += back;
  }
  return o;
}
function range(days) { // 開催日ごとに引き直した95%の範囲
  let seed = 1; const next = () => (seed = seed * 16807 % 2147483647) / 2147483647, D = Object.values(days), x = [];
  for (let i = 0; i < 4000; i++) { let a = 0, b = 0; for (let j = 0; j < D.length; j++) { const d = D[Math.floor(next() * D.length)]; a += d[0]; b += d[1]; } x.push(b / a); }
  x.sort((a, b) => a - b); return [+x[100].toFixed(4), +x[3899].toFixed(4)];
}

if (!isMainThread) parentPort.postMessage(run(workerData));
else {
  const base = read(path.join(ROOT, "reports", "backtest_dev.json")).baselines, tickets = read(path.join(ROOT, "reports", "tickets4_dev.json"));
  const jobs = [...[1, 2, 3, 5, 10, 30].map((aim) => ({ aim, cover: false })), ...[2, 3, 5, 10].map((aim) => ({ aim, cover: true }))], done = [], queue = [...jobs];
  await Promise.all(Array.from({ length: 8 }, async () => { for (let j; (j = queue.shift());) done.push(await new Promise((ok, ng) => new Worker(fileURLToPath(import.meta.url), { workerData: j }).once("message", ok).once("error", ng))); }));
  const rows = done.map((o) => { const f = (v) => +(v / o.n).toFixed(4); return { aim: o.aim, cover: o.cover, races: o.n, roi: f(o.back / BUDGET), ci: range(o.days), hit: f(o.hit), one: f(o.one), aimed: f(o.aimed), est: { hit: f(o.est[0]), one: f(o.est[1]), aimed: f(o.est[2]) } }; }).sort((a, b) => a.cover - b.cover || a.aim - b.aim);
  const four = (s) => ({ roi: +s.roi.toFixed(4), ci: s.ci.map((v) => +v.toFixed(4)) });
  fs.writeFileSync(path.join(ROOT, "web", "data", "record.json"), JSON.stringify({ cal, races: Math.max(...rows.map((r) => r.races)), budget: BUDGET, period: ["2024年4月", "2025年12月"], rows,
    value: Object.keys(NAME).filter((t) => tickets[t]).map((t) => ({ name: NAME[t], bets: tickets[t].bets, ...four(tickets[t]) })), base: Object.fromEntries(Object.entries(base).map(([k, v]) => [k, four(v)])) }, null, 1));
  for (const r of rows) console.log(r.aim, r.cover ? "押さえあり" : "押さえなし", r.races, "回収率", r.roi, r.ci.join("〜"), "ねらい", r.aimed, "見込み", r.est.aimed);
}
