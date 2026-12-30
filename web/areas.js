// 中央と地方。画面は同じで、読むデータと、確率の出し方だけが違う
import { load } from "./util.js";

export const AREA = {
  race: { name: "中央", days: "index", cards: "day-", horses: "horses-", live: "live/" },
  nar: { name: "地方", days: "nar-index", cards: "nar-", horses: "nar-horses-", live: "nar/" },
};
export const loadDays = (area) => load(AREA[area].days); // 開催日の一覧
export const loadCards = (area, date) => load(AREA[area].cards + date); // その日のレース
export const loadHorses = (area, date) => load(AREA[area].horses + date); // 馬ごとの近走と成績
let local = null;
// オッズから確率を出すときの係数。地方は nar.json（毎日直した分は forward.json）、中央は実績と同じ record.json にある
export async function loadCal(area) {
  if (area !== "nar") return (await load("record")).cal; const [F, base] = await Promise.all([load("forward").catch(() => null), local ?? fetch("nar.json").then((q) => q.json())]); local = base;
  return { ...base, days: F?.nar?.mix?.days };
}
export const areaOf = (r) => (r.nar ? "nar" : "race");
