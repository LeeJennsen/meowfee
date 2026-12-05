// @ts-check
// domain/pets/visit — whose pets you can visit (your partner's and accepted friends'), in what
// order, which one a link opens, and what you may do there. Pure: the server says who's visitable.

/** @typedef {{ user_id: number, owner: string, relation: "partner" | "friend", mood?: string }} Visitable */

/** Partner first, then friends by name (case-insensitive), each person once. */
export function visitOrder(/** @type {Visitable[]} */ list) {
  const seen = new Set();
  const once = (list || []).filter((x) => x && !seen.has(x.user_id) && seen.add(x.user_id));
  const name = (x) => (x.owner || "").toLowerCase();
  return [...once.filter((x) => x.relation === "partner"), ...once.filter((x) => x.relation !== "partner").sort((a, b) => (name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0))];
}

/** The pet to open: the one asked for (#/pet/visit/<id>) if it's visitable, else the first. */
export function pickVisit(/** @type {Visitable[]} */ list, /** @type {unknown} */ want) {
  const id = Number(want);
  return list.find((x) => x.user_id === id) || list[0] || null;
}

/** Saying hi and sending treats work for every visitable pet; sending your own pet over to
 *  stay is a partner thing (the guest in a room is the partner's pet). */
export const canSendOver = (/** @type {Visitable | null} */ x) => x?.relation === "partner";

export const MOOD_WORD = Object.freeze({ happy: "😊 Happy", okay: "🙂 Okay", low: "🥺 Needs love" });
export const moodWord = (/** @type {string} */ m) => MOOD_WORD[/** @type {keyof typeof MOOD_WORD} */ (m)] || m || "";
