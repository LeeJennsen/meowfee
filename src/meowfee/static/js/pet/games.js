// pet/games — tiny games with your pet. "Catch the treats": treats fall, your pet
// catches them. Move with a finger, the mouse, the arrow keys or the two buttons.
// No lives and no losing: every treat caught counts, and a few coins come out of it.
import { h } from "../core.js";
import { petSVG } from "../fx/pets.js";
import { petVoice, play as sfx } from "../fx/sound.js";
import { foodIcon } from "./catalog.js";

const GOOD = ["fish", "cookie", "berry", "milk", "onigiri", "carrot", "honey", "cake"];

/** Plays one round in `host`. Resolves with the score. */
export function catchTreats(host, looks, { seconds = 30 } = {}) {
  return new Promise((done) => {
    const W = 400, H = 300;
    const pet = h("div.ct-pet.rpet.walk"); pet.innerHTML = petSVG(looks.species, looks.coat, looks.acc, looks.outfit);
    const scoreEl = h("b", "0"), timeEl = h("b", String(seconds));
    const field = h("div.ct-field", { tabIndex: 0, role: "application", "aria-label": "Catch the treats: move with the arrow keys" }, pet);
    const left = h("button.btn.ghost.ct-btn", { type: "button", "aria-label": "Move left" }, "◀");
    const right = h("button.btn.ghost.ct-btn", { type: "button", "aria-label": "Move right" }, "▶");
    const box = h("div.ct", h("div.ct-top", h("span", "Caught ", scoreEl), h("span", "Time ", timeEl)), field, h("div.ct-pad", left, right));
    host.replaceChildren(box);
    let x = 200, target = 200, held = 0, score = 0, alive = true, last = performance.now(), spawn = 0;
    const treats = [];
    const start = performance.now();
    const place = () => { pet.style.left = `${((x - 32) / W) * 100}%`; };
    const toX = (clientX) => { const r = field.getBoundingClientRect(); return ((clientX - r.left) / r.width) * W; };
    field.addEventListener("pointerdown", (e) => { target = toX(e.clientX); field.setPointerCapture?.(e.pointerId); });
    field.addEventListener("pointermove", (e) => { if (e.buttons || e.pointerType === "mouse") target = toX(e.clientX); });
    field.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft") { held = -1; e.preventDefault(); } if (e.key === "ArrowRight") { held = 1; e.preventDefault(); } });
    field.addEventListener("keyup", () => (held = 0));
    for (const [b, d] of [[left, -1], [right, 1]]) {
      b.addEventListener("pointerdown", () => (held = d)); b.addEventListener("pointerup", () => (held = 0)); b.addEventListener("pointerleave", () => (held = 0));
      b.addEventListener("click", () => { target = Math.max(32, Math.min(W - 32, target + d * 40)); });
    }
    field.focus({ preventScroll: true });
    function frame(t) {
      if (!alive) return;
      const dt = Math.min(0.05, (t - last) / 1000); last = t;
      const left = seconds - (t - start) / 1000;
      timeEl.textContent = String(Math.max(0, Math.ceil(left)));
      if (held) target = Math.max(32, Math.min(W - 32, target + held * 260 * dt));
      const dx = target - x;
      x += Math.sign(dx) * Math.min(Math.abs(dx), 300 * dt);
      pet.style.setProperty("--dir", dx < -1 ? -1 : 1);
      pet.className = `ct-pet rpet ${Math.abs(dx) > 2 ? "walk" : "sit"}`;
      place();
      spawn -= dt;
      if (spawn <= 0 && left > 1) {
        spawn = Math.max(0.45, 1.1 - (seconds - left) / 40);
        const k = GOOD[Math.floor(Math.random() * GOOD.length)];
        const el = h("div.ct-treat"); el.innerHTML = foodIcon(k);
        field.append(el);
        treats.push({ el, x: 20 + Math.random() * (W - 40), y: -20, v: 70 + Math.random() * 50 + (seconds - left) * 2 });
      }
      for (const tr of treats.slice()) {
        tr.y += tr.v * dt;
        tr.el.style.left = `${((tr.x - 12) / W) * 100}%`; tr.el.style.top = `${((tr.y - 12) / H) * 100}%`;
        if (tr.y > H - 64 && tr.y < H - 20 && Math.abs(tr.x - x) < 34) {
          score++; scoreEl.textContent = String(score); tr.el.classList.add("got"); setTimeout(() => tr.el.remove(), 300);
          treats.splice(treats.indexOf(tr), 1);
          if (score % 5 === 0) petVoice(looks.species, "trill"); else sfx("tap");
        } else if (tr.y > H + 10) { tr.el.remove(); treats.splice(treats.indexOf(tr), 1); }
      }
      if (left <= 0) { alive = false; petVoice(looks.species, "purr"); done(score); return; }
      requestAnimationFrame(frame);
    }
    place();
    requestAnimationFrame(frame);
  });
}

// ── more games ────────────────────────────────────────────────────────────────
// Each one: no losing, a short round, the score comes back. All work with a finger,
// a mouse, or the keyboard (Tab and Enter on the buttons).
function frame(host, seconds, label) {
  const scoreEl = h("b", "0"), timeEl = h("b", String(seconds));
  const field = h("div.ct-field.pg-field", { tabIndex: 0, role: "application", "aria-label": label });
  host.replaceChildren(h("div.ct", h("div.ct-top", h("span", "Score ", scoreEl), h("span", "Time ", timeEl)), field));
  let score = 0, alive = true;
  const start = performance.now();
  const api = {
    field, get alive() { return alive; },
    add(n = 1) { score += n; scoreEl.textContent = String(score); },
    left: () => seconds - (performance.now() - start) / 1000,
  };
  const done = new Promise((res) => {
    const tick = () => {
      if (!alive) return;
      const l = api.left();
      timeEl.textContent = String(Math.max(0, Math.ceil(l)));
      if (l <= 0) { alive = false; res(score); return; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    api.finish = () => { if (alive) { alive = false; res(score); } };
  });
  api.done = done;
  return api;
}
const petEl = (looks, cls = "sit") => { const el = h(`div.pg-pet.rpet.${cls}`); el.innerHTML = petSVG(looks.species, looks.coat, looks.acc, looks.outfit); return el; };
const pos = (el, x, y) => { el.style.left = `${x}%`; el.style.top = `${y}%`; };
const fieldXY = (field, e) => { const r = field.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100]; };

/** Fetch: tap where to throw the ball; your pet runs to bring it back. */
export function fetchGame(host, looks, { seconds = 30 } = {}) {
  const g = frame(host, seconds, "Fetch: tap where to throw the ball");
  const pet = petEl(looks), ball = h("div.pg-ball.hidden", "🎾");
  g.field.append(pet, ball);
  let px = 50, target = null, carrying = false;
  pos(pet, px - 8, 76);
  const throwTo = (x) => {
    if (target != null || !g.alive) return;
    x = Math.max(6, Math.min(94, x)); target = x; ball.classList.remove("hidden"); pos(ball, x - 3, 82); sfx("tap");
  };
  g.field.addEventListener("pointerdown", (e) => throwTo(fieldXY(g.field, e)[0]));
  g.field.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { throwTo(Math.random() * 88 + 6); e.preventDefault(); } });
  let last = performance.now();
  (function step(t) {
    if (!g.alive) return;
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    const goal = target != null ? target : carrying ? 50 : null;
    if (goal != null) {
      const d = goal - px; pet.style.setProperty("--dir", d < 0 ? -1 : 1); pet.className = "pg-pet rpet walk";
      px += Math.sign(d) * Math.min(Math.abs(d), 55 * dt);
      if (Math.abs(goal - px) < 1) {
        if (target != null) { target = null; carrying = true; ball.classList.add("hidden"); petVoice(looks.species, "trill"); }
        else { carrying = false; g.add(2); pet.className = "pg-pet rpet happy"; }
      }
    } else pet.className = "pg-pet rpet sit";
    pos(pet, px - 8, 76);
    requestAnimationFrame(step);
  })(last);
  return g.done;
}

/** Grooming: brush the little tangles out of your pet's fur. */
export function brushGame(host, looks, { seconds = 25 } = {}) {
  const g = frame(host, seconds, "Brushing: drag over the tangles");
  const pet = petEl(looks, "sit"); pet.classList.add("pg-big");
  g.field.append(pet);
  const knots = [];
  const spawn = () => {
    if (!g.alive || knots.length >= 6) return;
    const k = h("div.pg-knot", { "aria-hidden": "true" }, "〰️");
    const x = 30 + Math.random() * 40, y = 35 + Math.random() * 40;
    pos(k, x - 3, y - 3); g.field.append(k); knots.push({ k, x, y });
  };
  for (let i = 0; i < 4; i++) spawn();
  const iv = setInterval(() => (g.alive ? spawn() : clearInterval(iv)), 900);
  let down = false;
  const brush = (e) => {
    const [x, y] = fieldXY(g.field, e);
    for (const n of knots.slice()) if (Math.hypot(n.x - x, (n.y - y) * 0.75) < 7) {
      n.k.classList.add("got"); setTimeout(() => n.k.remove(), 300); knots.splice(knots.indexOf(n), 1); g.add(1);
      pet.className = "pg-pet rpet pg-big happy"; setTimeout(() => (pet.className = "pg-pet rpet pg-big sit"), 400);
      if (g.alive && Math.random() < 0.3) petVoice(looks.species, "purr");
    }
  };
  g.field.addEventListener("pointerdown", (e) => { down = true; g.field.setPointerCapture?.(e.pointerId); brush(e); });
  g.field.addEventListener("pointermove", (e) => { if (down || e.pointerType === "mouse") brush(e); });
  g.field.addEventListener("pointerup", () => (down = false));
  g.field.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && knots[0]) { knots.shift().k.remove(); g.add(1); e.preventDefault(); } });
  return g.done.then((s) => { clearInterval(iv); return s; });
}

/** Hide and seek: your pet hides behind something. Where is it? */
export function hideGame(host, looks, { seconds = 40 } = {}) {
  const g = frame(host, seconds, "Hide and seek: find your pet");
  const SPOTS = ["🎁", "🪴", "🧺", "🛋️", "📦", "🌳"];
  const grid = h("div.pg-spots");
  g.field.append(grid);
  let at = 0;
  const round = () => {
    at = Math.floor(Math.random() * SPOTS.length);
    grid.replaceChildren(...SPOTS.map((e, i) => h("button.pg-spot", { type: "button", "aria-label": `Look behind spot ${i + 1}`, onclick: (ev) => look(i, ev.currentTarget) }, h("span", e))));
    setTimeout(() => grid.children[at]?.classList.add("wiggle"), 400);
  };
  const look = (i, btn) => {
    if (!g.alive) return;
    if (i === at) {
      const p = petEl(looks, "happy"); btn.append(p); btn.classList.add("found"); g.add(3); petVoice(looks.species, "meow");
      setTimeout(() => g.alive && round(), 900);
    } else { btn.disabled = true; btn.classList.add("empty"); sfx("tap"); }
  };
  const hint = setInterval(() => { if (!g.alive) return clearInterval(hint); const b = grid.children[at]; if (b) { b.classList.remove("wiggle"); void b.offsetWidth; b.classList.add("wiggle"); } }, 3000);
  round();
  return g.done.then((s) => { clearInterval(hint); return s; });
}

/** Memory with your pet: turn over two cards; find the pairs. */
export function memoryGame(host, looks, { seconds = 75 } = {}) {
  const g = frame(host, seconds, "Memory: find the matching pairs");
  const kinds = [...GOOD].sort(() => Math.random() - 0.5).slice(0, 6);
  const deck = [...kinds, ...kinds].sort(() => Math.random() - 0.5);
  const pet = petEl(looks, "sit"); pet.classList.add("pg-corner");
  const grid = h("div.pg-cards");
  g.field.append(grid, pet);
  let open = [], pairs = 0, misses = 0, busy = false;
  deck.forEach((k, i) => {
    const face = h("span.pg-face"); face.innerHTML = foodIcon(k);
    const card = h("button.pg-card", { type: "button", "aria-label": `Card ${i + 1}` }, h("span.pg-back", "🐾"), face);
    card.addEventListener("click", () => {
      if (busy || !g.alive || card.classList.contains("up")) return;
      card.classList.add("up"); card.setAttribute("aria-label", `Card ${i + 1}: ${k}`); open.push({ card, k });
      if (open.length < 2) return;
      const [a, b] = open; open = [];
      if (a.k === b.k) {
        pairs++; g.add(3); pet.className = "pg-pet rpet pg-corner happy"; petVoice(looks.species, "trill");
        if (pairs === kinds.length) { g.add(Math.max(0, 10 - misses)); setTimeout(() => g.finish(), 600); }
      } else {
        misses++; busy = true; pet.className = "pg-pet rpet pg-corner sit";
        setTimeout(() => { a.card.classList.remove("up"); b.card.classList.remove("up"); busy = false; }, 800);
      }
    });
    grid.append(card);
  });
  return g.done;
}

/** Bubbles: pop the bubbles before they float away; your pet jumps for them too. */
export function bubblesGame(host, looks, { seconds = 30 } = {}) {
  const g = frame(host, seconds, "Bubbles: tap the bubbles");
  const pet = petEl(looks, "sit"); g.field.append(pet); pos(pet, 42, 76);
  const live = [];
  let last = performance.now(), spawn = 0;
  (function step(t) {
    if (!g.alive) { live.forEach((b) => b.el.remove()); return; }
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    spawn -= dt;
    if (spawn <= 0) {
      spawn = 0.55;
      const el = h("button.pg-bubble", { type: "button", "aria-label": "Bubble" });
      const b = { el, x: 6 + Math.random() * 84, y: 100, v: 14 + Math.random() * 12 };
      el.addEventListener("click", () => {
        if (!live.includes(b)) return;
        live.splice(live.indexOf(b), 1); el.classList.add("got"); setTimeout(() => el.remove(), 250); g.add(1); sfx("tap");
        pet.className = "pg-pet rpet happy"; setTimeout(() => (pet.className = "pg-pet rpet sit"), 350);
      });
      g.field.append(el); live.push(b);
    }
    for (const b of live.slice()) {
      b.y -= b.v * dt; b.x += Math.sin(t / 400 + b.v) * 0.08; pos(b.el, b.x, b.y);
      if (b.y < -12) { b.el.remove(); live.splice(live.indexOf(b), 1); }
    }
    requestAnimationFrame(step);
  })(last);
  return g.done;
}

/** Every pet game: key (the server's name), title, a line about it, and how to play it. */
export const PET_GAMES = [
  ["catch", "Catch the treats", "30 seconds, no way to lose. Treats fall, your pet catches them.", catchTreats],
  ["fetch", "Fetch", "Tap where to throw the ball. Your pet brings it back.", fetchGame],
  ["brush", "Grooming", "Brush the tangles out: your pet ends up cleaner and happier.", brushGame],
  ["hide", "Hide and seek", "Your pet hides behind something. Watch for a wiggle.", hideGame],
  ["memory", "Memory", "Turn over cards and find the pairs, with your pet cheering.", memoryGame],
  ["bubbles", "Bubbles", "Pop the bubbles before they float away.", bubblesGame],
];
