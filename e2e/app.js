// 画面のテストの土台。合言葉で入った状態で始め、テストの間に起きたエラーを1つでも見つけたら失敗にする。
import { test as base, expect } from "@playwright/test";
export { expect };
export const TODAY = "2026-12-29", YESTERDAY = "2026-12-28", NOW = `${TODAY}T11:03:00+09:00`; // data.mjs の「今日」
export const RACE = `race-${TODAY}-202612290605`; // まもなく発走する、予想のある中山5R

export const test = base.extend({
  three: [false, { option: true }], // 3Dを描くか。絵を描く部品のない環境では1コマに何秒もかかるので、3Dのテストだけ true にし、ほかは「3Dを出せない端末」として動かす
  errors: [async ({ page, baseURL }, use) => {
    const found = [], ours = (url) => !url || url.startsWith(baseURL);
    // Safariの部品は、読み込みの途中で次の画面へ移ると、取りやめた自分のサイトへの通信を「access control」のエラーと呼ぶ。同じサイトの中では起こり得ない理由なので、これだけは数えない。本当に読めないときは、下の response と healthy が見つける
    const left = (t) => t.includes(`/${new URL(baseURL).host}/`) && t.endsWith("due to access control checks.");
    page.on("pageerror", (e) => { if (!left(e.message)) found.push(`エラー: ${e.message}`); });
    page.on("console", (m) => { if (m.type() === "error" && ours(m.location().url)) found.push(`記録: ${m.text()}（${m.location().url}）`); }); // CSPの違反もここに出る
    page.on("response", (r) => { if (r.status() >= 400 && ours(r.url())) found.push(`${r.status()}: ${r.url()}`); });
    await use(found); expect(found, "画面を動かす間に起きたエラー").toEqual([]);
  }, { auto: true }],
  page: async ({ page, baseURL, three }, use) => {
    if (!three) await page.addInitScript(() => { const had = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return /webgl/.test(kind) ? null : had.call(this, kind, ...a); }; });
    await page.route((u) => !u.href.startsWith(baseURL) && /^https?:$/.test(u.protocol), (r) => r.abort()); // 本物のサイトや映像には、つながない
    await page.route("**/kept", (r) => r.fulfill({ json: r.request().method() === "GET" ? { who: "test", data: {} } : { ok: true } })); // 同じ合言葉のテストどうしで、記録の控えが混ざらないようにする。控えのテストだけが、これを外す
    await page.clock.setFixedTime(new Date(NOW));
    expect((await page.request.post("/login", { form: { word: "test" } })).ok()).toBeTruthy(); await use(page);
  },
});

const main = (page) => page.locator("#main");
// 画面を開き、読み終わるまで待つ
export async function open(page, hash, limit) { if (new URL(page.url(), "http://x").hash === `#${hash}`) await page.reload(); else await page.goto(`/#${hash}`); await ready(page, page.url(), limit); }
export async function ready(page, where = page.url(), limit) { await expect(main(page).locator(":is(h1, h2):visible").first(), `${where} が開かない`).toBeVisible(limit); }
// 書き間違いや、値の入れ忘れがそのまま出ていないこと。文言そのものは確かめない
export async function healthy(page, where) {
  const text = await main(page).innerText(), html = await main(page).innerHTML();
  expect(text, `${where} に、値にならなかった文字が出ている`).not.toMatch(/\[object |undefined|NaN|Infinity|\bnull\b/); expect(html, `${where} の部品に、値にならなかった文字がある`).not.toMatch(/(href|src|id|value|data-[\w-]+)="[^"]*(undefined|NaN|\[object )/);
  await expect(main(page).locator("[data-retry]"), `${where} を読み込めない`).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${where} が横にはみ出している`).toBeLessThanOrEqual(1);
}
// 出走馬の勝つ確率（%）。{馬番: 値}。「出馬表」の列から読む
export async function chances(page, race = RACE) {
  await open(page, `${race}-card`); const at = await page.locator("table.card thead th").allInnerTexts().then((v) => v.findIndex((t) => t.includes("確率")));
  return page.locator("table.card tbody tr").evaluateAll((rows, i) => Object.fromEntries(rows.map((r) => [r.querySelector("[data-mark]").dataset.mark, parseFloat(r.cells[i].textContent)])), at);
}
// たたまれた欄の中にあれば、見出しを押して開いてから使う
export async function reveal(target) {
  for (let i = 0; i < 4 && !(await target.isVisible()); i++) await target.locator("xpath=ancestor::details[not(@open)][last()]/summary").click();
  return target;
}
export const tap = async (target) => (await reveal(target)).click();
export const kept = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key); // 端末に残った記録
export const seed = (page, key, value) => page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [key, value]);
