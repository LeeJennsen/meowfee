// app/native — the screens' side of the Android app. The platform work is in
// adapters/native/app.js (through services.device.native); this hands it what only the
// screens know: resuming push, the screen pets' config, the "update the app" dialog,
// the permission explanations, and what the buttons on alarm / medicine notifications do.
import { h, store, toast } from "../core.js";
import { services } from "../application/services.js";
import { post } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";
import { screenPets } from "../fx/shimeji.js";
import { need } from "./permissions.js";
import { navigate } from "../ui/shell/history.js";
import { onNewApk, installApk } from "./apkupdate.js";

export function initNative() {
  services.device.native.init({ resumePush: () => services.device.push.resumeNative(), needsNewApp: askForNewApp, newApp: onNewApk, petsConfig, need });
  services.device.notifications.onAction(notificationAction);
}
export const syncLive = () => services.device.native.syncLive(store.partner?.display_name || "");
export const syncPets = () => services.device.native.syncPets();
export const checkUpdate = () => services.device.native.checkUpdate();

/** The screen pets over other apps: exactly the app's (looks, words, theme, effects, sound). */
function petsConfig() {
  const pets = screenPets();
  if (!pets) return null;
  const pref = (k) => { try { return devicePrefs.getItem(k) || ""; } catch { return ""; } };
  return { pets, root: { ...document.documentElement.dataset }, fx: pref("meowfee.fx"), sound: pref("meowfee.sound") };
}

// Buttons on the phone's own alarm and medicine notifications; a plain tap opens that page.
function notificationAction(actionId, x) {
  if (x.apk && x.url) return installApk(x.url);   // "Download & Install Update", or a tap on it
  if (actionId === "exact-alarms-needed") return toast("Allow “Alarms & reminders” for Meowfee, so alarms ring on the minute");
  if (actionId === "snooze" && x.alarm) return post(`/api/alarms/${x.alarm}/snooze`).then(() => toast("Snoozed")).catch(() => {});
  if (actionId === "stop") return;
  if (actionId === "taken" && x.medicine) return post(`/api/medicines/${x.medicine}/dose`, { slot: x.slot || "" }).then(() => toast("Marked as taken")).catch(() => {});
  if (actionId === "msnooze" && x.medicine) return post(`/api/medicines/${x.medicine}/snooze?minutes=10&slot=${encodeURIComponent(x.slot || "")}`).then(() => toast("Reminding you in 10 min")).catch(() => {});
  if (x.url?.startsWith("/#/")) navigate(x.url.slice(2));
}

// Not a sheet: Back can't dismiss it, this app version no longer works with the server.
function askForNewApp(url) {
  document.body.append(h("div.native-update", { role: "alertdialog", "aria-modal": "true", "aria-labelledby": "native-update-title" },
    h("div.native-update-card",
      h("img", { src: "/static/icon.svg", alt: "", width: 64, height: 64 }),
      h("h2", { id: "native-update-title" }, "Update Meowfee"),
      h("p", "This version of the app is too old for Meowfee now. Get the new one to keep going: your data is safe on the server."),
      h("button.btn.block", { onclick: () => services.device.native.openExternal(url) }, "Get the new version"))));
}
