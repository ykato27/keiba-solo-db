// 毎日の更新が遅れていないかの決まり。本体（worker.js）は遅れていたらやり直し、見張り（scripts/watch.mjs）は外から見て知らせる。
export const SLOTS = [[8, 40], [17, 45], [20, 15]], DAY = 864e5; // 更新の始まる時刻（日本時間）
const ZONE = 9 * 36e5, BROKEN = "更新が途中で止まった"; // keiba/cloud.py が書く文と同じにする
export const jst = (ms) => new Date(ms + ZONE).toISOString(), date = (ms) => jst(ms).slice(0, 10);
// 始まってから grace 分がたった、いちばん新しい更新の時刻
export function due(now, grace = 60) { const all = [date(now - DAY), date(now)].flatMap((d) => SLOTS.map(([h, m]) => Date.parse(`${d}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+09:00`))); return Math.max(...all.filter((t) => t <= now - grace * 6e4)); }

// やり直すか。止まった更新だけをやり直す。取得を拒否されたときは、くり返さない。
// next は予想がまだ載っていない中央の開催日、nar は地方の新しい日。朝は、今日の分がもう載っていれば、記録中の直前オッズと取得が重ならないようにやり直さない
export function again(ran, { next, nar }, now) {
  const WAIT = 20, slot = due(now, WAIT), before = now - 30 * 6e4; if (now - slot > 2 * 36e5) return false; // 2時間たったら、次の更新に任せる
  const end = Date.parse(ran?.at ?? 0); if (end >= slot && !(ran.ok === false && ran.trouble?.includes(BROKEN))) return false;
  if (end >= before && before >= slot + WAIT * 6e4) return false; // 前の見回りでやり直して、また止まった。くり返しても直らず、無料枠の時間を使うだけ
  return +jst(slot).slice(11, 13) !== 8 || next === date(now) || !(nar >= date(now));
}
// 週に1回の知らせを送る夜か。翌日の予想が載っていて、今日は開催日でないとき（土日の開催なら、金曜の夜）。days は載せた日、新しい順
export function eve(days, now) { const list = days.map((d) => d.date), next = date(now + DAY); return +jst(now).slice(11, 13) >= 20 && list.includes(next) && !list.includes(date(now)) ? next : null; }
