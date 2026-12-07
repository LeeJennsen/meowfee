// application/finance/balanceSync — wallets that follow the balance their bank's alerts report:
// which are due, and the adjustment (a decimal, worked out in sen) that makes each one match.
import { fromDecimal, toDecimal, money } from "../../domain/money.js";
import { balanceAdjustment, reconcileDue, closingSuperseded } from "../../domain/finance/reconcile.js";

export { reconcileDue, closingSuperseded };

/** The adjustment for one wallet: { type, amount } (amount a positive decimal) or null when it already matches. */
export function balanceSyncAdjustment({ book, reported, currency, liability = false }) {
  const diff = balanceAdjustment(fromDecimal(book, currency).cents, fromDecimal(reported, currency).cents, { liability });
  if (!diff) return null;
  return { type: diff > 0 ? "income" : "expense", amount: toDecimal(money(Math.abs(diff), currency)) };
}
