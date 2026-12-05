// domain/finance/defaults — smart defaults for a new transaction: the wallet you usually use
// at this time of day, and your most frequent categories (with recent use counting more).

const SLOTS = [[5, "morning"], [11, "midday"], [15, "afternoon"], [18, "evening"], [22, "night"]];
/** Morning / midday / afternoon / evening / night for an hour 0–23. */
export function slotOf(hour) {
  let s = "night";
  for (const [h, name] of SLOTS) if (hour >= h) s = name;
  return hour < 5 ? "night" : s;
}

/**
 * @param {{ wallet?: any, category?: string, date: string, hour?: number|null, type?: string }[]} history  newest first
 * @param {{ hour: number, type?: string, top?: number }} now  hour 0–23 in local time
 * @returns {{ wallet: any, categories: string[] }}
 */
export function smartDefaults(history, { hour, type = "expense", top = 6 }) {
  const slot = slotOf(hour);
  const walletScore = new Map(), catScore = new Map();
  history.filter((t) => (t.type || "expense") === type).slice(0, 400).forEach((t, i) => {
    const recency = 1 / (1 + i / 50);   // the newest entries count about twice as much as ones 50 back
    if (t.wallet != null) {
      const sameSlot = t.hour != null && slotOf(t.hour) === slot ? 3 : 1;
      walletScore.set(t.wallet, (walletScore.get(t.wallet) || 0) + recency * sameSlot);
    }
    if (t.category) catScore.set(t.category, (catScore.get(t.category) || 0) + recency);
  });
  const best = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  return { wallet: best(walletScore)[0] ?? null, categories: best(catScore).slice(0, top) };
}

/** Past notes that start with (or contain) what's typed, most used first, for autocomplete. */
export function noteSuggestions(history, typed, limit = 5) {
  const q = String(typed || "").trim().toLowerCase();
  if (!q) return [];
  const count = new Map();
  for (const t of history) {
    const n = String(t.note || "").trim();
    if (n && n.toLowerCase().includes(q)) count.set(n, (count.get(n) || 0) + (n.toLowerCase().startsWith(q) ? 2 : 1));
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([n]) => n);
}
