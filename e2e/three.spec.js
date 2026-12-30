// 3Dの画面。描くのに時間がかかるので、ほかのテストとは分けて、1つずつ動かす。見た目のよしあしは確かめない。
import { test, expect, open, healthy, RACE } from "./app.js";
test.use({ three: true, viewport: { width: 320, height: 480 }, deviceScaleFactor: 1 }); test.setTimeout(240e3);
const can = (page) => page.evaluate(() => !!document.createElement("canvas").getContext("webgl2")), SLOW = { timeout: 150e3 };

for (const [name, view, stage] of [["着せ替え", "-d2", "[data-dress]"], ["1,000回走らせる", "-worlds", "[data-worlds]"]]) test(`3Dの部品を読み込み、準備が終わる（${name}）`, async ({ page }) => {
  await open(page, RACE + view, SLOW); await expect(page.locator(stage).first()).toBeVisible(SLOW); await expect(page.locator(".wait:visible")).toHaveCount(0, SLOW); await healthy(page, name);
});
// ブラウザの音の部品で、実際に音に戻せることまで見る
test("実況の声を出すと、声が読み込まれ、発走で話し始める", async ({ page }) => {
  await page.addInitScript(() => { window.spoken = 0; window.sounding = new Set(); const was = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (...a) { if (this.buffer?.duration > .3 && !this.loop) { window.spoken++; window.sounding.add(this); this.addEventListener("ended", () => window.sounding.delete(this)); } return was.apply(this, a); }; const halt = AudioBufferSourceNode.prototype.stop; AudioBufferSourceNode.prototype.stop = function (...a) { window.sounding.delete(this); return halt.apply(this, a); }; });
  await open(page, `${RACE}-run`, SLOW); await expect(page.locator("[data-ready]")).toBeVisible(SLOW); const got = page.waitForResponse((r) => r.url().endsWith("voice/words.bin")); await page.locator("[data-aloud]").click(); expect((await got).ok()).toBe(true);
  await expect.poll(() => page.evaluate(() => window.spoken), SLOW).toBeGreaterThan(0); const before = await page.evaluate(() => window.spoken); await page.locator("[data-go]").last().click(SLOW); await expect.poll(() => page.evaluate(() => window.spoken), SLOW).toBeGreaterThan(before);
  await page.locator("[data-aloud]").click(); await expect.poll(() => page.evaluate(() => window.sounding.size)).toBe(0); const quiet = await page.evaluate(() => window.spoken), clock = await page.locator("[data-clock]").innerText(); await expect.poll(() => page.locator("[data-clock]").innerText(), SLOW).not.toBe(clock); expect(await page.evaluate(() => window.spoken)).toBe(quiet); await healthy(page, "実況の声");
});
// 走り出したレースは、閉じたあともしばらく重さが残るので、最後に置く
test("3Dのレースが走り出し、時計と順位が進む", async ({ page }) => {
  await open(page, `${RACE}-run`, SLOW); expect(await can(page), "このブラウザで3Dを描けること").toBe(true); await page.locator('[data-rate="4"]').click(); await page.locator("[data-go]").last().click(SLOW); await expect(page.locator(".live li")).toHaveCount(9, SLOW);
  const clock = page.locator("[data-clock]"), seen = await clock.innerText(); await expect.poll(() => clock.innerText(), SLOW).not.toBe(seen); await healthy(page, "3Dのレース");
});
