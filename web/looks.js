// 馬と騎手の見た目。毛色・白斑・メンコ・勝負服を、3Dで塗り分けられる値にする。
export const COLORS = { 白: "#f7f7f2", 黒: "#17171a", 赤: "#d3202b", 青: "#1b4fb8", 黄: "#f7cf1d", 緑: "#0b7a3e", 桃: "#f58bb4", 橙: "#ee7a1c", 紫: "#6a2c91", 水色: "#5db7e4", 茶: "#6e3f22", 鼠: "#8d9197", 海老: "#7a1f2e", 薄紫: "#a98bcb", 薄青: "#7fa6d8", 濃緑: "#07502b", 紺: "#152a5c" };
// 毛色: [体, 脚先とたてがみ, 脚先の濃さ, たてがみ, 鼻先]
export const COATS = { 鹿毛: ["#54331f", "#120c09", 1, "#120c09", "#2a1710"], 黒鹿毛: ["#2e1c13", "#0e0a08", 1, "#0e0a08", "#1c100b"], 青鹿毛: ["#1a100c", "#0b0807", 1, "#0b0807", "#4a2b19"], 青毛: ["#121012", "#08080a", 1, "#08080a", "#121012"], 栗毛: ["#7b4524", "#6b3d20", .5, "#8a5b33", "#5f3a23"], 栃栗毛: ["#46291a", "#4a2514", .6, "#7a4c2e", "#3f2013"], 芦毛: ["#8b8a8b", "#2f2d2f", .85, "#3a3839", "#2e2b2c"], 白毛: ["#efe8df", "#efe8df", 0, "#f3ece4", "#d9a99a"] };
export const FACES = { なし: 0, 星: 1, 流星: 2, 大流星: 3, 鼻白: 4 };
export const BODY = { 無地: 0, 一本輪: 1, 二本輪: 2, 三本輪: 3, 襷: 4, 十字襷: 5, 縦縞: 6, 山形: 7, 菱山形: 8, 鋸歯形: 9, 格子: 10, 元禄: 11, ダイヤモンド: 12, 玉霰: 13, 星散: 14, 蛇目散: 15, 一文字: 16, うろこ: 17 };
export const SLEEVE = Object.fromEntries(Object.entries(BODY).filter(([k]) => !["襷", "十字襷", "一文字", "菱山形"].includes(k)));
export const CAPS = ["", "#f7f7f2", "#17171a", "#d3202b", "#1b4fb8", "#f7cf1d", "#0b7a3e", "#ee7a1c", "#f58bb4"];

const NAMES = Object.keys(COLORS).sort((a, b) => b.length - a.length), ALIAS = { えび: "海老", ピンク: "桃", 水: "水色" };
const color = (s) => { const a = Object.keys(ALIAS).find((k) => s.startsWith(k) && !s.startsWith("水色")); if (a) return [ALIAS[a], s.slice(a.length)]; const c = NAMES.find((k) => s.startsWith(k)); return c ? [c, s.slice(c.length)] : [null, s]; };
function shape(s) { // 「黒山形二本輪」の「山形二本輪」の部分を読む
  s = s.replace(/^[地の]+/, "").replace(/元緑/, "元禄").replace(/([1１])本/, "一本").replace(/([2２])本/, "二本").replace(/([3３])本/, "三本").replace(/銭形散/, "蛇目散").replace(/^たすき/, "襷");
  if (/^菱山形/.test(s)) return "菱山形"; if (/^山形/.test(s)) return "山形"; if (/^ダイヤ/.test(s)) return "ダイヤモンド"; if (/^(格子)/.test(s)) return "格子"; if (/^星/.test(s)) return "星散"; if (/^玉/.test(s)) return "玉霰"; if (/^蛇/.test(s)) return "蛇目散";
  return Object.keys(BODY).find((k) => s.startsWith(k)) || null;
}
// 「黒、赤十字襷、袖黄縦縞」のような服色の文を読む。読めなければ null
export function silkOf(text) {
  if (!text) return null; const [head, ...rest] = text.split("、"), [base] = color(head); if (!base) return null;
  const out = { base, body: "無地", ink: base, arm: base, sleeve: "無地", cuff: base };
  for (const part of rest) {
    if (/^袖/.test(part)) { const [c, tail] = color(part.slice(1)), p = c && shape(tail); if (c && p && p in SLEEVE) { out.sleeve = p; out.cuff = c; } continue; }
    const [c, tail] = color(part); if (!c) break;
    if (/^袖/.test(tail)) { out.arm = c; const [d, more] = color(tail.slice(1)), p = d && shape(more); if (p && p in SLEEVE) { out.sleeve = p; out.cuff = d; } continue; }
    const p = shape(tail); if (!p) break; out.body = p; out.ink = c;
  }
  return out;
}
const code = (s) => [...String(s)].reduce((a, c) => Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261), pick = (a, n) => a[n % a.length];
// 毛色の割合は、毛色が分かった1,214頭の内訳に合わせる
const SPREAD = [["鹿毛", 47], ["黒鹿毛", 20], ["栗毛", 18], ["青鹿毛", 8], ["芦毛", 6], ["青毛", 1]];
// 白斑・馬具の記録はないので、名前から仮に決める。割合は、競馬場で見かける目安
const TRIM = (n) => { const at = (k, m) => (n >>> k) % m, dye = ["白", "黒", "黄", "赤", "青", "水色", "桃"]; const front = at(3, 9), hind = at(7, 7), sock = [.12, .16, .22, .30];
  return { face: at(0, 100) < 26 ? "星" : at(0, 100) < 44 ? "流星" : at(0, 100) < 50 ? "大流星" : at(0, 100) < 55 ? "鼻白" : "なし", socks: [front === 0 ? sock[at(11, 3)] : 0, front === 1 ? sock[at(13, 3)] : 0, hind < 2 ? sock[at(15, 4)] : 0, hind === 1 || hind === 2 ? sock[at(17, 4)] : 0],
    mask: at(19, 100) < 13 ? (at(5, 2) ? "無地" : "二色") : "なし", maskColor: dye[at(9, 7)], earColor: dye[at(12, 7)], roll: at(21, 100) < 20 ? (at(4, 4) ? "白" : dye[at(6, 7)]) : "なし", cups: at(2, 23) === 0 ? "黒" : "なし", bridle: at(8, 5) < 3 ? "黒" : at(8, 5) < 4 ? "茶" : "白", wraps: at(10, 100) < 14 ? 1 : at(10, 100) < 24 ? 2 : 0 }; };
const guess = (n) => { let v = n % 100; for (const [k, w] of SPREAD) if ((v -= w) < 0) return k; return "鹿毛"; };
// 何も着せ替えていないときの見た目。guess は、記録がなくて仮に決めた項目
export function natural(h) {
  const id = code(h.name), own = code(h.stable ?? h.name), list = Object.keys(COLORS).slice(0, 10), silk = silkOf(h.silk), base = pick(list, own), others = list.filter((c) => c !== base), ink = pick(others, own >>> 5), kinds = Object.keys(BODY);
  return { coat: h.coat in COATS ? h.coat : guess(id), ...TRIM(Math.imul(id ^ (id >>> 15), 2246822519) >>> 0), tail: "なし",
    silk: silk || { base, body: pick(kinds, own >>> 9), ink, arm: own & 4096 ? ink : base, sleeve: own & 8192 ? "一本輪" : "無地", cuff: own & 4096 ? base : ink }, guess: { coat: !(h.coat in COATS), silk: !silk, trim: true } };
}
export const dressed = (h, saved) => { const n = natural(h); return saved ? { ...n, ...saved, silk: { ...n.silk, ...saved.silk }, own: true } : n; };
