// いま「本気で予想」と「遊び」のどちらにいるかを示す札と、「遊ぶ」へ戻るリンク
import { icon } from "./util.js";

const MODE = { real: ["本気で予想", "本物のレースとオッズで計算"], play: ["遊び", "馬券とは関係ありません"] };
export const badge = (k, text = MODE[k][1]) => `<p class="mode ${k}"><b>${MODE[k][0]}</b><span>${text}</span></p>`;
export const about = (k, text = MODE[k][1]) => `<p class="sub">${text}</p>`;
export const toPlay = `<a class="back" href="#play">${icon("M15 5l-7 7 7 7")}遊ぶ</a>`;
