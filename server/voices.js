// 陣営（調教師・騎手）のコメントの要点。G1などの前に japanracing.jp が無料で載せる英語の記事を、Workers AI に日本語で短くまとめさせる。
//
// - 記事は転載できないので、原文も全訳も残さない。残すのは、言いかえた短い要点と、元の記事へのリンクだけ。
// - 取得の決まりは keiba/download.py と同じ。1件ずつ、3秒以上空ける。403 / 429 が返ったら、その回はやめる。
// - サイトの予想には使わない（experiments/comments.yaml）。読んだ人が、自分の補正（web/tune.js）で反映する。
// - Workers AI の無料枠は1日1万ニューロン。1レース18頭で約200なので、足りる。
import { jst } from "./raceday.js";

const SITE = "https://japanracing.jp", LIST = (year) => `${SITE}/en/racing/news_media/news/${year}.html`, AGENT = "horse-racing-results-research/1.0 (automated; sequential; 3s interval)";
export const KEY = "voices", MODEL = "@cf/google/gemma-4-26b-a4b-it", FRESH = 5, KEEP = 6, MOST = 2, WIDE = 45, LONG = 3000; // 何日前の記事まで読むか、残す記事の数、1回に読む記事の数、要点1つの字数、AIに渡す字数

const CODES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", ndash: "–", mdash: "—", hellip: "…", frac12: "½", eacute: "é" };
const plain = (html) => html.replace(/<[^>]*>/g, " ").replace(/&(#x?[\da-f]+|\w+);/gi, (all, k) => (k[0] === "#" ? String.fromCodePoint(/x/i.test(k[1]) ? parseInt(k.slice(2), 16) : +k.slice(1)) : CODES[k] ?? all)).replace(/\s+/g, " ").trim();
const dayOf = (path) => { const m = path.match(/\/(\d\d)(\d\d)(\d\d)(?:-\d+)?\.html$/); return m && `20${m[1]}-${m[2]}-${m[3]}`; };

// 一覧から、数日以内に載ったコメントの記事を選ぶ
export function pick(html, now) {
  const today = jst(now).slice(0, 10), from = jst(now - FRESH * 864e5).slice(0, 10), out = [];
  for (const [, href, title] of html.matchAll(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const url = new URL(href, LIST(2000)), day = dayOf(url.pathname);
    if (url.origin === SITE && day && day >= from && day <= today && /connections?$/i.test(plain(title)) && !out.some((a) => a.url === url.href)) out.push({ url: url.href, day });
  }
  return out;
}
// 記事から、馬名と発言を読む。馬名は、馬の台帳（JBIS）へのリンクが付いた見出しにある
export function parse(html) {
  const out = [];
  for (const part of html.replace(/<!--[\s\S]*?-->/g, "").split(/<a[^>]*jbis\.(?:jp|or\.jp)\/[^>]*horse\/[^>]*>/).slice(1)) {
    const cut = part.indexOf("</a>"), name = plain(part.slice(0, cut)).replace(/\s*\(.*/, ""), text = plain(part.slice(cut).split(/<hr|<\/table/i)[0]), from = text.search(/[“"]/);
    if (cut > 0 && name && from >= 0) out.push({ name, text: text.slice(from, from + LONG) }); // 閉じる引用符が抜けた記事があるので、最初の引用符から馬の区切りまでを使う
  }
  return out;
}

export const ORDER = `あなたは競馬の記者です。競走馬の調教師や騎手がレース前に話した英語のコメントを読み、競馬に詳しくない人にも分かる日本語で要点を書きます。
次の形のJSONだけを答えてください。
{"good": "前向きな点", "worry": "心配な点"}
決まり:
- それぞれ${WIDE - 5}字以内の、です・ます調の1文。直訳せず、自分の言葉で短くまとめる
- いちばん大事な点を1つか2つだけ書く。調子、距離やコースとの相性、前走からの変化を優先する
- コメントにないことを書かない。心配な点を話していなければ、worry は空の文字列にする
- 馬・人・レース・牧場の名前は書かない。「この馬」「騎手」「前走」と書く
- 英語を残さない`;
export function check(raw) { // 決まりを守っていない答えは使わない
  let v; try { v = JSON.parse(String(raw).match(/\{[\s\S]*\}/)[0]); } catch { return null; }
  const tidy = (s) => (typeof s !== "string" || /^(特に)?(なし|ありません|ないです|話していません)。?$/.test(s.trim()) ? "" : s.replace(/\s+/g, " ").trim()), good = tidy(v.good), worry = tidy(v.worry), ok = (s) => !s || (s.length <= WIDE + 15 && /[ぁ-ん]/.test(s) && !/[A-Za-z]{3}|[<>"]/.test(s));
  return (good || worry) && ok(good) && ok(worry) ? { good, worry } : null;
}
async function read(ai, text) {
  for (let i = 0; i < 2; i++) {
    const r = await ai.run(MODEL, { messages: [{ role: "system", content: ORDER }, { role: "user", content: `コメント:\n${text}` }], max_completion_tokens: 1500, temperature: i ? .7 : .2, chat_template_kwargs: { enable_thinking: false } });
    const got = check(r?.choices?.[0]?.message?.content ?? r?.response); if (got) return got;
  }
  return null;
}

// まだ読んでいない記事があれば、要点を作って残す。毎日の更新の合図（worker.js の scheduled）で動く
export async function collect(env, { now = Date.now(), net = fetch, wait = (ms) => new Promise((ok) => setTimeout(ok, ms)) } = {}) {
  const page = async (url) => { const r = await net(url, { headers: { "User-Agent": AGENT }, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw Object.assign(new Error(`コメントの記事を取得できない（${r.status}）`), { blocked: r.status === 403 || r.status === 429 }); return r.text(); };
  const kept = (await env.STATE.get(KEY, "json")) ?? [], fresh = pick(await page(LIST(jst(now).slice(0, 4))), now).filter((a) => !kept.some((k) => k.url === a.url)).slice(0, MOST);
  let bad = null;
  for (const a of fresh) try { // 1つの記事でつまずいても、もう1つは読む
    await wait(3000); const said = parse(await page(a.url)), horses = {}; let last = null;
    for (let i = 0; i < said.length; i += 4) await Promise.all(said.slice(i, i + 4).map(async ({ name, text }) => { try { const v = await read(env.AI, text); if (v) horses[name] = v; } catch (e) { last = e; } }));
    if (!said.length || Object.keys(horses).length < said.length / 2) throw last ?? new Error(`コメントの要点を作れない（${a.url}）`); // 残さずに、次の合図でやり直す
    kept.unshift({ ...a, horses }); await env.STATE.put(KEY, JSON.stringify(kept.slice(0, KEEP)));
  } catch (e) { bad = e; if (e.blocked) break; }
  if (bad) throw bad;
  return fresh.length;
}
export const shown = async (env) => (await env.STATE.get(KEY)) ?? "[]";
