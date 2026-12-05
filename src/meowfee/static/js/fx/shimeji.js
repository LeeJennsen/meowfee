// fx/shimeji — desktop-mascot cats that live on the screen.
// Your cat is always around; your partner's cat naps in a corner while they're
// offline and wakes up and walks over when they come online.
// They walk on top of the dock, sit, groom, nap, get the zoomies, climb the
// screen edges and jump off. Grab one to carry it; let go to throw it.
import { store, bus, sheet, h } from "../core.js";
import { burstAt } from "./particles.js";
import { fxGet, fxOn } from "./state.js";
import { play, petVoice } from "./sound.js";
import { SPECIES, ACCESSORIES, petSVG, speciesOf, coatOf, firstCoat, validCoat } from "./pets.js";
import { upgrade3D, full3D } from "./pet3d.js";
import { loop as onFrame, bounds } from "../core/frame.js";
import { navigate } from "../ui/shell/history.js";

// Looks, accessories and outfits live in fx/pets.js (8 species, shared skeleton).
export const COATS = SPECIES.cat.coats;
export { ACCESSORIES };
// Compact and docked: 56px wide on phones, 72px from 768px (the same sizes as .cat in CSS).
const G = 1500;
const wide = matchMedia("(min-width: 768px)");
let W = 56, H = 49;
function sizeUp() { [W, H] = wide.matches ? [72, 63] : [56, 49]; }
sizeUp();
wide.addEventListener?.("change", sizeUp);

// ── the world: the dock is the floor, screen sides are walls ───────────────
// The left wall is the sidebar's edge on wide screens (it stays visible there).
function leftWall() {
  const sb = document.querySelector(".rail");
  if (!sb || !matchMedia("(min-width: 768px)").matches) return 0;
  return Math.max(0, bounds(sb).right);
}
// Asked every frame for each pet: the dock and sidebar are measured through core/frame's
// cache, which measures again only after a scroll, resize or layout change (the dock sliding
// away is a transition ending), never on a timer.
function floor() {
  const nav = document.querySelector(".tabbar");
  const r = nav && bounds(nav);
  // (offsetParent is always null for position:fixed, so measure the box instead)
  // The dock is the floor while it's on screen; when it's hidden (scrolling, wide
  // screens) the cats stand on the bottom of the screen instead.
  if (r && r.height > 0 && r.top < innerHeight - 8) {
    // Docked just above the bar, and its walk ends before the page's + button.
    const fab = document.querySelector("#fab-layer .fab:not([hidden])"), fr = fab && bounds(fab);
    const stop = fr && fr.width > 0 && fr.bottom > r.top - H - 2 ? fr.left - W - 6 : r.right - W - 6;
    return { y: r.top - H - 2, left: r.left + 6, right: Math.max(r.left + 6, Math.min(r.right - W - 6, stop)) };
  }
  const L = leftWall();
  return { y: innerHeight - H - 4, left: L + 4, right: innerWidth - W - 4 };
}

class Cat {
  constructor({ id, species = "cat", coat, name, acc, outfit, lines, entering = false, away = false }) {
    this.id = id; this.lines = lines; this.name = name; this.away = away; this.species = species;
    this.el = document.createElement("div");
    this.el.className = "cat sit";
    this.el.setAttribute("role", "img");
    this.el.setAttribute("aria-label", `${name} the ${speciesOf(species).name.toLowerCase()}`);
    this.el.dataset.species = species;
    this.el.innerHTML = petSVG(species, coat, acc, outfit) + `<span class="cat-name">${name.replace(/[<>&]/g, "")}</span>`;
    document.body.append(this.el);
    // At full effects, the same pet in 3D (the drawing stays underneath as the fallback).
    this.p3 = full3D() ? upgrade3D(this.el, { species, coat, acc, outfit }) : null;
    const f = floor();
    this.x = entering ? (Math.random() < 0.5 ? -W : innerWidth) : f.left + Math.random() * (f.right - f.left);
    this.y = f.y; this.vx = 0; this.vy = 0; this.dir = 1;
    this.state = "sit"; this.until = 0; this.target = null;
    if (away) { this.x = f.right; this.idle("sleep", 30); }
    else if (entering) this.walkTo(f.left + Math.random() * (f.right - f.left), 70);
    this.bind();
  }

  // Whatever stops a walk (arriving, being picked up, a fall…) tells whoever waits on it (onStop).
  get state() { return this._state; }
  set state(v) {
    this._state = v;
    if (v !== "walk" && this.onStop) { const f = this.onStop; this.onStop = null; f(); }
  }
  set(state) {
    this.state = state;
    this.el.className = `cat ${state}${this.away ? " away" : ""}`;
    this.el.style.setProperty("--dir", this.dir);
  }
  walkTo(x, speed = 46) { this.target = x; this.speed = speed; this.dir = x >= this.x ? 1 : -1; this.set("walk"); }
  idle(state, secs) { this.set(state); this.until = performance.now() + secs * 1000; }
  get busy() { return ["drag", "fall", "cling", "climb", "hang", "landed"].includes(this.state); }
  later(ms, fn) { setTimeout(() => { if (!this.busy) fn(); }, ms); }

  // Partner went offline / came online.
  setAway(away) {
    this.away = away;
    if (away) { this.say("z z z", 1500); this.walkTo(floor().right, 60); }   // decide() puts it to sleep there
    else { this.say(`${this.name} is awake!`, 2000); this.walkTo(floor().left + Math.random() * (floor().right - floor().left), 90); }
  }

  say(text, ms = 1800) {
    this.el.querySelector(".cat-bubble")?.remove();
    const b = document.createElement("span");
    b.className = "cat-bubble"; b.textContent = text;
    this.el.append(b);
    setTimeout(() => b.remove(), ms);
  }

  decide(now) {
    if (this.away) { this.idle("sleep", 30); return; }
    if (this.hiding) {
      if (now < this.hiding) { this.idle("hidden", 3); return; }
      this.hiding = 0; const f0 = floor(); this.x = this.x < 0 ? -W : innerWidth; this.walkTo(f0.left + Math.random() * (f0.right - f0.left), 120); this.say("I'm back!", 1500); this.voice("meow"); return;
    }
    const f = floor(), r = Math.random();
    const hour = new Date().getHours(), night = hour >= 23 || hour < 6;
    if (night && r < 0.55) { this.idle("sleep", 15 + Math.random() * 20); return; }      // night owls get sleepy
    const other = this === mine ? theirs : mine;
    if (this === mine && other && !other.away && ["sit", "groom", "walk", "stretch"].includes(other.state) && r < 0.08) {
      this.say("tag!", 1200); this.walkTo(other.x, 170);                                // play tag: chase…
      other.walkTo(other.x < innerWidth / 2 ? f.right : f.left, 165); other.say("!", 900);  // …and run away
      return;
    }
    if (r > 0.94) { this.idle("stretch", 2.2); return; }
    if (r > 0.91 && this === mine) { this.say(pick(["mrrp?", "meow!", "nya~"]), 1200); this.voice(pick(["meow", "mew", "trill"])); }
    const atEdge = this.x <= f.left + 2 || this.x >= f.right - 2;
    if (atEdge && r < 0.35 && wide.matches) {   // climb the wall (wide screens: on phones it stays docked above the bar)
      const lw = leftWall();
      this.wall = this.x <= f.left + 2 ? lw : innerWidth - W;
      this.dir = this.wall === lw ? -1 : 1;
      this.x = this.wall; this.climbTo = innerHeight * (0.25 + Math.random() * 0.4);
      this.set("climb");
    } else if (r < 0.45) this.walkTo(f.left + Math.random() * (f.right - f.left));
    else if (r < 0.55) this.walkTo(Math.random() < 0.5 ? f.left : f.right, 140);   // zoomies
    else if (r < 0.72) this.idle("sit", 2 + Math.random() * 4);
    else if (r < 0.84) this.idle("groom", 2.5 + Math.random() * 2);
    else this.idle("sleep", 8 + Math.random() * 10);
    if (this.state === "sleep") this.say("z z z", 1500);
  }

  step(dt, now) {
    const f = floor();
    switch (this.state) {
      case "walk": {
        const d = this.target - this.x;
        if (Math.abs(d) < 2) { this.decide(now); break; }
        this.x += Math.sign(d) * Math.min(Math.abs(d), this.speed * dt);
        this.y = f.y;
        break;
      }
      case "climb":
        this.y -= 42 * dt;
        if (this.y <= this.climbTo) {   // hang on, then leap back toward the middle
          this.set("drag"); this.until = now + 900; this.state = "hang";
        }
        break;
      case "hang":
        if (now > this.until) { this.vx = -this.dir * (120 + Math.random() * 120); this.vy = -260; this.dir = -this.dir; this.set("fall"); }
        break;
      case "fall": {
        this.vy += G * dt; this.x += this.vx * dt; this.y += this.vy * dt;
        const lw = leftWall();
        const hitL = this.x < lw, hitR = this.x > innerWidth - W;
        if ((hitL || hitR) && Math.abs(this.vx) > 150 && this.y < f.y - 30) {   // thrown at a side: grab on!
          this.x = hitL ? lw : innerWidth - W; this.dir = hitL ? -1 : 1;
          this.vx = 0; this.vy = 0; this.set("cling"); this.state = "cling";
          this.until = now + 2200 + Math.random() * 2600;
          this.say(pick(["!!", "hold on~", "mya!", "safe!"]), 1100); this.voice("mrrow");
          burstAt(hitL ? lw + 8 : innerWidth - 8, this.y + H / 2, { kind: "star", n: 7, power: 0.4, size: 8 });
          break;
        }
        if (hitL) { this.x = lw; this.vx = Math.abs(this.vx) * 0.6; }
        if (hitR) { this.x = innerWidth - W; this.vx = -Math.abs(this.vx) * 0.6; }
        if (this.y < 0) { this.y = 0; this.vy = Math.abs(this.vy) * 0.3; }
        if (this.y >= f.y) {
          this.y = f.y; this.x = Math.max(f.left, Math.min(f.right, this.x));
          if (this.vy > 900) { burstAt(this.x + W / 2, this.y + H, { kind: "star", n: 8, power: 0.5, size: 9 }); this.voice("mrrow"); }
          this.vx = 0; this.vy = 0; this.set("land");
          this.until = now + 600; this.state = "landed";
        }
        break;
      }
      case "cling":   // hanging on to the side: slide down a little, then climb up or jump off
        this.y = Math.min(f.y, this.y + 10 * dt);
        if (now > this.until) {
          if (Math.random() < 0.45 && this.y > innerHeight * 0.3) { this.climbTo = Math.max(60, this.y - 120 - Math.random() * 160); this.set("climb"); }
          else { this.vx = -this.dir * (140 + Math.random() * 120); this.vy = -240; this.dir = -this.dir; this.set("fall"); this.voice("mew"); }
        }
        break;
      case "chase": {   // follow your finger / the yarn
        const tx = (this.chaseX ?? this.x) - W / 2, d = tx - this.x;
        this.dir = d >= 0 ? 1 : -1; this.el.style.setProperty("--dir", this.dir);
        if (Math.abs(d) > 4) this.x += Math.sign(d) * Math.min(Math.abs(d), 200 * dt);
        this.x = Math.max(f.left, Math.min(f.right, this.x)); this.y = f.y;
        this.el.classList.toggle("walk", Math.abs(d) > 4);
        if (now > this.until) { this.chaseX = null; this.idle("sit", 2); }
        break;
      }
      case "landed":
        if (now > this.until) this.idle("sit", 1.5);
        break;
      case "drag":
        break;
      default:
        this.y = f.y;
        if (this.state !== "hidden") this.x = Math.max(f.left, Math.min(f.right, this.x));
        if (now > this.until) this.decide(now);
    }
    // Never lost off-screen or at an impossible spot: back on the floor, sitting.
    if (!Number.isFinite(this.x) || !Number.isFinite(this.y)) { this.x = f.left + Math.random() * Math.max(1, f.right - f.left); this.y = f.y; this.vx = this.vy = 0; this.idle("sit", 1.5); }
    this.el.style.transform = `translate(${this.x.toFixed(1)}px, ${this.y.toFixed(1)}px)`;
    // Walking past the page's + button, it lets taps through and fades (it never blocks a button).
    const fab = document.querySelector("#fab-layer .fab:not([hidden])"), fr = fab && bounds(fab);
    const ghost = !!fr && fr.width > 0 && this.x < fr.right && this.x + W > fr.left && this.y < fr.bottom && this.y + H > fr.top;
    if (ghost !== this.ghost) { this.ghost = ghost; this.el.classList.toggle("ghost", ghost); }
    if (this.state === "walk" && this.speed > 130 && Math.random() < 0.35) burstAt(this.x + W / 2 - this.dir * 20, this.y + H - 6, { kind: "star", n: 1, power: 0.15, size: 6 });
  }

  bind() {
    let start = null, moved = false, hist = [];
    let hold = 0;
    this.el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.el.setPointerCapture(e.pointerId);
      start = { x: e.clientX, y: e.clientY, ox: e.clientX - this.x, oy: e.clientY - this.y };
      moved = false; hist = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
      clearTimeout(hold);
      hold = setTimeout(() => { if (start && !moved) { start = null; this.menu(); } }, 550);   // hold: what should the cat do?
    });
    this.el.addEventListener("contextmenu", (e) => { e.preventDefault(); this.menu(); });
    this.el.addEventListener("pointermove", (e) => {
      if (!start) return;
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) { moved = true; clearTimeout(hold); this.set("drag"); this.say("nya?!", 900); this.voice("mew"); }
      if (moved) {
        this.x = e.clientX - start.ox; this.y = e.clientY - start.oy;
        this.dir = e.clientX >= hist[hist.length - 1].x ? 1 : -1;
        this.el.style.setProperty("--dir", this.dir);
        hist.push({ x: e.clientX, y: e.clientY, t: performance.now() });
        if (hist.length > 5) hist.shift();
      }
    });
    const release = (e) => {
      clearTimeout(hold);
      if (!start) return;
      if (moved) {   // throw
        const a = hist[0], b = hist[hist.length - 1], dt = Math.max(16, b.t - a.t) / 1000;
        this.vx = Math.max(-1600, Math.min(1600, (b.x - a.x) / dt));
        this.vy = Math.max(-1600, Math.min(1600, (b.y - a.y) / dt));
        this.set("fall");
        if (Math.hypot(this.vx, this.vy) > 900) { this.say("wheee!", 1200); this.voice("meow"); }
      } else if (!this.passThrough(e)) this.pet(e);
      start = null;
    };
    this.el.addEventListener("pointerup", release);
    this.el.addEventListener("pointercancel", release);
  }

  // A tap on a cat sitting over a button, field or link goes to that instead,
  // and the cat moves out of the way. Petting is for taps on empty space.
  passThrough(e) {
    this.el.style.pointerEvents = "none";
    const under = document.elementFromPoint(e.clientX, e.clientY);
    this.el.style.pointerEvents = "";
    const target = under?.closest?.("input, select, textarea, button, a[href], label, summary, [onclick], [tabindex], [role=button], .chip, li.tx, li.qrow, .mg, .fab");
    if (!target || target.closest(".cat")) return false;
    if (target.matches("input, select, textarea")) {
      target.focus();
      if (target.matches("input[type=checkbox], input[type=radio]")) target.click();
      else if (target.tagName === "SELECT") target.showPicker?.();
    } else target.click();
    // Step aside so the next tap lands directly.
    if (!["drag", "fall", "climb", "hang"].includes(this.state)) this.walkTo(this.x < innerWidth / 2 ? Math.min(innerWidth - W, this.x + 140) : Math.max(0, this.x - 140), 200);
    return true;
  }

  pet(e) {
    const now = performance.now(), dbl = now - (this.lastPet || 0) < 320;
    this.lastPet = now;
    if (dbl && !this.away) {   // double-tap: a treat
      burstAt(this.x + W / 2 + this.dir * 14, this.y + 30, { kind: "star", n: 6, power: 0.3, size: 6 });
      this.say("nom nom 🐟", 1600); this.idle("eat", 1.8); this.voice("munch");
      this.later(1800, () => this.state === "eat" && this.idle("happy", 1.2));
      return;
    }
    this.pets = (this.pets || 0) + 1;
    this.voice(Math.random() < 0.5 ? "purr" : "mew");
    burstAt(e.clientX, e.clientY - 10, { kind: "heart", n: 10, power: 0.55, size: 12 });
    navigator.vibrate?.([10, 30, 10]);
    if (this.pets % 5 === 0) { this.say("ZOOMIES!!", 1200); this.voice("trill"); this.walkTo(this.x < innerWidth / 2 ? floor().right : floor().left, 220); return; }
    this.say(this.away ? "zzz… (sleeping)" : this.lines[Math.floor(Math.random() * this.lines.length)]);
    if (!this.away && this.pets % 3 === 0) this.voice("meow");
    this.idle("happy", 1.2);
    this.later(1200, () => this.state === "happy" && this.idle("sit", 2));
  }

  // ── commands (hold the cat) ──
  menu() {
    if (this.away) { this.say("zzz… (they're offline)", 1600); return; }
    this.voice("trill");
    const cmd = (icon, label, fn) => h("button.cat-cmd", { onclick: () => { close?.(); fn(); } }, h("span", icon), label);
    let close;
    sheet(`${this.name} 🐾`, (c) => {
      close = c;
      return h("div",
        h("div.cat-cmds",
          cmd("🏡", "Its room", () => (navigate(this === mine ? "#/pet" : "#/pet/visit"))),
          this === mine ? cmd("🎤", "Talk to me", () => navigate("#/pet/talk")) : null,
          cmd("🍽️", "Feed", () => this.feedMenu()),
          cmd("🪑", "Sit", () => { this.idle("sit", 6); this.say("sitting~"); this.voice("mew"); }),
          cmd("💤", "Nap", () => { this.idle("sleep", 25); this.say("z z z", 1500); this.voice("purr"); }),
          cmd("💃", "Dance", () => { this.idle("dance", 4); this.say("♪ ♫ ♪", 3000); burstAt(this.x + W / 2, this.y, { kind: "star", n: 14, power: 0.6, size: 10 }); }),
          cmd("🔄", "Roll over", () => { this.idle("roll", 1.4); this.say("wheee", 1200); this.voice("mrrow"); }),
          cmd("⚡", "Zoomies", () => { this.voice("trill"); this.say("ZOOMIES!!", 1200); this.walkTo(this.x < innerWidth / 2 ? floor().right : floor().left, 240); }),
          cmd("👆", "Chase my finger", () => this.chase()),
          cmd("🧶", "Play with yarn", () => this.yarn()),
          cmd("🙋", "Come here", () => { this.walkTo(innerWidth / 2 - W / 2, 150); this.say("coming!", 1200); this.voice("meow"); }),
          cmd("🧗", "Climb", () => { const f = floor(); this.walkTo(this.x < innerWidth / 2 ? f.left : f.right, 160); this.later(1500, () => this.state === "sit" || this.decide(performance.now())); }),
          (this === mine ? theirs : mine) && !(this === mine ? theirs : mine).away ? cmd("💞", "Visit the other cat", () => { const o = this === mine ? theirs : mine; this.walkTo(o.x, 140); this.say("hi friend!", 1500); }) : null,
          cmd("🙈", "Hide for a bit", () => { this.say("bye bye~", 1200); this.walkTo(this.x < innerWidth / 2 ? -W - 10 : innerWidth + 10, 180); this.hiding = performance.now() + 20000; })),
        h("small.muted", "Tip: throw the cat at the side of the screen and it'll hang on. Double-tap for a quick treat."));
    });
  }
  feedMenu() {
    sheet(`Feed ${this.name}`, (c) => h("div.cat-cmds", [["🐟", "Fish"], ["🥛", "Milk"], ["🍗", "Chicken"], ["🍪", "Cookie"], ["🍰", "Cake"], ["🍣", "Sushi"]].map(([e, l]) =>
      h("button.cat-cmd", { onclick: () => { c(); this.feed(e); } }, h("span", e), l))));
  }
  feed(emoji) {   // the treat falls from the sky; the cat runs over and eats it
    const f = floor(), x = Math.max(f.left + 20, Math.min(f.right + W - 20, innerWidth * (0.25 + Math.random() * 0.5)));
    const food = document.createElement("div");
    food.className = "cat-food"; food.textContent = emoji; food.style.left = `${x}px`; food.style.setProperty("--to", `${f.y + H - 26}px`);
    document.body.append(food);
    setTimeout(() => burstAt(x + 12, f.y + H - 12, { kind: "star", n: 8, power: 0.35, size: 7 }), 650);
    this.say("!!!", 800); this.voice("meow");
    this.walkTo(x - W / 2, 190);
    // Eat on arriving (when the walk stops), unless it was picked up on the way.
    const eat = () => {
      if (this.busy) return;
      this.idle("eat", 2.4); this.say(`nom nom ${emoji}`, 2200); this.voice("munch");
      setTimeout(() => food.remove(), 2400);
      this.later(2400, () => { this.idle("happy", 1.5); burstAt(this.x + W / 2, this.y + 10, { kind: "heart", n: 14, power: 0.6, size: 12 }); this.voice("purr"); });
    };
    this.onStop = eat;
    setTimeout(() => { if (this.onStop === eat) this.onStop = null; food.remove(); }, 12000);   // never got there
  }
  chase(seconds = 10) {
    if (this.busy) return;
    this.say("gonna get it!", 1200); this.voice("trill");
    this.state = "chase"; this.el.className = "cat chase walk"; this.until = performance.now() + seconds * 1000;
    const dot = document.createElement("div"); dot.className = "cat-laser"; document.body.append(dot);
    // Every finger position, drawn on the next frame; it starts just in front of the cat.
    let px = this.x + W / 2 + 60, py = floor().y + H - 20, raf = 0;
    const draw = () => { raf = 0; dot.style.transform = `translate(${px - 8}px, ${py - 8}px)`; };
    const move = (e) => { px = e.clientX; py = e.clientY; this.chaseX = px; if (!raf) raf = requestAnimationFrame(draw); };
    // While the laser is out, a finger drag moves it instead of scrolling the page (a
    // scroll would take the touch away and the dot would stop following).
    const noScroll = (e) => { if (e.touches?.length === 1) e.preventDefault(); };
    draw(); this.chaseX = px;
    addEventListener("pointermove", move, { passive: true });
    addEventListener("pointerdown", move, { passive: true });
    addEventListener("touchmove", noScroll, { passive: false });
    setTimeout(() => {
      cancelAnimationFrame(raf);
      removeEventListener("pointermove", move); removeEventListener("pointerdown", move); removeEventListener("touchmove", noScroll);
      dot.remove();
    }, seconds * 1000);
  }
  yarn() {
    const f = floor();
    const ball = document.createElement("div"); ball.className = "cat-yarn"; ball.textContent = "🧶";
    document.body.append(ball);
    let x = innerWidth / 2, vx = (Math.random() < 0.5 ? -1 : 1) * 320, rot = 0, t0 = performance.now(), lastT = t0;
    this.state = "chase"; this.el.className = "cat chase walk"; this.until = t0 + 9000; this.voice("trill");
    const tick = (t) => {
      const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
      x += vx * dt; vx *= 0.995; rot += vx * dt * 2;
      if (x < f.left + 10 || x > f.right + W - 30) { vx = -vx * 0.9; x = Math.max(f.left + 10, Math.min(f.right + W - 30, x)); }
      if (Math.abs(this.x + W / 2 - x) < 26) { vx = (x > this.x + W / 2 ? 1 : -1) * (240 + Math.random() * 200); burstAt(x, f.y + H - 10, { kind: "heart", n: 3, power: 0.3, size: 7 }); if (Math.random() < 0.3) this.voice("mew"); }
      this.chaseX = x;
      ball.style.transform = `translate(${x}px, ${f.y + H - 30}px) rotate(${rot}deg)`;
      if (t - t0 < 9000) requestAnimationFrame(tick); else { ball.remove(); this.say("that was fun!", 1500); }
    };
    requestAnimationFrame(tick);
  }

  voice(kind) { petVoice(this.species, kind); }
  remove() { this.p3?.destroy(); this.el.remove(); }
}
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// What each animal says when you pet it.
const SAYS = {
  cat: ["nya~", "mrrp?", "purrr…", "meow!"], dog: ["woof!", "arf arf!", "*wags tail*", "ball?"], bear: ["rawr~", "*big hug*", "honey?", "grr… (friendly)"],
  bunny: ["*hop hop*", "*nose wiggle*", "carrot?", "*binky!*"], panda: ["*munch bamboo*", "*roll*", "hehe", "bamboo?"], fox: ["yip!", "*sly grin*", "what does the fox say?", "ack ack!"],
  hamster: ["squeak!", "*stuffs cheeks*", "seeds?", "*runs on wheel*"], penguin: ["honk!", "*waddle waddle*", "fish?", "*slides*"],
  mouse: ["squeak!", "cheese?", "*whisker twitch*"], pig: ["oink!", "*snort*", "snacks?", "*rolls in mud*"], frog: ["ribbit!", "*hop*", "flies?", "croak"],
  tiger: ["rrrawr!", "*pounce*", "*stripes!*"], raccoon: ["*rummage*", "snacks?", "*washes paws*"], koala: ["*yawn*", "leaves?", "*hug*"],
  owl: ["hoo hoo!", "*head tilt*", "whoo?"], lion: ["ROAR!", "*royal stretch*", "*mane flip*"], unicorn: ["*sparkle*", "neigh~", "✨"], dragon: ["*puff of smoke*", "rawr!", "*flaps*"],
};
// ── the two pets ────────────────────────────────────────────────────────────
let mine = null, theirs = null, stopFrames = null, lastMeet = 0;

// On holidays the pets dress up, unless you've dressed yours yourself: [accessory, outfit].
export const HOLIDAY_WEAR = {
  christmas: ["scarf", "santa"], newyear: ["party", "none"], cny: ["flower", "cheongsam"], valentine: ["bow", "none"],
  ramadan: ["songkok", "baju"], raya: ["songkok", "baju"], haji: ["songkok", "none"], deepavali: ["flower", "none"],
  midautumn: ["flowercrown", "kimono"], vesak: ["flowercrown", "none"], easter: ["flowercrown", "none"], halloween: ["witch", "cape"],
  merdeka: ["party", "none"], sgday: ["party", "none"], idday: ["party", "none"], birthday: ["party", "none"], anniversary: ["bowtie", "none"],
};
function catFor(user, fallbackCoat) {
  const prof = user?.profile || {};
  const species = SPECIES[prof.cat_species] ? prof.cat_species : "cat";
  const coat = validCoat(species, prof.cat_coat) ? prof.cat_coat : species === "cat" ? fallbackCoat : firstCoat(species);
  const [hAcc, hOutfit] = HOLIDAY_WEAR[document.documentElement.dataset.season] || ["none", "none"];
  return { species, coat, name: prof.cat_name || coatOf(species, coat).name || "Kitty",
    acc: prof.cat_acc && prof.cat_acc !== "none" ? prof.cat_acc : hAcc, outfit: prof.cat_outfit && prof.cat_outfit !== "none" ? prof.cat_outfit : hOutfit };
}
function defaultCoat(user) {
  // Stable per person, so both phones show the same cat for the same person.
  const ids = [store.me?.id, store.partner?.id].filter(Boolean).sort((a, b) => a - b);
  return ids.indexOf(user?.id) === 1 ? "caramel" : "white";
}

function catFrame(t, dt) {
  floor();   // measure (if needed) before any cat moves: reads before writes
  for (const c of [mine, theirs]) c?.step(dt, t);
  // When the two cats meet on the floor, they nuzzle.
  if (mine && theirs && !theirs.away && t - lastMeet > 25000 && !["drag", "fall", "climb", "hang"].includes(mine.state) &&
      !["drag", "fall", "climb", "hang"].includes(theirs.state) && Math.abs(mine.x - theirs.x) < 60) {
    lastMeet = t;
    mine.dir = theirs.x > mine.x ? 1 : -1; theirs.dir = -mine.dir;
    mine.idle("happy", 2.5); theirs.idle("happy", 2.5);
    burstAt((mine.x + theirs.x) / 2 + W / 2, mine.y, { kind: "heart", n: 24, power: 0.7, size: 14 });
    mine.say("♥", 2200); theirs.say("♥", 2200);
  }
  if (!mine && !theirs) { stopFrames?.(); stopFrames = null; }
}
// On the shared frame (core/frame): paused in the background, fresh clock on return.
function run() { if (!stopFrames && (mine || theirs)) stopFrames = onFrame(catFrame, { onError: () => { stopFrames = null; } }); }

function syncPartnerCat() {
  const s = fxGet();
  if (!s.cats || s.reduced || !store.partner) {
    if (theirs) { theirs.remove(); theirs = null; }
    return;
  }
  const online = !!store.live.partner?.online;
  if (!theirs) {
    const c = screenPets().theirs;
    theirs = new Cat({ id: "partner", ...c, entering: online, away: !online });
    if (online) theirs.say(`${c.owner}'s ${c.name}`, 2500);
    run();
  } else if (theirs.away === online) {
    theirs.setAway(!online);
  }
}

// The two pets, as both the app and the phone's screen (Android overlay, ShimejiOverlay.java) show them.
export function screenPets() {
  if (!store.me) return null;
  const partner = store.partner?.display_name, owner = partner ?? "your partner";
  const me = catFor(store.me, defaultCoat(store.me));
  const out = { mine: { ...me, lines: [...(SAYS[me.species] || SAYS.cat), "♥", "feed me?", partner ? `miss ${partner}?` : "hi!", "pet me more"] } };
  if (store.partner) {
    const c = catFor(store.partner, defaultCoat(store.partner));
    out.theirs = { ...c, owner, lines: [`${owner} is here!`, "♥", "hello~", ...(SAYS[c.species] || SAYS.cat)] };
  }
  return out;
}

export function startCats() {
  const s = fxGet();
  stopCats();
  if (!s.cats || s.reduced || !store.me) return;
  mine = new Cat({ id: "me", ...screenPets().mine });
  syncPartnerCat();
  run();
}
export function stopCats() {
  mine?.remove(); theirs?.remove(); mine = theirs = null;
  stopFrames?.(); stopFrames = null;
}

export function initCats() {
  bus.on("live", syncPartnerCat);
  bus.on("profile", startCats);
  fxOn(startCats);
  addEventListener("resize", () => { for (const c of [mine, theirs]) if (c && c.state !== "drag") c.set("fall"); });
}
