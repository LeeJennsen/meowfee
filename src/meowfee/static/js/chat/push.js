// chat/push — notifications while Meowfee is closed (Web Push through the service worker).
import { api, post } from "../core.js";

const b64 = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
export const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
export const pushOn = () => { try { return localStorage.getItem("meowfee.push") === "1"; } catch { return false; } };

export async function enablePush() {
  if (!pushSupported()) throw new Error("This browser can't receive notifications when Meowfee is closed. On iPhone, add Meowfee to your Home Screen first.");
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked. Allow them for this site in your browser settings.");
  const reg = await navigator.serviceWorker.ready;
  const { key } = await api("/api/chat/push/key");
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
  const j = sub.toJSON();
  await post("/api/chat/push/subscribe", { endpoint: j.endpoint, keys: j.keys });
  try { localStorage.setItem("meowfee.push", "1"); } catch {}
}

export async function disablePush() {
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) { const j = sub.toJSON(); await post("/api/chat/push/unsubscribe", { endpoint: j.endpoint, keys: j.keys || {} }).catch(() => {}); await sub.unsubscribe(); }
  } finally { try { localStorage.removeItem("meowfee.push"); } catch {} }
}
