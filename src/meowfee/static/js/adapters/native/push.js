// adapters/native/push — notifications from the server: Web Push in a browser (service worker),
// Firebase Cloud Messaging in the Android app. Screens use it through services.device.push.
//   · in a browser: Web Push through the service worker (unchanged)
//   · in the Android app: Firebase Cloud Messaging; the app's token goes to POST /api/push/fcm
//     and MeowfeeFirebaseService shows what the server sends (lock screen, full-screen calls)

import { isNative, plugin } from "../../core/native.js";
import { api, post } from "../../core/api.js";
const devicePrefs = globalThis.localStorage;   // this device's "push is on" flag

const b64 = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
const nativePush = () => (isNative ? plugin("PushNotifications") : null);
export const pushSupported = () => isNative ? !!nativePush()
  : "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
export const pushOn = () => { try { return devicePrefs.getItem("meowfee.push") === "1"; } catch { return false; } };

export async function enablePush() {
  if (isNative) return enableNative();
  if (!pushSupported()) throw new Error("This browser can't receive notifications when Meowfee is closed. On iPhone, add Meowfee to your Home Screen first.");
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked. Allow them for this site in your browser settings.");
  const reg = await navigator.serviceWorker.ready;
  const { key } = await api("/api/chat/push/key");
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
  const j = sub.toJSON();
  await post("/api/chat/push/subscribe", { endpoint: j.endpoint, keys: j.keys });
  try { devicePrefs.setItem("meowfee.push", "1"); } catch {}
}

export async function disablePush() {
  if (isNative) return disableNative();
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) { const j = sub.toJSON(); await post("/api/chat/push/unsubscribe", { endpoint: j.endpoint, keys: j.keys || {} }).catch(() => {}); await sub.unsubscribe(); }
  } finally { try { devicePrefs.removeItem("meowfee.push"); } catch {} }
}

// ── the Android app (FCM) ───────────────────────────────────────────────────
const TOKEN_KEY = "meowfee.fcm";
let listening = null;

/** Hand every FCM token (the first, and any refresh later) to the server. Once per start. */
function listen(P) {
  return (listening ||= Promise.all([
    P.addListener("registration", ({ value }) => {
      if (!value) return;
      if (tokenWaiters.length) tokenWaiters.splice(0).forEach((w) => w.ok(value));   // register() sends it
      else if (pushOn()) sendToken(value);   // Firebase replaced the token on its own
    }),
    P.addListener("registrationError", ({ error }) => tokenWaiters.splice(0).forEach((w) => w.fail(new Error(error || "registration failed")))),
  ]));
}
const tokenWaiters = [];

async function sendToken(token) {
  try { await post("/api/push/fcm", { token }); try { devicePrefs.setItem(TOKEN_KEY, token); } catch {} }
  catch (e) { console.warn("couldn't register for notifications", e); }
}

/** Ask Firebase for this phone's token. Rejects when this build has no Firebase set up. */
async function register(P) {
  await listen(P);
  const got = new Promise((ok, fail) => tokenWaiters.push({ ok, fail }));
  const late = new Promise((_, fail) => setTimeout(() => fail(new Error("Notifications aren't set up in this version of the app yet.")), 15000));
  await P.register();
  return Promise.race([got, late]);
}

async function enableNative() {
  const P = nativePush();
  if (!P) throw new Error("This version of the app can't receive notifications. Update Meowfee to get them.");
  let perm = await P.checkPermissions();
  if (perm.receive !== "granted") perm = await P.requestPermissions();
  if (perm.receive !== "granted") throw new Error("Notifications are off for Meowfee. Turn them on in Android Settings, Apps, Meowfee, Notifications.");
  const token = await register(P);
  await post("/api/push/fcm", { token });
  try { devicePrefs.setItem(TOKEN_KEY, token); devicePrefs.setItem("meowfee.push", "1"); } catch {}
}

async function disableNative() {
  const P = nativePush();
  let token = null;
  try { token = devicePrefs.getItem(TOKEN_KEY); } catch {}
  try {
    if (token) await post("/api/push/fcm/remove", { token }).catch(() => {});
    await P?.unregister().catch(() => {});
  } finally { try { devicePrefs.removeItem("meowfee.push"); devicePrefs.removeItem(TOKEN_KEY); } catch {} }
}

/** App start (app/native.js): notifications on → keep the server's copy of the token fresh. */
export async function resumeNativePush() {
  const P = nativePush();
  if (!P) return;
  // Tapping a notification the app didn't draw itself (FCM's own, rare): open its page
  P.addListener("pushNotificationActionPerformed", ({ notification }) => {
    const url = notification?.data?.url;
    if (typeof url === "string" && url.startsWith("/#/")) location.hash = url.slice(2);
  });
  if (!pushOn()) return;
  const perm = await P.checkPermissions().catch(() => ({}));
  if (perm.receive !== "granted") return;
  try { await sendToken(await register(P)); } catch (e) { console.warn("notifications unavailable", e); }
}

/** @returns {import("../../application/ports.js").PushPort} */
export const nativePushPort = () => ({ supported: pushSupported, on: pushOn, enable: enablePush, disable: disablePush, resumeNative: resumeNativePush });
