// games/logic/ai — game-tree search shared by the bots. Pure: no DOM, no app imports,
// so it runs (and is tested) under plain node.
//
// A game for search():
//   { moves(s) -> [move], apply(s, move) -> s, turn(s) -> seat, result(s) -> null | { winner },
//     evaluate(s, seat) -> number (bigger = better for seat) }
// turn() may give the same seat twice in a row (extra turns): this is minimax, not negamax.

export const WIN = 1e6;

/** The best move for `seat`, looking `depth` plies ahead (alpha-beta). */
export function bestMove(state, seat, depth, game, { noise = 0, rng = Math.random, order } = {}) {
  let moves = game.moves(state);
  if (!moves.length) return null;
  if (order) moves = order(state, moves);
  let best = [], bestV = -Infinity;
  for (const mv of moves) {
    const v = search(game, game.apply(state, mv), depth - 1, -Infinity, Infinity, seat) + (noise ? (rng() - 0.5) * noise : 0);
    if (v > bestV + 1e-9) { bestV = v; best = [mv]; }
    else if (Math.abs(v - bestV) <= 1e-9) best.push(mv);
  }
  return best[Math.floor(rng() * best.length)];
}

export function search(game, s, depth, alpha, beta, seat) {
  const r = game.result(s);
  if (r) return r.winner == null ? 0 : r.winner === seat ? WIN + depth : -WIN - depth;
  if (depth <= 0) return game.evaluate(s, seat);
  const moves = game.moves(s);
  if (!moves.length) return game.evaluate(s, seat);
  const max = game.turn(s) === seat;
  let v = max ? -Infinity : Infinity;
  for (const mv of moves) {
    const c = search(game, game.apply(s, mv), depth - 1, alpha, beta, seat);
    if (max) { if (c > v) v = c; if (v > alpha) alpha = v; }
    else { if (c < v) v = c; if (v < beta) beta = v; }
    if (alpha >= beta) break;
  }
  return v;
}

/** Pick from a list at random. */
export const pick = (list, rng = Math.random) => list[Math.floor(rng() * list.length)];

/**
 * The usual level recipe: easy plays at random part of the time and shallow otherwise,
 * medium searches a little, hard searches deep. depths: { easy, medium, hard }.
 */
export function levelMove(state, seat, level, game, depths, { randomness = { easy: 0.45, medium: 0.1, hard: 0 }, order } = {}) {
  const moves = game.moves(state);
  if (!moves.length) return null;
  if (Math.random() < (randomness[level] ?? 0)) return pick(moves);
  return bestMove(state, seat, depths[level] ?? 2, game, { order, noise: level === "hard" ? 0 : level === "medium" ? 0.5 : 2 });
}

/** A seeded random number generator (mulberry32), for repeatable boards. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Shuffle a copy of a list. */
export function shuffle(list, r = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
