// 週末の予想が出た夜の知らせ。受け取ると決めた端末にだけ、週に1回ほど届く（server/push.js、web/sw.js）。
import { icon, more, store } from "./util.js";

const flag = store("notice", { on: false }), can = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const apple = () => "standalone" in navigator, app = () => navigator.standalone || matchMedia("(display-mode: standalone)").matches; // standalone があるのは、iPhoneとiPadとMacのSafariだけ
const bytes = (t) => Uint8Array.from(atob(t.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
export const noticeState = () => (flag.read().on ? "受け取っています。" : "予想が出た夜に、端末へ届きます。");
export const noticeLine = () => (flag.read().on ? "" : `<p><a href="#notice">予想が出た夜に、お知らせを受け取る</a></p>`);
const mine = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null;
const ask = async (method, body) => { const r = await fetch("push", { method, body: body && JSON.stringify(body) }), v = await r.json().catch(() => ({})); if (!r.ok) throw new Error(v.error ?? "通信できませんでした。もう一度押してください。"); return v; };
let key = null; // 許可の確認は、押した操作のすぐ後でないと出せないので、鍵は画面を作るときに読んでおく

export async function noticeView() {
  const box = (html) => `<div class="page notice"><a class="back" href="#my">${icon("M15 5l-7 7 7 7")}マイページ</a><h1>予想のお知らせ</h1><p class="sub">土日などの中央競馬の予想が出た夜に、1回だけ届きます。</p>${html}<p class="sub" data-noticed role="status"></p></div>`;
  if (!can()) return box(apple() && !app() && navigator.maxTouchPoints ? `<p>iPhoneでは、ホーム画面に追加すると使えます。</p>${more("追加のしかた", `<ol class="sub steps"><li>Safariの共有ボタン（四角から上向きの矢印）を押します。</li><li>「ホーム画面に追加」を選びます。</li><li>ホーム画面のアイコンから開き、合言葉を入れます。</li><li>このページで「受け取る」を押します。</li></ol>`)}` : `<p>このブラウザでは使えません。</p>`);
  if (Notification.permission === "denied") return box(`<p>この端末の設定で、このサイトの通知が止まっています。設定で許可すると使えます。</p>`);
  const [v, sub] = await Promise.all([ask("GET"), mine().catch(() => null)]), on = !!sub && v.list.includes(sub.endpoint); key = v.key; flag.write({ on });
  return box(on ? `<p>この端末で受け取ります。</p><p class="row"><button class="btn line small" data-notice="off">やめる</button></p>` : `<p class="row"><button class="btn line small" data-notice="on">受け取る</button></p><p class="sub">サーバーに残すのは、この端末へ届けるための宛先だけです。</p>`);
}
// 戻り値は、画面に出す説明
export async function setNotice(on) {
  if (!on) { const sub = await mine(); if (sub) { await ask("DELETE", { endpoint: sub.endpoint }); await sub.unsubscribe(); } flag.write({ on: false }); return "お知らせをやめました。"; }
  if (await Notification.requestPermission() !== "granted") return "通知が許可されなかったので、受け取れません。";
  await navigator.serviceWorker.register("sw.js"); const reg = await navigator.serviceWorker.ready, join = () => reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
  const sub = await join().catch(async () => { await (await reg.pushManager.getSubscription())?.unsubscribe(); return join(); }); // 前の鍵で登録が残っていたら、入れ直す
  await ask("PUT", { endpoint: sub.endpoint }); flag.write({ on: true }); return "次に予想が出た夜から届きます。";
}
