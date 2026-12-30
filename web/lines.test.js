import test from "node:test";
import assert from "node:assert/strict";
import { phrases } from "./lines.js";
const cut = (text) => phrases(text).join("|");
test("文節で切り、言葉の途中や、閉じる記号の前では切らない", () => {
  assert.equal(cut("予算を選ぶと、買い目の例が出ます。"), "予算を|選ぶと、|買い目の|例が|出ます。");
  assert.equal(cut("過去の検証ではお金が減りました（中央だけ）。"), "過去の|検証では|お金が|減りました|（中央だけ）。");
  assert.equal(cut("組み合わせと着せ替え、見送り"), "組み合わせと|着せ替え、|見送り");
  for (const t of ["上げ下げ", "取り消す", "引っ越し", "推し馬", "勝ち馬", "引き継げません", "解き終えました", "落ち着かせます", "組み立て", "染め分け", "休み明け", "直し方", "食い違う", "書き換え", "受け取る", "締め切り"]) assert.equal(cut(t), t);
  assert.equal(cut("強い馬"), "強い|馬");
});
test("切っても、つなげば元の文に戻り、もう一度切っても変わらない", () => {
  for (const t of ["1着の馬を当てて、サイトの予想と勝負します。", "JRA　11:08発走", "", " 空白 で始まる文。 "]) { const v = phrases(t); assert.equal(v.join(""), t); for (const q of v) assert.deepEqual(phrases(q), [q]); }
});
