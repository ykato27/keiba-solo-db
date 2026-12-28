// 「着せ替え」の画面と、着せ替えの記録。3Dの部品は、開いたときにだけ読み込む。
import { esc, cap, store, nm, jn, kanaOf, names as kana } from "./util.js";
import { star } from "./fans.js";
import { COLORS, COATS, FACES, BODY, SLEEVE, MASKS, MANES, BROWS, COLLARS, WRAPS, TAILS, HAIRS, HAIRDYE, SKINS, LENSES, BOOTS, CAPWAYS, natural, dressed } from "./looks.js";
import { sheet, send } from "./share.js";

export const webgl = () => { try { return !!document.createElement("canvas").getContext("webgl2"); } catch { return false; } };
// 写真で確かめた装い。馬の名前 → { look, on: 撮影日, src: 写真のページ }
let seen = {}; export const seenReady = fetch("seen.json").then((r) => (r.ok ? r.json() : {})).then((v) => { seen = v; }).catch(() => {});
// 記録は、馬は名前、騎手は「@名前」で持つ
const closet = store("looks", {}); export const saved = () => closet.read(), lookOf = (h, all = saved()) => dressed(h, all[h.name], all[`@${h.jockey}`], seen[h.name]), touched = (h, all = saved()) => !!(all[h.name] || all[`@${h.jockey}`]);
// 同じ枠に同じ馬主の馬がいるとき、馬番の大きいほうの騎手は染め分け帽をかぶる
export const splitCap = (h, hs) => hs.some((o) => o !== h && o.frame === h.frame && o.no < h.no && (h.stable ? o.stable === h.stable : h.silk && o.silk === h.silk));
export const infoOf = (h, r, hs) => ({ no: h.no, frame: h.frame, name: h.name, kana: kanaOf(h), cloth: r.cloth ?? (r.video ? "G1" : "一般"), big: !!r.video, split: splitCap(h, hs) });

// ---- 選べる物の一覧 ---------------------------------------------------------
const dyes = Object.keys(COLORS), dye = (c) => COLORS[c], none = ["なし", ...dyes], strap = ["黒", "茶", "白", ...dyes.filter((c) => !["黒", "茶", "白"].includes(c))];
const SOCK = [["なし", 0], ["短い", .2], ["中くらい", .33], ["長い", .46]], LEGS = ["左前", "右前", "左後ろ", "右後ろ"];
// k: 項目、t: 名前、pick: 種類、dye: 色、also: 種類が付いているときだけ出す色、spot: 寄る場所、note: 何のための物か
const ROOM = [
  ["horse", "馬", "all", [
    { k: "coat", t: "毛色", dye: Object.keys(COATS), tone: (c) => COATS[c][0], note: "芦毛は、年を重ねるほど白くなります。黒っぽい芦毛は若い馬、白っぽい芦毛はベテランに多い色です。" },
    { k: "face", t: "顔の白斑", pick: FACES, spot: "face" },
    { k: "socks", t: "脚の白", legs: true, spot: "legs" },
    { k: "eye", t: "目", pick: ["黒", "青"], spot: "face", note: "青い目は「魚目」と呼ばれ、白毛や顔の白い馬にまれにいます。" },
    { k: "mane", t: "たてがみ", pick: MANES, also: [["maneColor", "結ぶひもの色"]], when: ["編み込み"], spot: "face", note: "パドックでは、担当の厩務員が編み込んでおしゃれをさせることがあります。" },
    { k: "sash", t: "優勝レイ", dye: none, note: "大きなレースを勝った馬が、表彰式で掛けます。" }]],
  ["head", "顔まわり", "face", [
    { k: "mask", t: "メンコ", pick: MASKS, also: [["maskColor", "メンコの色"], ["earColor", "耳とふち・柄の色"]], note: "耳や顔を覆う頭巾です。大きな音を聞こえにくくし、砂をかぶるのも防ぎます。" },
    { k: "cheek", t: "チークピーシーズ", dye: none, note: "頬に付ける羊毛です。横と後ろを見えにくくして、前に集中させます。" },
    { k: "roll", t: "シャドーロール", dye: none, note: "鼻の上に付ける羊毛です。足もとの影を見えにくくして、驚くのを防ぎます。" },
    { k: "cups", t: "ブリンカー", dye: none, note: "目の外側のカップで、横と後ろの視界をさえぎります。中央競馬では届け出が要り、出馬表に「B」と載ります。" },
    { k: "net", t: "パシファイア", dye: ["なし", "黒", "白", "青", "赤"], note: "目を覆う網です。飛んでくる砂から目を守り、馬を落ち着かせます。" },
    { k: "brow", t: "額革", pick: BROWS, also: [["browColor", "額革の色"]], note: "額に渡す革です。厩舎の好みで、飾り付きを使う馬もいます。" },
    { k: "bridle", t: "頭絡と手綱", dye: strap, tone: dye },
    { k: "tongue", t: "舌縛り", dye: none, note: "舌がハミを越えないように、下あごと一緒に結ぶひもです。" }]],
  ["legs", "脚・しっぽ", "legs", [
    { k: "fore", t: "前脚の装具", dye: none, note: "脚を守り、走るときに脚どうしがぶつかる傷を防ぎます。" },
    { k: "hind", t: "後ろ脚の装具", dye: none },
    { k: "wrap", t: "装具の種類", pick: WRAPS, note: "バンテージは巻く布、プロテクターは留める当て物です。" },
    { k: "line", t: "バンテージの線（上）", dye: none, note: "上の方に入る細い線です。厩舎ごとに決まった色の組み合わせを使うことが多く、見分ける目印になります。" },
    { k: "line2", t: "バンテージの線（下）", dye: none },
    { k: "tail", t: "しっぽの飾り", pick: TAILS, also: [["tailColor", "飾りの色"], ["tailInk", "ふちと柄の色"]], spot: "tail", note: "赤いリボンは、後ろの馬を蹴る癖の目印に使われます。丸い飾りは、担当者が付けるおしゃれです。" },
    { k: "collar", t: "胸の革具", pick: COLLARS, also: [["collarColor", "革の色"]], spot: "all", note: "胸がいは、鞍が後ろへずれるのを防ぎます。" },
    { k: "girth", t: "腹帯", dye: strap, spot: "all" }]],
  ["rider", "騎手", "rider", [
    { k: "rider.body", t: "体つき", pick: ["男性", "女性"] },
    { k: "rider.hair", t: "髪型", pick: HAIRS, spot: "back" },
    { k: "rider.hairColor", t: "髪の色", dye: Object.keys(HAIRDYE), tone: (c) => HAIRDYE[c], spot: "back" },
    { k: "rider.skin", t: "肌の色", dye: Object.keys(SKINS), tone: (c) => SKINS[c] },
    { k: "rider.lens", t: "ゴーグル", dye: Object.keys(LENSES), tone: (c) => LENSES[c] },
    { k: "rider.warmer", t: "フェイスマスク", dye: none },
    { k: "rider.cap", t: "帽子", pick: CAPWAYS, note: "帽子の色は枠番で決まります。染め分け帽は、同じ枠に同じ馬主の馬が2頭いるとき、見分けるために1人がかぶります。" },
    { k: "rider.pom", t: "帽子の玉飾り", dye: none, note: "イギリスやアイルランド、香港などの帽子に付く飾りです。日本の中央競馬では使いません。" },
    { k: "rider.glove", t: "手袋", dye: dyes }, { k: "rider.pants", t: "ズボン", dye: dyes, spot: "all" }, { k: "rider.boots", t: "ブーツ", pick: BOOTS, spot: "all" }, { k: "rider.whip", t: "鞭", dye: dyes, spot: "back" }]],
  ["silk", "勝負服", "back", [
    { k: "silk.base", t: "胴の色", dye: dyes }, { k: "silk.body", t: "胴の柄", pick: BODY, also: [["silk.ink", "柄の色"]] },
    { k: "silk.arm", t: "袖の色", dye: dyes, spot: "rider" }, { k: "silk.sleeve", t: "袖の柄", pick: SLEEVE, also: [["silk.cuff", "柄の色"]], spot: "rider", note: "中央競馬では、勝負服は馬主ごとに登録します。使える色は13色、柄も決まった種類の中から選びます。" }]],
];
const names = (v) => (Array.isArray(v) ? v : Object.keys(v)), at = (k, key) => key.split(".").reduce((o, q) => o?.[q], k), plain = (v) => ["なし", "無地", "自然", "頭絡と同じ"].includes(v);
const swatches = (key, list, now, tone = dye, label = "") => `<fieldset class="swatch"><legend class="${label ? "lab" : "sr"}">${label || "色"}</legend>${list.map((c) => `<label title="${c}"><input type="radio" name="${key}" value="${c}" ${c === now ? "checked" : ""}><i ${c === "なし" ? 'class="off"' : `style="background:${tone(c)}"`}></i><span class="sr">${c}</span></label>`).join("")}</fieldset>`;
const kinds = (key, list, now) => `<fieldset class="kinds"><legend class="sr">種類</legend>${list.map((v) => `<label><input type="radio" name="${key}" value="${v}" ${v === now ? "checked" : ""}><span>${v}</span></label>`).join("")}</fieldset>`;
const near = (v) => SOCK.reduce((a, b) => (Math.abs(b[1] - v) < Math.abs(a[1] - v) ? b : a))[0];
const state = (it, k) => (it.legs ? (k.socks.some(Boolean) ? `${k.socks.filter(Boolean).length}本` : "なし") : at(k, it.k));
const chip = (it, k) => { const v = at(k, it.k), c = it.dye ? (v === "なし" ? null : (it.tone ?? dye)(v)) : it.also && !plain(v) && (!it.when || it.when.includes(v)) ? dye(at(k, it.also[0][0])) : null; return c ? `<i style="background:${c}"></i>` : ""; };
const item = (it, k) => { const v = at(k, it.k); return `<details name="gear" data-item="${it.k}"><summary><span>${it.t}</span><b>${chip(it, k)}${esc(state(it, k))}</b></summary>${it.note ? `<p class="sub">${it.note}</p>` : ""}${it.legs ? `<div class="picks">${LEGS.map((l, i) => `<label class="pickone">${l}脚<select name="sock${i}">${SOCK.map(([s]) => `<option ${s === near(k.socks[i]) ? "selected" : ""}>${s}</option>`).join("")}</select></label>`).join("")}</div>` : it.dye ? swatches(it.k, it.dye, v, it.tone) : kinds(it.k, names(it.pick), v)}${it.also ? `<div data-also ${plain(v) || (it.when && !it.when.includes(v)) ? "hidden" : ""}>${it.also.map(([key, label]) => swatches(key, dyes, at(k, key), dye, label)).join("")}</div>` : ""}</details>`; };

let room = "horse";
const source = (h, k) => { const s = seen[h.name]; if (s) { const [y, m] = s.on.split("-"); return `白斑と馬具は、${y}年${m ? `${+m}月` : ""}の<a href="${esc(s.src)}" target="_blank" rel="noopener">写真</a>に合わせています。${s.paddock ? "パドックの写真なので、レースでは外す馬具があるかもしれません。" : ""}${k.guess.silk ? "勝負服は記録が見つからず、仮の姿です。" : ""}`; } const note = [k.guess.coat && "毛色", k.guess.silk && "勝負服", "白斑と馬具"].filter(Boolean).join("・"); return `${note}は記録が見つからず、仮の姿です。`; };
export function dressView(x, no) {
  const h = x.hs[x.at.get(no)]; if (!h) return `<p class="empty">この馬は出走しません。</p>`; const k = lookOf(h);
  return `<div class="dress" data-dress="${h.no}"><div class="stand"><canvas tabindex="0" role="img" aria-label="${nm(h)}の3Dの姿。左右の矢印キーで回せます"></canvas><p class="wait" role="status">馬を用意しています</p><div class="row"><button class="btn line small" data-pose="run" aria-pressed="false">走らせる</button><button class="btn line small" data-pose="bare" aria-pressed="false">騎手を降ろす</button><button class="btn line small" data-luck>おまかせで着せる</button></div></div>
  <form><div class="who2">${cap(h)}<div><h2 style="font-size:1.375rem">${nm(h)}</h2><p class="sub">${jn(h.jockey ?? "")}</p></div>${star(h, x)}</div><p class="sub">${source(h, k)}</p>
  <div class="seg rooms" role="group" aria-label="着せ替える場所">${ROOM.map(([id, t]) => `<button type="button" data-room="${id}" aria-pressed="${id === room}">${t}</button>`).join("")}</div>
  ${ROOM.map(([id, , , list]) => `<div class="closet" data-panel="${id}" ${id === room ? "" : "hidden"}>${list.map((it) => item(it, k)).join("")}</div>`).join("")}
  <p class="sub" data-said role="status">選ぶとすぐ保存します。馬の姿はこの馬が出るレースすべて、騎手の姿はこの騎手が乗る馬すべてに反映されます。</p>
  <p class="row"><a class="btn" href="${x.base}-run">この姿でレースを走らせる</a><button type="button" class="btn line" data-photo disabled>画像にする</button><button type="button" class="btn line" data-undress ${k.own ? "" : "disabled"}>元の姿に戻す</button></p></form></div>`;
}
// おまかせ。2〜3色でまとめ、馬の毛色と白斑は変えない
const any = (a) => a[Math.floor(Math.random() * a.length)], maybe = (p, v, other = "なし") => (Math.random() < p ? v : other);
function luck() { const [a, b] = any([["赤", "白"], ["青", "黄"], ["黒", "黄"], ["桃", "白"], ["紫", "白"], ["緑", "黄"], ["水色", "紺"], ["橙", "黒"], ["薄紫", "桃"], ["海老", "水色"], ["紺", "赤"], ["白", "黒"]]), wool = any(["白", "白", a, b]);
  return { horse: { mane: any(["自然", "自然", "編み込み", "短く刈る"]), maneColor: a, mask: any(["なし", ...Object.keys(MASKS)]), maskColor: a, earColor: b, cheek: maybe(.3, wool), roll: maybe(.35, wool), cups: "なし", net: maybe(.12, "黒"), brow: any(Object.keys(BROWS)), browColor: a, bridle: any(["黒", "茶", "白", a]), tongue: maybe(.15, "白"), wrap: any(["バンテージ", "バンテージ", "プロテクター"]), ...(Math.random() < .3 ? { line: a, line2: any([a, b, "黒"]) } : { line: "なし", line2: "なし" }), fore: maybe(.7, b), hind: maybe(.6, b), tail: any(["なし", "リボン", "丸い飾り", "星"]), tailColor: a, tailInk: b, collar: maybe(.2, "胸がい"), collarColor: "黒", girth: any(["黒", a]), sash: "なし", silk: { base: a, body: any(Object.keys(BODY)), ink: b, arm: any([a, b]), sleeve: any(Object.keys(SLEEVE)), cuff: any([a, b]) } }, rider: { lens: any(Object.keys(LENSES)), glove: any(["黒", "白", b]), whip: any(["黒", a]), boots: any(Object.keys(BOOTS)) } }; }

export async function mountDress(x, root) {
  const box = root.querySelector("[data-dress]"); if (!box) return; const h = x.hs[x.at.get(+box.dataset.dress)], canvas = box.querySelector("canvas"), wait = box.querySelector(".wait"), form = box.querySelector("form"), said = box.querySelector("[data-said]"), info = infoOf(h, x.r, x.hs), pose = { run: false, bare: false }; let view = null;
  const spot = (it) => view?.look(it?.spot ?? ROOM.find(([id]) => id === room)[2]), all = () => saved(), items = ROOM.flatMap(([, , , l]) => l);
  // 記録を書き換えて、画面の文字と3Dに反映する
  const keep = (edit) => { const a = all(), mine = (a[h.name] ??= {}); edit(mine, (a[`@${h.jockey}`] ??= {})); if (Object.keys(mine).length) Object.assign(mine, { at: `${x.base}-d${h.no}`, kana: kanaOf(h), from: `${x.r.name || x.r.title || `${x.r.course}${x.r.no}R`}　${x.r.date.replaceAll("-", "/")}` }); for (const k of [h.name, `@${h.jockey}`]) if (!Object.keys(a[k]).length) delete a[k]; const ok = closet.write(a), k = dressed(h, a[h.name], a[`@${h.jockey}`], seen[h.name]); view?.dress(k); box.querySelector("[data-undress]").disabled = false; if (!ok) said.textContent = "この端末では着せ替えを保存できません。";
    for (const it of items) { const e = box.querySelector(`[data-item="${it.k}"]`), v = at(k, it.k); e.querySelector("summary b").innerHTML = `${chip(it, k)}${esc(state(it, k))}`; const also = e.querySelector("[data-also]"); if (also) also.hidden = plain(v) || !!(it.when && !it.when.includes(v)); } return k; };
  const fill = (k) => { for (const e of form.elements) if (e.type === "radio") e.checked = at(k, e.name) === e.value; };
  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("change", (e) => { const { name, value } = e.target; e.stopPropagation(); keep((mine, mate) => { const [a, b] = name.split("."); if (/^sock/.test(name)) { mine.socks = [...lookOf(h).socks]; mine.socks[+name.slice(4)] = SOCK.find((v) => v[0] === value)[1]; } else if (a === "silk") (mine.silk ??= {})[b] = value; else if (a === "rider") mate[b] = value; else mine[name] = value; }); });
  form.addEventListener("toggle", (e) => { const it = items.find((v) => v.k === e.target.dataset?.item); if (it && e.target.open) spot(it); else if (!form.querySelector("details[open]")) spot(); }, true);
  box.addEventListener("click", async (e) => { const b = e.target.closest("button"); if (!b || "fan" in b.dataset) return; const d = b.dataset; e.stopPropagation();
    if (d.pose) { const on = (pose[d.pose] = !pose[d.pose]); b.setAttribute("aria-pressed", on); view?.[d.pose](on); if (d.pose === "bare") b.textContent = on ? "騎手を乗せる" : "騎手を降ろす"; }
    if (d.room) { room = d.room; box.querySelectorAll("[data-room]").forEach((k) => k.setAttribute("aria-pressed", k === b)); box.querySelectorAll("[data-panel]").forEach((k) => { k.hidden = k.dataset.panel !== room; }); form.querySelectorAll("details[open]").forEach((k) => { k.open = false; }); spot(); }
    if ("luck" in d) { const g = luck(); fill(keep((mine, mate) => { Object.assign(mine, g.horse); Object.assign(mate, g.rider); })); view?.look("all"); }
    if ("photo" in d) { b.disabled = true; const shot = view.photo(1120, 840), c = await sheet(1200, 1200, (g, text) => { g.fillStyle = "#faf9f5"; g.fillRect(40, 40, 1120, 880); g.drawImage(shot, 40, 60); text(kanaOf(h), 40, 1016, { size: 64, head: true, most: 1100 }); text([h.sexAge, kana.jockey[h.jockey] ?? h.jockey, x.r.name || x.r.title || `${x.r.course}${x.r.no}R`].filter(Boolean).join("　"), 40, 1076, { size: 30, color: "#65645d", most: 1100 }); }); said.textContent = (await send(c, `${kanaOf(h)}の着せ替え`, kanaOf(h))) || said.textContent; b.disabled = false; }
    if ("undress" in d) { const a = all(); delete a[h.name]; delete a[`@${h.jockey}`]; closet.write(a); box.closest("main").dispatchEvent(new CustomEvent("redraw")); } });
  if (!webgl()) { wait.textContent = "この端末では3Dの姿を表示できません。"; return; }
  try { const { viewer } = await import("./avatar.js"); if (!canvas.isConnected) return; view = await viewer(canvas, lookOf(h), info); wait.hidden = true; box.querySelector("[data-photo]").disabled = false; for (const k in pose) if (pose[k]) view[k](true); spot(items.find((v) => v.k === form.querySelector("details[open]")?.dataset.item)); } catch (e) { wait.textContent = `3Dの姿を読み込めませんでした。${e.message}`; }
}
