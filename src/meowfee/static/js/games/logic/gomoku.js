// games/logic/gomoku — five in a row on 15×15 (five or more wins; a full board is a draw).
// The winning line is worked out when the stone is placed. Pure.
export const N = 15;
export const init = (n, first = 0) => ({ b: Array(N * N).fill(null), turn: first, last: null, win: null, count: 0 });
const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
const inside = (r, c) => r >= 0 && r < N && c >= 0 && c < N;

/** The line of five-or-more through i for `seat`, or null. */
export function lineAt(b, i, seat) {
  const r = i / N | 0, c = i % N;
  for (const [dr, dc] of DIRS) {
    const cells = [i];
    for (const sgn of [1, -1]) {
      let rr = r + dr * sgn, cc = c + dc * sgn;
      while (inside(rr, cc) && b[rr * N + cc] === seat) { cells.push(rr * N + cc); rr += dr * sgn; cc += dc * sgn; }
    }
    if (cells.length >= 5) return cells.sort((a, z) => a - z);
  }
  return null;
}
export function apply(s, i, seat) {
  if (seat !== s.turn || result(s) || !Number.isInteger(i) || i < 0 || i >= N * N || s.b[i] !== null) return null;
  const b = [...s.b]; b[i] = seat;
  const line = lineAt(b, i, seat);
  return { b, turn: 1 - seat, last: i, win: line ? { winner: seat, line } : null, count: s.count + 1 };
}
export function result(s) {
  if (s.win) return s.win;
  return s.count >= N * N ? { winner: null } : null;
}
export const turn = (s) => (result(s) ? null : s.turn);

// ── the bot: score each empty cell near the stones by the shapes it makes ──
// (consecutive stones through the cell, and how many ends stay open), for itself and to block.
function shape(b, i, seat) {
  const r = i / N | 0, c = i % N;
  let total = 0, fours = 0, threes = 0;
  for (const [dr, dc] of DIRS) {
    let len = 1, open = 0;
    for (const sgn of [1, -1]) {
      let rr = r + dr * sgn, cc = c + dc * sgn;
      while (inside(rr, cc) && b[rr * N + cc] === seat) { len++; rr += dr * sgn; cc += dc * sgn; }
      if (inside(rr, cc) && b[rr * N + cc] === null) open++;
    }
    if (len >= 5) total += 1e7;
    else if (len === 4) { total += open === 2 ? 1e5 : open === 1 ? 1e4 : 0; if (open) fours++; }
    else if (len === 3) { total += open === 2 ? 5e3 : open === 1 ? 400 : 0; if (open === 2) threes++; }
    else if (len === 2) total += open === 2 ? 150 : open === 1 ? 30 : 0;
    else total += open * 4;
  }
  if (fours >= 2 || (fours && threes)) total += 5e4;   // a double threat wins
  else if (threes >= 2) total += 2e4;
  return total;
}
export function candidates(s) {
  const out = [];
  if (!s.count) return [(N * N - 1) / 2];
  for (let i = 0; i < N * N; i++) {
    if (s.b[i] !== null) continue;
    const r = i / N | 0, c = i % N;
    let near = false;
    for (let dr = -2; dr <= 2 && !near; dr++) for (let dc = -2; dc <= 2; dc++) if (inside(r + dr, c + dc) && s.b[(r + dr) * N + c + dc] !== null) { near = true; break; }
    if (near) out.push(i);
  }
  return out;
}
export function ranked(s, seat) {
  return candidates(s).map((i) => ({ i, v: shape(s.b, i, seat) + 0.9 * shape(s.b, i, 1 - seat) + Math.random() })).sort((a, z) => z.v - a.v);
}
export function bot(s, seat, level, rand = Math.random) {
  const list = ranked(s, seat);
  if (!list.length) return null;
  // always take a win; always block an immediate five (all levels but easy sometimes misses)
  const win = list.find((x) => shape(s.b, x.i, seat) >= 1e7);
  if (win) return win.i;
  if (level === "easy") return list[Math.floor(rand() * Math.min(8, list.length))].i;
  if (level === "medium") return list[rand() < 0.75 ? 0 : Math.min(1, list.length - 1)].i;
  // hard: look one reply ahead over the best few candidates
  let best = list[0].i, bestV = -Infinity;
  for (const { i, v } of list.slice(0, 8)) {
    const b = [...s.b]; b[i] = seat;
    const next = { ...s, b, count: s.count + 1 };
    let reply = 0;
    for (const j of candidates(next).slice(0, 400)) { const t = shape(b, j, 1 - seat); if (t > reply) reply = t; }
    const val = v - 0.8 * reply;
    if (val > bestV) { bestV = val; best = i; }
  }
  return best;
}
