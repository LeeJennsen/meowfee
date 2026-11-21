// games/board — checkers, reversi, five in a row and dots and boxes, as match definitions
// (see games/match.js). Logic lives in games/logic/*.
import { h } from "../core.js";
import * as CK from "./logic/checkers.js";
import * as RV from "./logic/reversi.js";
import * as GO from "./logic/gomoku.js";
import * as DB from "./logic/dots.js";

// Boards are drawn from the viewer's side: on your own phone seat 1 sees the board turned round.
const flipped = (ctx) => ctx.mode !== "local" && ctx.me === 1;

// ── checkers ───────────────────────────────────────────────────────────────
// The squares tapped so far for the move being built (kept for the board it was built on).
let ckPick = { s: null, path: [] };
export const checkers = {
  key: "checkers", name: "Checkers",
  rules: [
    "Pieces move one square diagonally forward, on the dark squares only.",
    "Jump over an opponent's piece next to you, onto the empty square behind, to capture it.",
    "Captures are compulsory: if you can jump, you must. Keep jumping while you can — it's all one move.",
    "Reach the far row and your piece is crowned a king: kings move and jump backwards too. Being crowned ends the move.",
    "Take all their pieces, or leave them without a move, to win. 40 moves each with no capture or crowning is a draw.",
    "Tap a piece, then tap where it goes (for a multi-jump, tap each landing square in turn).",
  ],
  init: CK.init, turn: CK.turn, apply: CK.apply, result: CK.result, bot: CK.bot,
  botDelay: 500,
  seatBadge: (i) => h("span.bd-badge.ck" + i),
  view(s, ctx) {
    if (ckPick.s !== s) ckPick = { s, path: [] };
    const legal = ctx.canMove ? CK.moves(s) : [];
    const path = ckPick.path;
    const fits = legal.filter((m) => path.every((x, k) => m.path[k] === x));
    const targets = new Set(path.length ? fits.filter((m) => m.path.length > path.length).map((m) => m.path[path.length]) : []);
    const movable = new Set(legal.map((m) => m.path[0]));
    const lastPath = ctx.last?.move?.path || [];
    const tap = (i) => {
      if (!ctx.canMove) return;
      if (targets.has(i)) {
        const next = [...path, i];
        const done = legal.find((m) => m.path.length === next.length && m.path.every((x, k) => x === next[k]));
        if (done) { ckPick = { s: null, path: [] }; ctx.move({ path: next }); return; }
        ckPick.path = next;
      } else if (movable.has(i)) ckPick.path = path[0] === i && path.length === 1 ? [] : [i];
      else ckPick.path = [];
      ctx.redraw();
    };
    const flip = flipped(ctx);
    const cells = [];
    for (let k = 0; k < 64; k++) {
      const i = flip ? 63 - k : k;
      if (!CK.dark(i)) { cells.push(h("div.ck-sq.light")); continue; }
      const p = s.b[i];
      const cls = [
        "ck-sq", "dark",
        path.includes(i) ? "sel" : "", targets.has(i) ? "target" : "",
        !path.length && movable.has(i) ? "can" : "", lastPath.includes(i) ? "last" : "",
      ].filter(Boolean).join(".");
      cells.push(h(`button.${cls}`, {
        type: "button", onclick: () => tap(i),
        "aria-label": `square ${"abcdefgh"[i & 7]}${8 - (i >> 3)}${p === null ? "" : `, ${CK.owner(p) === 0 ? "light" : "dark"} ${CK.isKing(p) ? "king" : "piece"}`}`,
      }, p === null ? null : h(`span.ck-pc.ck${CK.owner(p)}${CK.isKing(p) ? ".king" : ""}`, CK.isKing(p) ? "♛" : "")));
    }
    const left = [0, 1].map((seat) => s.b.filter((p) => p !== null && CK.owner(p) === seat).length);
    return h("div.bd-wrap",
      h("div.ck-board", { role: "grid", "aria-label": "Checkers board" }, cells),
      h("p.center.muted", h("small", `${ctx.nameOf(0)}: ${left[0]} pieces · ${ctx.nameOf(1)}: ${left[1]} pieces`,
        legal.length && legal[0].path.length > 1 && Math.abs((legal[0].path[1] >> 3) - (legal[0].path[0] >> 3)) === 2 ? " · you must capture" : "")));
  },
};

// ── reversi ────────────────────────────────────────────────────────────────
let rvPrev = null;
export const reversi = {
  key: "reversi", name: "Reversi",
  rules: [
    "Place a disc so that it traps a straight line (across, down or diagonal) of the other colour between it and one of yours.",
    "Every trapped disc flips to your colour. A move has to flip at least one disc.",
    "No move? Your turn is skipped. When neither of you can move, the game ends.",
    "Most discs on the board wins. Corners can never be flipped — they're gold.",
  ],
  init: RV.init, turn: RV.turn, apply: RV.apply, result: RV.result, bot: RV.bot,
  botDelay: 600,
  seatBadge: (i) => h("span.bd-badge.rv" + i),
  statusText(s, { me, mode, nameOf }) {
    if (s.done || s.passed === null || s.passed === undefined) return null;
    const local = mode === "local";
    const a = local || s.passed !== me ? `${nameOf(s.passed)} has no move` : "You have no move";
    const z = local || s.turn !== me ? `${nameOf(s.turn)} goes again` : "your turn again";
    return `${a}: ${z}`;
  },
  view(s, ctx) {
    const hints = new Set(ctx.canMove ? RV.legal(s.b, s.turn) : []);
    const prev = rvPrev && rvPrev.length === 64 ? rvPrev : s.b;
    rvPrev = s.b;
    const lastI = ctx.last?.move;
    const cells = s.b.map((v, i) => h("button.rv-sq" + (hints.has(i) ? ".hint" : "") + (lastI === i ? ".last" : ""), {
      type: "button", disabled: !hints.has(i), onclick: () => ctx.move(i),
      "aria-label": `${"abcdefgh"[i & 7]}${8 - (i >> 3)}${v === null ? "" : v === 0 ? ", first player's disc" : ", second player's disc"}`,
    }, v === null ? null : h(`span.rv-disc.rv${v}${prev[i] !== null && prev[i] !== v ? ".flip" : prev[i] === null && lastI === i ? ".place" : ""}`)));
    return h("div.bd-wrap",
      h("div.rv-board", { role: "grid", "aria-label": "Reversi board" }, cells),
      h("div.rv-count", [0, 1].map((seat) => h("span", h("span.bd-badge.rv" + seat), `${ctx.nameOf(seat)} `, h("b", String(RV.count(s.b, seat)))))));
  },
};

// ── five in a row ──────────────────────────────────────────────────────────
export const gomoku = {
  key: "gomoku", name: "Five in a row",
  rules: [
    "Take turns placing a stone on any empty point of the 15×15 board.",
    "Five (or more) of your stones in an unbroken line — across, down or diagonal — wins.",
    "Watch for open threes and fours: a line of four with both ends open can't be stopped.",
    "If the board fills up first, it's a draw.",
  ],
  init: GO.init, turn: GO.turn, apply: GO.apply, result: GO.result, bot: GO.bot,
  botDelay: 450,
  seatBadge: (i) => h("span.bd-badge.go" + i),
  view(s, ctx) {
    const line = new Set(s.win?.line || []);
    const cells = s.b.map((v, i) => h("button.go-pt" + (v !== null ? ".taken" : "") + (s.last === i ? ".last" : "") + (line.has(i) ? ".win" : ""), {
      type: "button", disabled: !ctx.canMove || v !== null, onclick: () => ctx.move(i),
      "aria-label": `row ${Math.floor(i / GO.N) + 1}, column ${(i % GO.N) + 1}${v === null ? "" : v === 0 ? ", black" : ", white"}`,
    }, v === null ? null : h(`span.go-st.go${v}`)));
    return h("div.go-scroll", h("div.go-board", { role: "grid", "aria-label": "Five in a row board" }, cells));
  },
};

// ── dots and boxes ─────────────────────────────────────────────────────────
export const dots = {
  key: "dots", name: "Dots and boxes",
  rules: [
    "Take turns drawing a line between two neighbouring dots.",
    "Draw the fourth side of a box and it's yours — and you go again.",
    "Careful: drawing a box's third side hands it to the other player.",
    "When every line is drawn, the most boxes wins.",
  ],
  init: DB.init, turn: DB.turn, apply: DB.apply, result: DB.result, bot: DB.bot,
  botDelay: 450,
  seatBadge: (i) => h("span.bd-badge.db" + i),
  view(s, ctx) {
    const last = ctx.last?.move;
    const edge = (i, dir) => h(`button.db-e.${dir}` + (s.e[i] !== null ? `.on.o${s.e[i]}` : "") + (last === i ? ".last" : ""), {
      type: "button", disabled: !ctx.canMove || s.e[i] !== null, onclick: () => ctx.move(i),
      "aria-label": `${dir === "h" ? "horizontal" : "vertical"} line ${i + 1}${s.e[i] !== null ? ", drawn" : ""}`,
    }, h("span"));
    const cells = [];
    for (let R = 0; R < 9; R++) for (let C = 0; C < 9; C++) {
      const r = R >> 1, c = C >> 1;
      if (R % 2 === 0 && C % 2 === 0) cells.push(h("span.db-dot"));
      else if (R % 2 === 0) cells.push(edge(r * 4 + c, "h"));
      else if (C % 2 === 0) cells.push(edge(20 + r * 5 + c, "v"));
      else { const k = r * 4 + c, o = s.box[k]; cells.push(h("span.db-box" + (o !== null ? `.o${o}` : ""), o === null ? "" : ctx.nameOf(o).slice(0, 1).toUpperCase())); }
    }
    return h("div.bd-wrap",
      h("div.db-board", { role: "grid", "aria-label": "Dots and boxes" }, cells),
      h("div.rv-count", [0, 1].map((seat) => h("span", h("span.bd-badge.db" + seat), `${ctx.nameOf(seat)} `, h("b", String(s.score[seat]))))));
  },
};
