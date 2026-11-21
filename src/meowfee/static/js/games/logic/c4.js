// games/logic/c4 — Connect Four on 7 columns × 6 rows (row 0 at the top). Pure.
import { levelMove } from "./ai.js";

export const COLS = 7, ROWS = 6;
export const init = (n, first = 0) => ({ b: Array(COLS * ROWS).fill(null), turn: first, lastCell: null });
export const turn = (s) => (result(s) ? null : s.turn);
export const dropRow = (b, col) => { for (let r = ROWS - 1; r >= 0; r--) if (b[r * COLS + col] === null) return r; return -1; };
export function apply(s, col, seat) {
  if (!Number.isInteger(col) || col < 0 || col >= COLS || seat !== s.turn || result(s)) return null;
  const r = dropRow(s.b, col);
  if (r < 0) return null;
  const b = [...s.b]; b[r * COLS + col] = seat;
  return { b, turn: 1 - seat, lastCell: r * COLS + col };
}
const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
export function result(s) {
  const at = (r, c) => (r >= 0 && r < ROWS && c >= 0 && c < COLS ? s.b[r * COLS + c] : null);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const v = at(r, c); if (v === null) continue;
    for (const [dr, dc] of DIRS) {
      const cells = [0, 1, 2, 3].map((k) => [r + dr * k, c + dc * k]);
      if (cells.every(([rr, cc]) => at(rr, cc) === v)) return { winner: v, line: cells.map(([rr, cc]) => rr * COLS + cc) };
    }
  }
  return s.b.every((v) => v !== null) ? { winner: null } : null;
}
export const moves = (s) => [3, 2, 4, 1, 5, 0, 6].filter((c) => s.b[c] === null);
// Score every window of four: more of your own and none of theirs is good; centre counts extra.
export function evaluate(s, seat) {
  let v = 0;
  for (let r = 0; r < ROWS; r++) if (s.b[r * COLS + 3] === seat) v += 3; else if (s.b[r * COLS + 3] === 1 - seat) v -= 3;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) for (const [dr, dc] of DIRS) {
    const er = r + dr * 3, ec = c + dc * 3;
    if (er < 0 || er >= ROWS || ec < 0 || ec >= COLS) continue;
    let own = 0, opp = 0;
    for (let k = 0; k < 4; k++) { const x = s.b[(r + dr * k) * COLS + c + dc * k]; if (x === seat) own++; else if (x !== null) opp++; }
    if (own && opp) continue;
    v += own === 3 ? 50 : own === 2 ? 6 : own;
    v -= opp === 3 ? 60 : opp === 2 ? 6 : opp;
  }
  return v;
}
const game = { moves, apply: (s, m) => apply(s, m, s.turn), turn: (s) => s.turn, result, evaluate };
// Depth-limited alpha-beta: easy 1 ply (plus random moves), medium 4, hard 7.
export const bot = (s, seat, level) => levelMove(s, seat, level, game, { easy: 1, medium: 4, hard: 7 }, { randomness: { easy: 0.4, medium: 0.05, hard: 0 } });
