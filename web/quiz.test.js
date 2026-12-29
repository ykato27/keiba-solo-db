import test from "node:test";
import assert from "node:assert/strict";
const kept = new Map(); globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
// data/ の代わり。5問×2日分と、中央・地方の開催日
const horses = (win, odds = [2, 4, 8, 16, 32]) => odds.map((o, i) => ({ no: i + 1, frame: i + 1, name: `H${i + 1}`, sexAge: "牡4", carried: 57, jockey: "J", odds: o, finish: ((i - win + 1 + 5) % 5) + 1, edge: 0 }));
const race = (id, win, more = {}) => ({ id, date: "2025-05-01", course: "東京", no: 1, time: "10:00", distance: 1600, surface: "芝", going: "良", horses: horses(win), pay: { win: { [win]: win * 100 } }, ...more });
const set = (k) => ({ races: [1, 2, 3, 4, 5].map((w) => race(`${k}${w}`, w)), horses: {} }), day = (date, list) => list.map(([id, no, time, more = {}]) => ({ ...race(id, 2), date, no, time, ...more })), blank = (r) => ({ ...r, pay: {}, horses: r.horses.map(({ finish, ...h }) => h) });
const files = { index: { quiz: 2, days: [{ date: "2027-01-05", ahead: true }, { date: "2027-01-04" }] }, record: { cal: { b: 1, l2: 1, l3: 1 } }, quiz0: set("a"), quiz1: set("b"), "nar-index": { days: [{ date: "2027-01-04" }] },
  "day-2027-01-04": day("2027-01-04", [["j1", 1, "09:50"], ["j2", 11, "15:40", { grade: "G3", title: "中山金杯" }]]), "day-2027-01-05": day("2027-01-05", [["k1", 9, "14:00"], ["k2", 10, "14:40"], ["k3", 11, "15:20", { grade: "G3", title: "京都金杯" }], ["k4", 12, "16:00"], ["k5", 1, "09:50"], ["k6", 2, "10:20"]]).map(blank), "nar-2027-01-04": day("2027-01-04", [["n1", 10, "19:00"], ["n2", 11, "20:10"]]).map(blank) };
globalThis.fetch = async (path) => { const f = /^data\/(.*)\.json$/.exec(path)?.[1]; return f in files ? { ok: true, json: async () => structuredClone(files[f]) } : { ok: false, status: 404 }; };
const Q = await import("./quiz.js"), D = await import("./duel.js"), H = await import("./home.js"), F = await import("./fans.js");

test("あなた・予想・1番人気を、単勝100円ずつの払戻と3着以内で比べる", async () => {
  const qs = await Q.sets("2026-12-28"), t = Q.tally(qs, [1, 1, 3, 1, 4]); assert.deepEqual(t.me.v, [100, 0, 300, 0, 0]); assert.equal(t.me.hits, 2); assert.equal(t.me.back, 400);
  assert.deepEqual(t.crowd.v, [100, 0, 0, 0, 0]); assert.equal(t.ours.hits, 1); assert.equal(t.me.m[0], 2); assert.equal(Q.marks([2, 0, 1]), "🟩⬜🟨"); assert.equal(Q.tally(qs, [3]).ours.v.length, 1);
  assert.match(Q.words("2026-12-28", t), /2\/5的中（サイトの予想は1\/5）\n同じ5問に挑戦: https:\/\/kaidoki-keiba\.pages\.dev\/#quiz-2026-12-28$/);
  assert.ok(Math.abs(Q.luck(qs, 0) - 1) < 1e-9); assert.ok(Q.luck(qs, 1) > Q.luck(qs, 2) && Q.luck(qs, 5) > 0);
});
test("答えは、出した日の、出した問題に付く。二重に押しても、日付をまたいでも、ずれない", async () => {
  await Q.quizPick("2026-12-28", 0, 1); await Q.quizPick("2026-12-28", 0, 5); assert.deepEqual(Q.answers("2026-12-28"), [1]); await Q.quizPick("2026-12-28", 3, 5); assert.deepEqual(Q.answers("2026-12-28"), [1]);
  for (let i = 1; i < 5; i++) await Q.quizPick("2026-12-28", i, i + 1); assert.equal(Q.answers("2026-12-28").length, 5); assert.deepEqual(Q.answers("2026-12-29"), []); assert.equal(Q.career().hits, 5); assert.equal(Q.career().won, 1);
});
test("続けた日数は、今日がまだでも途切れない", async () => {
  for (const d of ["2026-12-29", "2026-12-30"]) for (let i = 0; i < 5; i++) await Q.quizPick(d, i, 1); assert.equal(Q.streak("2026-12-30"), 3); assert.equal(Q.streak("2026-12-31"), 3); assert.equal(Q.streak("2027-01-01"), 0); assert.equal(Q.number("2026-12-28"), 1); assert.equal(Q.number("2027-01-01"), 5);
});
test("問題が入れ替わった日は、前の答えを別のレースに当てない", async () => {
  const b = JSON.parse(kept.get("quiz")); b["2027-01-02"] = { ids: ["old"], picks: [18] }; kept.set("quiz", JSON.stringify(b)); assert.match(await Q.quizView("2027-01-02"), /問題が入れ替わったので/); await Q.quizPick("2027-01-02", 0, 3); assert.deepEqual(Q.answers("2027-01-02"), [3]);
});
test("保存できない端末でも、答え合わせまで進める", async () => { const set = localStorage.setItem; localStorage.setItem = () => { throw new Error("いっぱい"); }; assert.equal(await Q.quizPick("2027-01-03", 0, 2), false); assert.match(await Q.quizView("2027-01-03"), /1問目/); localStorage.setItem = set; assert.equal(Q.answers("2027-01-03").length, 1); });

test("本番の5レースは、重賞と後半のレースから選び、発走の早い順に並べる", () => { assert.deepEqual(D.five(files["day-2027-01-05"]).map((r) => r.id), ["k6", "k1", "k2", "k3", "k4"]); });
test("本番のレースは、選べるレースが残っている日を出す", async () => {
  assert.equal((await D.stage(new Date("2027-01-04T10:00"))).day.date, "2027-01-04"); assert.equal((await D.stage(new Date("2027-01-04T17:00"))).day.date, "2027-01-05"); const none = await D.stage(new Date("2027-01-06T10:00")); assert.equal(none, null);
});
test("本番の答え合わせは、選んだときの予想と比べ、結果がないレースは数えない", async () => {
  const early = new Date("2027-01-04T08:00"); D.pick("2027-01-04", "race", "j2", "15:40", 2, 1, 1, early); D.pick("2027-01-05", "race", "k1", "14:00", 3, 1, 1, early); const r = await D.review(), d = r.find((v) => v.day === "2027-01-04"); assert.equal(d.open.length, 1); assert.deepEqual([d.open[0].res.me, d.open[0].res.pay, d.open[0].res.ours], [1, 200, 5]); assert.equal(r.find((v) => v.day === "2027-01-05").open.length, 0);
});
test("発走時刻を過ぎたら選べない。前に選んだ馬も書き換えない", () => {
  const was = kept.get("duel"); assert.equal(D.pick("2027-01-04", "race", "j2", "15:40", 5, 1, 1, new Date("2027-01-04T15:40")), "late"); assert.equal(D.pick("2027-01-04", "race", "j1", "9:50", 5, 1, 1, new Date("2027-01-04T10:00")), "late"); assert.equal(kept.get("duel"), was);
});
test("同じ日に中央と地方の両方を選んでも、それぞれのレースで答え合わせする", async () => {
  const early = new Date("2027-01-04T08:00"); D.pick("2027-01-04", "nar", "n1", "19:00", 2, 1, 1, early); const d = (await D.review()).find((v) => v.day === "2027-01-04"); assert.equal(d.rows.length, 2); assert.equal(d.open.length, 1);
  assert.deepEqual(d.rows.map((v) => v.area), ["race", "nar"]); assert.equal(D.score(day("2027-01-04", [["n1", 10, "19:00"]])[0], { no: 2, ours: 1 }).me, 1);
});
test("出走を取り消した馬は、当たりにも外れにも数えない", () => {
  const r = race("x", 2), gone = { ...r, horses: r.horses.map((h) => (h.no === 3 ? { ...h, finish: null } : h)) }; const rows = [2, 3, 4].map((no) => ({ res: D.score(gone, { no, ours: 1 }) })); assert.equal(D.counted(rows).length, 2); assert.equal(rows[1].res.me, null); assert.equal(D.score(blank(r), { no: 2, ours: 1 }), null);
});
test("中央競馬の今日のようすを、開催日・前日・開催のない日で言い分ける", () => {
  const ix = { days: [{ date: "2027-01-04" }], next: ["2027-01-05", "2027-01-09"] };
  assert.match(H.status(ix, "2027-01-04"), /^今日の中央競馬は終わりました。次は1月5日/); assert.match(H.status(ix, "2027-01-05"), /今日は中央競馬の開催日です。出走馬は、まだ入っていません/); assert.match(H.status(ix, "2027-01-06"), /^今日の中央競馬はありません。次は1月9日/); assert.equal(H.status({ days: [] }, "2027-02-01"), "今日の中央競馬はありません。");
});
test("「今日」は、残りのレースがある日を選び、結果は着順が入った日から出す", async () => {
  assert.equal((await H.next("race", new Date("2027-01-04T10:00"))).day.date, "2027-01-04"); assert.equal((await H.next("race", new Date("2027-01-04T21:00"))).day.date, "2027-01-05"); assert.equal(await H.next("race", new Date("2027-01-05T17:00")), null); assert.equal((await H.latest("race")).day.date, "2027-01-04"); assert.equal(await H.latest("nar"), null);
  const s = await H.next("race", new Date("2027-01-04T21:00")), t = H.order(s, "2027-01-04").map((r) => r.time); assert.deepEqual(t, [...t].sort());
});
test("この時期の名レースは、年をまたいでいちばん近い日を選ぶ", () => { const c = ["2023-12-24", "2024-05-26", "2025-12-28", "2025-01-06"].map((date) => ({ date })); assert.equal(H.anniversary(c, "2026-12-28").date, "2025-12-28"); assert.equal(H.anniversary(c, "2027-01-04").date, "2025-01-06"); assert.equal(H.anniversary(c, "2026-06-01").date, "2024-05-26"); });

test("推し馬は、中央と地方を分けて残し、外しても元に戻せる", async () => {
  assert.ok(F.cheer({ name: "H2", kana: "H2", runs: [] }, "race")); assert.ok(F.isFan({ name: "H2" })); assert.equal(F.fans()[0].area, "race"); assert.equal("kana" in F.fans()[0], false); const o = await F.outings(F.fans(), "race"); assert.equal(o.get("H2").day, "2027-01-05");
  const was = F.leave("H2"); assert.equal(F.isFan({ name: "H2" }), false); assert.equal(F.leave("H2"), undefined); F.back("H2", was); assert.equal(F.fans()[0].area, "race");
});
test("予定のファイルは、日本時間の発走時刻で、区切りの文字を逃がす", () => { const v = F.calendar(["ウマ,A", "2027-01-05", "23:55", "東京11R"]); assert.match(v, /DTSTART;TZID=Asia\/Tokyo:20270105T235500\r\n/); assert.match(v, /SUMMARY:ウマ\\,A 発走（東京11R）/); });
test("控えは、このサイトの記録だけを戻す", () => { const text = H.backup(); kept.clear(); assert.ok(H.restore(text) >= 3); assert.ok(kept.has("quiz")); assert.throws(() => H.restore('{"app":"ほか","data":{}}')); H.restore(JSON.stringify({ app: "kaidoki-keiba", data: { evil: "{}", fans: "{}" } })); assert.equal(kept.has("evil"), false); });
test("控えに仕込まれた文字や、外へ飛ぶ行き先は受け取らない", () => {
  const put = (data) => H.restore(JSON.stringify({ app: "kaidoki-keiba", data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, JSON.stringify(v)])) })); kept.clear();
  assert.equal(put({ wallet: { limit: "<img src=x onerror=alert(1)>", bets: [] } }), 0); assert.equal(put({ fans: { '"><script>': { since: "2026-12-28" } } }), 0); assert.equal(put({ faces: { A: "https://example.com/a.jpg" } }), 0); assert.equal(put({ duel: [1] }), 0); assert.equal(kept.size, 0);
  assert.equal(put({ looks: { A: { fore: "赤", at: "javascript:alert(1)" }, "Heaven's Drive": { fore: "青", at: "#race-2026-12-27-202612270611-d8" } } }), 1); const v = JSON.parse(kept.get("looks")); assert.equal("at" in v.A, false); assert.equal(v["Heaven's Drive"].at, "#race-2026-12-27-202612270611-d8");
});
test("形の違う控えは受け取らず、実際に残す形の控えは受け取る", () => {
  const put = (data) => H.restore(JSON.stringify({ app: "kaidoki-keiba", data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, JSON.stringify(v)])) })); kept.clear();
  assert.equal(put({ wallet: { limit: 10000, bets: 3 } }), 0); assert.equal(put({ wallet: { limit: 10000, bets: [{ stake: "a", back: 0, on: "2026-12-28" }] } }), 0); assert.equal(put({ duel: { "2027-01-04": { picks: { j1: { no: 1 } } } } }), 0); assert.equal(put({ quiz: { "2026-12-28": 5 } }), 0); assert.equal(put({ notes: { a: null } }), 0); assert.equal(put({ tune: { horse: { A: "3" } } }), 0); assert.equal(put({ tune: { horse: 3 } }), 0); assert.equal(kept.size, 0);
  assert.equal(put({ tune: { horse: { A: 1 }, jockey: {}, pair: { "A/J": -2 } } }), 1);
  assert.equal(put({ wallet: { limit: 10000, unit: 100, bets: [{ on: "2026-12-28", memo: "中山11R 単勝", stake: 100, back: 0 }] }, notes: { r1: { marks: {}, mine: {}, odds: null, real: {}, cart: [], b: { t: "quinella", way: "nagashi", sel: [[], [], []], multi: false } } }, duel: { "2027-01-04": { picks: { j1: { area: "race", no: 1, ours: 2, crowd: 1 } } } }, fans: { A: { area: "nar", since: "2026-12-28", last: ["2026-12-27", "水沢", 9, "ダート", 1400, "良", 10, 1] } }, prefs: { aim: 3 } }), 5);
});
