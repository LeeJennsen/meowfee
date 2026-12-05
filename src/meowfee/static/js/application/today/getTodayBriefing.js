// application/today/getTodayBriefing — the calm daily briefing for Today: the safe-to-spend
// pace, bills due in the next 48 hours, today's habits and the alarms still to ring.
import { fromDecimal, formatMoney } from "../../domain/money.js";
import { dueWithin, dueIn } from "../../domain/finance/recurring.js";
import { routinesOn } from "../../domain/life/habits.js";
import { ringingLaterToday } from "../../domain/life/alarms.js";

/**
 * @param {{ today: string, now: Date, currency: string, myId: any,
 *   pace?: { tone: string, text: { pace: string } } | null,      // from getSafeToSpend
 *   recurring?: Object[], habits?: Object[], alarms?: Object[], masked?: boolean }} input
 */
export function getTodayBriefing({ today, now, currency, myId, pace = null, recurring = [], habits = [], alarms = [], masked = false }) {
  const bills = dueWithin(recurring.map((r) => ({ ...r, amount: fromDecimal(r.amount || 0, r.currency || currency) })), today, 2)
    .map((r) => {
      const n = dueIn(r, today);
      return { id: r.id, title: r.title || r.cat || "Bill", amount: formatMoney(r.amount, { masked }), when: n < 0 ? "Overdue" : n === 0 ? "Today" : n === 1 ? "Tomorrow" : "In 2 days", overdue: n < 0 };
    });
  const routines = routinesOn(habits, myId, today);
  const done = routines.filter((r) => r.done).length;
  return {
    money: pace ? { tone: pace.tone, text: pace.text.pace } : null,
    bills,
    routines,
    routineText: routines.length ? (done === routines.length ? "All of today's habits done" : `${done} of ${routines.length} habits done`) : null,
    alarms: ringingLaterToday(alarms, now),
    empty: !pace && !bills.length && !routines.length,
  };
}
