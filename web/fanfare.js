// ファンファーレ集。YouTubeの公式の埋め込みで、まとめ動画の中のその曲だけを再生する。音も動画も写しは持たない。
// 曲名と開始の秒は、動画の画面に出る曲名を1つずつ見て決めた（2026-12-29）。動画が差し替わったら合わなくなるので、そのときは直す。
import { esc, n, toPlay } from "./util.js";

const FILM = {
  jra: { id: "ch0tNGGgs-4", by: "EtchuHorse", title: "【JRA】中央競馬 ファンファーレ集" },
  nar: { id: "BLBYLcpgogE", by: "The Legend", title: "【2026年度版】地方競馬 ファンファーレ ver.1.0" },
};
const OWN = "レース専用"; // そのレースだけの曲。作曲者が競馬場の曲と同じとは限らないので、分けて出す
// [競馬場, 作曲, [[曲名, 始まる秒], …]]。曲の終わりは、同じ動画の次の曲が始まる秒。動画の順に並べる
const JRA = [
  ["札幌・函館", "鷺巣詩郎", [["一般", 4], ["特別", 22], ["重賞", 42]]],
  ["新潟・福島", "服部克久", [["一般", 61], ["特別", 78], ["重賞", 97]]],
  ["東京・中山", "すぎやまこういち", [["一般", 116], ["特別", 129], ["重賞", 147], ["G1（新潟も）", 164]]],
  ["中京・小倉", "川口真", [["一般", 189], ["特別", 203], ["名鉄杯", 220, OWN], ["重賞", 236]]],
  ["京都・阪神", "宮川泰", [["一般", 255], ["特別", 273], ["栗東ステークス", 292, OWN], ["重賞", 313], ["G1（中京も）", 333], ["宝塚記念", 356, OWN]]],
  ["障害", "三枝成彰", [["一般・特別・重賞", 383], ["J・G1", 405]]],
  [OWN, "", []],
], NAR = [
  ["帯広（ばんえい）", "", [["一般", 8], ["特別", 23], ["重賞", 46], ["ばんえい記念", 69]]],
  ["門別", "", [["一般", 118], ["2歳特別", 134], ["特別", 152], ["重賞", 173]]],
  ["盛岡・水沢", "", [["盛岡 芝 一般", 195], ["盛岡 ダート 一般", 212], ["水沢 一般", 228], ["盛岡 芝 特別", 245], ["盛岡 ダート 特別", 261], ["水沢 特別", 279], ["盛岡 芝 重賞", 301], ["盛岡 ダート 重賞", 319], ["水沢 重賞", 350], ["Jpn3", 377], ["Jpn2", 402], ["Jpn1", 426]]],
  ["浦和", "", [["一般", 453], ["特別", 468], ["準重賞", 491], ["重賞", 513], ["ダートグレード", 534]]],
  ["船橋", "", [["一般", 557], ["準重賞・重賞", 568], ["ダートグレード", 588]]],
  ["大井", "", [["一般", 610], ["左回り", 635], ["準重賞・重賞", 658], ["ダートグレード", 682], ["G1", 707]]],
  ["川崎", "", [["一般", 731], ["準重賞", 756], ["重賞", 776], ["ダートグレード", 803]]],
  ["金沢", "", [["一般", 829], ["準重賞", 845], ["重賞", 863]]],
  ["笠松", "", [["一般", 884], ["重賞", 902]]],
  ["名古屋", "", [["一般", 929], ["特別", 948], ["P（準重賞）", 963], ["SP2", 983], ["SP1", 1007], ["ダートグレード", 1036]]],
  ["園田・姫路", "", [["一般", 1062], ["園田ナイター メインレース", 1077], ["重賞", 1104], ["ダートグレード", 1130]]],
  ["高知", "", [["一般", 1154], ["特別", 1177], ["交流", 1197], ["準重賞", 1216], ["重賞", 1238]]],
  ["佐賀", "", [["一般", 1261], ["特別・準重賞", 1287], ["重賞", 1311]]],
  ["JBC", "", [["JBC", 1335]]],
];
// 競馬場で録られた生演奏。投稿者が埋め込みを許しているものだけ（2026-12-29に確かめた）
const LIVE = [
  { name: "ホープフルステークス 2026", who: "光ウインドオーケストラ", id: "CZiF1A6nYFM", by: "パシュファイヤー", title: "【高音質】2026年 ホープフルステークス（G1）ファンファーレ生演奏" },
  { name: "中山大障害 2026", who: "東京トゥインクルファンファーレ", id: "6exX9ux99zI", by: "パシュファイヤー", title: "【高音質】2026年 中山大障害（J・G1）ファンファーレ生演奏" },
  { name: "毎日王冠 2026", who: "東京トゥインクルファンファーレ", id: "wWUM5nj52U4", by: "パシュファイヤー", title: "【4K高音質】第77回 毎日王冠 ファンファーレ生演奏" },
  { name: "NHKマイルカップ 2026", who: "NHK交響楽団", id: "nWl-HV13fR0", by: "パシュファイヤー", title: "【4K】2026年 NHKマイルカップ G1ファンファーレ 生演奏" },
  { name: "宝塚記念 2023", who: "陸上自衛隊 第3音楽隊", id: "QZDb7l_3ANo", by: "amodaiamo16", title: "【宝塚記念2023】GIファンファーレ生演奏 陸上自衛隊第3音楽隊 現地映像" },
  { name: "大阪杯 2023", who: "大阪音楽大学", id: "DfFi7oVCr0A", by: "高校野球応援チャンネル", title: "[大阪杯2023]関西G1ファンファーレ 大阪音楽大学による生演奏" },
];
const LAST = { jra: 426, nar: 1362 }; // 最後の曲が終わる秒
const lay = (kind, list) => { const flat = list.flatMap(([course, , songs]) => songs.map(([name, start, own]) => ({ ...FILM[kind], name: own || course === name ? name : `${course} ${name}`, short: name, course: own ?? course, start }))); return flat.map((t, i) => ({ ...t, key: `${kind}${i}`, end: flat[i + 1]?.start ?? LAST[kind] })); };
const jra = lay("jra", JRA), nar = lay("nar", NAR), live = LIVE.map((t, i) => ({ ...t, key: `live${i}`, short: t.name }));
export const TUNES = [...jra, ...nar, ...live];

export const embed = (t) => `https://www.youtube-nocookie.com/embed/${t.id}?autoplay=1&playsinline=1&rel=0${t.end ? `&start=${t.start}&end=${t.end}` : ""}`;
export const watch = (t) => `https://www.youtube.com/watch?v=${t.id}${t.start ? `&t=${t.start}s` : ""}`;

// inside が偽の見本の置き場所では、中で再生できないので、YouTubeを開くリンクにする
export function fanfareView(inside) {
  const key = (t) => (inside ? `<button data-tune="${t.key}" aria-pressed="false">${esc(t.short)}</button>` : `<a href="${watch(t)}" target="_blank" rel="noopener">${esc(t.short)}</a>`);
  const area = (list, all) => list.map(([course, by]) => `<div class="tune"><h3>${esc(course)}${by ? `<small>作曲 ${esc(by)}</small>` : ""}</h3><div class="wrap">${all.filter((t) => t.course === course).map(key).join("")}</div></div>`).join("");
  return `<div class="page solo">${toPlay}<h1>ファンファーレ集</h1><p class="sub">中央${n(jra.length)}曲と地方${n(nar.length)}曲を、競馬場とレースの格で選んで聞けます。再生はYouTubeの動画で、音が出ます。</p>
  <div class="tunes">${inside ? `<div class="player"><div class="film" data-player><p>聞きたい曲を選んでください</p></div><p class="sub" data-playing role="status"></p></div>` : ""}<div>
  <section><h2>中央競馬</h2><p class="sub">2023年にまとめられた動画です。</p>${area(JRA, jra)}</section>
  <section><h2>競馬場での生演奏</h2><div class="tune"><div class="wrap">${live.map((t) => key({ ...t, short: `${t.name}　${t.who}` })).join("")}</div></div></section>
  <section><h2>地方競馬</h2><p class="sub">2026年8月ごろにまとめられた動画です。</p>${area(NAR, nar)}</section></div></div></div>`;
}
const screen = (t, more = "") => { const f = document.createElement("iframe"); f.className = "film"; f.title = `${t.name}のファンファーレ`; f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen"; f.allowFullscreen = true; f.referrerPolicy = "strict-origin-when-cross-origin"; f.src = embed(t) + more; return f; };
// 選んだ曲を流す。同じ枠の行き先だけを変えると、戻るボタンの履歴がたまるので、枠ごと入れ替える
export function playTune(root, key) {
  const t = TUNES.find((v) => v.key === key), old = root.querySelector("[data-player]"); if (!t || !old) return;
  const f = screen(t); f.dataset.player = ""; old.replaceWith(f);
  root.querySelectorAll("[data-tune]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tune === key));
  root.querySelector("[data-playing]").innerHTML = `<b>${esc(t.name)}</b>　<a href="${watch(t)}" target="_blank" rel="noopener">YouTubeで開く</a><br>動画「${esc(t.title)}」（${esc(t.by)}）`;
}

// そのレースで流れる曲。中央の10競馬場は、2場ずつ同じ曲を、一般・特別・重賞で使い分ける。オープンとリステッドは特別の曲。合う曲がなければ null を返し、別の曲で代わりにしない
// G1は、中京も関西の曲、新潟も関東の曲。宝塚記念・名鉄杯・栗東ステークスは、どの競馬場で開いても専用の曲。京都も阪神も開かず、中京と小倉を同じ日に開くときは、中京が関西の主場になり、京都・阪神の曲を使う（日本語版Wikipedia「ファンファーレ (競馬)」）。here は、その日に開いている中央の競馬場
export function tuneFor(r, here = []) {
  if (r.nar) return null; const own = r.song ?? [r.name, r.title].find((v) => v === "宝塚記念"); if (own) return jra.find((t) => t.course === OWN && t.short === own) ?? null;
  const top = r.video || ["G1", "クラシック", "ダービー"].includes(r.cloth), rank = top ? "G1" : { 一般: "一般", 特別: "特別", OP: "特別", G3: "重賞", G2: "重賞" }[r.cloth ?? "一般"], main = r.course === "中京" && here.includes("小倉") && !here.some((c) => ["京都", "阪神"].includes(c));
  const course = top ? { 東京: "東京・中山", 中山: "東京・中山", 新潟: "東京・中山", 京都: "京都・阪神", 阪神: "京都・阪神", 中京: "京都・阪神" }[r.course] : main ? "京都・阪神" : JRA.find(([c]) => c.split("・").includes(r.course))?.[0]; return jra.find((t) => t.course === course && t.short.startsWith(rank)) ?? null;
}
// 発走前に、箱の中で曲を流し、始まったら begin、終わったら done を呼ぶ。始まりと終わりは再生画面からの知らせで分かる。知らせが来ないときは、曲の長さだけ待つ
// 3Dを主役にするので再生画面は小さく出すが、YouTubeの決まりに合わせ、200×200より小さくせず、上に何も重ねず、隠したまま鳴らさない
const YT = "https://www.youtube-nocookie.com";
export const roomy = (w, h) => w >= 640 && h >= 300; // 3Dの右上に置いても、映像と下のボタンが残る大きさか
export const seen = (r, top, bottom, wide) => Math.max(0, Math.min(r.bottom, bottom) - Math.max(r.top, top)) * Math.max(0, Math.min(r.right, wide) - Math.max(r.left, 0)) / (r.width * r.height || 1); // 画面に見えている割合
// begin(true) は曲が始まったとき、begin(false) は止められたとき。seat は、再生を始める前に画面を見える位置まで動かし、見えている割合を返す
export function prelude(box, t, volume, { begin, done, seat = () => 1 }) {
  const f = screen(t, `&controls=0&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`), note = document.createElement("p"), name = `ファンファーレ　${t.name.replace(/（.*）/, "")}`, long = (t.end - t.start) * 1000; let state = null, level = volume, timer = 0, open = true;
  const send = (v) => f.contentWindow?.postMessage(JSON.stringify(v), YT), order = (func, ...args) => send({ event: "command", func, args }), wait = (ms) => { clearTimeout(timer); timer = setTimeout(() => finish(true), ms); };
  const close = () => { if (!open) return; open = false; clearTimeout(timer); clearInterval(call); removeEventListener("message", hear); box.replaceChildren(); box.hidden = true; }, finish = (go) => { if (!open) return; const here = box.isConnected; close(); if (go && here) done(); };
  const hear = (e) => {
    if (e.source !== f.contentWindow || e.origin !== YT) return; let m; try { m = JSON.parse(e.data); } catch { return; } if (state === null) { state = -1; clearInterval(call); order("setVolume", level); if (!level) order("mute"); wait(long + 9e4); note.textContent = "始まらないときは、動画を押してください。"; }
    if (m.event === "onError") return finish(true); const now = m.event === "onStateChange" ? m.info : m.info?.playerState; if (now == null || now === state) return; state = now;
    if (now === 1) { note.textContent = name; wait(long + 8000); begin(true); } if (now === 2) { clearTimeout(timer); begin(false); } if (now === 0) finish(true);
  };
  const call = setInterval(() => (box.isConnected ? send({ event: "listening", id: 1, channel: "widget" }) : close()), 300); addEventListener("message", hear); wait(long + 6000);
  note.className = "sub"; note.setAttribute("role", "status"); note.textContent = name; const seatHere = document.createElement("div"); seatHere.className = "film"; box.replaceChildren(seatHere, note); box.hidden = false; if (seat(seatHere) > .5) seatHere.replaceWith(f); else queueMicrotask(() => finish(true)); return { close, skip: () => finish(true), volume(v) { if (!v !== !level) order(v ? "unMute" : "mute"); level = v; order("setVolume", v); } };
}
