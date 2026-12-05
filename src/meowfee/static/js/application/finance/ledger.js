// application/finance/ledger — the transaction list people scan (GetLedger) and the month's
// Insights (GetFinancialInsights), from the TransactionRepository's Money-based transactions.
import { formatMoney, fromDecimal, toDecimal } from "../../domain/money.js";
import { groupByDay, filterTransactions, cashflow, byCategory, signed } from "../../domain/finance/ledger.js";
import { monthRange, addMonths } from "../../domain/dates.js";
import { monthlyCommitment, dueWithin, dueIn } from "../../domain/finance/recurring.js";

/**
 * Turn a transaction's amount into the base currency for totals (the screen supplies the rate).
 * @param {(amount: number, from: string, to: string) => number} convert
 */
const inBase = (convert, currency) => (m) => (m.currency === currency ? m : fromDecimal(convert(toDecimal(m), m.currency, currency), currency));

/** @param {{ transactions: import("../ports.js").TransactionRepository }} ports */
export function makeGetLedger({ transactions }) {
  /**
   * @param {{ currency: string, today: string, filters?: { text?: string, wallet?: any, category?: string, type?: string, month?: string|null },
   *   include?: (t: Object) => boolean, walletName?: (id: any) => string|null, categoryIcon?: (name: string, type: string) => string,
   *   convert: (amount: number, from: string, to: string) => number, masked?: boolean }} q
   */
  return async function getLedger({ currency, today, filters = {}, include = () => true, walletName = () => null, potName = () => null, categoryIcon = () => "more", convert, masked = false }) {
    const all = (await transactions.list()).filter(include);
    const range = filters.month ? monthRange(`${filters.month}-01`) : null;
    // "pots": money moved into (or out of) a savings pot, so it never looks missing.
    const pots = filters.type === "pots";
    const isPot = (t) => t.extra?.goal != null;
    const list = filterTransactions(pots ? all.filter(isPot) : all, { text: filters.text, wallet: filters.wallet ?? undefined, category: filters.category || undefined, type: pots ? undefined : filters.type || undefined, range: range || undefined })
      .sort((a, b) => b.date.localeCompare(a.date));
    const toBase = inBase(convert, currency);
    const based = list.map((t) => ({ ...t, amount: toBase(t.amount), own: t.amount }));
    const f = (m, o) => formatMoney(m, { masked, ...o });
    const groups = groupByDay(based, today, currency).map((g) => ({
      day: g.day, label: g.label,
      net: g.net.cents ? f(g.net, { sign: "always" }) : "", netTone: g.net.cents > 0 ? "in" : g.net.cents < 0 ? "out" : "",
      rows: g.items.map((t) => {
        const pot = isPot(t) ? potName(t.extra.goal) || "Savings pot" : null;
        const where = t.type === "transfer" ? `${walletName(t.wallet) || "Outside Meowfee"} → ${walletName(t.toWallet) || pot || "Outside Meowfee"}` : walletName(t.wallet);
        return {
          id: t.id, pending: t.pending, type: t.type, category: t.category,
          title: t.title || t.category || (pot ? `Into ${pot}` : t.type === "transfer" ? "Transfer" : "Spending"),
          sub: [where, t.type === "transfer" ? null : t.category, ...(t.tags || []).map((x) => "#" + x)].filter(Boolean).join(" · "),
          icon: t.type === "transfer" ? "swap" : categoryIcon(t.category, t.type),
          amount: f(t.type === "transfer" ? t.own : signed({ ...t, amount: t.own }), { sign: t.type === "transfer" ? "never" : "always" }),
          tone: t.type === "income" ? "in" : t.type === "transfer" || t.type === "settle" ? "move" : "out",
        };
      }),
    }));
    const cf = cashflow(based, currency);
    return { groups, count: list.length, in: f(cf.in), out: f(cf.out), net: f(cf.net, { sign: "always" }) };
  };
}

/** @param {{ transactions: import("../ports.js").TransactionRepository }} ports */
export function makeGetFinancialInsights({ transactions }) {
  /**
   * @param {{ currency: string, today: string, month: string, include?: (t: Object) => boolean,
   *   convert: (amount: number, from: string, to: string) => number, recurring?: Object[], masked?: boolean }} q
   */
  return async function getFinancialInsights({ currency, today, month, include = () => true, convert, recurring = [], masked = false }) {
    const f = (m, o) => formatMoney(m, { masked, ...o });
    const range = monthRange(`${month}-01`);
    const toBase = inBase(convert, currency);
    const list = (await transactions.list()).filter(include).filter((t) => t.date >= range.from && t.date <= range.to).map((t) => ({ ...t, amount: toBase(t.amount) }));
    const cf = cashflow(list, currency);
    const biggest = Math.max(cf.in.cents, cf.out.cents, 1);
    const cats = byCategory(list.filter((t) => t.category !== "Transfer"), currency).map((c) => ({
      category: c.category, amount: f(c.amount), share: c.share, pct: Math.round(c.share * 100),
    }));
    const bills = recurring.map((r) => ({ ...r, amount: toBase(fromDecimal(r.amount || 0, r.currency || currency)) }));
    const monthly = monthlyCommitment(bills, today, currency);
    const renewals = dueWithin(bills, today, 31).map((r) => ({ id: r.id, title: r.title || r.cat || "Bill", amount: f(r.amount), when: dueIn(r, today) <= 0 ? "Due now" : `In ${dueIn(r, today)} days` }));
    const [y, m] = month.split("-").map(Number);
    return {
      month, label: new Date(y, m - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
      prev: addMonths(`${month}-01`, -1).slice(0, 7), next: addMonths(`${month}-01`, 1).slice(0, 7), isCurrent: today.startsWith(month),
      in: f(cf.in), out: f(cf.out), net: f(cf.net, { sign: "always" }), netTone: cf.net.cents >= 0 ? "in" : "out",
      inWidth: cf.in.cents / biggest, outWidth: cf.out.cents / biggest,
      rate: cf.savingsRate == null ? null : `${Math.round(cf.savingsRate * 100)}%`, rateTone: cf.savingsRate == null ? "" : cf.savingsRate >= 0.2 ? "good" : cf.savingsRate >= 0 ? "warn" : "bad",
      categories: cats,
      commitments: { monthly: f(monthly), count: bills.filter((r) => (r.type || "expense") === "expense" && r.active !== false).length, renewals },
    };
  };
}
