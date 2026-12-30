// 合言葉。本番の server/worker.js を通して、入る前と入った後を確かめる。
import { test as plain, expect } from "@playwright/test";
plain("合言葉が違うと入れず、合うと入れる", async ({ page }) => {
  await page.goto("/"); await expect(page.locator("#main")).toHaveCount(0); const word = page.locator('input[name="word"]'), go = page.locator("form button");
  await word.fill("違う"); await go.click(); await expect(page.getByRole("alert")).toBeVisible(); await expect(page.locator("#main")).toHaveCount(0);
  await word.fill("test"); await go.click(); await expect(page.locator("#main h1").first()).toBeVisible(); await page.reload(); await expect(page.locator("#main h1").first()).toBeVisible();
});
plain("合言葉の前は、どのデータも読めない", async ({ request }) => { for (const p of ["/data/index.json", "/data/day-2026-12-29.json", "/app.js", "/live/2026-12-29", "/voices"]) expect((await request.get(p)).status(), p).toBe(401); });
