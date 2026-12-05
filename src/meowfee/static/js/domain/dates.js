// domain/dates — calendar days as "YYYY-MM-DD" keys, in the phone's local time.
// Pure: every function takes "today" as an argument (the ClockPort supplies it), so the
// same input always gives the same answer.

const pad = (n) => String(n).padStart(2, "0");
/** A Date (or timestamp) → its local day key. */
export const dayKey = (d) => { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** A day key → local midnight. */
export const fromKey = (k) => { const [y, m, d] = String(k).split("-").map(Number); return new Date(y, m - 1, d); };
export const isDayKey = (k) => typeof k === "string" && /^\d{4}-\d{2}-\d{2}$/.test(k) && dayKey(fromKey(k)) === k;
/** Whole days from a to b (b later → positive). DST-safe: rounds the hour it gains or loses. */
export const daysBetween = (a, b) => Math.round((fromKey(b) - fromKey(a)) / 864e5);
export const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return dayKey(d); };
export const monthKey = (k) => String(k).slice(0, 7);
const daysInMonth = (y, m0) => new Date(y, m0 + 1, 0).getDate();
/** Last day of the month a key is in. */
export const endOfMonth = (k) => { const d = fromKey(k); return dayKey(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
export const startOfMonth = (k) => `${monthKey(k)}-01`;
/**
 * Add whole months, clamped to the month's last day: 31 Jan + 1 month = 28/29 Feb
 * (plain Date maths would give 2/3 March and skip February). `anchor` keeps a schedule on its
 * own day: with anchor 31, 28 Feb + 1 month = 31 Mar (not 28 Mar).
 */
export function addMonths(k, n, anchor) {
  const d = fromKey(k), day = anchor || d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  t.setDate(Math.min(day, daysInMonth(t.getFullYear(), t.getMonth())));
  return dayKey(t);
}

/** @typedef {{ from: string, to: string }} DateRange  both inclusive day keys */
export const range = (from, to) => {
  if (from > to) [from, to] = [to, from];
  return Object.freeze({ from, to });
};
export const inRange = (k, r) => k >= r.from && k <= r.to;
export const monthRange = (k) => range(startOfMonth(k), endOfMonth(k));

/**
 * Where a day sits relative to today, for headers and labels.
 * @returns {{ bucket: "today"|"yesterday"|"week"|"date"|"future", label: string }}
 *   label: "Today", "Yesterday", "Tuesday" (this week), else "Sat, 5 Dec" ("Sat, 5 Dec 2025" in another year)
 */
export function relativeDay(k, today, locale = "en-GB") {
  const n = daysBetween(k, today);
  if (n === 0) return { bucket: "today", label: "Today" };
  if (n === 1) return { bucket: "yesterday", label: "Yesterday" };
  const d = fromKey(k);
  if (n > 1 && n < 7) return { bucket: "week", label: d.toLocaleDateString(locale, { weekday: "long" }) };
  return { bucket: n < 0 ? "future" : "date", label: shortDate(k, today, locale) };
}
/** "Sat, 5 Dec" ("Sat, 5 Dec 2025" in another year). */
export function shortDate(k, today, locale = "en-GB") {
  const d = fromKey(k);
  const s = `${d.toLocaleDateString(locale, { weekday: "short" })}, ${d.getDate()} ${d.toLocaleDateString(locale, { month: "short" })}`;
  return k.slice(0, 4) === String(today).slice(0, 4) ? s : `${s} ${k.slice(0, 4)}`;
}
/** A ledger header: "Today", "Yesterday", else "Sat, 5 Dec" (no weekday names: dates scan better in a list). */
export function dayHeader(k, today, locale = "en-GB") {
  const r = relativeDay(k, today, locale);
  return r.bucket === "week" ? shortDate(k, today, locale) : r.label;
}
