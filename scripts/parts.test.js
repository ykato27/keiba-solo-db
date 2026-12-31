import assert from "node:assert/strict";
import { test } from "node:test";
import { fromNpm, fromPip } from "./parts.mjs";
test("npm は、重い弱点を持つ部品そのものだけを書く", () => {
  const hole = (severity) => ({ title: "止まる", url: "https://example.com/a", severity });
  assert.deepEqual(fromNpm({ vulnerabilities: { ws: { name: "ws", via: [hole("high"), hole("low")] }, wrangler: { name: "wrangler", via: ["ws"] } } }), ["ws: 止まる（https://example.com/a）"]); assert.deepEqual(fromNpm({ vulnerabilities: {} }), []);
});
test("Python は、害がないと確かめたもののほかを書く。別の番号で届いても見分ける", () => {
  const v = (vulns) => ({ dependencies: [{ name: "a", version: "1", vulns }] }), known = { "CVE-1": "" };
  assert.deepEqual(fromPip(v([{ id: "CVE-1", fix_versions: [] }, { id: "GHSA-x", aliases: ["CVE-1"] }]), known), []); assert.deepEqual(fromPip(v([{ id: "CVE-2", fix_versions: ["2"] }]), known), ["a 1: CVE-2（2 で直る）"]);
});
test("調べられなかったときは、弱点なしとみなさない", () => {
  for (const v of [null, {}, { error: {} }]) assert.throws(() => fromNpm(v)); for (const v of [null, {}, { dependencies: [] }, { dependencies: [{ name: "torch", skip_reason: "見つからない" }] }]) assert.throws(() => fromPip(v));
});
