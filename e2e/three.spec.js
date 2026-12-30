// 3Dの画面。描くのに時間がかかるので、ほかのテストとは分けて、1つずつ動かす。見た目のよしあしは確かめない。
import { test, expect, open, healthy, RACE } from "./app.js";
test.use({ three: true, viewport: { width: 320, height: 480 }, deviceScaleFactor: 1 }); test.setTimeout(240e3);
const can = (page) => page.evaluate(() => !!document.createElement("canvas").getContext("webgl2")), SLOW = { timeout: 150e3 };

for (const [name, view, stage] of [["着せ替え", "-d2", "[data-dress]"], ["1,000回走らせる", "-worlds", "[data-worlds]"]]) test(`3Dの部品を読み込み、準備が終わる（${name}）`, async ({ page }) => {
  await open(page, RACE + view, SLOW); await expect(page.locator(stage).first()).toBeVisible(SLOW); await expect(page.locator(".wait:visible")).toHaveCount(0, SLOW); await healthy(page, name);
});
// 走り出したレースは、閉じたあともしばらく重さが残るので、最後に置く
test("3Dのレースが走り出し、時計と順位が進む", async ({ page }) => {
  await open(page, `${RACE}-run`, SLOW); expect(await can(page), "このブラウザで3Dを描けること").toBe(true); await page.locator('[data-rate="4"]').click(); await page.locator("[data-go]").last().click(SLOW); await expect(page.locator(".live li")).toHaveCount(9, SLOW);
  const clock = page.locator("[data-clock]"), seen = await clock.innerText(); await expect.poll(() => clock.innerText(), SLOW).not.toBe(seen); await healthy(page, "3Dのレース");
});
