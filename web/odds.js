// 直前オッズ。開催日だけ、サーバーの記録（server/raceday.js）を見に行く
import { AREA } from "./areas.js";
import { today } from "./util.js";

let shots = {}, seen = {}, pools = {};
export const latest = (r) => (r.nar ? (ended(r) ? r.last : shots[r.id] || r.last) : r.asOf ? shots[r.id]?.at(-1) : null) || null;
export const ended = (r) => r.horses.some((h) => h.finish);
export const soon = (r) => (r.asOf || r.nar) && !ended(r);
export async function pull(day, id, where) { // 取れないときは、いま出ているオッズのまま続ける。id は、全券種のオッズも要る地方のレース
  const ask = async (path) => { if (Date.now() - (seen[path] || 0) < 45e3) return null; seen[path] = Date.now(); return fetch(path).then((q) => (q.ok ? q.json() : null)).catch(() => null); };
  if (day !== today()) return; const [all, one] = await Promise.all([ask(AREA[where].live + day), where === "nar" && id ? ask(`nar/${day}/${id}`) : null]);
  if (all) shots = { ...shots, ...all.races }; if (one?.shots.length) pools[id] = one.shots.at(-1).pool;
}
// 発走の30分前のオッズ（中央だけ）
export const early = (r) => (r.nar ? null : shots[r.id]?.find((s) => s.slot === "t30")?.odds);
export const poolsOf = (r) => (r.nar && pools[r.id]) || {}; // 地方の、全券種のオッズ
export const tunable = (r) => soon(r) && !r.video; // 自分の補正を反映するのは、これから走るレースだけ
