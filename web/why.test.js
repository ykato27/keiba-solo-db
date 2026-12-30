import test from "node:test";
import assert from "node:assert/strict";
import { KINDS, parts, reasonView, gapView } from "./why.js";

const why = (o) => KINDS.map(([k]) => o[k] ?? 0), text = (html) => html.replace(/<[^>]+>/g, "");
const horse = (no, more = {}) => ({ no, frame: 1, name: `Horse ${no}`, ...more });
const race = (hs, market, site, r = {}) => ({ r, hs, base: "#race-x", b: { model: true, market, site } });

test("影響の大きい順に並べ、掛け合わせるとずれの全体になる", () => {
  const p = parts(horse(1, { why: why({ speed: 100, jockey: -200, blood: 30 }) }));
  assert.deepEqual(p.slice(0, 3).map((v) => v.name), ["騎手", "近走の速さと着順", "血統"]);
  assert.ok(Math.abs(p.reduce((s, v) => s * (1 + v.by), 1) - Math.exp(-.07)) < 1e-9);
  assert.equal(parts(horse(1)), null); assert.equal(parts(horse(1, { why: [1, 2] })), null);
});
test("上げた理由と下げた理由を言い、小さいものはまとめる", () => {
  const t = text(reasonView(race([horse(1, { why: why({ speed: 100, jockey: -50, blood: 3 }) })], [.1], [.105]), 0));
  assert.match(t, /オッズより高く見ています/); assert.match(t, /いちばん上げたのは「近走の速さと着順」/); assert.match(t, /いちばん下げたのは「騎手」/); assert.match(t, /＋11%/); assert.match(t, /−5%/);
  assert.doesNotMatch(t, /血統＋0%/);
});
test("内訳がない予想や地方では、内訳があるように見せない", () => {
  assert.match(text(reasonView(race([horse(1)], [.1], [.08]), 0)), /低く見ています。どのデータで動いたかの内訳は、このレースには残っていません/);
  const nar = text(reasonView(race([horse(1)], [.1], [.12], { nar: true }), 0)); assert.match(nar, /ほかの券種の売れ方/); assert.match(nar, /近走や騎手の成績は使っていません/);
  assert.equal(reasonView({ ...race([horse(1)], [.1], [.1]), b: { model: false, market: [.1], site: [.1] } }, 0), "");
});
test("オッズと見方が違う馬は、上と下を2頭ずつまで。差が小さい馬と、見込みのほとんどない馬は出さない", () => {
  const market = [.3, .2, .2, .1, .1, .09, .01], site = [.36, .24, .17, .108, .06, .09, .02], t = gapView(race(market.map((_, i) => horse(i + 1, i ? {} : { why: why({ speed: 150, jockey: -20 }) })), market, site));
  assert.deepEqual([...t.matchAll(/-h(\d)"/g)].map((m) => +m[1]), [1, 2, 3, 5]); assert.match(t, /主に「近走の速さと着順」/);
  assert.match(gapView(race([horse(1), horse(2)], [.5, .5], [.51, .49])), /どの馬もオッズとほぼ同じ見方/);
});
