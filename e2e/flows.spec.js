// 使う人の操作と、その結果。文言ではなく、数字・残った記録・移動先で確かめるので、言い回しを変えても壊れない。
// 部品は data-○○ と id で探す。過去に実際に壊れた所には、その番号（PR）を書く。
import { test, expect, open, ready, healthy, chances, reveal, tap, kept, seed, TODAY, YESTERDAY, RACE } from "./app.js";
const near = (a, b, gap) => expect(Math.abs(a - b), `${a} と ${b}`).toBeLessThan(gap), sum = (o) => Object.values(o).reduce((a, b) => a + b, 0), best = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])[0][0];

test.describe("予想", () => {
  test("勝つ確率は、合計が100%になる", async ({ page }) => { const p = await chances(page); expect(Object.keys(p)).toHaveLength(9); near(sum(p), 100, 3); }); // 丸めの分だけずれる
  test("オッズを入れ直すと確率が変わり、元に戻せる。閉じても残る", async ({ page }) => {
    const before = await chances(page), no = best(before); await open(page, RACE); const box = page.locator(`#odds input[name="${no}"]`); await (await reveal(box)).fill("99"); await page.locator("#odds button:not([type=button])").click();
    const after = await chances(page); expect(after[no]).toBeLessThan(before[no]); near(sum(after), 100, 3);
    await open(page, RACE); await tap(page.locator("[data-reset]")); await expect(page.locator("[data-reset]")).toHaveCount(0); expect(await chances(page)).toEqual(before);
  });
  test("補正で上げると、その馬の確率が上がり、すべて戻すと元に戻る", async ({ page }) => {
    const before = await chances(page), no = Object.keys(before).find((k) => before[k] > 5); await open(page, `${RACE}-tune${no}`); const up = page.locator(`[data-kind="horse3"][data-no="${no}"][data-level="1"]`); await tap(up); await expect(up).toHaveAttribute("aria-pressed", "true");
    const after = await chances(page); expect(after[no]).toBeGreaterThan(before[no]); near(sum(after), 100, 3); await open(page, `${RACE}-tune`); await page.locator("[data-untune]").click(); await expect(page.locator("[data-untune]")).toHaveCount(0); expect(await chances(page)).toEqual(before);
  });
  test("印は1つだけの◎を守り、開き直しても残る", async ({ page }) => {
    await open(page, `${RACE}-card`); const mark = (no) => page.locator(`[data-mark="${no}"]`); await mark(2).selectOption("◎"); await expect(mark(2)).toHaveValue("◎"); await mark(3).selectOption("◎"); await expect(mark(2)).toHaveValue("○"); await page.reload(); await ready(page); await expect(mark(3)).toHaveValue("◎"); await expect(mark(2)).toHaveValue("○");
  });
  test("描き直しても、開いた欄と、入れかけのオッズが残る（PR 45）", async ({ page }) => {
    await open(page, RACE); const box = page.locator("#odds input").first(); await (await reveal(box)).fill("7.7"); await page.locator("select[data-mark]").first().selectOption("▲"); await expect(page.locator("select[data-mark]").first()).toHaveValue("▲"); await expect(box).toBeVisible(); await expect(box).toHaveValue("7.7");
  });
  test("直前オッズが変わると、開いたままの画面の確率も変わる", async ({ page }) => {
    await page.clock.install({ time: new Date(`${TODAY}T11:03:00+09:00`) }); await open(page, `${RACE}-card`); const cells = () => page.locator("table.card tbody tr").allInnerTexts(), before = await cells();
    await page.route(`**/live/${TODAY}`, async (r) => { const v = await (await r.fetch()).json(), list = v.races["202612290605"], last = list.at(-1); list.push({ slot: "t05", asOf: "11:04", odds: Object.fromEntries(Object.entries(last.odds).map(([no, o]) => [no, +no % 2 ? o * 3 : o])) }); await r.fulfill({ json: v }); });
    await page.clock.runFor(125e3); await expect.poll(cells).not.toEqual(before); await healthy(page, "オッズの更新後");
  });
  test("終わったレースは、結果を出し、買い目の判定は出さない", async ({ page }) => { await open(page, `race-${YESTERDAY}-202612280611`); await expect(page.locator(".podium > div")).toHaveCount(3); await expect(page.locator(".verdict")).toHaveCount(0); });
  test("終わったレースは、出馬表と出走馬に、馬ごとの確率と実際の着順が並ぶ", async ({ page }) => {
    const id = "202612280611", race = (await (await page.request.get(`/data/day-${YESTERDAY}.json`)).json()).find((r) => r.id === id), p = await chances(page, `race-${YESTERDAY}-${id}`); near(sum(p), 100, 4);
    const at = await page.locator("table.card thead th").allInnerTexts().then((v) => v.findIndex((t) => t === "結果")), places = await page.locator("table.card tbody tr").evaluateAll((rows, i) => Object.fromEntries(rows.map((r) => [r.querySelector("[data-mark]").dataset.mark, parseInt(r.cells[i].textContent)])), at);
    expect(places).toEqual(Object.fromEntries(race.horses.map((h) => [h.no, h.finish]))); await open(page, `race-${YESTERDAY}-${id}`); const rows = page.locator(".field2 .horse2"); await expect(rows).toHaveCount(race.horses.length); await expect(rows.last()).toBeVisible();
    expect(await rows.evaluateAll((list) => Object.fromEntries(list.map((r) => [r.querySelector(".num").textContent, parseInt(r.querySelector(".came").textContent)])))).toEqual(places);
  });
  test("終わったあとにオッズを直しても、サイトの予想が当たったようには見せない", async ({ page }) => {
    const url = `race-${YESTERDAY}-202612280611`; await open(page, url); const say = async () => [await page.locator(".sub.ended").innerText(), (await page.locator(".outcome .call span").first().innerText()).slice(0, 5)], before = await say(); await (await reveal(page.locator('#odds input[name="2"]'))).fill("1.1"); await page.locator("#odds button:not([type=button])").click();
    await expect(page.locator(".outcome .call")).toContainText("2番"); const after = await say(); expect(after[0]).not.toBe(before[0]); expect(after[1]).not.toBe(before[1]);
  });
  test("終わった日の一覧で、長い重賞名が予想に重ならない", async ({ page }) => {
    await page.route(`**/data/day-${YESTERDAY}.json`, async (r) => { const v = await (await r.fetch()).json(); v[1].title = "阪神ジュベナイルフィリーズ"; await r.fulfill({ json: v }); });
    for (const width of [320, 375, 1280]) { await page.setViewportSize({ width, height: 900 }); await open(page, `race-${YESTERDAY}`); const row = page.locator('.races a[href$="202612280611"]'), gap = await row.evaluate((a) => { const t = document.createRange(); t.selectNodeContents(a.querySelector(".dist small")); return a.querySelector(".was").getBoundingClientRect().left - t.getBoundingClientRect().right; }); expect(gap, `幅${width}`).toBeGreaterThanOrEqual(0); }
  });
  test("名レースは、答え合わせの前に着順を見せない", async ({ page }) => { for (const v of ["", "-card", "-h1"]) { await open(page, `classic-202512280611${v}`); await expect(page.locator(".gaps li").filter({ hasText: /結果\d/ })).toHaveCount(0); await expect(page.locator(".came, .call")).toHaveCount(0); expect(await page.locator("table.card th").allInnerTexts()).not.toContain("結果"); } });
});

test.describe("一覧", () => {
  test("レースから一覧へ戻ると、そのレースの競馬場のまま（PR 45）", async ({ page, isMobile }) => {
    test.skip(!isMobile, "広い画面では、一覧とレースを並べて出す"); await open(page, "race"); const second = page.locator("[data-place]").nth(1), name = await second.innerText(); await expect(second).toHaveAttribute("aria-pressed", "false"); await open(page, `race-${TODAY}-202612290911`); await expect(page.locator(".race h1")).toContainText(name); // ほかの画面からのリンクで、2つ目の競馬場のレースを直接開く
    await page.locator("a.back").click(); await expect(second).toBeVisible(); await expect(second).toHaveAttribute("aria-pressed", "true");
  });
  test("載せる期間を過ぎたレースのリンクでも、空の画面にしない", async ({ page }) => { await open(page, "race-2020-01-01-202001010101"); await expect(page.locator(".races a").first()).toBeVisible(); });
  test("開催日を選ぶと、その日のレースに変わる", async ({ page }) => { await open(page, "race"); await page.locator("[data-day]").selectOption(YESTERDAY); await expect(page).toHaveURL(new RegExp(`race-${YESTERDAY}`)); await expect(page.locator(".races a").first()).toHaveAttribute("href", new RegExp(YESTERDAY)); });
  test("終わった日の一覧に、予想の1番手の確率と、その馬の着順が出る", async ({ page }) => {
    const id = "202612280611", race = (await (await page.request.get(`/data/day-${YESTERDAY}.json`)).json()).find((r) => r.id === id), p = await chances(page, `race-${YESTERDAY}-${id}`), no = best(p); await open(page, `race-${YESTERDAY}`); const row = page.locator(`.races a[href$="${id}"] .was`);
    await expect(row.locator("b")).toBeVisible(); await expect(row.locator(".num")).toHaveText(no); near(parseFloat(await row.locator("span.n").innerText()), p[no], 1); await expect(row.locator("b")).toHaveText(`${race.horses.find((h) => h.no === +no).finish}着`); await open(page, `race-${TODAY}`); await expect(page.locator(".was")).toHaveCount(0);
  });
});

test.describe("買い目と収支", () => {
  test("記録した買い目が収支に残り、払戻を入れて、消せる", async ({ page }) => {
    await open(page, RACE); const save = page.locator("[data-save]"), stake = +(await save.getAttribute("data-stake")); await tap(save); await expect.poll(async () => (await kept(page, "wallet"))?.bets.length).toBe(1);
    expect((await kept(page, "wallet")).bets[0]).toMatchObject({ on: TODAY, stake, back: 0 }); await open(page, "money"); const back = page.locator("[data-back]"); await back.fill("3200"); await back.blur(); await expect.poll(async () => (await kept(page, "wallet")).bets[0].back).toBe(3200);
    await page.reload(); await ready(page); await expect(page.locator("[data-back]")).toHaveValue("3200"); await page.locator("[data-del]").click(); expect((await kept(page, "wallet")).bets).toHaveLength(1); await page.locator("[data-del]").click(); await expect(page.locator("[data-back]")).toHaveCount(0); // 1回目は確かめるだけ
  });
  test("今月の上限を使い切る記録でも、記録したと伝える（PR 42）", async ({ page }) => {
    await open(page, "home"); await seed(page, "wallet", { limit: 1000, unit: 100, bets: [] }); await open(page, RACE); await tap(page.locator("[data-save]")); await expect.poll(async () => (await kept(page, "wallet")).bets.length).toBe(1); await expect(page.locator("#main [role=status]").filter({ hasText: /\S/ }).first()).toBeInViewport();
  });
  test("上限を超える記録はしない", async ({ page }) => {
    await open(page, RACE); await seed(page, "wallet", { limit: 100, unit: 100, bets: [] }); await tap(page.locator("[data-save]")); await expect(page.locator("#main [role=status]").filter({ hasText: /\S/ }).first()).toBeVisible(); expect((await kept(page, "wallet")).bets).toHaveLength(0);
  });
  test("買い目を組み、金額を直し、外せる。点数は選んだ組み合わせと同じ", async ({ page }) => {
    await open(page, `${RACE}-build`); await page.locator('[data-bt="trio"]').click(); await page.locator('[data-way="box"]').click(); for (const no of [1, 2, 3, 4]) { await page.locator(`#s0-${no}`).check(); await expect(page.locator(`#s0-${no}`)).toBeChecked(); }
    await page.locator("[data-add]").click(); const stakes = page.locator("[data-stake-at]"); await expect(stakes).toHaveCount(4); // 4頭のボックスは4点
    await stakes.first().fill("250"); await stakes.first().blur(); await expect(stakes.first()).toHaveValue("200"); await page.reload(); await ready(page); await expect(stakes).toHaveCount(4); await page.locator("[data-drop]").click(); await expect(stakes).toHaveCount(0);
  });
});

test.describe("毎回1万円", () => {
  const enter = async (page, word) => { expect((await page.request.post("/login", { form: { word } })).ok()).toBeTruthy(); }, list = async (page) => (await (await page.request.get("/paper/list")).json()).list, total = (k) => k.bets.reduce((a, b) => a + b.stake, 0);
  test("予想どおりに1万円で残り、買い方を選び直せ、取り消せる。ほかの合言葉からは見えない", async ({ page }, { project: { name } }) => {
    await enter(page, `test-${name}`); await open(page, RACE); const undo = page.locator("[data-unpaper]"), here = async () => (await list(page)).filter((k) => k.id === RACE.slice(-12));
    await page.locator('[data-paper="judge"]').click(); await expect(undo).toBeVisible(); const [first] = await here(); expect(first).toMatchObject({ way: "judge", own: false }); expect(total(first)).toBe(10000); expect(first.bets.every((b) => b.t === "win")).toBe(true); expect(await kept(page, "wallet")).toBeNull(); // 実際に買った記録には混ぜない
    await page.reload(); await ready(page); await expect(undo).toBeVisible(); await open(page, "paper"); await healthy(page, "#paper"); await expect(page.locator(`.papers a[href$="${RACE.slice(-12)}"]`)).toBeVisible();
    await enter(page, `test-${name}-friend`); expect(await here()).toHaveLength(0); await page.reload(); await ready(page); await open(page, RACE); await expect(page.locator("[data-paper]").first()).toBeVisible();
    await enter(page, `test-${name}`); await page.reload(); await ready(page); await undo.click(); await page.locator('[data-paper="aim"]').click(); await expect(undo).toBeVisible(); const [second] = await here(); expect(second).toMatchObject({ way: "aim", aim: 3 }); expect(total(second)).toBe(10000); await undo.click(); await expect(undo).toHaveCount(0); expect(await here()).toHaveLength(0);
  });
  test("昨日のレースは、確定した払戻で採点される", async ({ page }) => {
    const day = await (await page.request.get(`/data/day-${YESTERDAY}.json`)).json(), race = day.find((r) => r.id === "202612280611"), win = Object.values(race.pay.win)[0]; await open(page, "paper"); const [k] = (await list(page)).filter((v) => v.id === race.id);
    expect(k.res).toMatchObject({ stake: 10000, back: win * 60 }); await expect(page.locator(".key3 dd").first()).toHaveText("1"); await expect(page.locator("h1 .big")).toContainText(Math.abs(win * 60 - 10000).toLocaleString("ja-JP"));
  });
  test("発走したレースには、残すボタンを出さない", async ({ page }) => { await page.clock.setFixedTime(new Date(`${TODAY}T11:08:30+09:00`)); await open(page, RACE); await expect(page.locator(".paper")).toHaveCount(0); });
});

test.describe("遊ぶ・マイページ", () => {
  test("腕だめしの5問を解くと、結果が出て、成績に残る", async ({ page }) => {
    await open(page, "quiz"); for (let i = 0; i < 5; i++) { await expect(page.locator("#quiz")).toHaveAttribute("data-at", `${i}`); await expect(page.locator("#quiz button")).toBeDisabled(); await page.locator("[name=pick]").first().check(); await page.locator("#quiz button").click(); await expect(page.locator(".podium > div")).toHaveCount(3); await page.locator("[data-quiznext]").click(); }
    await expect(page.locator("[data-quizshare]")).toBeVisible(); expect((await kept(page, "quiz"))[TODAY].picks).toHaveLength(5); await page.reload(); await ready(page); await expect(page.locator("[data-quizshare]")).toBeVisible(); await open(page, "my"); await healthy(page, "#my");
  });
  test("これから走るレースの挑戦は、発走前だけ選べる", async ({ page }) => {
    await open(page, "duel"); const race = page.locator("details[name=duel]").filter({ has: page.locator("input[type=radio]") }).first(); await race.locator("summary").click(); await race.locator("input[type=radio]").first().check(); await expect.poll(async () => Object.keys((await kept(page, "duel"))?.[TODAY]?.picks ?? {}).length).toBe(1);
    await page.clock.setFixedTime(new Date(`${TODAY}T23:00:00+09:00`)); const was = await kept(page, "duel"); await race.locator("input[type=radio]").nth(1).evaluate((e) => { e.checked = true; e.dispatchEvent(new Event("change", { bubbles: true })); }); await ready(page); expect(await kept(page, "duel")).toEqual(was);
  });
  test("推し馬にすると、マイページに出て、外しても戻せる（PR 38・42）", async ({ page }) => {
    await open(page, `${RACE}-h4`); const star = page.locator("[data-fan]"); await star.click(); await expect(star).toHaveAttribute("aria-pressed", "true"); await open(page, "my"); const mine = page.locator("[data-unfan]"); await expect(mine).toHaveCount(1); await mine.click(); await expect(mine).toHaveCount(0); expect(await kept(page, "fans")).toEqual({});
    await page.locator(".fans button").first().click(); await expect(mine).toHaveCount(1); expect(Object.keys(await kept(page, "fans"))).toHaveLength(1);
  });
  test("控えを保存して、別の端末で戻せる。壊れたファイルは受け取らない", async ({ page, browser, baseURL }) => {
    await open(page, "my"); const wallet = { limit: 5000, unit: 100, bets: [{ on: TODAY, memo: "てすと", stake: 300, back: 0 }] }; await seed(page, "wallet", wallet); const [file] = await Promise.all([page.waitForEvent("download"), page.locator("[data-backup]").click()]), at = await file.path();
    await page.evaluate(() => localStorage.clear()); await open(page, "my"); await page.locator("[data-restore]").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") }); await expect(page.locator("[data-kept]")).toHaveText(/\S/); expect(await kept(page, "wallet")).toBeNull();
    const text = await (await import("node:fs/promises")).readFile(at); await page.locator("[data-restore]").setInputFiles({ name: "y.json", mimeType: "application/json", buffer: text }); await expect.poll(() => kept(page, "wallet")).toEqual(wallet); await page.waitForEvent("load"); await ready(page);
  });
  test("記録を残せない端末でも、画面は動く", async ({ page }) => { await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error("full"); }; }); await open(page, `${RACE}-h4`); await page.locator("[data-fan]").click(); await expect(page.locator("#main [role=status]").filter({ hasText: /\S/ }).first()).toBeVisible(); for (const h of [RACE, "my", "money", "quiz"]) { await open(page, h); await healthy(page, `#${h}`); } });
});

test.describe("読みやすさ", () => {
  test("言葉の「?」を押すと補足が画面の中に出て、もう一度押すか、ほかの所を押すか、Escで閉じる", async ({ page }) => {
    for (const h of [RACE, `${RACE}-h4`, "how"]) {
      await open(page, h); const words = page.locator("[data-term]"), hint = page.locator("#hint"); await expect(words).toHaveCount(2);
      for (const i of [0, 1]) { const b = words.nth(i); await b.click(); await expect(hint).toBeVisible(); await expect(hint).toHaveText(/\S{10}/); await expect(b).toHaveAttribute("aria-expanded", "true"); const at = await hint.boundingBox(), size = page.viewportSize(); expect(at.x).toBeGreaterThanOrEqual(0); expect(at.x + at.width).toBeLessThanOrEqual(size.width); expect(at.y).toBeGreaterThanOrEqual(0); expect(at.y + at.height).toBeLessThanOrEqual(size.height); }
      await words.nth(1).click(); await expect(hint).toBeHidden(); await words.nth(0).click(); await expect(hint).toBeVisible(); await page.keyboard.press("Escape"); await expect(hint).toBeHidden(); await words.nth(0).click(); await page.locator("#main h1:visible").first().click(); await expect(hint).toBeHidden();
    }
  });
  // 文節で折り返す機能のないブラウザ（Safari）でも、言葉の途中で折り返さない。機能のあるブラウザでは、ないふりをして確かめる
  test("文の折り返しは、文節の切れ目だけで起きる", async ({ page }) => {
    await page.addInitScript(() => { const had = CSS.supports.bind(CSS); CSS.supports = (...a) => (a[1] === "auto-phrase" ? false : had(...a)); }); await page.setViewportSize({ width: 375, height: 800 });
    for (const h of ["home", "start", "my", "record", RACE]) {
      await open(page, h); await expect(page.locator("html")).toHaveClass(/phrased/); await healthy(page, `#${h}`);
      const bad = await page.evaluate(() => { const out = []; for (const p of document.querySelectorAll("#main p, #main li, footer p")) { if (!p.checkVisibility()) continue; const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); while (walk.nextNode()) { const t = walk.currentNode, r = document.createRange(); let was = null; for (let i = 0; i < t.length; i++) { r.setStart(t, i); r.setEnd(t, i + 1); const y = r.getBoundingClientRect().top; if (was !== null && y - was > 8 && /[ぁ-ん一-龠]/.test(t.data[i]) && !/[、。」）　 ]/.test(t.data[i - 1])) out.push(`${t.data.slice(0, i)}|${t.data.slice(i)}`); was = y; } } } return out; });
      expect(bad, `#${h}`).toEqual([]);
    }
  });
  test("ガイドラインで、予想が出る時刻が最初に見える", async ({ page }) => { await open(page, "home"); await page.locator('.tabs [data-tab="start"]').click(); await expect(page.locator(".when table")).toBeInViewport({ ratio: .9 }); });
});

test.describe("データと馬のメモ", () => {
  const enter = async (page, word) => { expect((await page.request.post("/login", { form: { word } })).ok()).toBeTruthy(); }, memos = async (page) => (await (await page.request.get("/memos")).json()).list;
  test("メモは合言葉ごとに残り、次に走る馬としてホームに出て、消しても戻せる", async ({ page }, { project: { name } }) => {
    await enter(page, `test-${name}`); await open(page, `${RACE}-h4`); await page.locator("#memotext").fill("出遅れ。次は見直す"); await open(page, `${RACE}-h3`); await expect(page.locator("#memotext")).toHaveValue(""); await open(page, `${RACE}-h4`); await page.locator("#memotext").fill("出遅れ。次は見直す"); await page.locator("#memo button").click(); await expect.poll(async () => (await memos(page)).length).toBe(1);
    await page.reload(); await ready(page); await expect(page.locator("#memotext")).toHaveValue("出遅れ。次は見直す"); await open(page, "home"); const near = page.locator(`.memos a[href="#${RACE}-h4"]`); await expect(near).toBeVisible(); await open(page, `${RACE}-data`); await expect(page.locator(".compare .memoline")).toHaveCount(1);
    await page.clock.setFixedTime(new Date(`${TODAY}T23:00:00+09:00`)); await open(page, "my"); await page.locator("[data-unmemo]").click(); await expect(page.locator("[data-rememo]")).toBeVisible(); expect(await memos(page)).toHaveLength(0); await page.locator("[data-rememo]").click(); await expect(page.locator("[data-unmemo]")).toBeVisible(); expect(await memos(page)).toHaveLength(1);
    await enter(page, `test-${name}-friend`); expect(await memos(page)).toHaveLength(0); await enter(page, `test-${name}`); await page.locator("[data-unmemo]").click(); await expect(page.locator("[data-rememo]")).toBeVisible(); expect(await memos(page)).toHaveLength(0);
  });
  test("書きかけのメモは、ほかの馬を見て戻っても残る", async ({ page }) => { await open(page, `${RACE}-h4`); await page.locator("#memotext").fill("書きかけ"); await page.evaluate((h) => { location.hash = h; }, `${RACE}-h3`); await expect(page.locator("#memo")).toHaveAttribute("data-memo", "3"); await page.evaluate((h) => { location.hash = h; }, `${RACE}-h4`); await expect(page.locator("#memotext")).toHaveValue("書きかけ"); });
  test("出走馬の見比べは、見出しで大きい順に並び、種類を変えられる", async ({ page }) => {
    await open(page, `${RACE}-data`); const col = page.locator(".compare tbody tr td:nth-child(2)"), sort = page.locator('[data-pick="sort:1"]'); await sort.click(); await expect(page.locator(".compare th").nth(1)).toHaveAttribute("aria-sort", "descending"); const v = (await col.allInnerTexts()).map((t) => parseInt(t)).map((n) => (Number.isNaN(n) ? -1 : n)); expect(v).toEqual([...v].sort((a, b) => b - a));
    expect(await page.locator(".compare th.right").first().evaluate((e) => getComputedStyle(e).textAlign)).toBe("right"); const no = page.locator(".compare tbody .num"); await page.locator('[data-pick="sort:0"]').click(); await expect.poll(async () => (await no.allInnerTexts()).map(Number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]); for (const by of ["level", "jockey", "blood", "barn"]) { await page.locator(`[data-pick="by:${by}"]`).click(); await expect(page.locator(`[data-pick="by:${by}"]`)).toHaveAttribute("aria-pressed", "true"); await healthy(page, by); }
  });
  test("レースからコースの成績へ行き、元のレースに戻れる。封印した期間の人気の成績は出さない", async ({ page }) => {
    await open(page, `${RACE}-data`); await page.locator('a[href^="#course-"]').click(); await expect(page).toHaveURL(/#course-/); await page.locator('[data-pick="who:sire"]').click(); await expect(page.locator('[data-pick="who:sire"]')).toHaveAttribute("aria-pressed", "true"); await page.locator("a.back").click(); await expect(page).toHaveURL(new RegExp(`${RACE}-data$`));
    await open(page, "data"); const fav = page.locator(".ground").first().locator("tr").last().locator("b"); await expect(fav).toHaveCount(2); await page.locator('[data-pick="week:1"]').click(); await expect(page.locator('[data-pick="week:1"]')).toHaveAttribute("aria-pressed", "true"); await expect(fav).toHaveCount(0);
  });
  test("馬場の傾向は、狭い画面でも、隣の日の文字に重ならない", async ({ page }) => { for (const width of [320, 375]) { await page.setViewportSize({ width, height: 800 }); await open(page, "data"); expect(await page.locator(".ground :is(td, th), .numbers .seg button").evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)), `幅${width}`).toEqual([]); } });
});

test.describe("続けて使う", () => {
  test("端末の記録が消えても、同じ合言葉で推し馬が戻る。収支は送らない", async ({ page }, { project: { name } }) => {
    await page.unroute("**/kept"); expect((await page.request.post("/login", { form: { word: `test-${name}-kept` } })).ok()).toBeTruthy(); const data = async () => (await (await page.request.get("/kept")).json()).data;
    await open(page, `${RACE}-h4`); await seed(page, "wallet", { limit: 7000, unit: 100, bets: [] }); await page.locator("[data-fan]").first().click(); await expect(page.locator("[data-fan]").first()).toHaveAttribute("aria-pressed", "true"); const had = await kept(page, "fans");
    await open(page, "my"); await expect.poll(async () => JSON.parse((await data()).fans ?? "null")).toEqual(had); expect(Object.keys(await data())).not.toContain("wallet");
    await page.evaluate(() => localStorage.clear()); await page.reload(); await ready(page); await expect.poll(() => kept(page, "fans")).toEqual(had); await open(page, "my"); await expect(page.locator("[data-unfan]").first()).toBeVisible();    // 同じ端末で別の合言葉に入ると、控えずに知らせる。押すと、その合言葉の記録になる
    await page.request.post("/login", { form: { word: `test-${name}` } }); expect((await data()).fans).toBeUndefined(); await page.reload(); await page.locator("[data-claim]").click(); await expect(page.locator("[data-claim]")).toHaveCount(0); await expect.poll(async () => JSON.parse((await data()).fans ?? "null")).toEqual(had);
  });
  test("実績には、オッズだけの予想との差と、予想が載らなかった日が、毎日の表で出る", async ({ page }) => {
    const F = await (await page.request.get("/data/forward.json")).json(); await open(page, "record"); const first = page.locator("#daily table").first().locator("tbody tr"), d = F.daily[0]; await expect(first.first().locator("td")).toHaveText([/12\/28/, String(d.n), String(d.ours), String(d.crowd)]); await expect(first.nth(F.daily.findIndex((v) => !v.told)).locator("td")).toHaveCount(3);
  });
  test("サイトの判定と、自分で倍率をねらう買い目は、同時に開いて出さない", async ({ page }) => { await open(page, RACE); await expect(page.locator(".verdict")).toBeVisible(); await expect(page.locator("[data-save]")).toBeHidden(); await tap(page.locator("[data-save]")); await expect.poll(async () => (await kept(page, "wallet"))?.bets.length).toBe(1); });
});
