// games/logic/memory — Memory duel: take turns turning two cards over. A pair stays yours
// and you go again; a miss passes the turn (the two cards stay up until the next flip, so
// everyone sees them). Most pairs wins. Pure; the deck is dealt in init().
import { shuffle } from "./ai.js";

export function deal(faces, pairs = 8, r = Math.random) {
  const pick = shuffle(faces, r).slice(0, pairs);
  return shuffle([...pick, ...pick], r);
}
export const init = (n, first = 0, faces = null, r = Math.random) => {
  const cards = deal(faces || DEFAULT_FACES, 8, r);
  return { cards, owner: cards.map(() => null), open: [], turn: first, pairs: [0, 0], seen: [] };
};
export const DEFAULT_FACES = ["🐱", "🐶", "🦊", "🐼", "🐸", "🦄", "🐙", "🦋", "🍓", "🍩", "🌵", "🌈", "⭐", "🎈", "🍉", "🐝"];
export const turn = (s) => (result(s) ? null : s.turn);
const missed = (s) => s.open.length === 2 && s.cards[s.open[0]] !== s.cards[s.open[1]];
export function apply(s, i, seat) {
  if (seat !== s.turn || result(s) || !Number.isInteger(i) || i < 0 || i >= s.cards.length) return null;
  let open = missed(s) || s.open.length === 2 ? [] : s.open;
  if (s.owner[i] !== null || open.includes(i)) return null;
  open = [...open, i];
  const seen = s.seen.includes(i) ? s.seen : [...s.seen, i];
  if (open.length < 2) return { ...s, open, seen };
  const [a, b] = open;
  if (s.cards[a] === s.cards[b]) {
    const owner = [...s.owner]; owner[a] = owner[b] = seat;
    const pairs = [...s.pairs]; pairs[seat]++;
    return { ...s, owner, pairs, open, seen };        // a pair: go again
  }
  return { ...s, open, seen, turn: 1 - seat };       // a miss: their turn (cards stay up)
}
export function result(s) {
  if (s.owner.some((o) => o === null)) return null;
  return { winner: s.pairs[0] === s.pairs[1] ? null : s.pairs[0] > s.pairs[1] ? 0 : 1 };
}
/** True when card i shows its face right now. */
export const faceUp = (s, i) => s.owner[i] !== null || s.open.includes(i);

// The bot remembers cards it has seen: Hard all of them, Medium most, Easy a few.
const MEMORY = { easy: 0.25, medium: 0.65, hard: 1 };
export function bot(s, seat, level, r = Math.random) {
  const keep = MEMORY[level] ?? 0.65;
  const fresh = missed(s) || s.open.length === 2;
  const open = fresh ? [] : s.open;
  const free = s.cards.map((_, i) => i).filter((i) => s.owner[i] === null && !open.includes(i));
  const known = s.seen.filter((i) => s.owner[i] === null && !open.includes(i) && r() < keep);
  const unseen = free.filter((i) => !s.seen.includes(i));
  const any = (list) => list[Math.floor(r() * list.length)];
  if (open.length === 1) {
    const match = known.find((i) => s.cards[i] === s.cards[open[0]]);
    if (match !== undefined) return match;
    return any(unseen.length ? unseen : free);
  }
  for (const i of known) { const j = known.find((k) => k !== i && s.cards[k] === s.cards[i]); if (j !== undefined) return i; }
  return any(unseen.length ? unseen : free);
}
