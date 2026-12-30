import test from "node:test";
import assert from "node:assert/strict";
import { phrases } from "./lines.js";
const cut = (text) => phrases(text).join("|");
test("文節で切り、言葉の途中や、閉じる記号の前では切らない", () => {
  assert.equal(cut("予算を選ぶと、買い目の例が出ます。"), "予算を|選ぶと、|買い目の|例が|出ます。");
  assert.equal(cut("過去の検証ではお金が減りました（中央だけ）。"), "過去の|検証では|お金が|減りました|（中央だけ）。");
  assert.equal(cut("組み合わせと着せ替え、見送り"), "組み合わせと|着せ替え、|見送り");
});
test("切っても、つなげば元の文に戻り、もう一度切っても変わらない", () => {
  for (const t of ["1着の馬を当てて、サイトの予想と勝負します。", "JRA　11:08発走", "", " 空白 で始まる文。 "]) { const v = phrases(t); assert.equal(v.join(""), t); for (const q of v) assert.deepEqual(phrases(q), [q]); }
});
