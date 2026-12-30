import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const read = (f) => fs.readFileSync(new URL(f, import.meta.url), "utf8"), app = read("app.js");
// 画面の切り替えは、知らない名前だとレースの一覧を出す。行き先の書き間違いに気づけるように、名前を突き合わせる
test("画面の中のリンクは、どれも行き先がある", () => {
  const body = app.slice(app.indexOf("const PAGE = {"), app.indexOf("async function races")), pages = new Set([...body.matchAll(/^ {2}(?:async )?(\w+)[:(]|, nar: /gm)].map((m) => m[1] ?? "nar"));
  const files = ["index.html", ...fs.readdirSync(new URL(".", import.meta.url)).filter((n) => n.endsWith(".js") && !n.endsWith(".test.js"))], bad = [];
  for (const f of files) for (const m of read(f).matchAll(/(?:href="|tile\([^\n]*?["`])#([a-z]+)(?=["`]|-)/g)) if (!pages.has(m[1]) && m[1] !== "main") bad.push(`${f} #${m[1]}`);
  assert.ok(pages.has("play") && pages.has("nar") && pages.has("classic")); assert.deepEqual([...new Set(bad)], []);
});
