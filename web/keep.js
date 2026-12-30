// 端末の中の記録を、合言葉ごとにサーバーにも控える。iPhoneが記録を消したときや、機種を変えたときに戻すため。
// 前に合わせたときの印（mark）と比べ、端末が変わっていなければサーバーの分を受け取り、サーバーが変わっていなければ端末の分を送る。両方が変わっていたら合わせる。
import { KEPT, MOST, markOf } from "./mark.js";
import { restore } from "./home.js";
import { store } from "./util.js";

const book = store("kept", {}), text = (k) => { try { return localStorage.getItem(k) ?? ""; } catch { return ""; } }, parse = (t) => { try { const v = JSON.parse(t); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch { return null; } };
// 両方の記録を合わせる。同じものは端末の分を使う。腕だめしは多く解いた方、補正は項目の中まで合わせる
export function merge(k, here, there) {
  const a = parse(here), b = parse(there); if (!a || !b) return a ? here : there;
  const pick = (id) => (!(id in b) ? a[id] : !(id in a) ? b[id] : k === "quiz" ? ((b[id].picks?.length ?? 0) > (a[id].picks?.length ?? 0) ? b[id] : a[id]) : k === "tune" ? { ...b[id], ...a[id] } : k === "duel" ? { ...a[id], picks: { ...b[id].picks, ...a[id].picks } } : a[id]);
  return JSON.stringify(Object.fromEntries([...new Set([...Object.keys(b), ...Object.keys(a)])].map((id) => [id, pick(id)])));
}
// 1つの記録をどうするか。take は受け取る、send は送る、both は合わせてから送る
export const plan = (here, there, was) => { const a = markOf(here), b = markOf(there); return a === b ? "same" : !here ? "take" : !there ? "send" : was === undefined ? "both" : a === was ? "take" : b === was ? "send" : "both"; };
const put = (k, t) => { try { return restore(JSON.stringify({ app: "kaidoki-keiba", data: { [k]: t } })) === 1; } catch { return false; } }; // 形の違う記録や、端末がいっぱいのときは false

let ready = false, busy = false; // 読めるまでは送らない。古い端末の記録で、サーバーの分を上書きしないため
// 開いたときに1回。戻り値は、端末の記録が変わったか
export async function meet() {
  let got; try { const r = await fetch("kept", { signal: AbortSignal.timeout(4000) }); if (!r.ok) return false; got = await r.json(); } catch { return false; }
  const old = book.read(); if (old.who && old.who !== got.who) { book.write({ ...old, held: true }); return !old.held; } // この端末に、別の合言葉の人の記録がある。混ぜない
  const marks = { ...old.marks }; let moved = false;
  for (const k of KEPT) {
    const here = text(k), there = got.data[k] ?? "", way = plan(here, there, marks[k]);
    if (way === "take" || way === "both") { if (!put(k, way === "both" ? merge(k, here, there) : there)) continue; moved ||= text(k) !== here; } // 受け取れなければ印を進めない。進めると、古い記録でサーバーの分を消す
    marks[k] = markOf(there); // サーバーにある版。これと違えば、次の sendKept で送る
  }
  ready = book.write({ who: got.who, marks }); return moved;
}
export const heldBack = () => !!book.read().held;
// 本人が押したときだけ、この端末の記録を、いまの合言葉の記録に合わせる
export async function claim() { const old = book.read(); book.write({}); await meet(); if (ready) await sendKept(); else book.write(old); return ready; }
// 変わった分だけを送る。last は、画面を閉じる直前
export async function sendKept(last = false) {
  if (!ready || busy) return; busy = true;
  try {
    for (const k of KEPT) {
      const t = text(k), { who, marks } = book.read(); if (!marks) return; if (!t || t.length > MOST || markOf(t) === marks[k]) continue;
      const body = JSON.stringify({ k, text: t, was: marks[k] ?? "" }), r = await fetch("kept", { method: "PUT", body, headers: { "X-Who": who }, keepalive: last && new Blob([body]).size < 6e4 });
      if (r.ok) book.write({ who, marks: { ...marks, [k]: markOf(t) } }); else if (r.status === 409) { const v = await r.json(); if (v.who && v.who !== who) { ready = false; return; } if (v.text && put(k, merge(k, text(k), v.text))) { book.write({ who, marks: { ...marks, [k]: markOf(v.text) } }); } }
    }
  } catch { /* 通信できなければ、次のときに送る */ } finally { busy = false; }
}
