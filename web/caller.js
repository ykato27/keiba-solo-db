// 実況の声。決まり文句と馬の名前を1つずつ先に音にしておき（scripts/voice.mjs、voice/）、つないで話す。
import { loudness } from "./sound.js";

const upTo = (n, f, from = 1) => Array.from({ length: n - from + 1 }, (_, i) => f(i + from));
// ---- 実況に出てくる言葉。「！」で終わるものは叫び、ほかは落ち着いて読む。文（talk.js）を変えたら、ここにも足して音を作り直す ----
export const rankWord = (k) => `${k}番手。`, placeWord = (k) => `${k}着でした。`, leftWord = (m) => (m < 100 ? "まもなくゴールです。" : `残り${Math.min(36, Math.round(m / 100)) * 100}メートル。`);
export const awayWord = (m) => (m < 1 ? "先頭まで、1馬身もありません。" : m > 20 ? "先頭からは、大きく離されています。" : `先頭まで、約${m}馬身。`);
export const gapWord = (m) => (m < 1 ? "ほとんど差がなく、" : m < 1.5 ? "すぐ後ろに、" : m > 9.5 ? "大きく離れて、" : `${Math.round(m)}馬身差で、`);
export const secondWord = (m) => { // m は sim.js の margin が返す着差
  if (m === "同着") return "同着で、"; if (m === "大差") return "大差の2着に、";
  return `${m.replace(/^1\/2馬身/, "半馬身").replace(/^3\/4馬身/, "4分の3馬身").replace(/^1 1\/4馬身/, "1馬身と4分の1").replace(/^1 3\/4馬身/, "1馬身と4分の3").replace(/^(\d+) 1\/2馬身/, "$1馬身半")}差の2着に、`;
};
export const timeWords = (t) => { const v = Math.round(t * 10), m = Math.floor(v / 600), s = Math.floor(v % 600 / 10); return [...(m ? [`${m}分`] : []), `${s}秒`, `${v % 10}。`]; };
export const paceWords = ["速い流れ", "平均的な流れ", "ゆったりした流れ"].map((v) => `${v}です。`);
const MARGINS = ["同着", "大差", "ハナ", "アタマ", "クビ", "1/2馬身", "3/4馬身", "1馬身", "1 1/4馬身", "1 1/2馬身", "1 3/4馬身", ...upTo(10, (k) => `${k}馬身`, 2), ...upTo(9, (k) => `${k} 1/2馬身`, 2)];
export const PHRASES = [...new Set(["スタートしました！", "少し後ろからになりました。", "前へ行くのは、", "3番手に、", "4番手に、", "いちばん後ろは、", "最初の1000メートルは、", "3コーナーを回って、先頭は、", "差を詰めてきたのは、", "続いて、", "後ろから！", "上がってきた！", "さあ、直線へ！ 先頭は！", "並んで！", "残り200！ 先頭は！", "迫ってくるのは！", "追うのは！", "伸びてきた！", "1着でゴール！", "勝ちタイムは、", "応援している、", "先頭です。", "先頭は、", "勝ちました！ おめでとうございます！", "まもなく発走です。", "予言の生中継です。", "実況の声を出します。",
  ...paceWords, ...upTo(18, rankWord), ...upTo(18, placeWord), ...upTo(37, (k) => leftWord((k - 1) * 100)), ...upTo(22, (k) => awayWord(k - 1)), ...upTo(12, (k) => gapWord(k - 1)), ...MARGINS.map(secondWord), ...upTo(3, (k) => `${k}分`), ...upTo(59, (k) => `${k}秒`, 0), ...upTo(9, (k) => `${k}。`, 0), ...upTo(18, (k) => `${k}番。`), ...upTo(18, (k) => `${k}番！`)])];

// ---- 音の束。先頭の4バイトが目次の長さ、次が目次（JSON）、残りが mp3 をつないだもの ----
export const fileOf = (kana) => { let h = 0x811c9dc5; for (const c of kana) h = Math.imul(h ^ c.codePointAt(0), 0x01000193) >>> 0; return h.toString(16).padStart(8, "0"); };
export function pack(clips, more = {}) { // clips は { 言葉: mp3 }
  let at = 0; const list = Object.entries(clips), index = new TextEncoder().encode(JSON.stringify({ ...more, clips: Object.fromEntries(list.map(([k, v]) => { const from = at; at += v.length; return [k, [from, v.length]]; })) })), out = new Uint8Array(4 + index.length + at);
  new DataView(out.buffer).setUint32(0, index.length); out.set(index, 4); at = 4 + index.length; for (const [, v] of list) { out.set(v, at); at += v.length; } return out;
}
export function unpack(buffer) {
  const size = new DataView(buffer).getUint32(0), { clips, ...more } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size))), base = 4 + size;
  return { ...more, clips: Object.fromEntries(Object.entries(clips).map(([k, [at, n]]) => [k, buffer.slice(base + at, base + at + n)])) };
}

// 言葉のあとの間（秒）。「、」はすぐ続け、文の終わりは少し空ける
export const pauseAfter = (word) => (/[、分秒]$/.test(word) ? .04 : /！$/.test(word) ? .14 : .26);
// 1つの文を、音のある言葉の並びにする。馬は { kana, no, hot }。名前の音がない馬は、馬番で呼ぶ
export const wordsOf = (parts, has) => parts.map((p) => { if (typeof p === "string") return p; const end = p.hot ? "！" : "。", name = `${p.kana}${end}`; return has(name) ? name : `${p.no}番${end}`; });

const get = async (file) => { const r = await fetch(`voice/${file}.bin`, { signal: AbortSignal.timeout(90000) }); if (!r.ok) throw new Error(`声を読めない（${r.status}）`); return unpack(await r.arrayBuffer()); };
export class Caller {
  constructor(context = () => new AudioContext(), read = get) { this.make = context; this.read = read; this.raw = new Map(); this.heard = new Map(); this.names = null; this.state = "none"; this.playing = []; this.until = 0; this.cut = 0; this.asked = new Map(); this.line = Promise.resolve(); }
  // 押した操作の中で呼ぶ。iPhoneでは、ここで音を始めておかないと、あとの実況が出ない。playback は、消音スイッチが入っていても声を出すため
  wake() { try { this.ctx ??= this.make(); if (globalThis.navigator?.audioSession) navigator.audioSession.type = "playback"; if (this.ctx.state !== "running") this.ctx.resume()?.catch?.(() => {}); } catch { this.broken = true; } }
  // 声を消したとき。音の設定を戻し、消音スイッチとほかのアプリの音楽をじゃましない
  rest() { this.stop(); if (globalThis.navigator?.audioSession) navigator.audioSession.type = "auto"; this.ctx?.suspend()?.catch?.(() => {}); }
  // 電話やアプリの切り替えで止まった音を、また動かす
  async revive() { if (this.ctx && this.ctx.state !== "running") await Promise.race([this.ctx.resume(), new Promise((r) => setTimeout(r, 400))]).catch(() => {}); return this.ctx?.state === "running"; }
  get able() { return !this.broken && this.state !== "failed"; } // 作ってある声で話せるか。読み込んでいる間も true
  once(file) { if (!this.asked.has(file)) this.asked.set(file, this.read(file).then(({ clips, names }) => { for (const [k, v] of Object.entries(clips)) this.raw.set(k, v); return names; }).catch((e) => { this.asked.delete(file); throw e; })); return this.asked.get(file); }
  // 決まり文句と、出走馬の名前を読む。名前は、読めなくても馬番で呼べる。state が failed の間は、読み直していても、端末の声にまかせる
  async load(kana = []) {
    if (this.state === "none") this.state = "loading"; try { this.names ??= new Set(await this.once("words")); this.state = "ready"; } catch { this.state = "failed"; return; }
    await Promise.all(kana.filter((k) => this.names.has(k)).map((k) => this.once(fileOf(k)).catch(() => {})));
  }
  async sound(k) { if (!this.heard.has(k)) { if (this.heard.size > 80) this.heard.clear(); this.heard.set(k, await this.ctx.decodeAudioData(this.raw.get(k).slice(0))); } return this.heard.get(k); } // 全部を音に戻すと重いので、使う分だけにする
  // 話し終わるまでの秒数を返す。話せなければ0。hot は、前の文を切って話す
  say({ parts, hot }, volume = 100) {
    if (hot) this.stop(); const cut = this.cut, words = wordsOf(parts, (k) => this.raw.has(k)).filter((k) => this.raw.has(k));
    return (this.line = this.line.then(async () => {
      if (!words.length || cut !== this.cut || !await this.revive()) return 0; const list = await Promise.all(words.map((k) => this.sound(k))); if (cut !== this.cut) return 0;
      const now = this.ctx.currentTime, out = this.ctx.createGain(); out.gain.value = loudness(volume * 1.25); out.connect(this.ctx.destination); let at = Math.max(now + .02, this.until); // つまみのはじめの位置（80）で、いちばん大きくする
      list.forEach((buffer, i) => { const s = this.ctx.createBufferSource(); s.buffer = buffer; s.connect(out); s.start(at); at += buffer.duration + pauseAfter(words[i]); s.onended = () => { this.playing = this.playing.filter((v) => v !== s); }; this.playing.push(s); }); this.until = at; return at - now;
    }).catch(() => 0));
  }
  stop() { this.cut++; for (const s of this.playing) try { s.stop(); } catch { /* まだ始まっていない */ } this.playing = []; this.until = 0; }
}
