// domain/finance/reconcile — matching a wallet to the balance its bank reports. Pure.

/**
 * The adjustment (in sen) that makes `bookCents` (what Meowfee adds up) equal the balance the
 * bank reported. For a card or loan the bank reports what you owe, a positive number, while the
 * book keeps it negative. 0 when they already agree.
 */
export function balanceAdjustment(bookCents, reportedCents, { liability = false } = {}) {
  const target = liability ? -Math.abs(reportedCents) : reportedCents;
  return target - bookCents;
}

/** Whether a newer reported balance is waiting to be applied (ISO timestamps compare as text). */
export function reconcileDue({ auto_balance, reported_at, reconciled_at } = {}) {
  return !!auto_balance && !!reported_at && (!reconciled_at || reported_at > reconciled_at);
}

/**
 * Whether a statement's closing balance is too old to adjust to: the wallet's balance was
 * already set to the bank's later on (`anchorDay`, a later balance adjustment). An adjustment
 * dated `closingDay` would shift every balance after it, the set one included.
 * Days are "YYYY-MM-DD" strings.
 */
export function closingSuperseded(anchorDay, closingDay) {
  return !!anchorDay && !!closingDay && anchorDay > closingDay;
}
