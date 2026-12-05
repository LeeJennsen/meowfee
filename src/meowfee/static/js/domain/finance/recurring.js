// domain/finance/recurring — bills, subscriptions and repeating income on a schedule:
// the next date, what's overdue or due soon, and the monthly fixed commitment.
import { addDays, addMonths, daysBetween } from "../dates.js";
import { mul, sum, zero } from "../money.js";

export const PERIODS = ["weekly", "monthly", "quarterly", "yearly"];
/** How many times a period happens in an average month. */
export const PER_MONTH = { weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };

/**
 * The date after `k` for a period. Months clamp to the month's last day and, given the
 * schedule's own day (`anchor`), come back to it: 31 Jan → 28 Feb → 31 Mar.
 */
export function addPeriod(k, every, anchor) {
  if (every === "weekly") return addDays(k, 7);
  return addMonths(k, { monthly: 1, quarterly: 3, yearly: 12 }[every] || 1, anchor);
}
/** The day of the month a schedule keeps to (its `anchor`, else the day of its next date). */
export const anchorOf = (r) => r.anchor || Number(String(r.next).slice(8, 10));

/**
 * @typedef {{ id?: any, title?: string, type?: "expense"|"income"|"transfer", every?: string,
 *   next: string, until?: string|null, active?: boolean, amount: import("../money.js").Money }} Recurring
 */
export const isBill = (r) => (r.type || "expense") === "expense";
/** Still running: switched on, has a next date, and that date isn't past its last one. */
export const isLive = (r) => r.active !== false && !!r.next && (!r.until || r.next <= r.until);

/** Days until it's due (negative = overdue). */
export const dueIn = (r, today) => daysBetween(today, r.next);
export const isOverdue = (r, today) => isLive(r) && r.next < today;

/** Live bills due from today through today + days (overdue ones included), soonest first. */
export function dueWithin(list, today, days) {
  const last = addDays(today, days);
  return list.filter((r) => isBill(r) && isLive(r) && r.next <= last).sort((a, b) => a.next.localeCompare(b.next));
}

/** The dates it falls on in [from, to] (inclusive), stopping at `until`. */
export function occurrences(r, from, to, limit = 400) {
  const out = [];
  let d = r.next;
  for (let i = 0; d && d <= to && i < limit; i++) {
    if (r.until && d > r.until) break;
    if (d >= from) out.push(d);
    d = addPeriod(d, r.every || "monthly", anchorOf(r));
  }
  return out;
}

/** What it costs in an average month. */
export const monthlyCost = (r) => mul(r.amount, PER_MONTH[r.every || "monthly"] || 1);
/** Total fixed monthly commitments of the live bills (all in one currency). */
export function monthlyCommitment(list, today, currency) {
  return sum(list.filter((r) => isBill(r) && isLive(r)).map(monthlyCost), currency);
}
/** Bills still to come in [today, end] (each occurrence counted), e.g. the rest of the month. */
export function upcomingTotal(list, today, end, currency) {
  const parts = [];
  for (const r of list) if (isBill(r) && isLive(r)) for (const _ of occurrences(r, today, end)) parts.push(r.amount);
  return parts.length ? sum(parts) : zero(currency);
}

/**
 * Settling one occurrence moves `next` on by one period. Past `until` it stops (active: false).
 * @returns {{ next: string, active: boolean }}
 */
export function advance(r) {
  const next = addPeriod(r.next, r.every || "monthly", anchorOf(r));
  return { next, active: !(r.until && next > r.until) };
}
