// 「1,000回走らせる」。1つのレースを予想の確率どおりに1,000回走らせ、1回を1つの玉にして、勝った馬の塔に積む。
// もしもの条件を変えるときも、1回ごとの乱数は同じものを使う。動いた玉は、条件のせいで勝ち馬が変わった回になる。
import { more, n, cap, nm, load, small } from "./util.js";
import { prepare, styleOf, outcomes, count, suppose, recall } from "./sim.js";
import { field, replay } from "./live.js";
import { webgl } from "./dress.js";

const FRONT = -1, BACK = 1; // 道中の先頭を行ったときと、最後方から行ったとき
let now = null, kept = null; // いま開いている画面と、3Dを見て戻ったときのための控え
export function worldsView(x) {
  const race = field(x, x.r.going); return `<div class="worlds"><div class="stage paper" data-worlds><canvas role="img" aria-label="1,000回の結果を、勝った馬ごとに玉で積み上げた図"></canvas><div class="towers" role="group" aria-label="馬ごとの勝った回数" hidden>${race.horses.map((h, i) => `<button data-tower="${i}">${cap(h)}<b class="n"></b><em class="n"></em><span class="sr">${nm(h)}</span></button>`).join("")}</div><p class="wait" role="status">競馬場を組み立てています</p><div class="runline" hidden><p></p><button class="btn line small" data-skip>結果まで飛ばす</button></div><small class="credit">地図 © OpenStreetMap contributors</small></div><div class="tell" aria-live="polite"></div></div>
  <p class="sub">シミュレーションで、実際の結果ではありません。「もしも」は目安です。</p>${more("計算のしかた", `<p class="sub">勝つ回数は、予想の「勝つ確率」とほぼ同じ割合になります。1,000回でも、偶然で多少ずれます。「もしも」は、位置取りと馬場の過去の傾向から計算した値で、サイトの予想には使っていません。</p>`)}`;
}
export async function mountWorlds(x, root) {
  now?.stop(); now = null; const box = root.querySelector("[data-worlds]"); if (!box) return; const my = (now = { stop() {} }), $ = (s) => root.querySelector(s), tell = $(".tell"), wait = box.querySelector(".wait");
  try {
    const pace = await load("pace"); if (now !== my || !box.isConnected) return; const race = field(x, x.r.going), size = race.horses.length, site = prepare(race, pace), base = count(outcomes(site), size), was = recall(kept, x.r.id, race.horses), line = !(race.course === "新潟" && race.surface === "芝" && race.distance === 1000); // 新潟の1000mは直線だけ
    const wet = ["重", "不良"].includes(race.going), other = wet ? "良" : "重", s = { sel: was?.sel ?? base.indexOf(Math.max(...base)), going: was?.going ?? race.going, pin: was?.pin ?? null }; let ready, worlds, wins, view = null;
    const buttons = [...box.querySelectorAll("[data-tower]")], changed = () => s.going !== race.going || s.pin != null;
    const work = () => { ready = suppose(site, race, pace, { going: s.going, horse: s.sel, pin: s.pin }); worlds = outcomes(ready); wins = count(worlds, size); };
    const draw = () => {
      buttons.forEach((b, i) => { const d = wins[i] - base[i], e = b.querySelector("em"); b.setAttribute("aria-pressed", i === s.sel); b.querySelector("b").textContent = wins[i]; e.textContent = changed() && Math.abs(d) > 4 ? `${d > 0 ? "+" : "−"}${Math.abs(d)}` : ""; e.className = `n ${d > 0 ? "up" : "down"}`; });
      const h = race.horses[s.sel], mine = worlds.filter((v) => v.w === s.sel), front = mine.filter((v) => v.at < 5).length, d = wins[s.sel] - base[s.sel], chip = (key, v, on, text) => `<button data-if="${key}" data-to="${v}" aria-pressed="${on}">${text}</button>`;
      tell.innerHTML = `<div class="champ">${cap(h)}<div><h2>${nm(h)}</h2><p>1,000回のうち${n(wins[s.sel])}回勝ち</p>${changed() ? `<p class="${d ? (d < 0 ? "down" : "up") : "sub"}">${d ? `条件を変える前より${n(Math.abs(d))}回${d > 0 ? "多い" : "少ない"}` : "条件を変えても同じ回数"}</p>` : `<p class="sub">予想の勝つ確率は${small(h.p)}</p>`}</div></div>
      <p class="sub">${h.lean == null ? "" : `ふだんは「${styleOf(h.lean)}」の馬です。`}${mine.length && line ? `勝つ回の${Math.round(front / mine.length * 100)}%は、4コーナーを4番手以内で回っています。` : mine.length ? "" : "この条件では、1回も勝てませんでした。"}</p>
      <button class="btn" data-see ${mine.length && !box.classList.contains("flat") ? "" : "disabled"}>この馬が勝つ1回を3Dで見る</button>
      <div class="ifs"><p class="lab">もしも</p><div>${chip("going", other, s.going === other, wet ? "馬場が良に戻ったら" : "雨で馬場が重くなったら")}${chip("pin", FRONT, s.pin === FRONT, "この馬が逃げたら")}${chip("pin", BACK, s.pin === BACK, "この馬が最後方から行ったら")}</div></div>`;
    };
    const keep = () => { kept = { id: x.r.id, no: race.horses[s.sel].no, ...s }; }, fresh = () => { work(); draw(); view?.stack(worlds, wins); keep(); };
    Object.assign(my, {
      pick(i) { if (i === s.sel) return; s.sel = i; if (s.pin != null) { s.pin = null; fresh(); } else { draw(); keep(); } },
      suppose(key, v) { s[key] = s[key] === v ? (key === "going" ? race.going : null) : v; const on = `[data-if="${key}"][data-to="${v}"]`; view?.finish(); fresh(); tell.querySelector(on)?.focus({ preventScroll: true }); if (box.getBoundingClientRect().bottom < 200 || box.getBoundingClientRect().top < -160) box.scrollIntoView({ block: "start", behavior: "smooth" }); },
      see() { const list = worlds.flatMap((v, k) => (v.w === s.sel ? [k] : [])), k = list[Math.floor(Math.random() * list.length)]; keep(); replay({ id: x.r.id, ready, seed: k, going: s.going, mine: s.sel, title: `1,000回のうちの${n(k + 1)}回目。${nm(race.horses[s.sel])}が勝つ1回です。${s.pin == null ? "" : s.pin === FRONT ? "逃げた場合の計算です。" : "最後方から行った場合の計算です。"}` }); location.hash = `${x.base}-run`; },
      skip() { view?.finish(); },
    });
    work(); const show = () => { draw(); box.querySelector(".towers").hidden = false; box.querySelector(".runline").hidden = true; keep(); }, flat = () => { wait.hidden = true; box.classList.add("flat"); show(); };
    if (!webgl()) return flat();
    try {
      const { model } = await import("./model.js"); if (now !== my || !box.isConnected) return;
      view = await model(box, race, site, { buttons, first: was, onPick: my.pick, onStack: () => { view.stack(worlds, wins, true); show(); }, onRun: (k) => { const line = box.querySelector(".runline"); line.hidden = false; line.querySelector("p").textContent = `色つきの点は、${k}回ぶんの出走馬です。位置取りも結果も、毎回変わります。`; } });
      if (now !== my || !box.isConnected) return view.stop(); my.stop = view.stop; my.view = view; wait.hidden = true; view.go();
    } catch (e) { if (now !== my || !box.isConnected) return; console.warn(e); flat(); } // 模型を読めないときも、回数と「もしも」は使える
  } catch (e) { if (now === my) wait.textContent = `1,000回の図を読み込めませんでした。${e.message}`; }
}
// app.js から呼ぶ操作。処理したら true を返す
export function worldsClick(b) {
  const d = b.dataset; if (!b.closest(".worlds") || !now?.pick) return false;
  if (d.tower) now.pick(+d.tower); else if (d.if) now.suppose(d.if, d.if === "pin" ? +d.to : d.to); else if ("see" in d) now.see(); else if ("skip" in d) now.skip(); else return false; return true;
}
