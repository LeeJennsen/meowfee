// domain/life/habits — habits on a schedule (every day, chosen weekdays, or N times a week):
// what's due on a day, ticking one off, streaks in the habit's own unit, best run and the
// last 30 days' completion. Pure: "today" is always passed in.
import { addDays, fromKey } from "../dates.js";

export const weekday = (k) => (fromKey(k).getDay() + 6) % 7;   // 0 = Monday
export const mondayOf = (k) => addDays(k, -weekday(k));
/** The `n` days ending on `end`, oldest first. */
export const daysUpTo = (n, end) => Array.from({ length: n }, (_, i) => addDays(end, i - n + 1));

/** Is it scheduled on day `k`? (Weekly ones can be done any day.) */
export const isDue = (hb, k) => (hb.schedule === "days" ? (hb.days || []).includes(weekday(k)) : true);
/** Does it apply to this person? Together habits are everyone's; the others only their maker's. */
export const isFor = (hb, userId) => hb.together !== false || hb.user_id === userId;
export const doneBy = (hb, userId) => hb.done?.[userId] || [];

/**
 * Tick day `k` on or off for one person.
 * @returns {{ done: Object<string, string[]>, on: boolean }}  the habit's whole new `done` map
 */
export function toggleDone(hb, userId, k) {
  const set = new Set(doneBy(hb, userId)), on = !set.has(k);
  on ? set.add(k) : set.delete(k);
  return { done: { ...(hb.done || {}), [userId]: [...set].sort().slice(-800) }, on };
}

/** Streak in the habit's own unit: days (daily / weekdays) or weeks (N a week). Today not done yet doesn't break it. */
export function habitStreak(hb, done, today) {
  const set = new Set(done);
  if (hb.schedule === "weekly") {
    const need = hb.times || 3, count = (wk) => daysUpTo(7, addDays(wk, 6)).filter((k) => set.has(k)).length;
    let n = 0, wk = mondayOf(today);
    if (count(wk) >= need) n++;
    wk = addDays(wk, -7);
    while (count(wk) >= need && n < 520) { n++; wk = addDays(wk, -7); }
    return { n, unit: "week" };
  }
  let n = 0, k = today, guard = 0;
  if (isDue(hb, k) && !set.has(k)) k = addDays(k, -1);
  while (guard++ < 1000) {
    if (!isDue(hb, k)) { k = addDays(k, -1); continue; }
    if (!set.has(k)) break;
    n++; k = addDays(k, -1);
  }
  return { n, unit: "day" };
}

/** The longest run ever (days, or weeks for N-a-week habits). */
export function bestRun(hb, done, today) {
  const set = new Set(done);
  if (!done.length) return 0;
  let best = 0, run = 0;
  const first = [...done].sort()[0];
  const weekly = hb.schedule === "weekly";
  for (let k = weekly ? mondayOf(first) : first; k <= today; k = addDays(k, weekly ? 7 : 1)) {
    if (weekly) { const c = daysUpTo(7, addDays(k, 6)).filter((d) => set.has(d)).length; run = c >= (hb.times || 3) ? run + 1 : 0; }
    else if (isDue(hb, k)) run = set.has(k) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/** Share of the scheduled days (or weeks) in the last 30 days that were done, 0–1. Today doesn't count yet. */
export function completion(hb, done, today) {
  const set = new Set(done);
  if (hb.schedule === "weekly") {
    const weeks = [0, 1, 2, 3].map((i) => addDays(mondayOf(today), -7 * (i + 1)));
    return weeks.filter((w) => daysUpTo(7, addDays(w, 6)).filter((k) => set.has(k)).length >= (hb.times || 3)).length / weeks.length;
  }
  const sched = daysUpTo(30, today).filter((k) => isDue(hb, k) && k < today);
  return sched.length ? sched.filter((k) => set.has(k)).length / sched.length : 0;
}

/** Today's habits for one person: what's due and whether it's done. */
export function routinesOn(list, userId, k) {
  return list.filter((hb) => !hb.paused && isDue(hb, k) && isFor(hb, userId))
    .map((hb) => ({ id: hb.id, name: hb.name, emoji: hb.emoji || "🔥", done: doneBy(hb, userId).includes(k) }));
}
