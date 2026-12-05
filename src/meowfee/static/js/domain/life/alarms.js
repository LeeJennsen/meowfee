// domain/life/alarms — when an alarm rings next, and which ring today.
import { dayKey } from "../dates.js";

/** The next time it rings after `from` (a Date), or null (switched off, or a one-off that's passed). */
export function nextRing(a, from) {
  if (a.on === false || !a.time) return null;
  if (a.snooze && a.snooze * 1000 > from.getTime()) return new Date(a.snooze * 1000);
  const [hh, mm] = a.time.split(":").map(Number);
  for (let i = 0; i < 400; i++) {
    const d = new Date(from); d.setDate(d.getDate() + i); d.setHours(hh, mm, 0, 0);
    if (d <= from) continue;
    const key = dayKey(d), wd = (d.getDay() + 6) % 7;
    if (a.skip === key) continue;
    if (a.date) { if (key === a.date) return d; if (key > a.date) return null; continue; }
    if (!a.days?.length || a.days.includes(wd)) return d;
  }
  return null;
}

/** Alarms still to ring today, soonest first: [{ id, label, time }]. */
export function ringingLaterToday(list, now) {
  const today = dayKey(now);
  return list.map((a) => ({ a, at: nextRing(a, now) }))
    .filter(({ at }) => at && dayKey(at) === today)
    .sort((x, y) => x.at - y.at)
    .map(({ a }) => ({ id: a.id, label: a.label || "Alarm", time: a.time }));
}
