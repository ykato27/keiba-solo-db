import assert from "node:assert/strict";
import { test } from "node:test";
import zlib from "node:zlib";
import { unzip } from "./zip.js";

// 試験用のZIPを作る
export function pack(files, method = 8) {
  const parts = [], index = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), body = method ? zlib.deflateRawSync(raw) : raw, n = Buffer.from(name), local = Buffer.alloc(30), row = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(method, 8); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(n.length, 26);
    row.writeUInt32LE(0x02014b50); row.writeUInt16LE(method, 10); row.writeUInt32LE(body.length, 20); row.writeUInt32LE(raw.length, 24); row.writeUInt16LE(n.length, 28); row.writeUInt32LE(at, 42);
    parts.push(local, n, body); index.push(row, n); at += 30 + n.length + body.length;
  }
  const dir = Buffer.concat(index), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, dir, end]));
}
test("目当てのファイルだけを取り出す。圧縮の有無を問わない", async () => {
  const files = { "a.csv": "いち\n".repeat(500), "b_odds.csv": "競馬場,オッズ\n大井,2.4\n" };
  for (const m of [0, 8]) assert.equal(await unzip(pack(files, m), (n) => n.endsWith("odds.csv")), files["b_odds.csv"]);
});
test("ZIPでないものと、目当てのファイルがないものは、失敗にする", async () => {
  await assert.rejects(unzip(new TextEncoder().encode("<html>混み合っています</html>".repeat(3)), () => true), /ZIPではない/); await assert.rejects(unzip(pack({ "a.txt": "x" }), (n) => n.endsWith(".csv")), /目当て/);
});
