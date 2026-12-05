// domain/finance/budget — budget vs. actual, in whole sen. Pure: no imports, no DOM.

/** How far through a budget line spending is: "good" under 80%, "warn" from 80%, "bad" over 100%. */
export function budgetTone(spentCents, budgetCents) {
  if (!(budgetCents > 0)) return spentCents > 0 ? "warn" : "good";
  const r = spentCents / budgetCents;
  return r > 1 ? "bad" : r >= 0.8 ? "warn" : "good";
}

/** Whole percent of income kept (null with no income). Negative when spending beat income. */
export function savingsRate(incomeCents, spentCents) {
  if (!(incomeCents > 0)) return null;
  return Math.round(((incomeCents - spentCents) / incomeCents) * 100);
}

/** Days left in a month counting today (1 on its last day); 0 for a month already over. */
export function daysLeftInMonth(monthKey, todayKey) {
  const [y, m] = monthKey.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (todayKey.slice(0, 7) > monthKey) return 0;
  if (todayKey.slice(0, 7) < monthKey) return last;
  return last - Number(todayKey.slice(8, 10)) + 1;
}

/**
 * Budget lines with what was spent against them, the largest spend first.
 * @param {{ cat: string, budget: number, spent: number }[]} lines  amounts in sen
 */
export function budgetLines(lines) {
  return lines.map((l) => ({ ...l, left: l.budget - l.spent, ratio: l.budget > 0 ? l.spent / l.budget : null, tone: budgetTone(l.spent, l.budget) }))
    .sort((a, b) => b.spent - a.spent || a.cat.localeCompare(b.cat));
}
