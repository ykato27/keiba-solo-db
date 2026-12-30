// AIの実況。レース1回ぶんの展開（sim.js の run）を先に最後まで読み、いつ何を話すかを決める。文は実際の位置とタイムだけから作る
import { STEP, margin, paceWord } from "./sim.js";
import { kanaOf } from "./util.js";
import { Caller, rankWord, placeWord, leftWord, awayWord, gapWord, secondWord, timeWords, pauseAfter } from "./caller.js";
const slow = (p) => { const word = typeof p === "string" ? p : `${p.kana}${p.hot ? "！" : "。"}`, hot = word.endsWith("！"); return [...word].length / (hot ? 6 : 8) + (hot ? .5 : .25) + pauseAfter(word); }; // 言葉1つを話すのにかかる、およその秒数
export const textOf = (parts) => parts.map((p, i) => (typeof p === "string" ? p : `${p.kana}${p.hot ? "！" : typeof parts[i + 1] === "object" ? "、" : "。"}`)).join("").replace(/！(?=[^ ])/g, "！ ").replace(/(は|並んで|後ろから)！ /g, "$1、"); // 画面に出す文
export function script(game, race, { straight = 310, mine = null, from: skip = 0 } = {}) {
  const { D, n, finish, order } = game, at = (t) => { const k = Math.min(game.steps - 1, Math.round(t / STEP)), x = game.x.map((v) => v[k]), o = x.map((_, i) => i).sort((a, b) => x[b] - x[a]); return { x, o, left: D - x[o[0]] }; };
  const nm = (i) => ({ kana: kanaOf(race.horses[i]), no: race.horses[i].no }), up = (i) => ({ ...nm(i), hot: 1 }), when = (left) => { let t = 0; while (t < game.total && at(t).left > left) t += .5; return t; }, away = (s, i, j) => (s.x[i] - s.x[j]) / 2.4, out = [];
  const line = (t, parts, hot = 0, own = false) => ({ t, text: textOf(parts), parts, hot, own }), say = (t, parts, hot, own, wait = 4) => { const last = out.at(-1), from = last ? last.t + last.parts.reduce((a, p) => a + slow(p), 0) : 0; if (from > t + wait || from > finish[order[0]] && t < finish[order[0]]) return false; out.push(line(Math.max(t, from), parts, hot, own)); return true; };
  const rank = (s, i) => s.o.indexOf(i) + 1, me = (t) => { if (mine == null) return; const s = at(t), k = rank(s, mine); say(t, ["応援している、", nm(mine), ...(k === 1 ? ["先頭です。"] : [rankWord(k), awayWord(Math.round(away(s, s.o[0], mine)))])], 0, true); };
  let s = at(.6); say(.4, ["スタートしました！"], 1); const late = race.horses.map((_, i) => i).filter((i) => at(3).x[i] < at(3).x[at(3).o[0]] - 5); if (late.length === 1) say(3, [nm(late[0]), "少し後ろからになりました。"]);
  s = at(9); say(9, ["前へ行くのは、", nm(s.o[0]), gapWord(away(s, s.o[0], s.o[1])), nm(s.o[1])]); me(15);
  let t = when(D - 500); s = at(t); say(t, ["3番手に、", nm(s.o[2]), ...(n > 4 ? ["4番手に、", nm(s.o[3])] : []), "いちばん後ろは、", nm(s.o[n - 1])]);
  if (D > 1400) { t = when(D - 1000); say(t, ["最初の1000メートルは、", ...timeWords(t), `${paceWord(game.hot)}です。`]); me(t + 6); }
  if (D > straight + 500) { t = when(straight + 330); s = at(t); const was = at(Math.max(0, t - 5)), near = s.o.slice(1, 5).filter((i) => was.x[was.o[0]] - was.x[i] - (s.x[s.o[0]] - s.x[i]) > .8); say(t, ["3コーナーを回って、先頭は、", nm(s.o[0]), ...(near.length ? ["差を詰めてきたのは、", ...near.slice(0, 2).map(nm)] : ["続いて、", nm(s.o[1]), nm(s.o[2])])]); }
  const w = order[0]; if (D > straight + 200) { t = when(straight + 60); s = at(t); say(t, rank(s, w) > 5 ? ["後ろから！", up(w), "上がってきた！"] : ["さあ、直線へ！ 先頭は！", up(s.o[0]), away(s, s.o[0], s.o[1]) < 1.5 ? "並んで！" : "追うのは！", up(s.o[1])], 1); }
  t = when(200); s = at(t); say(t, ["残り200！ 先頭は！", up(s.o[0]), ...(s.o[0] !== w ? ["迫ってくるのは！", up(w)] : ["追うのは！", up(s.o[1])])], 1);
  if (mine != null && mine !== w) { t = when(110); if (rank(at(t), mine) < 6) say(t, [up(mine), "伸びてきた！"], 1, true, .5); }
  say(when(65), [up(w), up(order[1])], 1, false, .5); // ゴールの声に切られないよう、間に合うときだけ話す
  out.push(line(Math.max(finish[w] + .15, 0), [up(w), "1着でゴール！", secondWord(margin(finish[order[1]] - finish[w])), nm(order[1])], 1));
  out.push(line(Math.min(finish[w] + 7, game.end - .3), mine === w ? ["応援している、", nm(w), "勝ちました！ おめでとうございます！"] : [...(mine != null ? ["応援している、", nm(mine), placeWord(order.indexOf(mine) + 1)] : []), "勝ちタイムは、", ...timeWords(finish[w])], 0, mine != null));
  if (!skip) return out; // 途中から見るときは、いまの並びを先に言う
  s = at(skip); const k = mine == null ? 0 : rank(s, mine); return [line(skip, [leftWord(s.left), "先頭は、", nm(s.o[0]), ...(k > 1 ? ["応援している、", nm(mine), rankWord(k)] : [])], 0, mine != null), ...out.filter((l) => l.t > skip + 3)];
}
// 読み上げ。先に作ってある声（caller.js）で話す。読み込めないときだけ、端末に入っている声を使う
export const canSpeak = () => !!(globalThis.AudioContext || device());
const device = () => !!(globalThis.speechSynthesis && globalThis.SpeechSynthesisUtterance);
let caller = null; export const useCaller = (c) => { caller = c; }; // 試験で差し替える
const human = () => caller?.able; // 読み込んでいる間は話さない。途中で声が替わらないようにする
export const revive = () => caller?.revive(), rest = () => { hush(); caller?.rest(); }; // 画面に戻ったとき、声を消したとき
export const hush = () => { caller?.stop(); if (device()) globalThis.speechSynthesis.cancel(); quiet(); };
// 出走馬の名前の音を読んでおく。race がなければ、決まり文句だけ
export function ready(race) { if (globalThis.AudioContext) caller ??= new Caller(); return caller?.load(race ? race.horses.map(kanaOf) : []); }
// 話している間を知らせる。歓声と蹄の音は、その間だけ下げる。終わりの知らせは、iPhoneでは届かないことがあるので、文の長さからも見積もる
let listener = () => {}, busy = 0, round = 0, until = 0, timer = 0; const quiet = () => { busy++; round++; until = 0; clearTimeout(timer); listener(false); };
export const onVoice = (f) => { listener = f; };
export const lasts = (text, hot) => (text.length / (hot ? 8 : 6.5) + 1.2) * 1000; // 話し終わるまでの、長めの見積もり（ミリ秒）
// 声の大きさ。端末の声は、もともと蹄や歓声より小さいので、つまみが半分より上なら最大で話す
export const loudVoice = (v) => Math.min(1, v / 50);
export function speak({ text, hot, parts = [text] }, volume = 100) {
  if (!volume) return; if (human()) { if (device() && globalThis.speechSynthesis.speaking) globalThis.speechSynthesis.cancel(); const id = ++busy; caller.say({ parts, hot }, volume).then((sec) => { if (id !== busy) return; if (!sec) return quiet(); clearTimeout(timer); listener(true); timer = setTimeout(quiet, sec * 1000); }); return; }
  if (!device()) return; if (hot) hush(); const u = new globalThis.SpeechSynthesisUtterance(text), own = globalThis.speechSynthesis.getVoices().filter((v) => v.lang.startsWith("ja")), id = ++busy, turn = round, end = () => { if (id === busy) quiet(); }, arm = () => { clearTimeout(timer); timer = setTimeout(quiet, until - Date.now()); }; u.lang = "ja-JP"; u.voice = own.find((v) => v.localService) ?? null; u.rate = hot ? 1.45 : 1.2; u.pitch = hot ? 1.2 : 1; u.volume = loudVoice(volume); u.onend = u.onerror = end; u.onstart = () => { if (turn !== round) return; until = Math.max(until, Date.now() + lasts(text, hot)); arm(); listener(true); }; // 声が出なかったときに、ほかの音だけを下げない
  until = Math.max(until, Date.now()) + lasts(text, hot); arm(); globalThis.speechSynthesis.speak(u);
}
// 押した操作の中で呼び、あとから話せるようにする。端末の声は、聞こえない1文を話しておく
export function prime(race) {
  ready(race); caller?.wake();
  if (!device() || globalThis.speechSynthesis.speaking || globalThis.speechSynthesis.pending) return; const u = new globalThis.SpeechSynthesisUtterance(" "); u.lang = "ja-JP"; u.volume = 0; globalThis.speechSynthesis.speak(u);
}
// 押した操作の中で、決まり文句を1つ話す。まだ読み込んでいなければ、読み終わってから話す
export async function greet(text, volume) { const id = busy; if (human()) await caller.load(); if (id === busy) speak({ text, hot: 1 }, volume); }
