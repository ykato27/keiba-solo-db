// すべての画面が開くこと。リンクをたどって画面を見つけるので、新しい画面を足しても、リンクがあれば自動で対象に入る。
import { test, expect, open, ready, healthy, TODAY, YESTERDAY, RACE } from "./app.js";

const NAR = `nar-${TODAY}-202612294402`, OLD = `race-${YESTERDAY}-202612280611`, CLASSIC = "classic-202512280611";
// リンクだけでは通らないことがある画面。種類の違うレース（18頭、4頭、予想なし、地方のオッズ待ち、結果が出た後）も入れる
const START = ["home", "race", "play", "my", "start", "money", "paper", "visits", "notice", "guide", "how", "record", "fanfare", "quiz", "duel", "oracle", "data", "classic", "nar", `race-${YESTERDAY}`, `nar-${YESTERDAY}`,
  ...["", "-card", "-data", "-build", "-tune", "-h1", "-run", "-worlds", "-booth", "-d2"].map((v) => RACE + v), `race-${TODAY}-202612290611`, `race-${TODAY}-202612290612`, `race-${TODAY}-202612290901`, `nar-${TODAY}-202612294410`, `nar-${YESTERDAY}-202612284401`,
  ...["", "-card", "-build", "-tune", "-h2"].map((v) => NAR + v), ...["", "-build", "-card", "-data", "-h4"].map((v) => OLD + v), ...["", "-build", "-card", "-h3", "-run"].map((v) => CLASSIC + v),
  "unknown", `race-2020-01-01-9`, "classic-999", `${RACE}-h99`];
const shape = (h) => h.replace(/\d+/g, "0"); // 日付や番号だけが違う画面は、同じ種類とみなす

const PARTS = 4;
for (let part = 0; part < PARTS; part++) test(`どの画面も、エラーなく開く（${part + 1}/${PARTS}）`, async ({ page, errors }) => {
  test.setTimeout(180e3); const kinds = new Set(START.map(shape)), queue = START.filter((_, i) => i % PARTS === part); await open(page, "home");
  for (let h; (h = queue.shift()) !== undefined;) {
    await page.evaluate((v) => { if (location.hash === `#${v}`) return; document.getElementById("main").innerHTML = ""; location.hash = v; }, h); await ready(page, `#${h}`); await healthy(page, `#${h}`); expect(errors, `#${h}`).toEqual([]);
    for (const next of await page.locator('#main a[href^="#"], footer a[href^="#"], .tabs a').evaluateAll((l) => l.map((a) => a.getAttribute("href").slice(1)))) if (!kinds.has(shape(next))) { kinds.add(shape(next)); queue.push(next); }
  }
});

test("画面の並びを押すと、その画面に移り、選んだ印が付く", async ({ page }) => {
  await open(page, "home");
  for (const tab of ["race", "play", "start", "my", "home"]) { await page.locator(`.tabs [data-tab="${tab}"]`).click(); await expect(page.locator(".tabs [aria-current]")).toHaveAttribute("data-tab", tab); await expect(page).toHaveURL(new RegExp(`#${tab}$`)); await ready(page); }
});
test("データを読めないときは案内を出し、押すと読み直す", async ({ page, errors }) => {
  await page.route("**/data/day-*.json", (r) => r.abort()); await page.goto("/#race"); await expect(page.locator("[data-retry]")).toBeVisible();
  await page.unroute("**/data/day-*.json"); await page.locator("[data-retry]").click(); await ready(page); await healthy(page, "読み直した一覧"); errors.length = 0; // わざと切った通信の分
});
