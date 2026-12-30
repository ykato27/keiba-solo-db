// 「AIの実況席」の2人が話す文。1,000回の計算の結果だけから作るので、画面に出る数字と話が食い違わない
import { outcomes, count, suppose } from "./sim.js";
import { kanaOf } from "./util.js";
const LITTLE = 10; // これより小さい増え方は、話題にしない
export function booth(site, race, pace) {
  const size = race.horses.length, nm = (i) => kanaOf(race.horses[i]), call = (i) => `${race.horses[i].no}番の${nm(i)}`, memo = new Map();
  const wins = (key, change) => { if (!memo.has(key)) memo.set(key, count(outcomes(change ? suppose(site, race, pace, change) : site), size)); return memo.get(key); };
  const wet = ["重", "不良"].includes(race.going), other = wet ? "良" : "重", turned = wet ? "馬場が良に戻ると" : "雨で馬場が重くなると", base = wins("base"), turn = () => wins("going", { going: other }), front = (i) => wins(`front${i}`, { horse: i, pin: -1 })[i], back = (i) => wins(`back${i}`, { horse: i, pin: 1 })[i];
  const rank = base.map((_, i) => i).sort((a, b) => base[b] - base[a] || a - b), top = rank[0], rest = rank.slice(Math.min(3, size - 1), 9), able = rest.filter((i) => race.horses[i].lean != null && race.horses[i].lean < .5), gain = (i) => front(i) - base[i], keen = (able.length ? able : rest).reduce((a, i) => (gain(i) > gain(a) ? i : a)), hole = gain(keen) < LITTLE ? rest[0] : keen, chance = "1番手が負ける回に、出番があります。";
  const more = (i) => [[front(i), "逃げる形になれば"], [back(i), "最後方から行けば"], [turn()[i], turned]].sort((a, b) => b[0] - a[0])[0];
  return { base, top, hole, key: [race.going, ...race.horses.map((h, i) => `${h.no}:${base[i]}`)].join(), // key は、話のもとになった計算の目印
    open() { const lost = 1000 - base[top]; return [["a", `わたしの1番手は${call(top)}です。1,000回走らせて、${base[top]}回勝ちました。`], ["b", `${lost ? `残りの${lost}回は、ほかの馬が勝っています。` : "それでも、競馬に絶対はありません。"}わたしのねらいは${call(hole)}です。${gain(hole) < LITTLE ? `1,000回では${base[hole]}回ですが、${chance}` : `逃げる形になれば、勝つ回数は${base[hole]}回から${front(hole)}回に増えます。`}`]]; },
    asks: {
      why: ["なぜ1番手なの？", () => { const d = base[top] - base[rank[1]]; return [["a", `2番目の${nm(rank[1])}${d < LITTLE ? "とは、ほとんど差がありません。" : `より${d}回多く勝つからです。`}上位3頭を合わせると、1,000回のうち${base[top] + base[rank[1]] + base[rank[2]]}回です。`]]; }],
      going: [wet ? "馬場が乾いたら？" : "雨が降ったら？", () => { const t = turn(), up = t.map((v, i) => [v - base[i], i]).sort((a, b) => b[0] - a[0])[0]; return up[0] < LITTLE ? [["b", `${wet ? "乾いた馬場" : "重い馬場"}でも1,000回走らせましたが、勝つ回数が大きく増える馬はいません。`]] : [["b", `${turned}、いちばん増えるのは${nm(up[1])}です。${base[up[1]]}回から${t[up[1]]}回になります。`], ...(up[1] === top ? [] : [["a", `わたしの${nm(top)}は、${base[top]}回から${t[top]}回${t[top] === base[top] ? "のままです" : "に変わります"}。`]])]; }],
      trust: ["その予想、当たる？", () => [["a", `「必ず勝つ」とは言えません。1番手でも、1,000回のうち${1000 - base[top]}回は負けます。`], ["b", "だから、あなたの1頭も聞きたいんです。"]]],
    },
    // 選んだ馬への、2人のひとこと
    reply(i) {
      const k = base.filter((v) => v > base[i]).length + 1, d = base[top] - base[i], [best, how] = more(i), up = best - base[i] >= LITTLE;
      return [["a", i === top ? "わたしと同じですね。1,000回でいちばん多く勝つ馬です。" : !base[i] ? "1,000回走らせて、1回も勝てませんでした。" : `1,000回のうち${base[i]}回勝って、${k}番目です。わたしの1番手${d < LITTLE ? "と、ほとんど差がありません。" : `より${d}回少ないです。`}`],
        ["b", `${i === hole ? "わたしのねらいと同じです。" : ""}${up ? `${how}、勝つ回数は${best}回まで増えます。` : i === hole ? chance : "位置取りや馬場が変わっても、勝つ回数はほとんど増えません。"}`]];
    },
    // 走り終えたあとの感想。order は着順
    after(order, mine) {
      const at = (i) => order.indexOf(i) + 1, w = order[0], won = (i, whose) => (i === w ? `${whose}${nm(i)}が勝ちました。お見事です。` : `${whose}${nm(i)}は${at(i)}着でした。`);
      const first = w === top ? `1番手の${nm(top)}が勝ちました。1,000回のうち${base[top]}回ある結果です。` : `勝ったのは${nm(w)}。1,000回では${base[w]}回だった馬です。${mine === top ? "わたしとあなたの" : "わたしの"}${nm(top)}は${at(top)}着でした。`;
      const mineToo = mine === hole ? won(hole, "わたしとあなたの") : `${w === hole ? `ねらった${nm(hole)}が勝ちました。` : `わたしの${nm(hole)}は${at(hole)}着でした。`}${mine === top ? (w === top ? "あなたも同じ馬でしたね。お見事です。" : "") : won(mine, "あなたの")}`;
      return [["a", first], ["b", mineToo]];
    },
    // 3人の中で、いちばん前でゴールしたのは誰か。同じ馬を選んだ人は、一緒に勝つ
    best(order, mine) { const who = { me: mine, a: top, b: hole }, first = Math.min(...Object.values(who).map((i) => order.indexOf(i))); return Object.keys(who).filter((k) => order.indexOf(who[k]) === first); } };
}
