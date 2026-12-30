// AIの実況。レース1回ぶんの展開（sim.js の run）を先に最後まで読み、いつ何を話すかを決める。文は実際の位置とタイムだけから作る
import { STEP, clock, margin, paceWord } from "./sim.js";
import { kanaOf } from "./util.js";
const spoken = (t) => `${clock(t).replace(":", "分")}秒`, behind = (sec) => { const m = margin(sec); return m === "大差" ? "大差の" : `${m}差の`; };
export function script(game, race, { straight = 310, mine = null, from: skip = 0 } = {}) {
  const { D, n, finish, order } = game, nm = (i) => kanaOf(race.horses[i]), at = (t) => { const k = Math.min(game.steps - 1, Math.round(t / STEP)), x = game.x.map((v) => v[k]), o = x.map((_, i) => i).sort((a, b) => x[b] - x[a]); return { x, o, left: D - x[o[0]] }; };
  const when = (left) => { let t = 0; while (t < game.total && at(t).left > left) t += .5; return t; }, len = (m) => (m < 1 ? "ほとんど差がなく" : m < 2.6 ? "すぐ後ろに" : `${Math.round(m / 2.4)}馬身差で`), out = [];
  const say = (t, text, hot = 0, own = false) => { const last = out.at(-1), from = last ? last.t + last.text.length / (last.hot ? 11 : 9) + .25 : 0; if (from > t + 4 || from > finish[order[0]] && t < finish[order[0]]) return false; out.push({ t: Math.max(t, from), text, hot, own }); return true; };
  const rank = (s, i) => s.o.indexOf(i) + 1, me = (t) => { if (mine == null) return; const s = at(t), k = rank(s, mine), gap = Math.round((s.x[s.o[0]] - s.x[mine]) / 2.4); say(t, k === 1 ? `応援している${nm(mine)}、先頭です。` : `応援している${nm(mine)}は${k}番手。先頭まで${gap < 1 ? "1馬身もありません" : `約${gap}馬身`}。`, 0, true); };
  let s = at(.6); say(.4, "スタートしました！", 1); const slow = race.horses.map((_, i) => i).filter((i) => at(3).x[i] < at(3).x[at(3).o[0]] - 5); if (slow.length === 1) say(3, `${nm(slow[0])}、少し後ろからになりました。`);
  s = at(9); say(9, `前へ行くのは${nm(s.o[0])}。${nm(s.o[1])}が${len(s.x[s.o[0]] - s.x[s.o[1]])}続きます。`); me(15);
  let t = when(D - 500); s = at(t); say(t, `3番手に${nm(s.o[2])}、4番手に${nm(s.o[3])}。いちばん後ろは${nm(s.o[n - 1])}です。`);
  if (D > 1400) { t = when(D - 1000); say(t, `最初の1000メートルは${spoken(t)}。${paceWord(game.hot)}です。`); me(t + 6); }
  if (D > straight + 500) { t = when(straight + 330); s = at(t); const was = at(Math.max(0, t - 5)), up = s.o.slice(1, 5).filter((i) => was.x[was.o[0]] - was.x[i] - (s.x[s.o[0]] - s.x[i]) > .8); say(t, `3コーナーを回って、${nm(s.o[0])}が先頭。${up.length ? `${up.slice(0, 2).map(nm).join("、")}が差を詰めてきました。` : `${nm(s.o[1])}、${nm(s.o[2])}が続きます。`}`); }
  const w = order[0]; if (D > straight + 200) { t = when(straight + 60); s = at(t); const wk = rank(s, w); say(t, wk > 5 ? `後ろから${nm(w)}も上がってきた！` : `4コーナー、${nm(s.o[0])}と${nm(s.o[1])}が並んで直線へ！`, 1); }
  t = when(200); s = at(t); say(t, `残り200！ 先頭は${nm(s.o[0])}！${s.o[0] !== w ? ` ${nm(w)}が迫る！` : ` ${nm(s.o[1])}が追う！`}`, 1);
  if (mine != null && mine !== w) { t = when(110); const k = rank(at(t), mine); if (k < 6) say(t, `${nm(mine)}も${k}番手から伸びる！`, 1, true); }
  t = when(45); s = at(t); say(t, `${nm(w)}！ ${nm(order[1])}！`, 1);
  const g = finish[order[1]] - finish[w]; out.push({ t: Math.max(finish[w] + .15, 0), text: `${nm(w)}、1着でゴール！ ${behind(g)}2着に${nm(order[1])}。`, hot: 1 });
  out.push({ t: finish[w] + 5, text: mine === w ? `応援している${nm(w)}の勝ちです。おめでとうございます。` : mine != null ? `応援している${nm(mine)}は${order.indexOf(mine) + 1}着でした。勝ちタイムは${spoken(finish[w])}です。` : `勝ちタイムは${spoken(finish[w])}です。`, hot: 0, own: mine != null });
  if (!skip) return out; // 途中から見るときは、いまの並びを先に言う
  s = at(skip); const k = mine == null ? 0 : rank(s, mine), first = { t: skip, text: `残り${Math.round(s.left / 10) * 10}メートル。先頭は${nm(s.o[0])}${k === 1 ? "、応援している馬です" : k ? `、応援している${nm(mine)}は${k}番手です` : "です"}。`, hot: 0, own: mine != null }; return [first, ...out.filter((l) => l.t > skip + 3)];
}
// 読み上げ。端末に入っている日本語の声を先に選ぶ。なければ、ブラウザの既定の声にまかせる
export const canSpeak = () => !!(globalThis.speechSynthesis && globalThis.SpeechSynthesisUtterance);
export const hush = () => { if (canSpeak()) globalThis.speechSynthesis.cancel(); quiet(); };
// 話している間を知らせる。歓声と蹄の音は、その間だけ下げる。終わりの知らせは、iPhoneでは届かないことがあるので、文の長さからも見積もる
let listener = () => {}, busy = 0, round = 0, until = 0, timer = 0; const quiet = () => { busy++; round++; until = 0; clearTimeout(timer); listener(false); };
export const onVoice = (f) => { listener = f; };
export const lasts = (text, hot) => (text.length / (hot ? 8 : 6.5) + 1.2) * 1000; // 話し終わるまでの、長めの見積もり（ミリ秒）
// 声の大きさ。端末の声は、もともと蹄や歓声より小さいので、つまみが半分より上なら最大で話す
export const loudVoice = (v) => Math.min(1, v / 50);
export function speak({ text, hot }, volume = 100) {
  if (!canSpeak() || !volume) return; if (hot) hush(); const u = new globalThis.SpeechSynthesisUtterance(text), own = globalThis.speechSynthesis.getVoices().filter((v) => v.lang.startsWith("ja")), id = ++busy, turn = round, end = () => { if (id === busy) quiet(); }, arm = () => { clearTimeout(timer); timer = setTimeout(quiet, until - Date.now()); }; u.lang = "ja-JP"; u.voice = own.find((v) => v.localService) ?? null; u.rate = hot ? 1.45 : 1.2; u.pitch = hot ? 1.2 : 1; u.volume = loudVoice(volume); u.onend = u.onerror = end; u.onstart = () => { if (turn !== round) return; until = Math.max(until, Date.now() + lasts(text, hot)); arm(); listener(true); }; // 声が出なかったときに、ほかの音だけを下げない
  until = Math.max(until, Date.now()) + lasts(text, hot); arm(); globalThis.speechSynthesis.speak(u);
}
// 押した操作の中で、聞こえない1文を話しておく。すでに話しているときは要らない
export function prime() { if (!canSpeak() || globalThis.speechSynthesis.speaking || globalThis.speechSynthesis.pending) return; const u = new globalThis.SpeechSynthesisUtterance(" "); u.lang = "ja-JP"; u.volume = 0; globalThis.speechSynthesis.speak(u); }
