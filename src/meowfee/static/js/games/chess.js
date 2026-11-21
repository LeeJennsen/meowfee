// games/chess — chess as a match definition (see games/match.js). The rules engine and
// the bot are in games/logic/chess.js; this file draws the board and takes taps.
import { h, clear } from "../core.js";
import * as C from "./logic/chess.js";

// Text-style glyphs (U+FE0E keeps phones from drawing them as emoji); colour comes from CSS.
const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const glyph = (p) => GLYPH[p.toLowerCase()] + "︎";
const NAMES = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
const START_COUNT = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };

// What each side has taken: the starting set minus what is still on the board.
function taken(s) {
  const left = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const ch of s.b) if (ch !== "." && ch.toLowerCase() !== "k") left[ch === ch.toUpperCase() ? "w" : "b"][ch.toLowerCase()]++;
  const lost = (side) => Object.keys(START_COUNT).flatMap((t) => Array(Math.max(0, START_COUNT[t] - left[side][t])).fill(t));
  const score = (side) => Object.keys(VALUE).reduce((a, t) => a + VALUE[t] * left[side][t], 0);
  return { byWhite: lost("b"), byBlack: lost("w"), lead: score("w") - score("b") };
}

export const chess = {
  key: "chess", name: "Chess", icon: "♟️", tagline: "With a bot to learn on",
  rules: [
    "White moves first; in a rematch the colours swap. Tap a piece, then one of the dotted squares.",
    "Win by checkmate: the king is attacked and has no way out.",
    "Castling: move the king two squares towards a rook that hasn't moved, if the squares between are empty and the king isn't in, passing through or landing in check.",
    "En passant: a pawn that just moved two squares can be taken by a pawn beside it, as if it had moved one.",
    "A pawn reaching the far side becomes a queen, rook, bishop or knight: you choose.",
    "Draws: stalemate (no legal move but not in check), the same position three times, 50 moves each without a capture or pawn move, or too few pieces left to mate.",
  ],
  init: C.init, turn: C.turn, apply: C.apply, result: C.result, bot: C.bot,
  botDelay: 300,
  seatName: (seat) => `Player ${seat + 1}`,
  statusText(s, { me, mode, nameOf }) {
    if (C.result(s) || !C.inCheck(s)) return null;
    const t = C.turn(s);
    if (mode === "local") return `${nameOf(t)} (${s.side === "w" ? "White" : "Black"}): check!`;
    return t === me ? "Check! Your move" : `${nameOf(t)} is in check`;
  },
  view(s, ctx) {
    const box = h("div.chess");
    // Selection and the promotion picker live here, between taps; a new position draws afresh.
    let sel = null, promo = null;
    const legal = ctx.over ? [] : C.legalMoves(s);
    const mySide = ctx.mode === "local" ? s.side : C.sideOf(s, ctx.me);
    const flip = ctx.mode !== "local" && mySide === "b";
    const check = !ctx.over && C.inCheck(s) ? s.b.indexOf(s.side === "w" ? "K" : "k") : -1;
    const r = ctx.result;
    const mine = (p) => p && (p === p.toUpperCase() ? "w" : "b") === s.side;
    const color = (p) => (p === p.toUpperCase() ? "w" : "b");
    const t = taken(s);

    const tap = (i) => {
      if (!ctx.canMove) return;
      const p = C.pieceAt(s, i);
      if (sel !== null) {
        const to = legal.filter((m) => m.from === sel && m.to === i);
        if (to.length > 1) { promo = { from: sel, to: i }; paint(); return; }
        if (to.length === 1) { const m = to[0]; sel = null; ctx.move({ from: m.from, to: m.to }); return; }
      }
      sel = mine(p) && sel !== i && legal.some((m) => m.from === i) ? i : null;
      promo = null;
      paint();
    };

    const capRow = (list, side, lead) => h("div.chess-caps", h("span.chess-cap-list", list.map((x) => h(`span.cp.${side}`, glyph(x)))), lead > 0 ? h("small", `+${lead}`) : null);

    function paint() {
      const targets = new Set(sel === null ? [] : legal.filter((m) => m.from === sel).map((m) => m.to));
      const order = Array.from({ length: 64 }, (_, k) => (flip ? 63 - k : k));
      const board = h("div.chess-board", { role: "grid", "aria-label": "Chess board" }, order.map((i) => {
        const p = C.pieceAt(s, i), row = i >> 3, col = i & 7;
        const cls = [((row + col) % 2 ? "dk" : "lt"), sel === i ? "sel" : "", targets.has(i) ? (p ? "cap" : "dot") : "",
          ctx.last && (ctx.last.move?.from === i || ctx.last.move?.to === i) ? "last" : "", check === i ? "check" : "",
          ctx.canMove && mine(p) ? "own" : ""].filter(Boolean).join(".");
        const showFile = flip ? row === 0 : row === 7, showRank = flip ? col === 7 : col === 0;
        return h(`button.sq.${cls}`, { type: "button", "aria-label": `${C.sqName(i)}${p ? `, ${color(p) === "w" ? "white" : "black"} ${NAMES[p.toLowerCase()]}` : ""}`, onclick: () => tap(i) },
          p ? h(`span.pc.${color(p)}`, glyph(p)) : null,
          showFile ? h("i.cf", "abcdefgh"[col]) : null, showRank ? h("i.cr", String(8 - row)) : null);
      }));
      const picker = promo ? h("div.chess-promo", h("small", "Promote to"), ["q", "r", "b", "n"].map((x) => h("button", {
        type: "button", "aria-label": NAMES[x], onclick: () => { const m = promo; promo = null; sel = null; ctx.move({ from: m.from, to: m.to, promo: x }); },
      }, h(`span.pc.${s.side}`, glyph(x)))), h("button.chess-promo-x", { type: "button", "aria-label": "Cancel", onclick: () => { promo = null; paint(); } }, "✕")) : null;
      // top row: what the far side has taken; bottom row: yours
      const topSide = flip ? "w" : "b";
      const topCaps = topSide === "w" ? capRow(t.byWhite, "b", t.lead) : capRow(t.byBlack, "w", -t.lead);
      const botCaps = topSide === "w" ? capRow(t.byBlack, "w", -t.lead) : capRow(t.byWhite, "b", t.lead);
      const moves = [];
      for (let k = 0; k < s.moves.length; k += 2) moves.push(h("span", h("b", `${k / 2 + 1}.`), ` ${s.moves[k]}${s.moves[k + 1] ? ` ${s.moves[k + 1]}` : ""}`));
      clear(box).append(
        r ? h("p.chess-end", r.reason === "checkmate" ? "Checkmate!" : C.reasonText(r.reason)) : null,
        topCaps, board, picker, botCaps,
        h("p.chess-side.muted", h("small", ctx.mode === "local" ? `${s.side === "w" ? "White" : "Black"} to move` : `You play ${mySide === "w" ? "White" : "Black"}`)),
        moves.length ? h("div.chess-moves", { "aria-label": "Moves" }, moves.slice(-12)) : null);
      if (moves.length) requestAnimationFrame(() => { const ml = box.querySelector(".chess-moves"); if (ml) ml.scrollLeft = ml.scrollWidth; });
    }
    paint();
    return box;
  },
};
