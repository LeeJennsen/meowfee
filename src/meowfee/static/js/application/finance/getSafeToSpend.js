// application/finance/getSafeToSpend — the "safe to spend" pace as a ready-to-show view model.
// Budget pace when a monthly budget is set, payday pace otherwise (domain/finance/safeToSpend.js).
//
// Inputs are decimals in the base currency, as Finance's screens hold them today; this turns
// them into Money once, so no screen does money maths. (When Finance's balances and forecast
// move into domain/ in Milestone 4, the screen will hand over items instead of totals.)
import { fromDecimal, formatMoney, zero, abs, add } from "../../domain/money.js";
import { safeToSpend } from "../../domain/finance/safeToSpend.js";
import { daysBetween, endOfMonth, fromKey } from "../../domain/dates.js";
import { upcomingTotal } from "../../domain/finance/recurring.js";

/**
 * @param {{ currency: string, today: string, masked?: boolean,
 *   payday: { balance: number, committed: number, buffer?: number, extra?: number, spentToday?: number, days: number },
 *   budget?: { total: number, spentToDate: number, spentToday?: number,
 *     bills?: { amount: number, every?: string, next: string, until?: string|null, active?: boolean, type?: string }[] } | null }} input
 */
export function getSafeToSpend({ currency, today, masked = false, payday, budget }) {
  const M = (n) => fromDecimal(n || 0, currency);
  const end = endOfMonth(today);
  const daysLeft = daysBetween(today, end) + 1;
  const budgetIn = budget && budget.total > 0 ? {
    monthlyBudget: M(budget.total),
    spentToDate: M((budget.spentToDate || 0) + (payday.extra || 0)),   // "Can I afford it?": the purchase counts as spent
    spentToday: M(budget.spentToday),
    upcomingBills: upcomingTotal((budget.bills || []).map((b) => ({ ...b, amount: M(b.amount) })), today, end, currency),
    daysLeft,
    daysInMonth: fromKey(end).getDate(),
  } : null;
  const pace = safeToSpend({
    budget: budgetIn,
    payday: { balance: M(payday.balance), committed: M(payday.committed), buffer: M(payday.buffer), extra: M(payday.extra), spentToday: M(payday.spentToday), days: payday.days },
  });
  const f = (m) => formatMoney(m, { masked });
  const tooMuch = pace.free.cents < 0;
  return {
    ...pace,
    upcomingBills: budgetIn ? budgetIn.upcomingBills : zero(currency),
    text: {
      daily: tooMuch ? f(zero(currency)) : f(pace.daily),
      leftToday: tooMuch ? "—" : f(pace.leftToday),
      over: tooMuch ? f(abs(pace.free)) : null,                       // how far past the line, as a positive amount
      fromMorning: f(add(pace.free, budgetIn ? budgetIn.spentToday : M(payday.spentToday))),
      upcomingBills: f(budgetIn ? budgetIn.upcomingBills : zero(currency)),
      // Calm wording, never alarming.
      pace: tooMuch ? "Nothing spare for now: bills come first" : `${f(pace.daily)}/day comfortable pace`,
      period: pace.mode === "budget" ? `of your monthly budget, ${pace.days} day${pace.days > 1 ? "s" : ""} left this month` : null,
    },
  };
}
