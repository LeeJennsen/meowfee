// application/finance/monthOverview — GetMonthOverview: Finance Overview's month at a glance.
// Total balance and net worth, then Income · Spent · Budget Left · Net Savings (with the
// savings rate), a safe-to-spend daily pace for what's left of the budget, and budget vs.
// actual per category. Screens hand in decimals from the finance engine; this turns them into
// Money once (integer sen), formats them (masked when amounts are hidden) and picks the tones.
import { fromDecimal, formatMoney, money, sub, abs, divideFloor } from "../../domain/money.js";
import { budgetLines, budgetTone, savingsRate, daysLeftInMonth } from "../../domain/finance/budget.js";

/**
 * @param {{ currency: string, month: string, today: string, masked?: boolean,
 *   balance: number, netWorth?: number|null, income: number, spent: number,
 *   budgets: { cat: string, amount: number }[], byCat: Record<string, number>, top?: number }} input
 */
export function getMonthOverview({ currency, month, today, masked = false, balance, netWorth = null, income, spent, budgets = [], byCat = {}, top = 6 }) {
  const M = (n) => fromDecimal(n || 0, currency);
  const f = (m) => formatMoney(m, { masked });
  const inc = M(income), out = M(spent), net = sub(inc, out);
  const lines = budgetLines(budgets.filter((b) => b.amount > 0).map((b) => ({ cat: b.cat, budget: M(b.amount).cents, spent: M(byCat[b.cat] || 0).cents })));
  const budgetTotal = lines.reduce((t, l) => t + l.budget, 0);
  const budgetSpent = lines.reduce((t, l) => t + l.spent, 0);
  const left = money(budgetTotal - budgetSpent, currency);
  const rate = savingsRate(inc.cents, out.cents);
  const days = daysLeftInMonth(month, today);
  const current = today.slice(0, 7) === month;
  const pace = budgetTotal > 0 && current && days > 0
    ? (() => {
      const perDay = left.cents > 0 ? divideFloor(fromCents(left.cents, currency), days) : fromCents(0, currency);
      const used = budgetSpent / budgetTotal;
      return { daily: f(perDay), days, ratio: Math.min(1, Math.max(0, used)), tone: budgetTone(budgetSpent, budgetTotal),
        text: left.cents > 0 ? `${f(perDay)} a day for ${days} day${days === 1 ? "" : "s"}` : "Budget used up for this month" };
    })()
    : null;
  // Categories with spending but no budget still show (no bar to fill), after the budgeted ones.
  const unbudgeted = Object.entries(byCat).filter(([c, v]) => v > 0 && !lines.some((l) => l.cat === c))
    .map(([cat, v]) => ({ cat, budget: 0, spent: M(v).cents, left: 0, ratio: null, tone: "none" }))
    .sort((a, b) => b.spent - a.spent);
  const rows = [...lines, ...unbudgeted].slice(0, top).map((l) => ({
    category: l.cat, tone: l.tone, ratio: l.ratio == null ? null : Math.min(1, l.ratio),
    pct: l.ratio == null ? null : Math.round(l.ratio * 100),
    spent: f(fromCents(l.spent, currency)), budget: l.budget ? f(fromCents(l.budget, currency)) : null,
    note: l.budget ? (l.left >= 0 ? `${f(fromCents(l.left, currency))} left` : `${f(fromCents(-l.left, currency))} over`) : "No budget",
  }));
  return {
    balance: f(M(balance)), netWorth: netWorth == null ? null : f(M(netWorth)),
    metrics: {
      income: { label: "Income", text: f(inc) },
      spent: { label: "Spent", text: f(out) },
      left: budgetTotal > 0
        ? { label: "Budget Left", text: left.cents >= 0 ? f(left) : `−${f(abs(left))}`, tone: budgetTone(budgetSpent, budgetTotal), sub: `of ${f(fromCents(budgetTotal, currency))}` }
        : { label: "Budget Left", text: "—", tone: "none", sub: "No budget set" },
      net: { label: "Net Savings", text: net.cents >= 0 ? f(net) : `−${f(abs(net))}`, tone: net.cents >= 0 ? "good" : "bad", rate: rate == null ? null : `${rate}%` },
    },
    pace, budget: rows, hasBudget: budgetTotal > 0,
  };
}

const fromCents = (cents, currency) => money(cents, currency);
