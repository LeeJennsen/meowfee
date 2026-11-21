// games/logic/checkers — English draughts on 8×8. Pieces: 0/1 = men of seat 0/1, 2/3 = kings.
// Seat 0 starts at the bottom (rows 5–7) and moves up; seat 1 at the top moves down. Only dark
// squares ((row + col) odd) are used. Captures are compulsory and a multi-jump is ONE move:
// { path: [from, sq, sq, …] }. Reaching the far row crowns a man and ends the move. Pure.
import { levelMove } from "./ai.js";

export const QUIET_LIMIT = 80;   // 40 moves each without a capture or a crowning: a draw
export const owner = (p) => (p === null ? null : p % 2);
export const isKing = (p) => p !== null && p >= 2;
const crownRow = (seat) => (seat === 0 ? 0 : 7);
const ALL = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const dirsOf = (p) => (isKing(p) ? ALL : p % 2 === 0 ? ALL.slice(0, 2) : ALL.slice(2));
export const dark = (i) => (((i >> 3) + (i & 7)) & 1) === 1;

export function init(n, first = 0) {
  const b = Array(64).fill(null);
  for (let i = 0; i < 64; i++) if (dark(i)) { const r = i >> 3; if (r <= 2) b[i] = 1; else if (r >= 5) b[i] = 0; }
  return { b, turn: first, quiet: 0 };
}

function jumpsFrom(b, sq, p, path, out) {
  const r = sq >> 3, c = sq & 7;
  let any = false;
  for (const [dr, dc] of dirsOf(p)) {
    const tr = r + 2 * dr, tc = c + 2 * dc;
    if (tr < 0 || tr > 7 || tc < 0 || tc > 7) continue;
    const mid = (r + dr) * 8 + c + dc, to = tr * 8 + tc;
    if (b[mid] === null || owner(b[mid]) === owner(p) || b[to] !== null) continue;
    any = true;
    const nb = [...b]; nb[sq] = null; nb[mid] = null;
    const crowned = !isKing(p) && tr === crownRow(owner(p));
    nb[to] = crowned ? p + 2 : p;
    if (crowned) out.push([...path, to]);
    else jumpsFrom(nb, to, nb[to], [...path, to], out);
  }
  if (!any && path.length > 1) out.push(path);
}

const cache = new WeakMap();
/** Every legal move for the side to move (captures only, when there are any). */
export function moves(s) {
  if (cache.has(s)) return cache.get(s);
  const seat = s.turn, jumps = [], steps = [];
  for (let i = 0; i < 64; i++) {
    const p = s.b[i];
    if (p === null || owner(p) !== seat) continue;
    jumpsFrom(s.b, i, p, [i], jumps);
    if (jumps.length) continue;
    const r = i >> 3, c = i & 7;
    for (const [dr, dc] of dirsOf(p)) {
      const tr = r + dr, tc = c + dc;
      if (tr >= 0 && tr <= 7 && tc >= 0 && tc <= 7 && s.b[tr * 8 + tc] === null) steps.push([i, tr * 8 + tc]);
    }
  }
  const out = (jumps.length ? jumps : steps).map((path) => ({ path }));
  cache.set(s, out);
  return out;
}

function play(s, path) {
  const b = [...s.b];
  let p = b[path[0]], captured = false, crowned = false;
  b[path[0]] = null;
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1], t = path[k];
    if (Math.abs((t >> 3) - (a >> 3)) === 2) { b[(a + t) / 2] = null; captured = true; }
  }
  const end = path[path.length - 1];
  if (!isKing(p) && end >> 3 === crownRow(owner(p))) { p += 2; crowned = true; }
  b[end] = p;
  return { b, turn: 1 - s.turn, quiet: captured || crowned ? 0 : s.quiet + 1 };
}

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
export function apply(s, mv, seat) {
  if (seat !== s.turn || result(s) || !mv || !Array.isArray(mv.path)) return null;
  const legal = moves(s).find((m) => same(m.path, mv.path));
  return legal ? play(s, legal.path) : null;
}

export function result(s) {
  if (!moves(s).length) return { winner: 1 - s.turn };
  if (s.quiet >= QUIET_LIMIT) return { winner: null };
  return null;
}
export const turn = (s) => (result(s) ? null : s.turn);

export function evaluate(s, seat) {
  let v = 0;
  for (let i = 0; i < 64; i++) {
    const p = s.b[i];
    if (p === null) continue;
    const r = i >> 3, c = i & 7;
    let x = isKing(p) ? 170 : 100 + (owner(p) === 0 ? 7 - r : r) * 5;
    if (c >= 2 && c <= 5 && r >= 2 && r <= 5) x += 4;          // the centre
    if (!isKing(p) && r === (owner(p) === 0 ? 7 : 0)) x += 6;  // the back row guards against kings
    v += owner(p) === seat ? x : -x;
  }
  return v;
}
// captures first: alpha-beta prunes far more
const order = (s, ms) => [...ms].sort((a, b) => b.path.length - a.path.length);
const game = { moves, apply: (s, m) => play(s, m.path), turn: (s) => s.turn, result, evaluate };
export const bot = (s, seat, level) => levelMove(s, seat, level, game, { easy: 1, medium: 4, hard: 6 }, { randomness: { easy: 0.5, medium: 0.05, hard: 0 }, order });
