// 合言葉。本番の server/worker.js を通して、入る前と入った後を確かめる。
import { test as plain, expect } from "@playwright/test";
plain("合言葉が違うと入れず、合うと入れる", async ({ page }) => {
  await page.goto("/"); await expect(page.locator("#main")).toHaveCount(0); const word = page.locator('input[name="word"]'), go = page.locator("form button");
  await word.fill("違う"); await go.click(); await expect(page.getByRole("alert")).toBeVisible(); await expect(page.locator("#main")).toHaveCount(0);
  await word.fill("test"); await go.click(); await expect(page.locator("#main h1").first()).toBeVisible(); await page.reload(); await expect(page.locator("#main h1").first()).toBeVisible();
});
plain("合言葉の前は、どのデータも読めない", async ({ request }) => { for (const p of ["/data/index.json", "/data/day-2026-12-29.json", "/app.js", "/live/2026-12-29", "/voices"]) expect((await request.get(p)).status(), p).toBe(401); });
plain("開いた日を数える。本人はみんなの分、友人は自分の分だけを見られる", async ({ page }, { project: { name } }) => {
  const enter = async (word) => { await page.context().clearCookies(); await page.goto("/"); await page.locator('input[name="word"]').fill(word); await page.locator("form button").click(); await expect(page.locator("#main h1").first()).toBeVisible(); }, seen = async () => (await page.request.get("/seen")).json(), DAY = "2026-12-29";
  await enter(`test-${name}-friend`); await expect.poll(async () => (await seen()).people[0].days.filter((d) => d === DAY).length).toBe(1); await page.reload(); await page.goto("/#my"); await expect(page.locator('a[href="#money"]')).toBeVisible(); await expect(page.locator('a[href="#visits"]')).toHaveCount(0);
  const mine = await seen(); expect(mine.owner).toBe(false); expect(mine.people).toHaveLength(1); expect(mine.people[0].days.filter((d) => d === DAY)).toHaveLength(1);
  await enter("test"); await page.goto("/#my"); await page.locator('a[href="#visits"]').click(); await expect(page.locator(".visits").first()).toContainText(`${name}b`); expect((await seen()).people.length).toBeGreaterThan(1);
});
