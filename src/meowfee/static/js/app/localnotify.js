// app/localnotify — alarms and medicine reminders scheduled on the phone itself (Android app).
//
// In the app, life/alarms.js and life/health.js hand their upcoming rings here, and Android's
// exact alarms post them on the minute, with no network and even after a restart. The server
// still pushes them too (FCM); MeowfeeFirebaseService skips its copy when the local one is
// already on screen, because both use the ids below. In a browser everything here is a no-op:
// alarms and medicines keep coming by Web Push.
import { post, toast } from "../core.js";
import { isNative, plugin } from "../core/native.js";

// Notification ids: one block per alarm / medicine. Keep in step with MeowfeeFirebaseService.java.
export const ALARM_BASE = 100_000_000, ALARM_SPAN = 16;
export const MED_BASE = 200_000_000, MED_SPAN = 64;
const GROUP = 100_000_000;   // every id of a kind lies in [base, base + GROUP)

/** The id for slot `n` of item `id` (null if the item id is too large for its block). */
export function noteId(base, span, id, n) {
  if (!(id >= 0) || !(n >= 0) || n >= span) return null;
  const x = base + id * span + n;
  return x < base + GROUP ? x : null;
}

let ready = null;
function setup(ln) {
  return (ready ||= (async () => {
    await ln.registerActionTypes({ types: [
      { id: "alarm", actions: [{ id: "snooze", title: "😴 Snooze" }, { id: "stop", title: "Stop", destructive: true }] },
      { id: "med", actions: [{ id: "taken", title: "✅ Taken" }, { id: "msnooze", title: "⏰ In 10 min" }] },
    ] }).catch(() => {});
    ln.addListener("localNotificationActionPerformed", ({ actionId, notification }) => {
      const x = notification?.extra || {};
      if (actionId === "snooze" && x.alarm) return post(`/api/alarms/${x.alarm}/snooze`).then(() => toast("Snoozed")).catch(() => {});
      if (actionId === "stop") return;
      if (actionId === "taken" && x.medicine) return post(`/api/medicines/${x.medicine}/dose`, { slot: x.slot || "" }).then(() => toast("Taken ✅")).catch(() => {});
      if (actionId === "msnooze" && x.medicine) return post(`/api/medicines/${x.medicine}/snooze?minutes=10&slot=${encodeURIComponent(x.slot || "")}`).then(() => toast("Reminding you in 10 min")).catch(() => {});
      if (x.url?.startsWith("/#/")) location.hash = x.url.slice(2);   // tapped: open that page
    });
  })());
}

/** Is showing notifications allowed? With `ask`, asks (once a screen has something to ring). */
async function allowed(ln, ask) {
  let p = await ln.checkPermissions().catch(() => ({}));
  if (p.display !== "granted" && ask) p = await ln.requestPermissions().catch(() => ({}));
  if (p.display !== "granted") return false;
  // Android 12+: exact alarms may need a switch in Settings (otherwise they can be minutes late)
  if (ask) {
    const ex = await ln.checkExactNotificationSetting?.().catch(() => null);
    let asked = false;
    try { asked = localStorage.getItem("meowfee.exactAsked") === "1"; } catch {}
    if (ex?.exact_alarm && ex.exact_alarm !== "granted" && !asked) {
      try { localStorage.setItem("meowfee.exactAsked", "1"); } catch {}
      toast("Allow “Alarms & reminders” for Meowfee, so alarms ring on the minute");
      ln.changeExactNotificationSetting?.().catch(() => {});
    }
  }
  return true;
}

/**
 * Make the phone's scheduled notifications of one kind (base: ALARM_BASE / MED_BASE) exactly
 * `list`: [{ id, at: Date, title, body, channelId, actionTypeId, extra }]. Others of that kind are
 * cancelled; ones in the past are dropped. `ask`: may ask for notification permission.
 */
export async function syncLocal(base, list, { ask = false } = {}) {
  const ln = isNative ? plugin("LocalNotifications") : null;
  if (!ln) return false;
  await setup(ln);
  const now = Date.now();
  const want = list.filter((n) => n.id != null && n.at > now);
  if (!(await allowed(ln, ask && want.length > 0))) return false;
  const { notifications: pending = [] } = await ln.getPending().catch(() => ({}));
  const keep = new Set(want.map((n) => n.id));
  const stale = pending.filter((p) => p.id >= base && p.id < base + GROUP && !keep.has(p.id));
  if (stale.length) await ln.cancel({ notifications: stale.map((p) => ({ id: p.id })) }).catch(() => {});
  if (!want.length) return true;
  // Scheduling an id again replaces it, so this also picks up edits.
  await ln.schedule({ notifications: want.map((n) => ({
    id: n.id, title: n.title, body: n.body, largeBody: n.body,
    channelId: n.channelId, actionTypeId: n.actionTypeId, extra: n.extra,
    smallIcon: "ic_stat_meowfee", ongoing: !!n.ongoing, autoCancel: true,
    schedule: { at: new Date(n.at), allowWhileIdle: true },
  })) });
  return true;
}

/** Calls fn soon, once per burst (several item changes in a row sync once). */
export function debounce(fn, ms = 400) {
  let t = 0;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
