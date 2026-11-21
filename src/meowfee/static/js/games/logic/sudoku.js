// games/logic/sudoku — generator and solver. A grid is 81 numbers, 0 = empty. Pure.
import { shuffle } from "./ai.js";

export const LEVELS = { easy: 40, medium: 32, hard: 26 };   // how many givens
const row = (i) => Math.floor(i / 9), col = (i) => i % 9, box = (i) => Math.floor(row(i) / 3) * 3 + Math.floor(col(i) / 3);
// The 20 cells that share a row, column or box with each cell.
export const PEERS = Array.from({ length: 81 }, (_, i) => {
  const p = [];
  for (let j = 0; j < 81; j++) if (j !== i && (row(j) === row(i) || col(j) === col(i) || box(j) === box(i))) p.push(j);
  return p;
});

/** Can `v` go at cell i (ignoring what's at i itself)? */
export const canPlace = (g, i, v) => PEERS[i].every((j) => g[j] !== v);

/** Count solutions up to `limit` (2 is enough to know a puzzle isn't unique). */
export function countSolutions(grid, limit = 2) {
  const g = [...grid];
  const rows = Array(9).fill(0), cols = Array(9).fill(0), boxes = Array(9).fill(0);
  for (let i = 0; i < 81; i++) if (g[i]) {
    const b = 1 << g[i];
    if ((rows[row(i)] | cols[col(i)] | boxes[box(i)]) & b) return 0;   // already broken
    rows[row(i)] |= b; cols[col(i)] |= b; boxes[box(i)] |= b;
  }
  let count = 0;
  const go = () => {
    // the empty cell with the fewest candidates
    let best = -1, bestMask = 0, bestN = 10;
    for (let i = 0; i < 81; i++) if (!g[i]) {
      const mask = ~(rows[row(i)] | cols[col(i)] | boxes[box(i)]) & 0x3fe;
      let n = 0; for (let m = mask; m; m &= m - 1) n++;
      if (n < bestN) { best = i; bestMask = mask; bestN = n; if (n <= 1) break; }
    }
    if (best < 0) { count++; return count >= limit; }
    if (!bestN) return false;
    for (let v = 1; v <= 9; v++) if (bestMask & (1 << v)) {
      const b = 1 << v;
      g[best] = v; rows[row(best)] |= b; cols[col(best)] |= b; boxes[box(best)] |= b;
      if (go()) return true;
      g[best] = 0; rows[row(best)] &= ~b; cols[col(best)] &= ~b; boxes[box(best)] &= ~b;
    }
    return false;
  };
  go();
  return count;
}

/** The solution of a puzzle (or null). */
export function solve(grid) {
  const g = [...grid];
  const go = () => {
    const i = g.indexOf(0);
    if (i < 0) return true;
    for (let v = 1; v <= 9; v++) if (canPlace(g, i, v)) { g[i] = v; if (go()) return true; g[i] = 0; }
    return false;
  };
  return go() ? g : null;
}

/** A full random solved grid. */
export function fullGrid(r = Math.random) {
  const g = Array(81).fill(0);
  const go = (i) => {
    if (i === 81) return true;
    for (const v of shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9], r)) if (canPlace(g, i, v)) { g[i] = v; if (go(i + 1)) return true; }
    g[i] = 0;
    return false;
  };
  go(0);
  return g;
}

/** { puzzle, solution } with a unique solution and about LEVELS[level] givens. */
export function generate(level = "easy", r = Math.random) {
  const target = LEVELS[level] ?? LEVELS.easy;
  const solution = fullGrid(r);
  const puzzle = [...solution];
  let givens = 81;
  for (const i of shuffle([...Array(81).keys()], r)) {
    if (givens <= target) break;
    const keep = puzzle[i];
    puzzle[i] = 0;
    if (countSolutions(puzzle, 2) !== 1) puzzle[i] = keep; else givens--;
  }
  return { puzzle, solution, level };
}

/** Cells that clash with another cell (same number in a row, column or box). */
export function conflicts(g) {
  const bad = new Set();
  for (let i = 0; i < 81; i++) if (g[i]) for (const j of PEERS[i]) if (g[j] === g[i]) { bad.add(i); bad.add(j); }
  return bad;
}
export const isSolved = (g, solution) => g.every((v, i) => v === solution[i]);
