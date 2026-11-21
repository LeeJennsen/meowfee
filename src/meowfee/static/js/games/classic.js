// games/classic — tic-tac-toe, Connect Four, rock paper scissors and Guess my word,
// as match definitions (see games/match.js). Logic lives in games/logic/*.
import { h, toast } from "../core.js";
import { grid } from "./match.js";
import * as T from "./logic/ttt.js";
import * as C from "./logic/c4.js";
import * as R from "./logic/rps.js";
import * as W from "./logic/hangman.js";

// ── tic-tac-toe ────────────────────────────────────────────────────────────
const MARK = ["❌", "⭕"];
export const ttt = {
  key: "ttt", name: "Tic-tac-toe",
  rules: ["Take turns putting your mark (❌ or ⭕) in an empty square.", "Three in a row — across, down or diagonal — wins.", "A full board with no line is a draw.", "Whoever went second starts the rematch."],
  init: T.init, turn: T.turn, apply: T.apply, result: T.result, bot: T.bot,
  seatBadge: (i) => h("span.gm-badge", MARK[i]),
  view(s, ctx) {
    const r = T.result(s);
    return grid(3, 9, (i) => ({
      text: s.b[i] === null ? "" : MARK[s.b[i]],
      cls: [s.b[i] !== null ? "taken" : "", r?.line?.includes(i) ? "win" : "", ctx.last?.move === i ? "last" : ""].join(" "),
      label: `square ${i + 1}${s.b[i] === null ? "" : `: ${MARK[s.b[i]]}`}`,
      disabled: !ctx.canMove || s.b[i] !== null,
      onclick: () => ctx.move(i),
    }), "ttt-g");
  },
};

// ── connect four ───────────────────────────────────────────────────────────
export const c4 = {
  key: "c4", name: "Connect Four",
  rules: ["Take turns dropping a disc into a column: it falls to the lowest free space.", "Four of your discs in a row — across, down or diagonal — wins.", "If the board fills up first, it's a draw."],
  init: C.init, turn: C.turn, apply: C.apply, result: C.result, bot: C.bot,
  botDelay: 450,
  seatBadge: (i) => h("span.gm-disc.p" + i),
  view(s, ctx) {
    const r = C.result(s);
    const board = h("div.c4g", { role: "grid", "aria-label": "Connect Four board" },
      Array.from({ length: C.COLS * C.ROWS }, (_, i) => {
        const v = s.b[i], col = i % C.COLS;
        return h("button.c4c" + (v !== null ? `.p${v}` : "") + (r?.line?.includes(i) ? ".win" : "") + (s.lastCell === i ? ".drop" : ""), {
          type: "button", "aria-label": `column ${col + 1}`, disabled: !ctx.canMove || s.b[col] !== null, onclick: () => ctx.move(col),
          style: { "--row": String(Math.floor(i / C.COLS)) },
        });
      }));
    return board;
  },
};

// ── rock paper scissors ────────────────────────────────────────────────────
const RPS_E = { rock: "✊", paper: "✋", scissors: "✌️" };
export const rps = {
  key: "rps", name: "Rock paper scissors",
  rules: ["Both pick at the same time, in secret: the picks show only when both are in.", "Rock blunts scissors, scissors cut paper, paper wraps rock. The same pick is a tie.", `First to win ${R.TARGET} rounds takes the match.`, "The Hard bot looks for patterns in what you pick. Try to be unpredictable!"],
  init: R.init, turn: R.turn, canAct: R.canAct, apply: R.apply, result: R.result, bot: R.bot,
  secret: true, botDelay: 700,
  statusText(s, { me, mode, nameOf }) {
    if (R.result(s)) return null;
    if (mode === "local") return `Round ${s.rounds.length + 1}: ${nameOf(s.picks[0] === null ? 0 : 1)}, pick in secret`;
    return s.picks[me] !== null ? `Waiting for ${nameOf(1 - me)}…` : `Round ${s.rounds.length + 1}: pick one`;
  },
  view(s, ctx) {
    const me = ctx.mode === "local" ? (s.picks[0] === null ? 0 : 1) : ctx.me, them = 1 - me;
    const last = s.rounds[s.rounds.length - 1];
    const lastText = last ? (last.winner === null ? "Tie" : ctx.mode === "local" ? `${ctx.nameOf(last.winner)} took it` : last.winner === me ? "You took that round" : `${ctx.nameOf(them)} took that round`) : "";
    return h("div.rps",
      h("div.rps-tally", `${ctx.nameOf(0)} ${s.wins[0]} – ${s.wins[1]} ${ctx.nameOf(1)}`, h("small", ` · first to ${R.TARGET}`)),
      last ? h("div.rps-reveal.pop",
        h("div", h("small", ctx.nameOf(0)), h("b", RPS_E[last.picks[0]])), h("span", "vs"),
        h("div", h("small", ctx.nameOf(1)), h("b", RPS_E[last.picks[1]]))) : null,
      last ? h("p.center.muted", lastText) : null,
      ctx.over ? null : h("div.rps-picks", R.KEYS.map((k) => h("button" + (s.picks[me] === k ? ".on" : ""), {
        type: "button", onclick: () => ctx.move(k), disabled: !ctx.canMove || s.picks[me] !== null, "aria-label": k,
      }, RPS_E[k]))),
      !ctx.over && ctx.mode !== "local" && s.picks[them] !== null && s.picks[me] === null ? h("p.center.muted", h("small", `${ctx.nameOf(them)} has picked`)) : null,
      s.rounds.length ? h("div.rps-hist", s.rounds.slice(-8).map((r) => h("span" + (r.winner === null ? ".tie" : r.winner === me ? ".won" : ".lost"), RPS_E[r.picks[0]] + RPS_E[r.picks[1]]))) : null);
  },
};

// ── guess my word ──────────────────────────────────────────────────────────
export const word = {
  key: "word", name: "Guess my word",
  rules: ["One of you sets a secret word (and a hint if you like); the other guesses letters.", `Each wrong letter costs a heart: ${W.HEARTS} hearts per word.`, "Guess the word: the round is yours. Run out of hearts: the setter takes it.", `Roles swap every round. First to ${W.TARGET} rounds wins.`],
  init: W.init, turn: W.turn, apply: W.apply, result: W.result, bot: W.bot,
  secret: true, botDelay: (s) => (s.word ? 650 : 900),
  statusText(s, { me, mode, nameOf }) {
    if (W.result(s)) return null;
    const setter = s.setter, guesser = 1 - setter;
    const you = (seat) => (mode === "local" ? nameOf(seat) : seat === me ? "You" : nameOf(seat));
    if (!s.word) return mode !== "local" && setter !== me ? `${nameOf(setter)} is choosing a word…` : `${you(setter)}: choose a secret word`;
    if (W.roundOver(s)) return s.log[s.log.length - 1].winner === guesser ? `${you(guesser)} got it!` : `Out of hearts: the word was ${s.word}`;
    return mode !== "local" && guesser !== me ? `${nameOf(guesser)} is guessing…` : `${you(guesser)}: guess a letter`;
  },
  view(s, ctx) {
    const me = ctx.mode === "local" ? W.turn(s) : ctx.me;
    const setting = s.setter === me;
    const tally = h("p.center.muted", `${ctx.nameOf(0)} ${s.wins[0]} – ${s.wins[1]} ${ctx.nameOf(1)} · round ${s.round}`);
    if (!s.word) {
      if (!setting || !ctx.canMove) return h("div", tally, h("p.center.muted", "⏳"));
      const w = h("input", { type: "text", placeholder: "Secret word (letters only)", maxlength: 24, autocomplete: "off", autocapitalize: "characters", spellcheck: false });
      const hint = h("input", { type: "text", placeholder: "A hint (optional)", maxlength: 60 });
      return h("form.stack.word-set", { onsubmit: (e) => {
        e.preventDefault();
        if (W.clean(w.value).replace(/ /g, "").length < 2) { toast("Use at least 2 letters"); return; }
        ctx.move({ set: w.value, hint: hint.value.trim() });
      } }, tally, w, hint, h("button.btn.block", { type: "submit" }, "Start the round"));
    }
    const over = W.roundOver(s), lost = W.wrong(s);
    const showAll = over || (setting && ctx.mode !== "local");
    return h("div.word-game", tally,
      s.hint ? h("p.center", h("small", `Hint: ${s.hint}`)) : null,
      h("div.word-slots", [...s.word].map((c) => h("span" + (c === " " ? ".gap" : s.guessed.includes(c) ? ".got" : ""), c === " " ? "" : (s.guessed.includes(c) || showAll ? c : "")))),
      h("p.center.word-hearts", { "aria-label": `${W.HEARTS - lost} hearts left` }, "❤️".repeat(Math.max(0, W.HEARTS - lost)) + "🤍".repeat(Math.min(lost, W.HEARTS))),
      over ? (ctx.over ? null : h("div.center", h("button.btn", { type: "button", disabled: !ctx.canMove, onclick: () => ctx.move({ next: true }) }, ctx.canMove ? "Next round: swap roles" : "Waiting for the next word…")))
        : h("div.word-keys", W.LETTERS.map((l) => h("button" + (s.guessed.includes(l) ? (s.word.includes(l) ? ".hit" : ".miss") : ""),
          { type: "button", onclick: () => ctx.move({ guess: l }), disabled: setting || !ctx.canMove || s.guessed.includes(l) }, l))));
  },
};
