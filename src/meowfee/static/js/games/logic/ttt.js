// games/logic/ttt — tic-tac-toe. Seats 0 (❌) and 1 (⭕). Pure.
import { levelMove } from "./ai.js";

export const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

export const init = (n, first = 0) => ({ b: Array(9).fill(null), turn: first });
export const turn = (s) => (result(s) ? null : s.turn);
export function apply(s, i, seat) {
  if (!Number.isInteger(i) || i < 0 || i > 8 || s.b[i] !== null || seat !== s.turn || result(s)) return null;
  const b = [...s.b]; b[i] = seat;
  return { b, turn: 1 - seat };
}
export function result(s) {
  for (const l of LINES) { const [a, b, c] = l; if (s.b[a] !== null && s.b[a] === s.b[b] && s.b[a] === s.b[c]) return { winner: s.b[a], line: l }; }
  return s.b.every((v) => v !== null) ? { winner: null } : null;
}
export const moves = (s) => s.b.flatMap((v, i) => (v === null ? [i] : []));
const game = {
  moves, apply: (s, m) => apply(s, m, s.turn), turn: (s) => s.turn, result,
  evaluate: (s, seat) => { let v = 0; for (const l of LINES) { const own = l.filter((i) => s.b[i] === seat).length, opp = l.filter((i) => s.b[i] === 1 - seat).length; if (!opp) v += own; if (!own) v -= opp; } return v; },
};
// Easy: often random. Medium: looks two moves ahead. Hard: perfect play (full minimax).
export const bot = (s, seat, level) => levelMove(s, seat, level, game, { easy: 1, medium: 2, hard: 9 }, { randomness: { easy: 0.55, medium: 0.15, hard: 0 } });
