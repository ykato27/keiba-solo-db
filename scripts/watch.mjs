// 毎日の更新の見張り。公開中のサイトを外から見て、更新が止まっている、予想が載っていない、合言葉なしでデータが見える、のどれかなら知らせる。
// GitHub の .github/workflows/watch.yml が、1日3回動かす。使い方: node scripts/watch.mjs（問題があれば1行に1つずつ書き、失敗で終わる）
import { fileURLToPath } from "node:url";
import { HOME } from "../web/move.js";

const SLOTS = [[8, 40], [17, 45], [20, 15]], GRACE = 60, DAY = 864e5, ZONE = 9 * 36e5; // 更新の始まる時刻（日本時間）と、終わるまでに見る分数
const jst = (ms) => new Date(ms + ZONE).toISOString(), date = (ms) => jst(ms).slice(0, 10);
// もう終わっているはずの、いちばん新しい更新が始まった時刻
export function due(now) { const all = [date(now - DAY), date(now)].flatMap((d) => SLOTS.map(([h, m]) => Date.parse(`${d}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+09:00`))); return Math.max(...all.filter((t) => t <= now - GRACE * 6e4)); }

export function judge(h, now) {
  const bad = [], slot = due(now), hour = +jst(slot).slice(11, 13);
  if (!h.at) bad.push("更新が動いた記録がありません。"); else if (Date.parse(h.at) < slot) bad.push(`${jst(slot).slice(0, 16).replace("T", " ")} の更新が終わっていません。最後に動いたのは ${h.at.slice(0, 16).replace("T", " ")} です。`);
  else if (!h.ok) bad.push(`更新がうまくいきませんでした。${(h.trouble ?? []).join("、")}`);
  // next は、予想がまだ載っていない、いちばん近い中央の開催日。夜は翌日、朝は当日の分が載っているはず
  const want = hour === 20 ? date(slot + DAY) : hour === 8 ? date(slot) : null; if (want && h.next && h.next <= want) bad.push(`${h.next} の中央競馬の予想が載っていません。開催が中止の日なら、問題ありません。`);
  if (hour === 8 && h.nar && h.nar < date(slot - DAY)) bad.push(`地方競馬のレースが ${h.nar} から増えていません。`);
  return bad;
}

export async function look(net = fetch, now = Date.now()) {
  const get = async (path) => { for (let i = 0; ; i++) try { return await net(HOME + path, { redirect: "manual", signal: AbortSignal.timeout(20000) }); } catch (e) { if (i === 2) throw e; } }, bad = [];
  try {
    for (const path of ["/", "/data/index.json"]) { const { status } = await get(path); if (status === 200) bad.push(`合言葉なしで ${path} が見えています。すぐに止めてください。`); else if (status !== 401) bad.push(`${path} が開けません（${status}）。`); }
    const r = await get("/health"); if (r.status === 200) bad.push(...judge(await r.json(), now)); else bad.push(`/health が読めません（${r.status}）。`);
  } catch (e) { bad.push(`サイトにつながりません（${e.name}）。`); }
  return bad;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) { const bad = await look(); console.log(bad.join("\n") || "問題はありません。"); process.exitCode = bad.length ? 1 : 0; }
