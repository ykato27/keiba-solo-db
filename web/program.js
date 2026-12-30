// 「予言の生中継」の番組表。だれが開いても、同じ時刻に同じレースが同じ結果になるように、日付とレースだけから決める
import { seeded } from "./sim.js";
import { startOf } from "./util.js";
import { soon } from "./odds.js";
export const BEFORE = 10; // 本物の発走の何分前に始めるか
export const seedOf = (text) => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; };
const HOURS = Array.from({ length: 14 }, (_, i) => i + 9), EVENING = 18; // 名レースは9時から22時の毎時ちょうど。開催日は、本物のレースが終わった18時から
// 見られるのは始まってから。本物のレースは、結果が入ると馬場や出走馬が書き換わり、同じ予言を作れなくなるので、そこで終わる
export const showing = (e, now) => e.at <= now && (!e.real || !!soon(e.r));
// off は、開催のない日。開催日なのに出走馬がまだ入っていないときは、名レースで埋めない
export function program(date, cards, classics, off = true) {
  const real = cards.filter((r) => r.horses.length > 4).map((r) => ({ key: r.id, at: +startOf(r) - BEFORE * 6e4, r, real: true, seed: seedOf(`予言${r.id}`) }));
  const roll = seeded(seedOf(date)), list = classics.filter((r) => r.horses.length > 4).sort((a, b) => a.id.localeCompare(b.id)); for (let i = list.length - 1; i > 0; i--) { const k = Math.floor(roll() * (i + 1)); [list[i], list[k]] = [list[k], list[i]]; }
  const hours = list.length && (off || real.length) ? HOURS.filter((h) => !real.length || h >= EVENING) : [], shows = hours.map((h, i) => { const r = list[i % list.length], key = `${date}-${String(h).padStart(2, "0")}`; return { key, at: +startOf({ date, time: `${h}:00` }), r, real: false, seed: seedOf(`予言${key}${r.id}`) }; });
  return [...real, ...shows].sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));
}
export const left = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)), two = (v) => String(v).padStart(2, "0"); return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s % 3600 / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`; };
