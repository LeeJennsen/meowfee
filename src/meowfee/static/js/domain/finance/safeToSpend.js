// domain/finance/safeToSpend — how much is comfortable to spend per day.
//
// Two ways, picked automatically:
//  • Budget pace (when a monthly budget is set):
//      (monthly budget − spent this month − bills still to come this month) ÷ days left in the month
//  • Payday pace (otherwise; Meowfee's original):
//      (spendable balance − bills, set-asides and card balances before payday − buffer) ÷ days until payday
//
// "Days left" counts today. Today's own spending is added back for the daily figure, so the
// allowance doesn't shrink while you spend today: `leftToday` shows what's left of it.
// Every amount is Money in one (base) currency.
import { sub, add, divideFloor, ratio, zero } from "../money.js";

/**
 * @typedef {import("../money.js").Money} Money
 * @typedef {{ mode: "budget"|"payday", free: Money, daily: Money, leftToday: Money, days: number,
 *   tone: "good"|"warn"|"bad", spentRatio: number|null, elapsedRatio: number|null }} Pace
 */

/**
 * @param {{ monthlyBudget: Money, spentToDate: Money, upcomingBills: Money, spentToday?: Money,
 *   daysLeft: number, daysInMonth: number }} p  daysLeft includes today (last day of month → 1)
 * @returns {Pace}
 */
export function budgetPace({ monthlyBudget, spentToDate, upcomingBills, spentToday, daysLeft, daysInMonth }) {
  const cur = monthlyBudget.currency;
  spentToday ||= zero(cur);
  const days = Math.max(1, daysLeft);
  const free = sub(sub(monthlyBudget, spentToDate), upcomingBills);
  // Per-day allowance as it stood this morning (today's spending added back), then what's left of it.
  const daily = free.cents + spentToday.cents > 0 ? divideFloor(add(free, spentToday), days) : zero(cur);
  const leftToday = sub(daily, spentToday);
  const spentRatio = ratio(spentToDate, monthlyBudget);
  const elapsedRatio = daysInMonth > 0 ? (daysInMonth - days + 1) / daysInMonth : null;
  return Object.freeze({ mode: "budget", free, daily, leftToday, days, spentRatio, elapsedRatio, tone: paceTone({ free, leftToday, spentRatio, elapsedRatio }) });
}

/**
 * @param {{ balance: Money, committed: Money, buffer?: Money, extra?: Money, spentToday?: Money, days: number }} p
 *   days: until payday (or the end of the month when no payday is known), at least 1
 * @returns {Pace}
 */
export function paydayPace({ balance, committed, buffer, extra, spentToday, days }) {
  const cur = balance.currency;
  buffer ||= zero(cur); extra ||= zero(cur); spentToday ||= zero(cur);
  days = Math.max(1, days);
  const free = sub(sub(sub(balance, committed), buffer), extra);
  const morning = add(free, spentToday);
  const daily = morning.cents > 0 ? divideFloor(morning, days) : zero(cur);
  const leftToday = sub(daily, spentToday);
  return Object.freeze({ mode: "payday", free, daily, leftToday, days, spentRatio: null, elapsedRatio: null, tone: paceTone({ free, leftToday }) });
}

/**
 * The hybrid: budget pace when a monthly budget above zero is given, payday pace otherwise.
 * @param {{ budget?: Parameters<typeof budgetPace>[0] | null, payday: Parameters<typeof paydayPace>[0] }} input
 */
export function safeToSpend({ budget, payday }) {
  if (budget && budget.monthlyBudget && budget.monthlyBudget.cents > 0) return budgetPace(budget);
  return paydayPace(payday);
}

/**
 * Calm colour for the pace: matcha (good) → amber (warn) → crimson (bad), only as lines are crossed.
 *  bad:  nothing left for the rest of the period
 *  warn: today's allowance is used up, or spending runs > 10 points ahead of the month
 */
export function paceTone({ free, leftToday, spentRatio = null, elapsedRatio = null }) {
  if (free.cents < 0) return "bad";
  if (leftToday.cents < 0) return "warn";
  if (spentRatio != null && elapsedRatio != null && spentRatio > elapsedRatio + 0.1) return "warn";
  return "good";
}

