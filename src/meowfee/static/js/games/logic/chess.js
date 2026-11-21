// games/logic/chess — the full game of chess, pure (no DOM): legal moves with check,
// castling, en passant and promotion; checkmate, stalemate, the 50-move rule, threefold
// repetition and insufficient material; and a bot at three levels.
//
// Squares are 0..63 with 0 = a8, 7 = h8, 56 = a1, 63 = h1. Pieces are letters, upper case
// for White (PNBRQK), lower case for Black; the board travels as a 64-character string with
// "." for an empty square. A move is { from, to, promo? } (promo: "q" | "r" | "b" | "n").
// The seat that moves first in a round plays White (state.white).

const START = "rnbqkbnrpppppppp................................PPPPPPPPRNBQKBNR";
const CK = 1, CQ = 2, Ck = 4, Cq = 8; // castling rights: White king/queen side, Black king/queen side
const KN = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KG = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const isW = (p) => p !== "." && p === p.toUpperCase();
const isB = (p) => p !== "." && p === p.toLowerCase();
const own = (p, w) => (w ? isW(p) : isB(p));
const FILES = "abcdefgh";
export const sqName = (i) => FILES[i % 8] + (8 - Math.floor(i / 8));
export const sqIndex = (name) => FILES.indexOf(name[0]) + (8 - Number(name[1])) * 8;

// ── positions (internal: board as an array) ────────────────────────────────
// pos = { b: [64], w: bool (White to move), castle: bitmask, ep: square | -1, half, full }
const posOf = (s) => ({ b: s.b.split(""), w: s.side === "w", castle: s.castle, ep: s.ep, half: s.half, full: s.full });

/** Is square `sq` attacked by White (byW) / Black? */
export function attacked(b, sq, byW) {
  const r = sq >> 3, c = sq & 7;
  const at = (rr, cc) => (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 ? b[rr * 8 + cc] : null);
  const P = byW ? "P" : "p", N = byW ? "N" : "n", K = byW ? "K" : "k";
  const pr = byW ? r + 1 : r - 1;
  if (at(pr, c - 1) === P || at(pr, c + 1) === P) return true;
  for (const [dr, dc] of KN) if (at(r + dr, c + dc) === N) return true;
  for (const [dr, dc] of KG) if (at(r + dr, c + dc) === K) return true;
  const BQ = byW ? "BQ" : "bq", RQ = byW ? "RQ" : "rq";
  for (const [dirs, set] of [[DIAG, BQ], [ORTH, RQ]]) {
    for (const [dr, dc] of dirs) {
      let rr = r + dr, cc = c + dc;
      while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
        const p = b[rr * 8 + cc];
        if (p !== ".") { if (p === set[0] || p === set[1]) return true; break; }
        rr += dr; cc += dc;
      }
    }
  }
  return false;
}
const kingSq = (b, w) => b.indexOf(w ? "K" : "k");
const checked = (pos) => attacked(pos.b, kingSq(pos.b, pos.w), !pos.w);

function pseudo(pos, capturesOnly = false) {
  const { b, w } = pos, out = [];
  const add = (from, to, flag) => {
    const p = b[from];
    if ((p === "P" && to < 8) || (p === "p" && to >= 56)) for (const promo of "qrbn") out.push({ from, to, promo, flag });
    else out.push({ from, to, flag });
  };
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (p === "." || !own(p, w)) continue;
    const r = i >> 3, c = i & 7, t = p.toLowerCase();
    if (t === "p") {
      const d = w ? -1 : 1, r1 = r + d;
      if (r1 < 0 || r1 > 7) continue;
      if (!capturesOnly || r1 === 0 || r1 === 7) {
        if (b[r1 * 8 + c] === ".") {
          add(i, r1 * 8 + c);
          const startRow = w ? 6 : 1, r2 = r + 2 * d;
          if (!capturesOnly && r === startRow && b[r2 * 8 + c] === ".") out.push({ from: i, to: r2 * 8 + c, flag: "double" });
        }
      }
      for (const dc of [-1, 1]) {
        const cc = c + dc; if (cc < 0 || cc > 7) continue;
        const to = r1 * 8 + cc, q = b[to];
        if (q !== "." && !own(q, w)) add(i, to);
        else if (to === pos.ep) out.push({ from: i, to, flag: "ep" });
      }
    } else if (t === "n" || t === "k") {
      for (const [dr, dc] of t === "n" ? KN : KG) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || rr > 7 || cc < 0 || cc > 7) continue;
        const to = rr * 8 + cc, q = b[to];
        if (q === ".") { if (!capturesOnly) out.push({ from: i, to }); }
        else if (!own(q, w)) out.push({ from: i, to });
      }
      if (t === "k" && !capturesOnly) {
        // castling: rights kept, squares between empty, king not in, through or into check
        const home = w ? 60 : 4, them = !w;
        if (i === home && !attacked(b, home, them)) {
          const [ks, qs] = w ? [CK, CQ] : [Ck, Cq];
          if (pos.castle & ks && b[home + 1] === "." && b[home + 2] === "." && b[home + 3] === (w ? "R" : "r")
            && !attacked(b, home + 1, them) && !attacked(b, home + 2, them)) out.push({ from: i, to: home + 2, flag: "castle" });
          if (pos.castle & qs && b[home - 1] === "." && b[home - 2] === "." && b[home - 3] === "." && b[home - 4] === (w ? "R" : "r")
            && !attacked(b, home - 1, them) && !attacked(b, home - 2, them)) out.push({ from: i, to: home - 2, flag: "castle" });
        }
      }
    } else {
      const dirs = t === "b" ? DIAG : t === "r" ? ORTH : [...DIAG, ...ORTH];
      for (const [dr, dc] of dirs) {
        let rr = r + dr, cc = c + dc;
        while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
          const to = rr * 8 + cc, q = b[to];
          if (q === ".") { if (!capturesOnly) out.push({ from: i, to }); }
          else { if (!own(q, w)) out.push({ from: i, to }); break; }
          rr += dr; cc += dc;
        }
      }
    }
  }
  return out;
}

const CORNER = { 63: CK, 56: CQ, 7: Ck, 0: Cq };
function make(pos, m) {
  const b = pos.b.slice(), p = b[m.from], captured = b[m.to];
  b[m.to] = p; b[m.from] = ".";
  let ep = -1, castle = pos.castle;
  if (m.flag === "ep") b[m.to + (pos.w ? 8 : -8)] = ".";
  else if (m.flag === "double") ep = (m.from + m.to) >> 1;
  else if (m.flag === "castle") {
    if (m.to > m.from) { b[m.from + 1] = b[m.from + 3]; b[m.from + 3] = "."; }
    else { b[m.from - 1] = b[m.from - 4]; b[m.from - 4] = "."; }
  }
  if (m.promo) b[m.to] = pos.w ? m.promo.toUpperCase() : m.promo;
  if (p === "K") castle &= ~(CK | CQ);
  if (p === "k") castle &= ~(Ck | Cq);
  if (CORNER[m.from]) castle &= ~CORNER[m.from];
  if (CORNER[m.to]) castle &= ~CORNER[m.to];
  const pawnOrCapture = p === "P" || p === "p" || captured !== "." || m.flag === "ep";
  return { b, w: !pos.w, castle, ep, half: pawnOrCapture ? 0 : pos.half + 1, full: pos.full + (pos.w ? 0 : 1) };
}

function legal(pos, capturesOnly = false) {
  const out = [];
  for (const m of pseudo(pos, capturesOnly)) {
    const n = make(pos, m);
    if (!attacked(n.b, kingSq(n.b, pos.w), !pos.w)) out.push(m);
  }
  return out;
}

/** Count leaf nodes `depth` plies deep (move generator check). */
export function perft(pos, depth) {
  if (depth === 0) return 1;
  const ms = legal(pos);
  if (depth === 1) return ms.length;
  let n = 0;
  for (const m of ms) n += perft(make(pos, m), depth - 1);
  return n;
}

/** A position from FEN (for tests and puzzles). */
export function fromFen(fen, white = 0) {
  const [board, side, cas, ep, half = "0", full = "1"] = fen.trim().split(/\s+/);
  let b = "";
  for (const ch of board.replace(/\//g, "")) b += /\d/.test(ch) ? ".".repeat(Number(ch)) : ch;
  const castle = (cas.includes("K") ? CK : 0) | (cas.includes("Q") ? CQ : 0) | (cas.includes("k") ? Ck : 0) | (cas.includes("q") ? Cq : 0);
  const s = { b, side, castle, ep: ep === "-" ? -1 : sqIndex(ep), half: Number(half), full: Number(full), white, moves: [], last: null, history: [], end: null };
  s.history = [key(s)];
  return s;
}
export const internal = posOf;

// ── the game state (what travels between phones) ───────────────────────────
const key = (s) => `${s.b}${s.side}${s.castle}${s.ep}`;
export function init(n = 2, first = 0) {
  const s = { b: START, side: "w", castle: CK | CQ | Ck | Cq, ep: -1, half: 0, full: 1, white: first, moves: [], last: null, history: [], end: null };
  s.history = [key(s)];
  return s;
}
export const seatOf = (s, side) => (side === "w" ? s.white : 1 - s.white);
export const sideOf = (s, seat) => (seat === s.white ? "w" : "b");
export const turn = (s) => (result(s) ? null : seatOf(s, s.side));
export const pieceAt = (s, i) => (s.b[i] === "." ? null : s.b[i]);
export const inCheck = (s) => checked(posOf(s));
/** Every legal move in this position (each promotion choice is its own move). */
export const legalMoves = (s) => legal(posOf(s)).map(({ from, to, promo, flag }) => (promo ? { from, to, promo, flag } : { from, to, flag }));

function san(pos, m, all) {
  const p = pos.b[m.from], t = p.toLowerCase();
  let out;
  if (m.flag === "castle") out = m.to > m.from ? "O-O" : "O-O-O";
  else {
    const cap = pos.b[m.to] !== "." || m.flag === "ep";
    if (t === "p") out = (cap ? FILES[m.from & 7] + "x" : "") + sqName(m.to) + (m.promo ? "=" + m.promo.toUpperCase() : "");
    else {
      const twins = all.filter((o) => o.to === m.to && o.from !== m.from && pos.b[o.from] === p);
      let dis = "";
      if (twins.length) {
        if (!twins.some((o) => (o.from & 7) === (m.from & 7))) dis = FILES[m.from & 7];
        else if (!twins.some((o) => o.from >> 3 === m.from >> 3)) dis = String(8 - (m.from >> 3));
        else dis = sqName(m.from);
      }
      out = t.toUpperCase() + dis + (cap ? "x" : "") + sqName(m.to);
    }
  }
  const n = make(pos, m);
  if (checked(n)) out += legal(n).length ? "+" : "#";
  return out;
}

function insufficient(b) {
  const rest = [];
  for (let i = 0; i < 64; i++) { const p = b[i]; if (p !== "." && p !== "K" && p !== "k") rest.push([p.toLowerCase(), i]); }
  if (!rest.length) return true;
  if (rest.length === 1 && (rest[0][0] === "b" || rest[0][0] === "n")) return true;
  // bishops only, all on the same colour
  if (rest.every(([t]) => t === "b")) { const col = (i) => ((i >> 3) + (i & 7)) % 2; return rest.every(([, i]) => col(i) === col(rest[0][1])); }
  return false;
}

export function apply(s, mv, seat) {
  if (!mv || seat !== turn(s)) return null;
  const from = Number(mv.from), to = Number(mv.to);
  const pos = posOf(s), all = legal(pos);
  const cands = all.filter((m) => m.from === from && m.to === to);
  if (!cands.length) return null;
  const want = String(mv.promo || "q").toLowerCase();
  const m = cands.length > 1 ? cands.find((c) => c.promo === want) : cands[0];
  if (!m) return null;
  const note = san(pos, m, all);
  const n = make(pos, m);
  const captured = m.flag === "ep" ? (pos.w ? "p" : "P") : s.b[to] !== "." ? s.b[to] : null;
  const next = {
    b: n.b.join(""), side: n.w ? "w" : "b", castle: n.castle, ep: n.ep, half: n.half, full: n.full, white: s.white,
    moves: [...s.moves, note], last: { from, to, captured }, history: [], end: null,
  };
  const k = key(next);
  next.history = n.half === 0 ? [k] : [...s.history, k];   // repetition can't cross a pawn move or capture
  // how the game ended (if it did), worked out once here
  const replies = legal(n).length;
  if (!replies) next.end = checked(n) ? { winner: seatOf(s, s.side), reason: "checkmate" } : { winner: null, reason: "stalemate" };
  else if (insufficient(n.b)) next.end = { winner: null, reason: "insufficient" };
  else if (n.half >= 100) next.end = { winner: null, reason: "fifty" };
  else if (next.history.filter((x) => x === k).length >= 3) next.end = { winner: null, reason: "repetition" };
  return next;
}

const REASON = { checkmate: "Checkmate", stalemate: "Stalemate: a draw", insufficient: "Draw: not enough pieces left to mate", fifty: "Draw by the 50-move rule", repetition: "Draw by threefold repetition" };
export const reasonText = (r) => REASON[r] || "";
export function result(s) {
  if (!s.end) return null;
  return s.end.winner == null ? { winner: null, reason: s.end.reason, text: REASON[s.end.reason] } : { winner: s.end.winner, reason: s.end.reason };
}

// ── the bot ────────────────────────────────────────────────────────────────
const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
// Piece-square tables from White's side (index 0 = a8), the "simplified evaluation" set.
const PST = {
  p: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  n: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  b: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  r: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  k: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
};
/** Material + position, from the side to move's point of view. */
function evaluate(pos) {
  let v = 0;
  const b = pos.b;
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (p === ".") continue;
    const t = p.toLowerCase();
    if (p === t) v -= VAL[t] + PST[t][(7 - (i >> 3)) * 8 + (i & 7)];
    else v += VAL[t] + PST[t][i];
  }
  return pos.w ? v : -v;
}
const MATE = 100000;
// Captures first, most valuable victim by least valuable attacker; promotions too.
function order(pos, ms) {
  const sc = (m) => {
    const victim = m.flag === "ep" ? 100 : VAL[pos.b[m.to].toLowerCase()] || 0;
    return (victim ? 10 * victim - VAL[pos.b[m.from].toLowerCase()] / 10 : 0) + (m.promo ? VAL[m.promo] : 0);
  };
  return ms.map((m) => [sc(m), m]).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
}

class Timeout extends Error {}
function searcher(deadline, qdepth) {
  let nodes = 0;
  const tick = () => { if (deadline && (++nodes & 1023) === 0 && Date.now() > deadline) throw new Timeout(); };
  function quiesce(pos, alpha, beta, d) {
    tick();
    const stand = evaluate(pos);
    if (d <= 0) return stand;
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    let best = stand;   // fail-soft, like negamax
    for (const m of order(pos, legal(pos, true))) {
      const v = -quiesce(make(pos, m), -beta, -alpha, d - 1);
      if (v >= beta) return v;
      if (v > best) best = v;
      if (v > alpha) alpha = v;
    }
    return best;
  }
  function negamax(pos, depth, alpha, beta, ply) {
    tick();
    const ms = legal(pos);
    if (!ms.length) return checked(pos) ? -MATE + ply : 0;
    if (pos.half >= 100) return 0;
    if (depth <= 0) return quiesce(pos, alpha, beta, qdepth);
    let best = -Infinity;
    for (const m of order(pos, ms)) {
      const v = -negamax(make(pos, m), depth - 1, -beta, -alpha, ply + 1);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }
  return { negamax };
}

function rootSearch(pos, depth, { deadline = 0, qdepth = 3, first = null, noise = 0 } = {}) {
  const s = searcher(deadline, qdepth);
  let ms = order(pos, legal(pos));
  if (first) ms = [first, ...ms.filter((m) => m.from !== first.from || m.to !== first.to || m.promo !== first.promo)];
  let best = null, bestV = -Infinity, alpha = -Infinity;
  for (const m of ms) {
    const v = -s.negamax(make(pos, m), depth - 1, -Infinity, -alpha, 1) + (noise ? Math.random() * noise : 0);
    if (v > bestV) { bestV = v; best = m; }
    if (v > alpha) alpha = v;
  }
  return { move: best, value: bestV };
}

/**
 * Easy: mostly random moves, grabbing a capture now and then. Medium: two plies plus a short
 * look at captures. Hard: deepens ply by ply (up to 5) within about 1.2 seconds.
 */
export function bot(s, seat, level = "medium", { budget = 1200 } = {}) {
  const pos = posOf(s);
  const ms = legal(pos);
  if (!ms.length) return null;
  const out = (m) => (m.promo ? { from: m.from, to: m.to, promo: m.promo } : { from: m.from, to: m.to });
  if (level === "easy") {
    const r = Math.random();
    if (r < 0.3) return out(rootSearch(pos, 1, { qdepth: 1, noise: 60 }).move);
    const caps = ms.filter((m) => pos.b[m.to] !== "." || m.flag === "ep");
    if (caps.length && r < 0.6) return out(caps[Math.floor(Math.random() * caps.length)]);
    return out(ms[Math.floor(Math.random() * ms.length)]);
  }
  if (level === "medium") return out(rootSearch(pos, 2, { qdepth: 2, noise: 15 }).move);
  const deadline = Date.now() + budget;
  let best = rootSearch(pos, 1, { qdepth: 2 });
  for (let d = 2; d <= 5; d++) {
    try {
      const r = rootSearch(pos, d, { deadline, qdepth: 4, first: best.move });
      best = r;
      if (Math.abs(r.value) > MATE - 100) break;   // a forced mate found
    } catch (e) { if (e instanceof Timeout) break; throw e; }
    if (Date.now() > deadline - budget / 3) break;    // the next ply wouldn't finish in time
  }
  return out(best.move);
}
