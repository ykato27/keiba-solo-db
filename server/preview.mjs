// 手元で画面を確かめるためのサーバー。このMacからだけ見られ、合言葉は求めない。
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "web"), TYPE = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".webp": "image/webp", ".bin": "application/octet-stream", ".txt": "text/plain" };
http.createServer((q, s) => {
  const live = q.url.match(/^\/(live|nar)\/(\d{4}-\d\d-\d\d)(\/\d{12})?$/), kept = live && path.join(ROOT, "data", `${live[1] === "nar" ? "nar-" : ""}live-${live[2]}${(live[3] || "").replace("/", "-")}.json`); // 直前オッズの代わりに、あれば手元のファイルを返す
  if (live) { s.writeHead(200, { "Content-Type": "application/json" }); return s.end(fs.existsSync(kept) ? fs.readFileSync(kept) : '{"races":{},"shots":[]}'); }
  if (q.url === "/voices") { const mine = path.join(ROOT, "data", "voices.json"); s.writeHead(200, { "Content-Type": "application/json" }); return s.end(fs.existsSync(mine) ? fs.readFileSync(mine) : "[]"); }
  const f = path.join(ROOT, path.normalize(decodeURIComponent(new URL(q.url, "http://x").pathname)).replace(/\/$/, "/index.html"));
  if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { s.writeHead(404); return s.end("見つかりません"); }
  s.writeHead(200, { "Content-Type": `${TYPE[path.extname(f)] || "text/plain"}; charset=utf-8`, "Cache-Control": "no-store" }); fs.createReadStream(f).pipe(s);
}).listen(+process.env.PORT || 8788, "127.0.0.1", () => console.log(`http://127.0.0.1:${process.env.PORT || 8788}`));
