// 週末の予想が出たことの知らせ（Web Push）。中身のない知らせだけを送り、出す文は端末の側（web/sw.js）が持つので、だれに何を送ったかは、配る会社にも見えない。
// 送り主の証明（VAPID）の鍵は、最初に使うときに作り、Durable Object の中だけに置く。設定する秘密の値はない。
import { HOME } from "../web/move.js";

const HOSTS = /^(fcm\.googleapis\.com|([\w-]+\.)*push\.apple\.com|updates\.push\.services\.mozilla\.com|([\w-]+\.)*notify\.windows\.com)$/;
export const DEVICES = 5; // 1人が知らせを受け取れる端末の数
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", ""), EC = { name: "ECDSA", namedCurve: "P-256" };
// 知らせの送り先。ブラウザを作る会社の、決まった所だけを受け付ける（ほかの所へ通信させられないように）
export function endpointOf(v) { try { const u = new URL(v?.endpoint); return u.protocol === "https:" && !u.port && !u.username && HOSTS.test(u.hostname) && u.href.length <= 1000 ? u.href : null; } catch { return null; } }

export async function makeKeys() { const k = await crypto.subtle.generateKey(EC, true, ["sign", "verify"]); return { open: b64(await crypto.subtle.exportKey("raw", k.publicKey)), secret: await crypto.subtle.exportKey("jwk", k.privateKey) }; }
export async function voucher(keys, endpoint, now) {
  const part = (v) => b64(new TextEncoder().encode(JSON.stringify(v))), text = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: HOME })}`;
  const key = await crypto.subtle.importKey("jwk", keys.secret, EC, false, ["sign"]); return `vapid t=${text}.${b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(text)))}, k=${keys.open}`;
}
// 1台に送る。もう届かない端末なら "gone"
export async function ring(net, keys, endpoint, now) {
  const r = await net(endpoint, { method: "POST", headers: { Authorization: await voucher(keys, endpoint, now), TTL: "43200", Urgency: "normal" }, redirect: "manual", signal: AbortSignal.timeout(10000) });
  return r.status === 404 || r.status === 410 ? "gone" : r.ok ? "sent" : "failed";
}
