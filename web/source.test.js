import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
// 1行に多くの処理を書くので、途中に注釈を入れると、その後ろが丸ごと動かなくなる
test("行の途中の注釈で、後ろの処理が消えていない", () => {
  for (const f of fs.readdirSync(new URL(".", import.meta.url)).filter((n) => n.endsWith(".js") && !n.endsWith(".test.js"))) fs.readFileSync(new URL(f, import.meta.url), "utf8").split("\n").forEach((line, i) => {
    if (line.trim().startsWith("//")) return; const at = line.search(/(?<![:"'`/\\])\s\/\/\s/); if (at < 0) return;
    assert.doesNotMatch(line.slice(at), /;\s*(const|let|if|for|return|names\.)|\}\s*(const|let|if|for)\b|=>\s*\{/, `${f}:${i + 1}`);
  });
});
test("画面の部品から、引っ越し用の move.js を読まない", () => { for (const f of fs.readdirSync(new URL(".", import.meta.url)).filter((n) => n.endsWith(".js") && !n.endsWith(".test.js") && n !== "move.js")) assert.doesNotMatch(fs.readFileSync(new URL(f, import.meta.url), "utf8"), /from "\.\/move\.js"/, f); });
test("公開先のURLは、引っ越し用の部品と同じ", async () => { const text = (f) => /HOME = "([^"]+)"/.exec(fs.readFileSync(new URL(f, import.meta.url), "utf8"))[1]; assert.equal(text("share.js"), text("move.js")); });
