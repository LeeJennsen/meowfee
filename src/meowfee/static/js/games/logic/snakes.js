// games/logic/snakes — snakes and ladders on the classic 10×10 board, 2–4 players.
// Roll and move; land on a ladder's foot to climb, a snake's head to slide. You need the
// exact roll for 100 (too much bounces back). A 6 rolls again, up to three times. Pure.
export const SNAKES = { 16: 6, 47: 26, 49: 11, 56: 53, 62: 19, 64: 60, 87: 24, 93: 73, 95: 75, 98: 78 };
export const LADDERS = { 1: 38, 4: 14, 9: 31, 21: 42, 28: 84, 36: 44, 51: 67, 71: 91, 80: 100 };
export const GOAL = 100;

export const init = (n = 2, first = 0) => ({ pos: Array(n).fill(0), turn: first, sixes: 0, event: null });
export const turn = (s) => (result(s) ? null : s.turn);
export function apply(s, mv, seat) {
  const r = mv?.roll;
  if (seat !== s.turn || result(s) || !Number.isInteger(r) || r < 1 || r > 6) return null;
  const from = s.pos[seat];
  let to = from + r, kind = "move";
  if (to > GOAL) { to = 2 * GOAL - to; kind = "bounce"; }
  const landed = to;
  if (LADDERS[to]) { to = LADDERS[to]; kind = "ladder"; } else if (SNAKES[to]) { to = SNAKES[to]; kind = "snake"; }
  const pos = [...s.pos]; pos[seat] = to;
  const again = r === 6 && s.sixes < 2 && to !== GOAL;
  return { pos, turn: again ? seat : (seat + 1) % s.pos.length, sixes: again ? s.sixes + 1 : 0, event: { seat, roll: r, from, landed, to, kind, again } };
}
export function result(s) {
  const w = s.pos.indexOf(GOAL);
  return w >= 0 ? { winner: w } : null;
}
// Nothing to decide in snakes and ladders: every bot just rolls.
export const bot = (s, seat, level, rand = Math.random) => ({ roll: 1 + Math.floor(rand() * 6) });

/** Grid position (row from the top, column) of square n (1–100), snaking from the bottom left. */
export function cellOf(n) {
  const k = n - 1, fromBottom = Math.floor(k / 10), along = k % 10;
  return { r: 9 - fromBottom, c: fromBottom % 2 === 0 ? along : 9 - along };
}
export const squareAt = (r, c) => { const fb = 9 - r; return fb * 10 + (fb % 2 === 0 ? c + 1 : 10 - c); };
