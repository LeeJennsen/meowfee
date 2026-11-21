// games/logic/battleship — "Sea battle": 8×8 waters each, fleet 4,3,3,2,2.
// Phase 1: both place their fleets at once (turn() is null). Phase 2: take turns firing;
// a hit lets you fire again, a miss passes the turn. Sink the whole enemy fleet to win. Pure.
import { pick } from "./ai.js";

export const N = 8;
export const FLEET = [4, 3, 3, 2, 2];
const SIZE = N * N;

export const init = (n, first = 0) => ({ ships: [null, null], shots: [[], []], turn: first, lastShot: null });
const placed = (s) => s.ships[0] !== null && s.ships[1] !== null;
export const phase = (s) => (placed(s) ? "battle" : "place");
export const turn = (s) => (result(s) || !placed(s) ? null : s.turn);
export function canAct(s, seat) {
  if (result(s)) return false;
  if (!placed(s)) return s.ships[seat] === null;
  return s.turn === seat;
}

/** The cells a ship {r, c, len, dir: "h"|"v"} covers, or null when it leaves the board. */
export function cellsOf({ r, c, len, dir }) {
  if (![r, c, len].every(Number.isInteger) || (dir !== "h" && dir !== "v")) return null;
  const out = [];
  for (let k = 0; k < len; k++) {
    const rr = dir === "v" ? r + k : r, cc = dir === "h" ? c + k : c;
    if (rr < 0 || rr >= N || cc < 0 || cc >= N) return null;
    out.push(rr * N + cc);
  }
  return out;
}
/** A full fleet: the right lengths, on the board, not overlapping. Returns ships with cells, or null. */
export function validFleet(list) {
  if (!Array.isArray(list) || list.length !== FLEET.length) return null;
  const lens = list.map((x) => x?.len).sort((a, b) => b - a);
  if (lens.join() !== [...FLEET].sort((a, b) => b - a).join()) return null;
  const used = new Set(), out = [];
  for (const sh of list) {
    const cells = cellsOf(sh);
    if (!cells || cells.some((i) => used.has(i))) return null;
    cells.forEach((i) => used.add(i));
    out.push({ r: sh.r, c: sh.c, len: sh.len, dir: sh.dir, cells });
  }
  return out;
}
/** Can this ship go here next to the ones already placed (no overlap, no touching)? */
export function fits(ships, sh) {
  const cells = cellsOf(sh);
  if (!cells) return false;
  const taken = new Set();
  for (const o of ships) for (const i of cellsOf(o) || []) {
    const r = Math.floor(i / N), c = i % N;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const rr = r + dr, cc = c + dc; if (rr >= 0 && rr < N && cc >= 0 && cc < N) taken.add(rr * N + cc); }
  }
  return cells.every((i) => !taken.has(i));
}
/** A random legal fleet (ships don't touch, which looks nicer). */
export function randomFleet(rand = Math.random) {
  for (let tries = 0; tries < 200; tries++) {
    const ships = [];
    let ok = true;
    for (const len of FLEET) {
      let done = false;
      for (let k = 0; k < 200 && !done; k++) {
        const sh = { r: Math.floor(rand() * N), c: Math.floor(rand() * N), len, dir: rand() < 0.5 ? "h" : "v" };
        if (fits(ships, sh)) { ships.push(sh); done = true; }
      }
      if (!done) { ok = false; break; }
    }
    if (ok) return ships;
  }
  return [{ r: 0, c: 0, len: 4, dir: "h" }, { r: 2, c: 0, len: 3, dir: "h" }, { r: 4, c: 0, len: 3, dir: "h" }, { r: 6, c: 0, len: 2, dir: "h" }, { r: 6, c: 4, len: 2, dir: "h" }];
}

export const isSunk = (ship, shots) => ship.cells.every((i) => shots.includes(i));
/** What `seat` knows about the enemy waters: hits, misses and sunk ships. */
export function intel(s, seat) {
  const enemy = s.ships[1 - seat] || [], shots = s.shots[seat];
  const shipAt = new Map();
  enemy.forEach((sh, k) => sh.cells.forEach((i) => shipAt.set(i, k)));
  const sunk = enemy.filter((sh) => isSunk(sh, shots));
  const sunkCells = new Set(sunk.flatMap((sh) => sh.cells));
  const hits = shots.filter((i) => shipAt.has(i));
  const misses = shots.filter((i) => !shipAt.has(i));
  return { hits, misses, sunk, sunkCells, openHits: hits.filter((i) => !sunkCells.has(i)), left: enemy.filter((sh) => !isSunk(sh, shots)).map((sh) => sh.len) };
}

export function apply(s, mv, seat) {
  if (!mv || !canAct(s, seat)) return null;
  if (!placed(s)) {
    if (!mv.place) return null;
    const fleet = validFleet(mv.place);
    if (!fleet) return null;
    const ships = [...s.ships]; ships[seat] = fleet;
    return { ...s, ships };
  }
  const i = mv.shot;
  if (!Number.isInteger(i) || i < 0 || i >= SIZE || s.shots[seat].includes(i)) return null;
  const shots = [...s.shots]; shots[seat] = [...shots[seat], i];
  const ship = s.ships[1 - seat].find((sh) => sh.cells.includes(i));
  const hit = !!ship, sunk = hit && isSunk(ship, shots[seat]) ? ship.len : 0;
  return { ...s, shots, turn: hit ? seat : 1 - seat, lastShot: { seat, i, hit, sunk } };
}
export function result(s) {
  if (!placed(s)) return null;
  for (const seat of [0, 1]) if (s.ships[1 - seat].every((sh) => isSunk(sh, s.shots[seat]))) return { winner: seat };
  return null;
}

// ── the bot ──
const neighbours = (i) => {
  const r = Math.floor(i / N), c = i % N, out = [];
  if (r > 0) out.push(i - N); if (r < N - 1) out.push(i + N); if (c > 0) out.push(i - 1); if (c < N - 1) out.push(i + 1);
  return out;
};
// Target mode: around open hits, along the line when two hits line up.
function targets(know, shot) {
  const open = know.openHits;
  if (!open.length) return [];
  const set = new Set(open);
  const lined = [];
  for (const a of open) for (const d of [1, N]) {
    if (!set.has(a + d) || (d === 1 && Math.floor(a / N) !== Math.floor((a + 1) / N))) continue;
    // extend both ends of the line through a and a+d
    let lo = a; while (set.has(lo - d) && (d === N || Math.floor((lo - 1) / N) === Math.floor(lo / N))) lo -= d;
    let hi = a + d; while (set.has(hi + d) && (d === N || Math.floor((hi + 1) / N) === Math.floor(hi / N))) hi += d;
    for (const e of [lo - d, hi + d]) {
      if (e < 0 || e >= SIZE || shot.has(e)) continue;
      if (d === 1 && Math.floor(e / N) !== Math.floor(lo / N)) continue;
      lined.push(e);
    }
  }
  if (lined.length) return lined;
  return [...new Set(open.flatMap(neighbours))].filter((i) => !shot.has(i));
}
// How many ways the ships still afloat could cover each cell (hits weigh a lot).
function density(know, shot) {
  const blocked = new Set([...know.misses, ...know.sunkCells]);
  const open = new Set(know.openHits);
  const score = Array(SIZE).fill(0);
  for (const len of know.left) for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) for (const dir of ["h", "v"]) {
    const cells = cellsOf({ r, c, len, dir });
    if (!cells || cells.some((i) => blocked.has(i))) continue;
    const covers = cells.filter((i) => open.has(i)).length;
    if (open.size && !covers) continue;
    const w = 1 + covers * 20;
    for (const i of cells) if (!shot.has(i)) score[i] += w;
  }
  return score;
}
export function bot(s, seat, level, rand = Math.random) {
  if (!placed(s) && s.ships[seat] === null) return { place: randomFleet(rand) };
  const shot = new Set(s.shots[seat]);
  const free = Array.from({ length: SIZE }, (_, i) => i).filter((i) => !shot.has(i));
  if (level === "easy") {
    const know = intel(s, seat);
    if (know.openHits.length && rand() < 0.35) { const t = targets(know, shot); if (t.length) return { shot: pick(t, rand) }; }
    return { shot: pick(free, rand) };
  }
  const know = intel(s, seat);
  if (level === "medium") {
    const t = targets(know, shot);
    if (t.length) return { shot: pick(t, rand) };
    return { shot: pick(free, rand) };
  }
  const score = density(know, shot);
  // hunting: only every other square (the smallest ship is 2 long), unless that's all gone
  const minLen = Math.min(...know.left);
  const parity = know.openHits.length ? free : free.filter((i) => (Math.floor(i / N) + (i % N)) % Math.max(2, minLen) === 0);
  const pool = (parity.length ? parity : free);
  let best = -1, bestCells = [];
  for (const i of pool) { if (score[i] > best) { best = score[i]; bestCells = [i]; } else if (score[i] === best) bestCells.push(i); }
  return { shot: pick(bestCells.length ? bestCells : free, rand) };
}
