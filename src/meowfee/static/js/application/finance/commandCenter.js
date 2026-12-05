// application/finance/commandCenter — GetFinancialCommandCenter: everything above the fold on
// Finance, ready to show. What do I have, what's safe to spend today, what's due, and the
// quick actions. Screens hand in the decimals the finance engine works out; this turns them
// into Money once, formats them (masked when you've hidden amounts), and picks the tones.
import { fromDecimal, formatMoney, sum, sub, abs } from "../../domain/money.js";
import { dueWithin, dueIn } from "../../domain/finance/recurring.js";

/**
 * @param {{ currency: string, today: string, masked?: boolean, wallet?: any,
 *   wallets: { id: any, name: string, type: string, balance: number, currency: string, baseBalance: number, liability?: boolean }[],
 *   pots: { id: any, name: string, saved: number, target?: number|null, currency: string }[],
 *   pace?: Object|null,                          // getSafeToSpend's view model
 *   budget?: { total: number, spent: number } | null,
 *   recurring?: Object[] }} input
 */
export function getFinancialCommandCenter({ currency, today, masked = false, wallet = null, wallets, pots = [], pace = null, budget = null, recurring = [] }) {
  const f = (m, opts) => formatMoney(m, { masked, ...opts });
  const base = (n) => fromDecimal(n || 0, currency);
  const chosen = wallet == null ? null : wallets.find((w) => w.id === wallet) || null;
  // Available: cash, banks and e-wallets minus what's owed on cards. One wallet: its own balance.
  const available = sum(wallets.map((w) => base(w.liability ? -Math.abs(w.baseBalance) : w.baseBalance)), currency);
  const hero = chosen
    ? { label: chosen.name, text: f(fromDecimal(chosen.liability ? -Math.abs(chosen.balance) : chosen.balance, chosen.currency)), sub: chosen.liability ? "owed on this card" : "in this wallet" }
    : { label: "Available", text: f(available), sub: wallets.length ? `across ${wallets.length} wallet${wallets.length > 1 ? "s" : ""}` : "add a wallet to start" };
  const pills = [{ id: null, name: "All wallets", text: f(available), on: wallet == null },
    ...wallets.map((w) => ({ id: w.id, name: w.name, type: w.type, on: wallet === w.id,
      text: f(fromDecimal(w.liability ? -Math.abs(w.balance) : w.balance, w.currency)) }))];
  const potRows = pots.map((p) => {
    const saved = fromDecimal(p.saved || 0, p.currency), target = p.target ? fromDecimal(p.target, p.currency) : null;
    const ratio = target && target.cents > 0 ? Math.max(0, Math.min(1, saved.cents / target.cents)) : null;
    return { id: p.id, name: p.name, text: f(saved), of: target ? `of ${f(target)}` : null, ratio };
  });
  // The month's budget: spent vs. planned, matcha → amber → crimson only as lines are crossed.
  let pulse = null;
  if (budget && budget.total > 0) {
    const total = base(budget.total), spent = base(budget.spent);
    const ratio = spent.cents / total.cents;
    const tone = ratio > 1 ? "bad" : pace?.tone === "warn" || ratio > 0.9 ? "warn" : "good";
    const left = sub(total, spent);
    pulse = { ratio: Math.min(1, ratio), tone, spent: f(spent), total: f(total),
      text: left.cents >= 0 ? `${f(left)} left of ${f(total)}` : `${f(abs(left))} over ${f(total)}` };
  }
  const bills = dueWithin(recurring.map((r) => ({ ...r, amount: fromDecimal(r.amount || 0, r.currency || currency) })), today, 7)
    .map((r) => {
      const n = dueIn(r, today);
      return { id: r.id, title: r.title || r.cat || "Bill", amount: f(r.amount), overdue: n < 0,
        when: n < 0 ? "Overdue" : n === 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days` };
    });
  return {
    hero, pills, pots: potRows, bills, pulse,
    pace: pace ? { tone: pace.tone, daily: pace.text.daily, leftToday: pace.text.leftToday, line: pace.text.pace, period: pace.text.period } : null,
    actions: [["expense", "Expense", "arrow-up"], ["income", "Income", "arrow-down"], ["transfer", "Transfer", "swap"], ["insights", "Insights", "insights"]],
  };
}
