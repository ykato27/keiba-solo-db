// 馬と騎手の見た目。毛色・白斑・馬具・勝負服・騎手の装いを、3Dで塗り分けられる値にする。
export const COLORS = { 白: "#f7f7f2", 黒: "#17171a", 赤: "#d3202b", 青: "#1b4fb8", 黄: "#f7cf1d", 緑: "#0b7a3e", 桃: "#f58bb4", 橙: "#ee7a1c", 紫: "#6a2c91", 水色: "#5db7e4", 茶: "#6e3f22", 鼠: "#8d9197", 海老: "#7a1f2e", 薄紫: "#a98bcb", 薄青: "#7fa6d8", 濃緑: "#07502b", 紺: "#152a5c" };
// 中央競馬の勝負服に使える13色。残りの4色は、海外の勝負服や馬具のため
export const JRA = ["白", "黒", "赤", "青", "黄", "緑", "桃", "水色", "紫", "茶", "薄紫", "鼠", "海老"];
// 毛色: [体, 脚先とたてがみ, 脚先の濃さ, たてがみ, 鼻先, 模様]。模様は 1〜4 が芦毛（中間・黒っぽい・白っぽい・斑点）、5 がぶち
export const COATS = { 鹿毛: ["#6f3f22", "#120c09", 1, "#120c09", "#2a1710"], 黒鹿毛: ["#2e1c13", "#0e0a08", 1, "#0e0a08", "#1c100b"], 青鹿毛: ["#1a100c", "#0b0807", 1, "#0b0807", "#4a2b19"], 青毛: ["#121012", "#08080a", 1, "#08080a", "#121012"], 栗毛: ["#8c5029", "#7f4a28", .4, "#9c6236", "#6c4328"], 栃栗毛: ["#553020", "#4a2514", .6, "#7a4c2e", "#3f2013"], 芦毛: ["#8b8a8b", "#2f2d2f", .85, "#3a3839", "#2e2b2c", 1], 白毛: ["#efe8df", "#efe8df", 0, "#f3ece4", "#d9a99a"],
  黒っぽい芦毛: ["#4a484b", "#121113", 1, "#1a181a", "#4a4244", 2], 白っぽい芦毛: ["#d3d1cd", "#8d8a88", .55, "#c4c0ba", "#4d494a", 3], 斑点のある芦毛: ["#d8d3cc", "#a39c96", .4, "#cfc9c1", "#544c4a", 4], 尾花栗毛: ["#9a5b2d", "#b07a45", .35, "#dcc193", "#6b4327"], 斑のある白毛: ["#efe8df", "#efe8df", 0, "#e9e0d6", "#d9a99a", 5] };
export const FACES = { なし: 0, 星: 1, 流星: 2, 大流星: 3, 鼻白: 4, 白面: 5 };
// ---- 馬具。選べる種類と、塗り分けの番号 ----
export const MASKS = { なし: 0, 無地: 1, 二色: 2, ふち取り: 3, 星: 4, ひし形: 5, 市松: 6, 縦縞: 7, 耳だけ: 8, 耳を出す: 9, 丸: 10 };
export const MANES = { 自然: 0, 短く刈る: 1, 編み込み: 2 }, BROWS = { 頭絡と同じ: 0, 色付き: 1, 飾り付き: 2 }, COLLARS = { なし: 0, 胸がい: 1, 首の革ひも: 2 }, WRAPS = { バンテージ: 1, プロテクター: 2, 足首だけ: 3 };
export const TAILS = { なし: 0, リボン: 1, 丸い飾り: 2, 日の丸: 3, 星: 4, 花: 5, 毛糸玉: 6 }; // 赤いリボンは、後ろの馬を蹴る癖の目印に使われる
// ---- 騎手 ----
export const HAIRS = { 短髪: null, ボブ: "ボブ", ポニーテール: "ポニーテール", 三つ編み: "三つ編み", お団子: "お団子" }, BOOTS = { 黒: 0, 白: 2 }, CAPWAYS = { 枠の色: 0, 染め分け: 1 };
export const SKINS = { 明るめ: "#e3bfa6", 中間: "#cb9d81", やや濃いめ: "#ad7a58", 濃いめ: "#6d4630" }, HAIRDYE = { 黒: "#17120f", こげ茶: "#3a251b", 茶: "#6b4328", 明るい茶: "#96673c", 金: "#c9a060", 銀: "#b9b6b2", 赤茶: "#7d3323", 桃: "#e08aa6", 青: "#2f4f8f" }, LENSES = { 黒: "#0f1216", 透明: "#cfd6da", 青: "#1d4fa8", 橙: "#c4601a", 銀: "#8f979e", 桃: "#c4577e", 緑: "#1d7a57" };
// JRAのレースに騎乗した女性騎手（JRAの発表とWikipedia「女性騎手」で確認）。体つきと髪型の初期値に使う
export const WOMEN = new Set(["Miku Kobayashi", "Nana Kawaharada", "Seina Imamura", "Manami Nagashima", "Naho Furukawa", "Yuzuki Tanihara", "Nanako Fujita", "Rachel King", "Hollie Doyle", "Mickaelle Michel", "Marie Velon", "Rina Shiotsu", "Kasumi Kamio"]);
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
// 何も着けていない馬
const BARE = { face: "なし", eye: "黒", socks: [0, 0, 0, 0], mane: "自然", maneColor: "白", mask: "なし", maskColor: "白", earColor: "白", roll: "なし", cups: "なし", cheek: "なし", net: "なし", bridle: "黒", rein: "黒", nose: "ふつう", brow: "頭絡と同じ", browColor: "白", tongue: "なし", collar: "なし", collarColor: "黒", girth: "黒", sash: "なし", wrap: "バンテージ", line: "なし", line2: "なし", fore: "なし", hind: "なし", tail: "なし", tailColor: "赤", tailInk: "白" };
// 写真も記録もない馬の白斑・馬具は、名前から仮に決める。割合は、レース中の写真202枚で数えた値（2026-12-28）に合わせる。
// ブリンカーは出馬表に「B」と載る予想の材料なので、仮には着けない
const deal = (n, list) => { let v = n % 100; for (const [k, w] of list) if ((v -= w) < 0) return k; return list[0][0]; };
const TRIM = (n) => { const at = (k, m) => (n >>> k) % m, front = at(3, 9), hind = at(7, 7), sock = [.12, .16, .22, .30], hood = deal(at(9, 1000), [["黒", 57], ["赤", 9], ["青", 8], ["黄", 7], ["白", 6], ["紺", 6], ["海老", 4], ["水色", 3]]), wrap = at(10, 100), dye = deal(at(13, 1000), [["白", 76], ["青", 6], ["紫", 6], ["黒", 6], ["赤", 6]]), line = pick([["赤", "赤"], ["赤", "黄"], ["黒", "黒"], ["黄", "青"], ["青", "青"], ["緑", "黄"], ["赤", "黒"], ["なし", "なし"]], at(16, 8));
  return { ...BARE, face: at(0, 100) < 26 ? "星" : at(0, 100) < 44 ? "流星" : at(0, 100) < 50 ? "大流星" : at(0, 100) < 55 ? "鼻白" : "なし", socks: [front === 0 ? sock[at(11, 3)] : 0, front === 1 ? sock[at(13, 3)] : 0, hind < 2 ? sock[at(15, 4)] : 0, hind === 1 || hind === 2 ? sock[at(17, 4)] : 0],
    mask: at(19, 100) < 50 ? deal(at(5, 1000), [["無地", 78], ["ふち取り", 15], ["二色", 7]]) : "なし", maskColor: hood, earColor: at(12, 10) < 9 ? hood : "白", roll: deal(at(4, 1000), [["なし", 92], ["黒", 3], ["白", 3], ["青", 2]]), bridle: deal(at(8, 1000), [["黒", 77], ["黄", 6], ["茶", 6], ["赤", 4], ["桃", 3], ["紫", 2], ["海老", 2]]), rein: pick(["黒", "黒", "茶", "橙"], at(14, 4)), collar: deal(at(2, 1000), [["首の革ひも", 40], ["なし", 60]]), brow: deal(at(6, 1000), [["頭絡と同じ", 87], ["飾り付き", 8], ["色付き", 5]]), tail: deal(at(1, 1000), [["なし", 93], ["リボン", 5], ["丸い飾り", 2]]),
    fore: wrap < 40 ? dye : "なし", hind: wrap < 21 || wrap > 96 ? dye : "なし", line: line[0], line2: line[1] }; };
const guess = (n) => { let v = n % 100; for (const [k, w] of SPREAD) if ((v -= w) < 0) return k; return "鹿毛"; };
// 騎手の初期値。装具の色は名前から決め、同じ騎手はいつも同じ姿にする
export function rider(name = "") { const n = code(name), woman = WOMEN.has(name); return { body: woman ? "女性" : "男性", hair: woman ? pick(["ポニーテール", "お団子", "ポニーテール", "三つ編み"], n >>> 3) : "短髪", hairColor: pick(["黒", "黒", "こげ茶", "こげ茶", "茶"], n >>> 7), skin: "中間", lens: pick(["黒", "透明", "透明", "黒", "橙"], n >>> 11), cap: "枠の色", pom: "なし", glove: (n >>> 5) % 5 < 4 ? "黒" : "白", boots: "黒", cuff: pick(["なし", "なし", "海老", "茶", "紺"], n >>> 15), pants: "白", whip: "黒", warmer: "なし" }; }
// 芦毛は年を重ねるほど白くなる。写真で濃さが分からない馬は、馬齢で決める
const greying = (h) => { const age = +(/\d+/.exec(h.sexAge ?? "")?.[0] ?? 0); return !age ? "芦毛" : age <= 3 ? "黒っぽい芦毛" : age <= 5 ? "芦毛" : "白っぽい芦毛"; };
// 何も着せ替えていないときの見た目。guess は、記録がなくて仮に決めた項目。seen は、写真で確かめた装い（gear.json の1件）
export function natural(h, seen) {
  const id = code(h.name), own = code(h.stable ?? h.name), list = JRA.slice(0, 10), silk = silkOf(h.silk), base = pick(list, own), others = list.filter((c) => c !== base), ink = pick(others, own >>> 5), kinds = Object.keys(BODY), known = seen?.look?.coat ?? (h.coat in COATS ? h.coat : null), coat = known ?? guess(id);
  return { ...(seen ? { ...BARE, ...seen.look } : TRIM(Math.imul(id ^ (id >>> 15), 2246822519) >>> 0)), coat: coat === "芦毛" && !seen?.look?.coat ? greying(h) : coat, rider: rider(h.jockey),
    silk: silk || { base, body: pick(kinds, own >>> 9), ink, arm: own & 4096 ? ink : base, sleeve: own & 8192 ? "一本輪" : "無地", cuff: own & 4096 ? base : ink }, guess: { coat: !known, silk: !silk, trim: !seen } };
}
// 着せ替えの記録を重ねる。saved は馬の分、mate は騎手の分（同じ騎手なら、どの馬に乗っても同じ姿）
// 残してある着せ替えのうち、いまも選べる値だけを使う。選択肢の名前を変えたときや、形の違う控えを戻したときに、画面を開けなくしない
const KIND = { coat: COATS, face: FACES, eye: ["黒", "青"], mane: MANES, mask: MASKS, brow: BROWS, nose: ["ふつう", "交差"], wrap: WRAPS, tail: TAILS, collar: COLLARS, body: BODY, sleeve: SLEEVE }, KIT = { body: ["男性", "女性"], hair: HAIRS, hairColor: HAIRDYE, skin: SKINS, lens: LENSES, cap: CAPWAYS, boots: BOOTS };
const usable = (o, kind) => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([k, v]) => (k === "socks" ? Array.isArray(v) && v.length === 4 && v.every(Number.isFinite) : typeof v === "string" && (kind[k] ? (Array.isArray(kind[k]) ? kind[k].includes(v) : Object.hasOwn(kind[k], v)) : v === "なし" || Object.hasOwn(COLORS, v)))));
export const dressed = (h, saved, mate, seen) => { const n = natural(h, seen); return saved || mate ? { ...n, ...usable(saved, KIND), silk: { ...n.silk, ...usable(saved?.silk, KIND) }, rider: { ...n.rider, ...usable(mate, KIT) }, own: true } : n; };
