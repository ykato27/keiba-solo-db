// 画面の状態。上は、この端末に残す記録。下は、開いている間だけの選択
import { AIMS } from "./plan.js";
import { store, yen } from "./util.js";

export const wallet = store("wallet", { limit: 10000, unit: 100, bets: [] });
// 買い目の条件。ねらう倍率・押さえ・予算
const prefs = store("prefs", {});
export const want = { aim: 3, cover: true, budget: 1000, ...prefs.read() }; if (!AIMS.includes(want.aim)) want.aim = 3;
export const canCover = () => want.aim > 1 && want.aim < 30; // 押さえを付けられる倍率か
export const keepWant = () => prefs.write(want);
export function setBudget(v) { // 馬券は100円単位なので、端数は切り捨てる。戻り値は、直したときの説明
  const fixed = Math.min(1000000, Math.max(100, Math.floor(v / 100) * 100 || 0));
  if (v > 0) want.budget = fixed;
  return !(v > 0) ? "100円以上の金額を入れてください。" : fixed === v ? "" : v < 100 ? "馬券は100円からなので、100円にしました。" : v > 1000000 ? "入力できるのは100万円までです。" : `馬券は100円単位なので、${yen(fixed)}円にしました。`;
}
// レースごとのメモ。印・自分の勝率・入力したオッズ・組んだ買い目
const notes = store("notes", {});
const blank = () => ({ marks: {}, mine: {}, odds: null, real: {}, cart: [], b: { t: "quinella", way: "nagashi", sel: [[], [], []], multi: false, how: "level", money: 1000 } });
export const all = notes.read(), note = (id) => (all[id] ??= blank()), keep = () => notes.write(all);

export const picked = { type: null, sort: "no", sell: false, horse: undefined }; // 比べるために選んだ券種、出馬表の並び、閉じてある買い目を開いて見ているか、補正で開いている馬（null は、どの馬も閉じた）
