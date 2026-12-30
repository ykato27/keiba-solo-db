import { defineConfig, devices } from "@playwright/test";
const url = `https://localhost:${process.env.PORT || 8790}`;
export default defineConfig({
  testDir: ".", timeout: 60e3, expect: { timeout: 10e3 }, fullyParallel: true, forbidOnly: !!process.env.CI, retries: 0, // 不安定なテストは、やり直しで隠さず直す
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: url, ignoreHTTPSErrors: true, locale: "ja-JP", timezoneId: "Asia/Tokyo", trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: { command: "node site.mjs", url: `${url}/move.js`, ignoreHTTPSErrors: true, reuseExistingServer: !process.env.CI },
  projects: [
    { name: "iphone", use: { ...devices["iPhone 15"] } }, // Safari と同じ WebKit で動かす
    { name: "android", use: { ...devices["Pixel 7"] } },
    { name: "pc", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } },
  ],
});
