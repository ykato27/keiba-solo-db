// 「AIの実況席」。考えのちがう2人のAIと話して1頭を選び、実況つきで1回走らせる。話す文は chat.js が計算の結果から作る
import { cap, nm, esc, load, n } from "./util.js";
import { prepare, recall } from "./sim.js";
import { booth } from "./chat.js";
import { field, replay, aloudButton, greet } from "./live.js";
import { webgl } from "./dress.js";

const WHO = { a: "堅実派のAI", b: "穴ねらいのAI", me: "あなた" }, FACE = { a: "堅", b: "穴" };
let now = null, kept = null; // いま開いている画面と、レースを見て戻ったときのための控え
const line = ([w, text]) => `<div class="say ${w}">${FACE[w] ? `<i aria-hidden="true">${FACE[w]}</i>` : ""}<div><small>${WHO[w]}</small><p>${esc(text)}</p></div></div>`;
export const boothView = (x) => `<div class="booth" data-booth><p class="wait" role="status">2人が1,000回走らせています</p></div>
  <p class="sub">2人の話は、サイトの予想をもとに1,000回走らせた計算から作っています。レースは遊びの再現で、実際の結果とは関係ありません。</p>`;
export async function mountBooth(x, root) {
  now = null; const box = root.querySelector("[data-booth]"); if (!box) return; const my = (now = {});
  try {
    const pace = await load("pace"); await new Promise((r) => setTimeout(r, 30)); if (now !== my || !box.isConnected) return; // 計算の前に、待つ間の文を出す
    const race = field(x, x.r.going), site = prepare(race, pace), talk = booth(site, race, pace), was = recall(kept, x.r.id, race.horses), same = was?.key === talk.key, can = webgl(); // オッズや出走馬が変わったら、前の話は使わない
    const s = { sel: was?.sel ?? null, log: same ? was.log : talk.open(), asked: same ? was.asked : [], score: was?.score ?? null, over: same && was.over }, keep = () => { kept = { id: x.r.id, key: talk.key, no: race.horses[s.sel]?.no, ...s }; };
    box.innerHTML = `<section class="room"><h2>${s.over ? "レースを終えて" : "2人の見立て"}</h2><div class="chat" role="log"></div><p class="score" hidden></p><div class="asks"></div></section><section class="yours"><h2>あなたの1頭は？</h2><div class="cast" role="group" aria-label="応援する馬">${race.horses.map((h, i) => `<button data-mine="${i}">${cap(h)}<span>${nm(h)}</span></button>`).join("")}</div><div class="reply" aria-live="polite"></div><button class="btn" data-air></button>${can ? `<div class="aloud">${aloudButton()}</div>` : `<p class="sub">この端末では3Dの映像を表示できません。2人の話は聞けます。</p>`}</section>`;
    let told = 0; const $ = (q) => box.querySelector(q), chat = () => { $(".chat").insertAdjacentHTML("beforeend", s.log.slice(told).map(line).join("")); told = s.log.length; // 新しい文だけを足すので、読み上げは続きから話す
      if (s.score) { $(".score").hidden = false; $(".score").innerHTML = `3人の勝負　${["me", "a", "b"].map((k) => `${WHO[k]} ${n(s.score[k])}勝`).join("、")}`; } $(".asks").innerHTML = Object.entries(talk.asks).filter(([k]) => !s.asked.includes(k)).map(([k, [t]]) => `<button data-ask="${k}">${t}</button>`).join(""); };
    const mine = () => { box.querySelectorAll("[data-mine]").forEach((b, i) => b.setAttribute("aria-pressed", i === s.sel)); $(".reply").innerHTML = s.sel == null ? "" : talk.reply(s.sel).map(line).join(""); const b = $("[data-air]"); b.disabled = s.sel == null || !can; b.textContent = s.sel == null ? "応援する馬を選んでください" : "この馬を応援して始める"; };
    Object.assign(my, {
      ask(k) { s.asked = [...s.asked, k]; s.log = [...s.log, ["me", talk.asks[k][0]], ...talk.asks[k][1]()]; chat(); keep(); ($("[data-ask]") ?? $("[data-mine]")).focus({ preventScroll: true }); },
      pick(i) { s.sel = i; mine(); keep(); },
      air() { const i = s.sel; let counted = false; keep(); greet("まもなく発走です。"); replay({ id: x.r.id, ready: site, seed: (Math.random() * 1e9) | 0, going: race.going, mine: i, whole: true, title: `${nm(race.horses[i])}を応援しています。`, back: ["-booth", "AIの実況席に戻る"],
        done(game) { if (counted) return; counted = true; const score = { me: 0, a: 0, b: 0, ...s.score }; talk.best(game.order, i).forEach((k) => score[k]++); Object.assign(s, { over: true, score, asked: [], log: talk.after(game.order, i) }); keep(); } }); location.hash = `${x.base}-run`; },
    });
    chat(); mine();
  } catch (e) { if (now === my) box.innerHTML = `<p class="wait">実況席を読み込めませんでした。${esc(e.message)}</p>`; }
}
// app.js から呼ぶ操作。処理したら true を返す
export function boothClick(b) {
  const d = b.dataset; if (!b.closest("[data-booth]") || !now?.pick) return false;
  if (d.ask) now.ask(d.ask); else if (d.mine) now.pick(+d.mine); else if ("air" in d) now.air(); else return false; return true;
}
