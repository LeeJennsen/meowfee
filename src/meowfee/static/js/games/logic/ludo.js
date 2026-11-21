// games/logic/ludo — 2 to 4 players, four tokens each. Pure.
//
// A token's progress: -1 in its base, 0–50 along the shared track (0 = its start square),
// 51–55 up its own home column, 56 home. Seat k starts at track square 13·k.
// A turn: roll ({roll}), then move a token ({token}). A 6 brings a token out and rolls again;
// three 6s in a row lose the turn. Landing on an opponent (not on a safe square) sends it
// back to base and earns another roll, as does bringing a token home. Exact roll to finish.
// No legal move: the turn passes.
import { pick } from "./ai.js";

export const TRACK = 52, HOME = 56, LAST_TRACK = 50;
export const startOf = (seat) => 13 * seat;
export const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);   // start squares and stars
export const COLORS = ["Red", "Green", "Yellow", "Blue"];

export const init = (n = 2, first = 0) => ({ n, tokens: Array.from({ length: n }, () => [-1, -1, -1, -1]), turn: first, phase: "roll", roll: null, sixes: 0, event: null });
export const turn = (s) => (result(s) ? null : s.turn);
/** The track square (0–51) of a token, or null when it isn't on the shared track. */
export const square = (seat, p) => (p >= 0 && p <= LAST_TRACK ? (startOf(seat) + p) % TRACK : null);

export function legal(s, seat, r) {
  return s.tokens[seat].map((p, i) => [p, i]).filter(([p]) => (p === -1 ? r === 6 : p + r <= HOME)).map(([, i]) => i);
}
const nextSeat = (s, seat) => (seat + 1) % s.n;

export function apply(s, mv, seat) {
  if (!mv || seat !== s.turn || result(s)) return null;
  if (s.phase === "roll") {
    const r = mv.roll;
    if (!Number.isInteger(r) || r < 1 || r > 6) return null;
    const sixes = r === 6 ? s.sixes + 1 : 0;
    if (sixes === 3) return { ...s, turn: nextSeat(s, seat), phase: "roll", roll: null, sixes: 0, event: { seat, roll: r, kind: "three-sixes" } };
    if (!legal(s, seat, r).length) {
      const again = r === 6;
      return { ...s, turn: again ? seat : nextSeat(s, seat), phase: "roll", roll: null, sixes: again ? sixes : 0, event: { seat, roll: r, kind: "stuck" } };
    }
    return { ...s, phase: "move", roll: r, sixes, event: { seat, roll: r, kind: "rolled" } };
  }
  const i = mv.token;
  if (!Number.isInteger(i) || !legal(s, seat, s.roll).includes(i)) return null;
  const tokens = s.tokens.map((t) => [...t]);
  const from = tokens[seat][i];
  const to = from === -1 ? 0 : from + s.roll;
  tokens[seat][i] = to;
  let captured = 0;
  const sq = square(seat, to);
  if (sq !== null && !SAFE.has(sq)) {
    for (let o = 0; o < s.n; o++) {
      if (o === seat) continue;
      tokens[o] = tokens[o].map((p) => { if (square(o, p) === sq) { captured++; return -1; } return p; });
    }
  }
  const home = to === HOME;
  const again = (s.roll === 6 || captured > 0 || home) && !tokens[seat].every((p) => p === HOME);
  return { ...s, tokens, turn: again ? seat : nextSeat(s, seat), phase: "roll", roll: null, sixes: s.roll === 6 && again ? s.sixes : 0,
    event: { seat, roll: s.roll, kind: from === -1 ? "out" : home ? "home" : captured ? "capture" : "move", token: i, from, to, captured } };
}
export function result(s) {
  const w = s.tokens.findIndex((t) => t.every((p) => p === HOME));
  return w >= 0 ? { winner: w } : null;
}

// Opponent tokens that could reach track square `sq` with one roll (1–6).
function threats(s, seat, sq, tokens = s.tokens) {
  if (sq === null || SAFE.has(sq)) return 0;
  let n = 0;
  for (let o = 0; o < s.n; o++) {
    if (o === seat) continue;
    for (const p of tokens[o]) {
      const at = square(o, p);
      if (at === null) { if (p === -1 && startOf(o) === sq) n += 0.5; continue; }
      const d = (sq - at + TRACK) % TRACK;
      if (d >= 1 && d <= 6 && p + d <= LAST_TRACK) n++;
    }
  }
  return n;
}
function score(s, seat, i) {
  const from = s.tokens[seat][i], n = apply(s, { token: i }, seat), to = n.tokens[seat][i];
  let v = (to - Math.max(from, 0)) * 1;
  if (from === -1) v += 25;
  if (n.event.captured) v += 50 * n.event.captured;
  if (to === HOME) v += 40;
  else if (to > LAST_TRACK) v += 15;                       // into the home column: safe
  const sqTo = square(seat, to), sqFrom = square(seat, from);
  if (sqTo !== null && SAFE.has(sqTo)) v += 12;
  v -= 14 * threats(n, seat, sqTo, n.tokens);
  v += 10 * threats(s, seat, sqFrom);                      // getting away from danger
  return v;
}
export function bot(s, seat, level, rand = Math.random) {
  if (s.phase === "roll") return { roll: 1 + Math.floor(rand() * 6) };
  const ok = legal(s, seat, s.roll);
  if (level === "easy" || ok.length === 1) return { token: pick(ok, rand) };
  if (level === "medium") {
    const prio = (i) => { const n = apply(s, { token: i }, seat); return (n.event.captured ? 100 : 0) + (n.event.kind === "home" ? 60 : 0) + (n.event.kind === "out" ? 40 : 0) + n.tokens[seat][i]; };
    let best = ok[0]; for (const i of ok) if (prio(i) > prio(best)) best = i;
    return { token: best };
  }
  let best = [], bv = -Infinity;
  for (const i of ok) { const v = score(s, seat, i); if (v > bv) { bv = v; best = [i]; } else if (v === bv) best.push(i); }
  return { token: pick(best, rand) };
}

// ── board geometry (15×15 grid) for the view ──
// The shared track, square 0 = Red's start, going clockwise.
export const TRACK_CELLS = (() => {
  const c = [];
  for (let x = 1; x <= 5; x++) c.push([6, x]);
  for (let y = 5; y >= 0; y--) c.push([y, 6]);
  c.push([0, 7], [0, 8]);
  for (let y = 1; y <= 5; y++) c.push([y, 8]);
  for (let x = 9; x <= 14; x++) c.push([6, x]);
  c.push([7, 14], [8, 14]);
  for (let x = 13; x >= 9; x--) c.push([8, x]);
  for (let y = 9; y <= 14; y++) c.push([y, 8]);
  c.push([14, 7], [14, 6]);
  for (let y = 13; y >= 9; y--) c.push([y, 6]);
  for (let x = 5; x >= 0; x--) c.push([8, x]);
  c.push([7, 0], [6, 0]);
  return c;
})();
export const HOME_CELLS = [
  [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
  [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
];
export const BASE_CELLS = [
  [[1.5, 1.5], [1.5, 3.5], [3.5, 1.5], [3.5, 3.5]],
  [[1.5, 10.5], [1.5, 12.5], [3.5, 10.5], [3.5, 12.5]],
  [[10.5, 10.5], [10.5, 12.5], [12.5, 10.5], [12.5, 12.5]],
  [[10.5, 1.5], [10.5, 3.5], [12.5, 1.5], [12.5, 3.5]],
];
export const FINISH_CELLS = [[7, 6.2], [6.2, 7], [7, 7.8], [7.8, 7]];
/** [row, col] (may be fractional) where token i of seat sits. */
export function cellOfToken(seat, p, i) {
  if (p === -1) return BASE_CELLS[seat][i];
  if (p === HOME) return FINISH_CELLS[seat];
  if (p > LAST_TRACK) return HOME_CELLS[seat][p - LAST_TRACK - 1];
  return TRACK_CELLS[square(seat, p)];
}
