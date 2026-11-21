// games/logic/dots — dots and boxes: 4×4 boxes on 5×5 dots, 40 edges.
// Edges 0–19 are horizontal (row r 0–4, col c 0–3: r*4+c); 20–39 vertical (row r 0–3,
// col c 0–4: 20 + r*5 + c). Closing a box scores it and you go again. Pure.
export const BOXES = 4, EDGES = 40;
export const boxEdges = (k) => { const r = k >> 2, c = k & 3; return [r * 4 + c, (r + 1) * 4 + c, 20 + r * 5 + c, 20 + r * 5 + c + 1]; };
const EDGE_BOXES = Array.from({ length: EDGES }, () => []);
for (let k = 0; k < 16; k++) for (const e of boxEdges(k)) EDGE_BOXES[e].push(k);
export const boxesOf = (e) => EDGE_BOXES[e];

export const init = (n, first = 0) => ({ e: Array(EDGES).fill(null), box: Array(16).fill(null), turn: first, score: [0, 0] });
const sides = (s, k) => boxEdges(k).filter((e) => s.e[e] !== null).length;

function play(s, i) {
  const seat = s.turn, e = [...s.e]; e[i] = seat;
  const box = [...s.box], score = [...s.score];
  let closed = 0;
  for (const k of EDGE_BOXES[i]) if (box[k] === null && boxEdges(k).every((x) => e[x] !== null)) { box[k] = seat; score[seat]++; closed++; }
  return { e, box, score, turn: closed ? seat : 1 - seat };
}
export function apply(s, i, seat) {
  if (seat !== s.turn || result(s) || !Number.isInteger(i) || i < 0 || i >= EDGES || s.e[i] !== null) return null;
  return play(s, i);
}
export function result(s) {
  if (s.e.some((x) => x === null)) return null;
  return { winner: s.score[0] === s.score[1] ? null : s.score[0] > s.score[1] ? 0 : 1 };
}
export const turn = (s) => (result(s) ? null : s.turn);
export const moves = (s) => s.e.flatMap((x, i) => (x === null ? [i] : []));

const completes = (s, i) => EDGE_BOXES[i].some((k) => sides(s, k) === 3);
const gives = (s, i) => EDGE_BOXES[i].some((k) => sides(s, k) === 2);   // leaves a box on 3 sides
/** How many boxes the opponent collects if we draw i and they greedily take everything. */
function giveaway(s, i) {
  let t = play(s, i);
  const them = t.turn, before = t.score[them];
  while (t.turn === them && !result(t)) {
    const take = moves(t).find((j) => completes(t, j));
    if (take === undefined) break;
    t = play(t, take);
  }
  return t.score[them] - before;
}
export function bot(s, seat, level, rand = Math.random) {
  const all = moves(s);
  if (!all.length) return null;
  const any = (l) => l[Math.floor(rand() * l.length)];
  const take = all.filter((i) => completes(s, i));
  const safe = all.filter((i) => !completes(s, i) && !gives(s, i));
  if (level === "easy") return take.length && rand() < 0.6 ? any(take) : any(all);
  if (level === "hard" && all.length <= 9) return bestEnd(s, seat);   // the endgame: search it out
  if (take.length) return any(take);
  if (safe.length) return any(safe);
  if (level === "medium") return any(all);
  // no safe edge left: give away the smallest chain
  let best = all[0], fewest = Infinity;
  for (const i of all) { const g = giveaway(s, i); if (g < fewest) { fewest = g; best = i; } }
  return best;
}
// Exhaustive search on the last few edges (margin-aware: winning by more is better).
function bestEnd(s, seat) {
  let best = null, bestV = -Infinity;
  for (const i of moves(s)) {
    const t = play(s, i);
    const v = endValue(t, seat, -Infinity, Infinity);
    if (v > bestV) { bestV = v; best = i; }
  }
  return best;
}
function endValue(s, seat, a, b) {
  if (result(s)) return s.score[seat] - s.score[1 - seat];
  const max = s.turn === seat;
  let v = max ? -Infinity : Infinity;
  for (const i of moves(s)) {
    const c = endValue(play(s, i), seat, a, b);
    if (max) { v = Math.max(v, c); a = Math.max(a, v); } else { v = Math.min(v, c); b = Math.min(b, v); }
    if (a >= b) break;
  }
  return v;
}
