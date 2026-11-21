// games/logic/reversi — Othello on 8×8. Seat `first` plays the dark discs and moves first.
// A move (a square index) must flip at least one line of the other colour. A side with no
// move passes automatically (turn() always names a side that can move); when neither can
// move the game ends and the most discs wins. Pure.
import { levelMove } from "./ai.js";

const D8 = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
export function flips(b, i, seat) {
  if (b[i] !== null) return [];
  const r = i >> 3, c = i & 7, out = [];
  for (const [dr, dc] of D8) {
    const line = [];
    let rr = r + dr, cc = c + dc;
    while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && b[rr * 8 + cc] === 1 - seat) { line.push(rr * 8 + cc); rr += dr; cc += dc; }
    if (line.length && rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && b[rr * 8 + cc] === seat) out.push(...line);
  }
  return out;
}
export const legal = (b, seat) => { const out = []; for (let i = 0; i < 64; i++) if (b[i] === null && flips(b, i, seat).length) out.push(i); return out; };
export const count = (b, seat) => b.filter((v) => v === seat).length;

export function init(n, first = 0) {
  const b = Array(64).fill(null);
  b[27] = b[36] = 1 - first; b[28] = b[35] = first;
  return { b, turn: first, passed: null, done: false, dark: first };
}
function play(s, i) {
  const seat = s.turn, f = flips(s.b, i, seat);
  const b = [...s.b]; b[i] = seat; for (const j of f) b[j] = seat;
  const other = 1 - seat;
  if (legal(b, other).length) return { ...s, b, turn: other, passed: null };
  if (legal(b, seat).length) return { ...s, b, turn: seat, passed: other };   // they can't move: pass
  return { ...s, b, done: true, passed: null };
}
export function apply(s, i, seat) {
  if (seat !== s.turn || s.done || !Number.isInteger(i) || i < 0 || i > 63 || !flips(s.b, i, seat).length) return null;
  return play(s, i);
}
export function result(s) {
  if (!s.done) return null;
  const a = count(s.b, 0), z = count(s.b, 1);
  return { winner: a === z ? null : a > z ? 0 : 1 };
}
export const turn = (s) => (s.done ? null : s.turn);
export const moves = (s) => (s.done ? [] : legal(s.b, s.turn));

const W = [
  100, -20, 10, 5, 5, 10, -20, 100,
  -20, -50, -2, -2, -2, -2, -50, -20,
  10, -2, 1, 1, 1, 1, -2, 10,
  5, -2, 1, 0, 0, 1, -2, 5,
  5, -2, 1, 0, 0, 1, -2, 5,
  10, -2, 1, 1, 1, 1, -2, 10,
  -20, -50, -2, -2, -2, -2, -50, -20,
  100, -20, 10, 5, 5, 10, -20, 100,
];
export function evaluate(s, seat) {
  let v = 0, empty = 0;
  for (let i = 0; i < 64; i++) { const x = s.b[i]; if (x === null) empty++; else v += x === seat ? W[i] : -W[i]; }
  const mob = legal(s.b, seat).length - legal(s.b, 1 - seat).length;
  v += mob * 6;
  if (empty < 12) v += (count(s.b, seat) - count(s.b, 1 - seat)) * 8;   // endgame: discs count
  return v;
}
const order = (s, ms) => [...ms].sort((a, b) => W[b] - W[a]);
const game = { moves, apply: (s, m) => play(s, m), turn: (s) => s.turn, result, evaluate };
export const bot = (s, seat, level) => levelMove(s, seat, level, game, { easy: 1, medium: 3, hard: 4 }, { randomness: { easy: 0.5, medium: 0.05, hard: 0 }, order });
