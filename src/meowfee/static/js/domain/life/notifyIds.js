// domain/life/notifyIds — notification ids for alarms and medicine reminders scheduled on the
// phone: one block of ids per alarm / medicine. Keep in step with MeowfeeFirebaseService.java
// (the phone skips the server's copy of a notification it has already shown under the same id).
export const ALARM_BASE = 100_000_000, ALARM_SPAN = 16;
export const MED_BASE = 200_000_000, MED_SPAN = 64;
export const APK_BASE = 300_000_000;   // "New Meowfee APK Update Available" (app/apkupdate)
export const GROUP = 100_000_000;   // every id of a kind lies in [base, base + GROUP)

/** The id for slot `n` of item `id` (null if the item id is too large for its block). */
export function noteId(base, span, id, n) {
  if (!(id >= 0) || !(n >= 0) || n >= span) return null;
  const x = base + id * span + n;
  return x < base + GROUP ? x : null;
}
