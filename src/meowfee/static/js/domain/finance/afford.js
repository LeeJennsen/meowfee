// domain/finance/afford — "Can I afford it?": the verdict from the daily pace before and after
// the purchase and what you usually spend a day, and whether the account it's paid from would
// dip below zero before money comes in.

/**
 * @param {{ afterFree: import("../money.js").Money, afterDaily: import("../money.js").Money,
 *   beforeDaily: import("../money.js").Money, usual: import("../money.js").Money|null }} p
 * @returns {"yes"|"maybe"|"no-ish"|"no"}
 */
export function affordVerdict({ afterFree, afterDaily, beforeDaily, usual }) {
  if (afterFree.cents < 0) return "no";
  if (usual == null) return afterDaily.cents >= beforeDaily.cents * 0.6 ? "yes" : "maybe";
  if (afterDaily.cents >= usual.cents) return "yes";
  return afterDaily.cents >= usual.cents * 0.6 ? "maybe" : "no-ish";
}

/**
 * The lowest point of an account's projected balance (before `until`, or over the whole
 * projection when no payday is known), after paying `cost` now. null when it stays at or above zero.
 * @param {{ pts: [string, number][] }} projection  balances in the account's own currency
 */
export function accountDip(projection, cost, until, hasPayday) {
  const pts = projection.pts.filter(([d]) => !hasPayday || d < until);
  const lowest = (pts.length ? pts : projection.pts).reduce((lo, p) => (p[1] < lo[1] ? p : lo));
  const bal = lowest[1] - cost;
  return bal < 0 ? { date: lowest[0], balance: bal } : null;
}
