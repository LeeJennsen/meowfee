// domain/pets/sets — complete looks (an accessory and an outfit that go together) and the
// limited-time holiday sets. Pure: the screen passes the catalogue, what you own and the
// seasons on today. The server (services/pets.py buy_set) charges and checks the same way.

export const SET_DISCOUNT = 0.85;

/**
 * Where a set stands for you.
 * @param {string} key
 * @param {{ name: string, acc: string, outfit: string, season?: string[] }} set
 * @param {{ price: (cat: string, key: string) => number|null, owns: (cat: string, key: string) => boolean, on: Set<string>|string[] }} ctx
 * @returns {{ key, name, acc, outfit, limited: boolean, inSeason: boolean, owned: boolean, cost: number, full: number, available: boolean, show: boolean }}
 *   cost: coins for the pieces you don't have yet (at the set's discount); full: the whole set's price;
 *   available: can be bought now; show: worth listing (holiday sets only in season, or once yours)
 */
export function setStatus(key, set, { price, owns, on }) {
  const today = on instanceof Set ? on : new Set(on || []);
  const limited = !!set.season?.length, inSeason = !limited || set.season.some((s) => today.has(s));
  const pieces = [["acc", set.acc], ["outfit", set.outfit]];
  const missing = pieces.filter(([c, k]) => !owns(c, k));
  const sum = (xs) => xs.reduce((t, [c, k]) => t + (price(c, k) || 0), 0);
  const owned = missing.length === 0;
  return {
    key, name: set.name, acc: set.acc, outfit: set.outfit, limited, inSeason, owned,
    cost: Math.round(sum(missing) * SET_DISCOUNT), full: Math.round(sum(pieces) * SET_DISCOUNT),
    available: !owned && inSeason, show: inSeason || owned || missing.length < pieces.length,
  };
}

/** The sets to show, holiday ones first while they're on, then by price. */
export function listSets(sets, ctx) {
  return Object.entries(sets || {}).map(([k, s]) => setStatus(k, s, ctx)).filter((s) => s.show)
    .sort((a, b) => Number(b.limited && b.inSeason) - Number(a.limited && a.inSeason) || a.full - b.full);
}

/** The set whose two pieces these are, if any (so trying both on offers the set). */
export const setFor = (sets, acc, outfit) => Object.entries(sets || {}).find(([, s]) => s.acc === acc && s.outfit === outfit)?.[0] || null;
