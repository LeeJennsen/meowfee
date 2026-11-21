// games/logic/congkak — the Malaysian mancala. 16 holes in a ring (counter-clockwise =
// rising index): 0–6 are seat 0's houses, 7 its store (rumah); 8–14 seat 1's houses, 15
// its store. Seven seeds in every house to begin. Pure.
//
// A turn: pick up one of your houses and sow one seed into each hole along the ring,
// skipping your opponent's store.
//   - last seed in your store: go again
//   - last seed in a house that already had seeds: pick them all up and keep sowing
//   - last seed in an empty house on your side: capture it and the house opposite
//   - last seed in an empty house on their side: your turn ends
// The game ends when the player to move has no seeds in their houses; the seeds still on
// the board go to their owners' stores. Most seeds wins.
import { bestMove, pick } from "./ai.js";

export const HOUSES = 7, SEEDS = 7, RING = 16;
export const store = (seat) => seat * 8 + 7;
export const houseIdx = (seat, h) => seat * 8 + h;
export const opposite = (i) => 14 - i;
const ownerOf = (i) => (i < 8 ? 0 : 1);
const MAX_RELAYS = 60;

export const init = (n, first = 0) => ({ b: Array.from({ length: RING }, (_, i) => (i % 8 === 7 ? 0 : SEEDS)), turn: first, over: false, last: null });
const sideEmpty = (b, seat) => b.slice(seat * 8, seat * 8 + 7).every((v) => v === 0);
export const turn = (s) => (s.over ? null : s.turn);
export const moves = (s) => (s.over ? [] : Array.from({ length: HOUSES }, (_, h) => h).filter((h) => s.b[houseIdx(s.turn, h)] > 0));

export function apply(s, h, seat) {
  if (s.over || seat !== s.turn || !Number.isInteger(h) || h < 0 || h >= HOUSES) return null;
  const b = [...s.b];
  let pos = houseIdx(seat, h);
  if (!b[pos]) return null;
  const skip = store(1 - seat), mine = store(seat);
  let hand = b[pos]; b[pos] = 0;
  let relays = 0, extra = false, captured = 0;
  for (;;) {
    while (hand > 0) { pos = (pos + 1) % RING; if (pos === skip) continue; b[pos]++; hand--; }
    if (pos === mine) { extra = true; break; }
    if (b[pos] > 1 && relays < MAX_RELAYS) { relays++; hand = b[pos]; b[pos] = 0; continue; }
    if (b[pos] === 1 && ownerOf(pos) === seat) {
      captured = b[pos] + b[opposite(pos)];
      b[mine] += captured; b[pos] = 0; b[opposite(pos)] = 0;
    }
    break;
  }
  let next = extra ? seat : 1 - seat;
  let over = false;
  if (sideEmpty(b, next) || (sideEmpty(b, 0) && sideEmpty(b, 1))) {
    over = true;
    for (const p of [0, 1]) for (let k = 0; k < HOUSES; k++) { b[store(p)] += b[houseIdx(p, k)]; b[houseIdx(p, k)] = 0; }
    next = seat;
  }
  return { b, turn: next, over, last: { seat, h, end: pos, extra, captured, relays } };
}
export function result(s) {
  if (!s.over) return null;
  const a = s.b[store(0)], c = s.b[store(1)];
  return { winner: a === c ? null : a > c ? 0 : 1 };
}
export const evaluate = (s, seat) => s.b[store(seat)] - s.b[store(1 - seat)] + 0.1 * (s.b.slice(seat * 8, seat * 8 + 7).reduce((x, y) => x + y, 0) - s.b.slice((1 - seat) * 8, (1 - seat) * 8 + 7).reduce((x, y) => x + y, 0));
const game = { moves, apply: (s, m) => apply(s, m, s.turn), turn: (s) => s.turn, result, evaluate };

// Easy: any house. Medium: the move that banks the most right now (a free turn counts).
// Hard: looks four moves ahead.
export function bot(s, seat, level, rand = Math.random) {
  const ms = moves(s);
  if (!ms.length) return null;
  if (level === "easy") return pick(ms, rand);
  if (level === "medium") {
    let best = [], bv = -Infinity;
    for (const m of ms) { const n = apply(s, m, seat); const v = evaluate(n, seat) + (n.turn === seat && !n.over ? 3 : 0); if (v > bv) { bv = v; best = [m]; } else if (v === bv) best.push(m); }
    return pick(best, rand);
  }
  return bestMove(s, seat, 4, game, { rng: rand });
}
