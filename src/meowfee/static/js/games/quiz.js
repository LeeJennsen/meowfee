// games/quiz — head-to-head Word scramble and Trivia quiz, as match definitions (see
// games/match.js). Both answer each question at once; a 20-second clock skips for you when
// it runs out. Logic lives in games/logic/quiz.js.
import { h } from "../core.js";
import { makeQuiz, ROUNDS } from "./logic/quiz.js";

const SECONDS = 20;
// The clock for the question on screen; one at a time, keyed so redraws don't restart it.
let clockTimer = 0, clockKey = "", clockStart = 0;

function countdown(key, ctx) {
  const bar = h("div.qz-clock", h("i"));
  const num = h("small.qz-secs");
  if (key !== clockKey) { clockKey = key; clockStart = Date.now(); }
  clearInterval(clockTimer);
  const tick = () => {
    if (!bar.isConnected && Date.now() - clockStart > 300) { clearInterval(clockTimer); return; }
    const left = Math.max(0, SECONDS - (Date.now() - clockStart) / 1000);
    bar.firstChild.style.width = `${(left / SECONDS) * 100}%`;
    bar.classList.toggle("low", left < 5);
    num.textContent = `${Math.ceil(left)}s`;
    if (left <= 0 && clockKey === key) { clearInterval(clockTimer); clockKey = `${key}:done`; ctx.move({ skip: true }); }
  };
  tick();
  clockTimer = setInterval(tick, 250);
  return h("div.qz-timer", bar, num);
}

const base = (kind) => {
  const Q = makeQuiz(kind);
  return {
    init: Q.init, turn: Q.turn, canAct: Q.canAct, apply: Q.apply, result: Q.result, bot: Q.bot,
    secret: true,
    botDelay: () => 2000 + Math.random() * 3500 + (kind === "scramble" ? 500 : 0),   // 2–6 s of "thinking"
    statusText(s, { me, mode, nameOf }) {
      if (Q.result(s)) return null;
      const n = `Question ${s.i + 1} of ${ROUNDS}`;
      if (mode === "local") return `${n}: ${nameOf(s.answers[0] === null ? 0 : 1)}'s answer`;
      return s.answers[me] !== null ? `${n}: waiting for ${nameOf(1 - me)}…` : n;
    },
  };
};

// Who answered what on the last question.
function lastRound(s, ctx, show) {
  const last = s.hist[s.hist.length - 1];
  if (!last) return null;
  const q = s.qs[s.hist.length - 1];
  return h("div.qz-last.pop",
    h("small.muted", `Question ${s.hist.length}: `, show.correct(q)),
    h("div.qz-last-row", [0, 1].map((k) => h("span" + (last.right[k] ? ".ok" : ".no"), h("b", ctx.nameOf(k)), " ", last.right[k] ? "✓" : "✗", " ", h("small", show.answer(q, last.answers[k]))))));
}

function frame(s, ctx, show, body) {
  const actor = ctx.mode === "local" ? (s.answers[0] === null ? 0 : 1) : ctx.me;
  const tally = h("div.qz-tally", [0, 1].map((k) => h("span" + (s.answers[k] !== null && !ctx.over ? ".in" : ""), ctx.nameOf(k), " ", h("b", String(s.pts[k])), s.answers[k] !== null && !ctx.over ? " ✓" : "")));
  if (ctx.over) {
    return h("div.qz", tally, h("ol.qz-review", s.qs.map((q, i) => {
      const r = s.hist[i];
      return h("li", show.correct(q), " ", r ? h("small", [0, 1].map((k) => `${ctx.nameOf(k)} ${r.right[k] ? "✓" : "✗"}`).join(" · ")) : null);
    })));
  }
  const answered = s.answers[actor] !== null;
  return h("div.qz", tally, lastRound(s, ctx, show),
    ctx.canMove && !answered ? countdown(`${s.i}:${actor}:${s.qs[s.i]?.word || s.qs[s.i]?.q}`, ctx) : null,
    answered ? h("p.center.muted", "Answer in. Waiting for the other answer…") : body(actor));
}

// ── word scramble ──────────────────────────────────────────────────────────
const SCR = {
  correct: (q) => h("span", "the word was ", h("b", q.word)),
  answer: (q, a) => (a ? a : "no answer"),
};
export const scramble = {
  ...base("scramble"), key: "scramble", name: "Word scramble",
  rules: [`${ROUNDS} scrambled words. You both see the same letters at the same time.`, "Type the word they make and press Go. Each right answer is a point.", `You have ${SECONDS} seconds per word; when time runs out it's skipped.`, "Most points after the last word wins. The bot gets more right on harder levels."],
  view(s, ctx) {
    return frame(s, ctx, SCR, () => {
      const q = s.qs[s.i];
      const input = h("input.qz-input", { type: "text", maxlength: 20, autocomplete: "off", autocapitalize: "characters", spellcheck: false, placeholder: "Your answer", "aria-label": "Your answer" });
      setTimeout(() => input.isConnected && input.focus({ preventScroll: true }), 50);
      return h("form.qz-scr", { onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) ctx.move({ answer: input.value }); } },
        h("div.qz-tiles", [...q.mix].map((c) => h("span", c))),
        h("div.qz-row", input, h("button.btn", { type: "submit", disabled: !ctx.canMove }, "Go")),
        h("button.btn.small.ghost", { type: "button", disabled: !ctx.canMove, onclick: () => ctx.move({ skip: true }) }, "Skip"));
    });
  },
};

// ── trivia ─────────────────────────────────────────────────────────────────
const TRV = {
  correct: (q) => h("span", q.q, " ", h("b", q.opts[q.a])),
  answer: (q, a) => (a >= 0 ? q.opts[a] : "no answer"),
};
export const trivia = {
  ...base("trivia"), key: "trivia", name: "Trivia quiz",
  rules: [`${ROUNDS} multiple-choice questions: world, science, food, animals and a taste of Malaysia.`, "You both answer each question in secret; the right answer shows once you've both picked.", `${SECONDS} seconds per question. A right answer is a point.`, "Most points at the end wins; a tie is a draw."],
  view(s, ctx) {
    return frame(s, ctx, TRV, () => {
      const q = s.qs[s.i];
      return h("div.qz-q", h("p.qz-question", q.q),
        h("div.qz-opts", q.opts.map((o, k) => h("button.qz-opt", { type: "button", disabled: !ctx.canMove, onclick: () => ctx.move({ answer: k }) }, h("b", "ABCD"[k]), " ", o))));
    });
  },
};
