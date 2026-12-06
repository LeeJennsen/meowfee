// app/apkupdate — "New Meowfee APK Update Available". The Android app checks the newest GitHub
// release the server reports (adapters/native/app.js checkUpdate → onNewApk) against its own
// versionName. A newer one shows a dismissible banner on Today and on Updates, a badge on
// Settings › Updates, and one phone notification per version with a "Download & Install
// Update" button that opens the APK download. The last check is kept, so it shows from the
// next start straight away; dismissing hides it until an even newer release.
import { h } from "../core.js";
import { icon } from "../ui/primitives/icons.js";
import { devicePrefs } from "../application/prefs.js";
import { services } from "../application/services.js";
import { apkNotice, APK_BASE } from "../application/settings/appRelease.js";
import { paintBadge } from "./updates.js";

const SEEN = "meowfee.apk.update", DISMISSED = "meowfee.apk.dismissed", NOTIFIED = "meowfee.apk.notified";
const read = (k) => { try { return devicePrefs.getItem(k); } catch { return null; } };
const write = (k, v) => { try { v == null ? devicePrefs.removeItem(k) : devicePrefs.setItem(k, v); } catch {} };

/** The release to offer ({ version, tag, url }), or null. */
export function apkUpdate() {
  let seen = null;
  try { seen = JSON.parse(read(SEEN) || "null"); } catch {}
  return apkNotice(seen, read(DISMISSED));
}

/** From the native update check: the installed version and the newest release. */
export function onNewApk({ installed, version, url }) {
  write(SEEN, JSON.stringify({ installed, version: version || null, url: url || "" }));
  const up = apkUpdate();
  paintBadge();
  for (const slot of document.querySelectorAll("[data-apk-slot]")) slot.replaceChildren(...(up ? [card(up)] : []));
  if (up && read(NOTIFIED) !== up.version) {
    write(NOTIFIED, up.version);
    services.device.notifications.syncLocal(APK_BASE, [{
      id: APK_BASE + 1, at: Date.now() + 1500, title: "New Meowfee APK Update Available",
      body: `Meowfee ${up.tag} is out. Tap to download and install it.`, actionTypeId: "apk",
      extra: { apk: true, url: up.url },
    }]).catch(() => {});
  }
}

/** Open the download (the system browser installs the APK). */
export const installApk = (url) => services.device.native.openExternal(url);

function card(up) {
  const el = h("aside.apk-banner", { role: "status", "aria-label": "App update" },
    h("span.apk-banner-i", icon("download")),
    h("div.grow", h("b", "New Meowfee APK Update Available"), h("small", `${up.tag} is ready to install.`)),
    h("button.btn.small", { type: "button", onclick: () => installApk(up.url) }, "Download & Install"),
    h("button.icon-btn.apk-banner-x", { type: "button", "aria-label": "Dismiss", title: "Not now",
      onclick: () => { write(DISMISSED, up.version); el.remove(); paintBadge(); } }, icon("close")));
  return el;
}

/** A slot for the banner (Today, Updates): filled now, and again after each check. */
export function apkBanner() {
  const up = apkUpdate();
  return h("div.apk-slot", { "data-apk-slot": "" }, up ? card(up) : null);
}
