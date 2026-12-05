// adapters/native/notifications — NotificationPort: the phone's local notifications in the
// Android app (Capacitor LocalNotifications), the browser's Notification API otherwise (which
// can only show one now: scheduling needs the app, so `schedule` shows it if it's due).
// Alarms and medicine reminders keep their own sync in app/localnotify.js.
import { plugin } from "../../core/native.js";

/** @returns {import("../../application/ports.js").NotificationPort} */
export function nativeNotifications() {
  const ln = plugin("LocalNotifications");
  return {
    async schedule({ id, title, body, at }) {
      if (ln) return ln.schedule({ notifications: [{ id, title, body, schedule: { at: new Date(at), allowWhileIdle: true } }] });
      if (at <= Date.now() + 1000 && globalThis.Notification?.permission === "granted") new Notification(title, { body });
    },
    async cancel(ids) { if (ln && ids.length) await ln.cancel({ notifications: ids.map((id) => ({ id })) }); },
    async requestPermission() {
      if (ln) return (await ln.requestPermissions().catch(() => ({}))).display === "granted";
      if (!globalThis.Notification) return false;
      return (await Notification.requestPermission().catch(() => "denied")) === "granted";
    },
  };
}
