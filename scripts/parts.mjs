// 使っている部品（npm と Python）に、知られている弱点がないかを調べる。.github/workflows/parts.yml が週に1回と、部品を変えたときに動かす。
// npm は重いもの（high と critical）だけ、Python は全部を書く。使い方: node scripts/parts.mjs（あれば1行に1つずつ書き、1 で終わる。調べられなかったときは 2）
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// 直した版がまだなく、このサイトでは使われ方から害がないと確かめたもの。直した版が出たら、上げてここから消す
export const KNOWN = { "CVE-2026-92786": "lightgbm。細工したモデルを読むと壊れる弱点。読むのは自分で学習したモデルだけ" };

export function fromNpm(v) { // npm audit --json の答え。弱点を持つ部品そのものだけを書く。それを使っているだけの部品は、via が名前になる
  if (!v?.vulnerabilities) throw new Error("npm の部品を調べられない");
  return Object.values(v.vulnerabilities).flatMap((p) => p.via.filter((a) => typeof a === "object" && ["high", "critical"].includes(a.severity)).map((a) => `${p.name}: ${a.title}（${a.url}）`));
}
export function fromPip(v, known = KNOWN) { // pip-audit -f json の答え
  if (!v?.dependencies?.length) throw new Error("Python の部品を調べられない");
  const skipped = v.dependencies.filter((p) => p.skip_reason).map((p) => p.name); if (skipped.length) throw new Error(`調べられない部品がある（${skipped.join("、")}）`);
  return v.dependencies.flatMap((p) => p.vulns.filter((a) => ![a.id, ...(a.aliases ?? [])].some((id) => Object.hasOwn(known, id))).map((a) => `${p.name} ${p.version}: ${a.id}${a.fix_versions?.length ? `（${a.fix_versions.join("、")} で直る）` : "（直した版はまだない）"}`));
}

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const run = (cmd, args) => spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1e8 }).stdout; // 弱点があると失敗の番号で終わるので、番号でなく中身を見る
const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
function look() {
  const npm = ["package-lock.json", "e2e/package-lock.json"].flatMap((f) => fromNpm(parse(run("npm", ["audit", "--json", "--prefix", path.dirname(f)]))));
  const list = run("uv", ["export", "--frozen", "--all-groups", "--no-emit-project", "--no-hashes", "--no-annotate", "--no-header"])?.replace(/^(\S+==[^+\s;]+)\+\S+/gm, "$1") ?? ""; // torch の「+cpu」は配り方の違いなので、外して調べる
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "keiba-parts-")), file = path.join(tmp, "list.txt");
  try { fs.writeFileSync(file, list); return [...npm, ...fromPip(parse(run("uvx", ["pip-audit==2.10.1", "--no-deps", "--disable-pip", "-f", "json", "-r", file])))]; } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) try { const bad = [...new Set(look())]; console.log(bad.join("\n") || "知られている重い弱点はありません。"); process.exitCode = bad.length ? 1 : 0; } catch (e) { console.error(e.message); process.exitCode = 2; }
