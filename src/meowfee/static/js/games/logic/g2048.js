// games/logic/g2048 — 2048 on a 4×4 board (16 numbers, 0 = empty). Pure; randomness comes
// in through `r`.
export const SIZE = 4;
const LINES = {
  left: [...Array(4)].map((_, y) => [0, 1, 2, 3].map((x) => y * 4 + x)),
  right: [...Array(4)].map((_, y) => [3, 2, 1, 0].map((x) => y * 4 + x)),
  up: [...Array(4)].map((_, x) => [0, 1, 2, 3].map((y) => y * 4 + x)),
  down: [...Array(4)].map((_, x) => [3, 2, 1, 0].map((y) => y * 4 + x)),
};
export const DIRS = Object.keys(LINES);

/** Slide one line towards its start. Each tile merges at most once per move. */
export function slideLine(line) {
  const vals = line.filter(Boolean), out = [], merged = [];
  let score = 0;
  for (let i = 0; i < vals.length; i++) {
    if (i + 1 < vals.length && vals[i] === vals[i + 1]) { out.push(vals[i] * 2); score += vals[i] * 2; merged.push(out.length - 1); i++; }
    else out.push(vals[i]);
  }
  while (out.length < line.length) out.push(0);
  return { line: out, score, merged };
}

/** { board, score, moved, merged: [cell indices that merged] } */
export function move(board, dir) {
  const b = [...board];
  let score = 0, moved = false;
  const merged = [];
  for (const idx of LINES[dir]) {
    const r = slideLine(idx.map((i) => board[i]));
    idx.forEach((cell, k) => { if (b[cell] !== r.line[k]) moved = true; b[cell] = r.line[k]; });
    score += r.score;
    for (const k of r.merged) merged.push(idx[k]);
  }
  return { board: b, score, moved, merged };
}

/** Put a 2 (90%) or a 4 on a random empty cell. { board, at } (at = -1 when full). */
export function spawn(board, r = Math.random) {
  const empty = board.flatMap((v, i) => (v ? [] : [i]));
  if (!empty.length) return { board, at: -1 };
  const at = empty[Math.floor(r() * empty.length)];
  const b = [...board]; b[at] = r() < 0.9 ? 2 : 4;
  return { board: b, at };
}
export const newBoard = (r = Math.random) => spawn(spawn(Array(16).fill(0), r).board, r).board;
export const canMove = (board) => DIRS.some((d) => move(board, d).moved);
export const hasWon = (board, goal = 2048) => board.some((v) => v >= goal);
