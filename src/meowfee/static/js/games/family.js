// games/family — Sea battle, Congkak, Snakes and ladders and Ludo, as match definitions
// (see games/match.js). Logic lives in games/logic/*.
import { h, toast } from "../core.js";
import { play } from "../fx/sound.js";
import { grid } from "./match.js";
import * as B from "./logic/battleship.js";
import * as K from "./logic/congkak.js";
import * as S from "./logic/snakes.js";
import * as D from "./logic/ludo.js";

const COLORS = ["red", "green", "yellow", "blue"];
const COLOR_NAMES = ["Red", "Green", "Yellow", "Blue"];
const FACES = ["⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];
const dot = (i) => h(`span.fam-dot.c-${COLORS[i % 4]}`);

/** A big die: tap to roll (a short tumble, then the move goes in with the roll inside it). */
function die(value, { enabled, onRoll, label = "Roll the die" }) {
  const face = h("span.fam-die-face", value ? FACES[value - 1] : "🎲");
  let rolling = false;
  const b = h("button.fam-die" + (enabled ? ".ready" : ""), { type: "button", disabled: !enabled, "aria-label": label, onclick: () => {
    if (rolling || !enabled) return;
    rolling = true; b.classList.add("rolling"); play("tap");
    const r = 1 + Math.floor(Math.random() * 6);
    let k = 0;
    const t = setInterval(() => { face.textContent = FACES[Math.floor(Math.random() * 6)]; if (++k >= 7) { clearInterval(t); face.textContent = FACES[r - 1]; setTimeout(() => onRoll(r), 120); } }, 60);
  } }, face);
  return h("div.fam-die-wrap", b, h("small.muted", enabled ? "Tap to roll" : value ? `Rolled ${value}` : ""));
}

// ── sea battle ─────────────────────────────────────────────────────────────
// The fleet being placed survives redraws (the other player placing redraws the screen).
let draft = { key: "", ships: [], dir: "h" };
const nextLen = (ships) => { const left = [...B.FLEET]; for (const sh of ships) left.splice(left.indexOf(sh.len), 1); return left[0]; };

export const battleship = {
  key: "battleship", name: "Sea battle", icon: "🚢",
  rules: ["Each of you hides a fleet in your own 8×8 waters: ships of 4, 3, 3, 2 and 2 squares, across or down.", "Then take turns firing at the other's waters. A hit (🔥) lets you fire again; a miss (•) passes the turn.", "A ship sinks when every square of it is hit, and then it's shown. Sink the whole fleet to win.", "On one phone, the screen hides between turns: pass it over, then tap “I'm ready”."],
  init: B.init, turn: B.turn, canAct: B.canAct, apply: B.apply, result: B.result, bot: B.bot,
  secret: true, botDelay: (s) => (B.phase(s) === "place" ? 400 : 750),
  statusText(s, { me, mode, nameOf }) {
    if (B.result(s)) return null;
    if (B.phase(s) === "place") {
      if (mode === "local") return `${nameOf(s.ships[0] === null ? 0 : 1)}: hide your fleet`;
      return s.ships[me] === null ? "Hide your fleet" : `Waiting for ${nameOf(1 - me)} to hide their fleet…`;
    }
    const l = s.lastShot;
    const who = (seat) => (mode === "local" ? nameOf(seat) : seat === me ? "You" : nameOf(seat));
    if (l && l.hit) return `${who(l.seat)} ${l.sunk ? `sank a ${l.sunk}-ship` : "hit"}: fire again`;
    return null;
  },
  view(s, ctx) {
    const me = ctx.mode === "local" ? (B.turn(s) ?? (s.ships[0] === null ? 0 : 1)) : ctx.me;
    if (B.phase(s) === "place") {
      if (s.ships[me] !== null || !ctx.canMove) return h("div.bs-wait", h("p.center.muted", "⚓ Fleet hidden. Waiting for the other side…"), s.ships[me] ? waters(s.ships[me], s.shots[1 - me], { own: true }) : null);
      return placer(ctx, me);
    }
    const know = B.intel(s, me);
    const enemy = s.ships[1 - me], mine = s.ships[me], theirShots = s.shots[1 - me];
    const sunkAt = new Map(); know.sunk.forEach((sh) => sh.cells.forEach((i) => sunkAt.set(i, sh)));
    const hitSet = new Set(know.hits), missSet = new Set(know.misses);
    const last = s.lastShot;
    const target = grid(B.N, B.N * B.N, (i) => {
      const sunk = sunkAt.get(i), hit = hitSet.has(i), miss = missSet.has(i);
      return {
        text: hit ? (sunk ? "💥" : "🔥") : miss ? "•" : "",
        cls: ["bs-cell", sunk ? "sunk" : hit ? "hit" : miss ? "miss" : "sea", last && last.seat === me && last.i === i ? "last" : ""].join(" "),
        label: `${String.fromCharCode(65 + Math.floor(i / B.N))}${(i % B.N) + 1}${hit ? " hit" : miss ? " miss" : ""}`,
        disabled: !ctx.canMove || hit || miss, onclick: () => ctx.move({ shot: i }),
      };
    }, "bs-g");
    const sunkCount = know.sunk.length;
    const theirKnow = B.intel(s, 1 - me);
    return h("div.bs",
      h("h3.bs-title", ctx.mode === "local" ? `${ctx.nameOf(1 - me)}'s waters` : "Their waters", h("small.muted", ` · ${sunkCount}/${B.FLEET.length} sunk`)),
      h("div.bs-fleet-left", know.left.map((len) => h("span.bs-ship-mini", { style: { "--len": String(len) } }))),
      target,
      h("h3.bs-title", ctx.mode === "local" ? `${ctx.nameOf(me)}'s fleet` : "Your fleet", h("small.muted", ` · ${theirKnow.sunk.length}/${B.FLEET.length} lost`)),
      waters(mine, theirShots, { own: true, small: true, last: last && last.seat !== me ? last.i : null }),
      ctx.over ? h("div", h("h3.bs-title", "Where their ships were"), waters(enemy, s.shots[me], { own: true, small: true })) : null);
  },
};
function waters(ships, shots, { small = false, last = null } = {}) {
  const at = new Map();
  (ships || []).forEach((sh) => sh.cells.forEach((i) => at.set(i, sh)));
  const shot = new Set(shots || []);
  return grid(B.N, B.N * B.N, (i) => {
    const sh = at.get(i), hit = sh && shot.has(i);
    return { text: hit ? (B.isSunk(sh, shots) ? "💥" : "🔥") : shot.has(i) ? "•" : "", cls: ["bs-cell", sh ? "ship" : "sea", hit ? "hit" : shot.has(i) ? "miss" : "", last === i ? "last" : ""].join(" "), disabled: true, label: sh ? "ship" : "sea" };
  }, "bs-g" + (small ? ".small" : ""));
}
function placer(ctx, me) {
  const key = `${ctx.round}-${me}-${ctx.mode}`;
  if (draft.key !== key) draft = { key, ships: [], dir: "h" };
  const box = h("div.bs-place");
  const redraw = () => box.replaceChildren(...build());
  const build = () => {
    const len = nextLen(draft.ships);
    const occupied = new Map();
    draft.ships.forEach((sh, k) => B.cellsOf(sh).forEach((i) => occupied.set(i, k)));
    const board = grid(B.N, B.N * B.N, (i) => {
      const r = Math.floor(i / B.N), c = i % B.N;
      const ok = len && B.fits(draft.ships, { r, c, len, dir: draft.dir });
      return { text: "", cls: ["bs-cell", occupied.has(i) ? "ship" : "sea", ok ? "can" : ""].join(" "), label: `${String.fromCharCode(65 + r)}${c + 1}`,
        onclick: () => {
          if (occupied.has(i)) { draft.ships.splice(occupied.get(i), 1); play("tap"); redraw(); return; }   // tap a ship to pick it up
          if (!len) return;
          const sh = { r, c, len, dir: draft.dir };
          if (!B.fits(draft.ships, sh)) { toast("It doesn't fit there (ships can't touch)"); return; }
          draft.ships.push(sh); play("tap"); redraw();
        } };
    }, "bs-g.placing");
    return [
      h("p.center", len ? `Tap where your ${len}-ship starts (${draft.dir === "h" ? "across →" : "down ↓"}). Tap a ship to move it.` : "Fleet ready. Happy with it?"),
      board,
      h("div.bs-tools",
        h("button.btn.small.ghost", { type: "button", onclick: () => { draft.dir = draft.dir === "h" ? "v" : "h"; redraw(); } }, draft.dir === "h" ? "↻ Down" : "↻ Across"),
        h("button.btn.small.ghost", { type: "button", onclick: () => { draft.ships = B.randomFleet(); play("tap"); redraw(); } }, "🔀 Shuffle"),
        h("button.btn.small.ghost", { type: "button", disabled: !draft.ships.length, onclick: () => { draft.ships = []; redraw(); } }, "Clear")),
      h("button.btn.block", { type: "button", disabled: !!len, onclick: () => { const ships = draft.ships; draft = { key: "", ships: [], dir: "h" }; ctx.move({ place: ships }); } }, "Ready: hide my fleet"),
    ];
  };
  redraw();
  return box;
}

// ── congkak ────────────────────────────────────────────────────────────────
function seeds(n) {
  const shown = Math.min(n, 14);
  return h("span.ck-seeds", Array.from({ length: shown }, (_, k) => h("i", { style: { "--a": `${(k * 137) % 360}deg`, "--d": `${18 + (k % 3) * 9}%` } })));
}
export const congkak = {
  key: "congkak", name: "Congkak", icon: "🫘",
  rules: ["Each side has 7 houses (kampung) and a store (rumah) on its left. Every house starts with 7 seeds.", "Pick up all the seeds from one of your houses and drop one in each hole going round, anticlockwise, into your own store but never into your opponent's.", "Last seed in your store: take another turn.", "Last seed in a house that already had seeds: pick them all up and keep sowing.", "Last seed in an empty house on your side: capture it and every seed in the house opposite. In an empty house on their side: your turn ends.", "When the player to move has no seeds in their houses the game ends; seeds left on the board go to their owners. Most seeds wins."],
  init: K.init, turn: K.turn, apply: K.apply, result: K.result, bot: K.bot,
  botDelay: 850,
  statusText(s, { me, mode, nameOf }) {
    if (K.result(s) || !s.last) return null;
    const l = s.last, who = mode === "local" ? nameOf(l.seat) : l.seat === me ? "You" : nameOf(l.seat);
    if (l.extra && s.turn === l.seat) return `${who} ended in ${mode !== "local" && l.seat === me ? "your" : "their"} store: another turn`;
    if (l.captured) return `${who} captured ${l.captured} seeds. ${mode === "local" ? `${nameOf(s.turn)}'s turn` : s.turn === me ? "Your turn" : `${nameOf(s.turn)}'s turn…`}`;
    return null;
  },
  view(s, ctx) {
    // your own houses along the bottom, your store on the right (play runs left to right)
    const me = ctx.mode === "local" ? (K.turn(s) ?? 0) : ctx.me;
    const them = 1 - me;
    const l = s.last;
    const hole = (i, seat) => {
      const v = s.b[i], h0 = i - seat * 8, mine = seat === me;
      return h("button.ck-house" + (mine ? ".mine" : "") + (l && l.end === i ? ".end" : "") + (l && K.houseIdx(l.seat, l.h) === i ? ".from" : ""), {
        type: "button", "aria-label": `${mine ? "your" : "their"} house ${h0 + 1}: ${v} seeds`,
        disabled: !mine || !ctx.canMove || !v, onclick: () => ctx.move(h0),
      }, seeds(v), h("b", String(v)));
    };
    const storeEl = (seat) => h("div.ck-store" + (seat === me ? ".mine" : "") + (l && l.end === K.store(seat) ? ".end" : ""), { "aria-label": `${ctx.nameOf(seat)}'s store: ${s.b[K.store(seat)]}` },
      seeds(s.b[K.store(seat)]), h("b", String(s.b[K.store(seat)])), h("small", ctx.nameOf(seat)));
    const top = Array.from({ length: K.HOUSES }, (_, k) => hole(K.houseIdx(them, K.HOUSES - 1 - k), them));
    const bottom = Array.from({ length: K.HOUSES }, (_, k) => hole(K.houseIdx(me, k), me));
    return h("div.ck",
      h("div.ckk-board", storeEl(them), h("div.ck-rows", h("div.ck-row", top), h("div.ck-row", bottom)), storeEl(me)),
      h("p.center.muted", h("small", "Seeds travel anticlockwise: along your row to your store, then along theirs.")));
  },
};

// ── snakes and ladders ─────────────────────────────────────────────────────
const center = (n) => { const { r, c } = S.cellOf(n); return [c * 10 + 5, r * 10 + 5]; };
function boardArt() {
  const parts = [];
  for (const [a, b] of Object.entries(S.LADDERS)) {
    const [x1, y1] = center(+a), [x2, y2] = center(b);
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy), nx = (-dy / len) * 1.6, ny = (dx / len) * 1.6;
    let rungs = "";
    const steps = Math.max(2, Math.round(len / 5));
    for (let k = 1; k < steps; k++) { const t = k / steps, x = x1 + dx * t, y = y1 + dy * t; rungs += `M${x - nx} ${y - ny}L${x + nx} ${y + ny}`; }
    parts.push(`<path class="lad" d="M${x1 - nx} ${y1 - ny}L${x2 - nx} ${y2 - ny}M${x1 + nx} ${y1 + ny}L${x2 + nx} ${y2 + ny}${rungs}"/>`);
  }
  for (const [a, b] of Object.entries(S.SNAKES)) {
    const [x1, y1] = center(+a), [x2, y2] = center(b);
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1;
    const d = `M${x1} ${y1}Q${mx + dy * 0.25 + (x1 - mx) * 0.5} ${my - dx * 0.25 + (y1 - my) * 0.5} ${mx} ${my}T${x2} ${y2}`;
    parts.push(`<path class="snk" d="${d}"/><circle class="snk-h" cx="${x1}" cy="${y1}" r="2.2"/>`);
  }
  const el = h("div.sl-art", { "aria-hidden": "true" });
  el.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none">${parts.join("")}</svg>`;
  return el;
}
export const snakes = {
  key: "snakes", name: "Snakes and ladders", icon: "🐍",
  minSeats: 2, maxSeats: 4,
  rules: ["Take turns rolling the die and moving your counter that many squares, from 1 up to 100.", "Land at the foot of a ladder: climb it. Land on a snake's head: slide down to its tail.", "You need the exact roll to land on 100; roll too much and you bounce back.", "A 6 rolls again (three rolls in a row at most). First to 100 wins.", "It's all luck, so every bot level plays the same: just for fun!"],
  init: S.init, turn: S.turn, apply: S.apply, result: S.result, bot: S.bot,
  botDelay: 900,
  seatName: (i) => COLOR_NAMES[i], seatBadge: dot,
  statusText(s, { me, mode, nameOf }) {
    const e = s.event;
    if (S.result(s) || !e) return null;
    const who = mode === "local" || e.seat !== me ? nameOf(e.seat) : "You";
    const what = e.kind === "ladder" ? `climbed a ladder to ${e.to} 🪜` : e.kind === "snake" ? `slid down a snake to ${e.to} 🐍` : e.kind === "bounce" ? `bounced back to ${e.to}` : `moved to ${e.to}`;
    const next = mode === "local" ? `${nameOf(s.turn)}'s roll` : s.turn === me ? "your roll" : `${nameOf(s.turn)}'s roll`;
    return `${who} rolled ${e.roll} and ${what}. ${e.again ? "A six: roll again!" : next[0].toUpperCase() + next.slice(1)}`;
  },
  view(s, ctx) {
    const cells = [];
    for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) {
      const n = S.squareAt(r, c);
      const here = s.pos.map((p, i) => [p, i]).filter(([p]) => p === n).map(([, i]) => i);
      cells.push(h("div.sl-cell" + ((r + c) % 2 ? ".alt" : "") + (S.LADDERS[n] ? ".up" : S.SNAKES[n] ? ".down" : ""), h("small", String(n)),
        here.length ? h("span.sl-tokens", here.map((i) => h(`span.sl-tok.c-${COLORS[i]}` + (s.event?.seat === i ? ".moved" : ""), { "aria-label": ctx.nameOf(i) }))) : null));
    }
    const off = s.pos.map((p, i) => [p, i]).filter(([p]) => p === 0);
    return h("div.sl",
      h("div.sl-board", cells, boardArt()),
      off.length ? h("p.center.muted.sl-start", h("small", "Waiting to start: "), off.map(([, i]) => h(`span.sl-tok.c-${COLORS[i]}`))) : null,
      ctx.over ? null : die(s.event?.roll, { enabled: ctx.canMove, onRoll: (r) => ctx.move({ roll: r }) }));
  },
};

// ── ludo ───────────────────────────────────────────────────────────────────
const BASE_ZONES = [[0, 0], [0, 9], [9, 9], [9, 0]];
export const ludo = {
  key: "ludo", name: "Ludo", icon: "🎲",
  minSeats: 2, maxSeats: 4,
  rules: ["Everyone has four tokens waiting in their base. Roll a 6 to bring a token out onto your start square.", "Move one token by what you roll, clockwise round the board, then up your own coloured column to the centre.", "A 6 gives you another roll, but three 6s in a row lose your turn.", "Land on an opponent's token to send it back to its base (and roll again). Tokens on a star or a start square are safe.", "You need the exact roll to get a token home; bringing one home earns another roll. First to bring all four home wins.", "If none of your tokens can move, your turn passes."],
  init: D.init, turn: D.turn, apply: D.apply, result: D.result, bot: D.bot,
  botDelay: (s) => (s.phase === "roll" ? 750 : 600),
  seatName: (i) => COLOR_NAMES[i], seatBadge: dot,
  statusText(s, { me, mode, nameOf }) {
    if (D.result(s)) return null;
    const you = (seat) => (mode === "local" || seat !== me ? nameOf(seat) : "You");
    const e = s.event;
    const pre = e && e.kind === "capture" ? `${you(e.seat)} sent ${e.captured > 1 ? "two tokens" : "a token"} home! ` : e && e.kind === "home" ? `${you(e.seat)} got a token home! ` : e && e.kind === "stuck" ? `${you(e.seat)} rolled ${e.roll}: no move. ` : e && e.kind === "three-sixes" ? `Three 6s: ${you(e.seat)} lose${you(e.seat) === "You" ? "" : "s"} the turn. ` : "";
    if (s.phase === "move") return `${pre}${you(s.turn)} rolled ${s.roll}: ${mode !== "local" && s.turn !== me ? "choosing a token…" : "tap a token to move"}`;
    return `${pre}${mode !== "local" && s.turn !== me ? `${nameOf(s.turn)}'s roll` : `${you(s.turn)}: roll the die`}`;
  },
  view(s, ctx) {
    const actor = D.turn(s);
    const movable = s.phase === "move" && ctx.canMove ? new Set(D.legal(s, actor, s.roll)) : new Set();
    const cells = [];
    D.TRACK_CELLS.forEach(([r, c], k) => {
      const startSeat = [0, 13, 26, 39].indexOf(k);
      cells.push(h("div.ld-sq" + (D.SAFE.has(k) && startSeat < 0 ? ".star" : "") + (startSeat >= 0 && startSeat < s.n ? `.start.c-${COLORS[startSeat]}` : ""), { style: { gridRow: String(r + 1), gridColumn: String(c + 1) } }, D.SAFE.has(k) && startSeat < 0 ? "★" : ""));
    });
    D.HOME_CELLS.forEach((col, seat) => col.forEach(([r, c]) => cells.push(h(`div.ld-sq.home.c-${COLORS[seat]}`, { style: { gridRow: String(r + 1), gridColumn: String(c + 1) } }))));
    BASE_ZONES.forEach(([r, c], seat) => cells.push(h(`div.ld-base.c-${COLORS[seat]}` + (seat >= s.n ? ".empty" : "") + (actor === seat ? ".on" : ""), { style: { gridRow: `${r + 1} / span 6`, gridColumn: `${c + 1} / span 6` } })));
    cells.push(h("div.ld-center", { style: { gridRow: "7 / span 3", gridColumn: "7 / span 3" } }));
    // tokens: positioned by percentage; several on one square fan out a little
    const spots = new Map();
    const tokens = [];
    s.tokens.forEach((list, seat) => list.forEach((p, i) => {
      const [r, c] = D.cellOfToken(seat, p, i);
      const key = `${r},${c}`, k = spots.get(key) || 0; spots.set(key, k + 1);
      const can = seat === actor && movable.has(i);
      const moved = s.event && s.event.seat === seat && s.event.token === i;
      tokens.push(h(`button.ld-tok.c-${COLORS[seat]}` + (can ? ".can" : "") + (moved ? ".moved" : "") + (p === D.HOME ? ".done" : ""), {
        type: "button", disabled: !can, "aria-label": `${COLOR_NAMES[seat]} token ${i + 1}${p === -1 ? " in base" : p === D.HOME ? " home" : ""}`,
        style: { left: `${((c + 0.5) / 15) * 100 + k * 1.6}%`, top: `${((r + 0.5) / 15) * 100 - k * 1.6}%` },
        onclick: () => ctx.move({ token: i }),
      }));
    }));
    const board = h("div.ld", h("div.ld-grid", cells), tokens);
    const rolling = s.phase === "roll";
    return h("div.ld-wrap", board,
      ctx.over ? null : h("div.ld-bar",
        h("span.ld-who", dot(actor ?? 0), ctx.nameOf(actor ?? 0)),
        die(rolling ? (s.event?.seat === actor ? s.event.roll : null) : s.roll, { enabled: rolling && ctx.canMove, onRoll: (r) => ctx.move({ roll: r }) })));
  },
};
