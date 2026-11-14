// fx/shimeji — desktop-mascot cats that live on the screen.
// Your cat is always around; your partner's cat naps in a corner while they're
// offline and wakes up and walks over when they come online.
// They walk on top of the dock, sit, groom, nap, get the zoomies, climb the
// screen edges and jump off. Grab one to carry it; let go to throw it.
import { store, bus } from "../core.js";
import { burstAt } from "./particles.js";
import { fxGet, fxOn } from "./state.js";
import { play } from "./sound.js";

export const COATS = {
  white: { name: "Snow", fur: "#ffffff", line: "#e9b5c6", patch: null, eye: "#4a2a35" },
  caramel: { name: "Caramel", fur: "#f6c690", line: "#d29a60", patch: "#e7a25c", eye: "#4a2a35" },
  black: { name: "Midnight", fur: "#3c3137", line: "#251d21", patch: null, eye: "#ffd36b" },
  grey: { name: "Cloud", fur: "#cdc6d4", line: "#9d95a7", patch: "#aaa1b5", eye: "#4a2a35" },
  calico: { name: "Calico", fur: "#ffffff", line: "#e2b49a", patch: "#f2a65a", patch2: "#4d3c40", eye: "#4a2a35" },
};
// Accessories drawn on the cat, coloured with the current theme's accent.
export const ACCESSORIES = {
  none: "No accessory", bow: "Bow", bell: "Bell collar", flower: "Flower", scarf: "Scarf", beret: "Beret",
};
const A = "fill:var(--me)", A2 = "fill:var(--you)";
const ACC_SVG = {
  bow: `<g class="acc"><path d="M50 9l-5-4v8z" style="${A}"/><path d="M50 9l5-4v8z" style="${A}"/><circle cx="50" cy="9" r="1.8" style="${A2}"/></g>`,
  bell: `<g class="acc"><path d="M36 33q11 6 22 0" fill="none" stroke-width="3" stroke-linecap="round" style="stroke:var(--me)"/>
    <circle cx="47" cy="37" r="2.6" fill="#f2cc6b" stroke="#c99a35" stroke-width=".8"/></g>`,
  flower: `<g class="acc">${[0, 72, 144, 216, 288].map((a) => `<circle cx="${(39 + 3 * Math.cos(a * Math.PI / 180)).toFixed(1)}" cy="${(12 + 3 * Math.sin(a * Math.PI / 180)).toFixed(1)}" r="2.3" style="${A}"/>`).join("")}<circle cx="39" cy="12" r="1.6" fill="#f2cc6b"/></g>`,
  scarf: `<g class="acc"><path d="M35 32q12 7 24-1l1 4q-12 8-26 1z" style="${A}"/><path d="M39 35l-3 9 5-1 1-7z" style="${A2}"/></g>`,
  beret: `<g class="acc"><ellipse cx="46" cy="12" rx="11" ry="4.5" style="${A}"/><circle cx="46" cy="7.5" r="1.6" style="${A}"/></g>`,
};
const W = 64, H = 56, G = 1500;

function catSVG(c, acc) {
  const p = c.patch ? `<path d="M22 30c5-4 12-4 16 1-4 5-11 6-16-1z" fill="${c.patch}"/>` : "";
  const p2 = c.patch2 ? `<path d="M41 13l5 6-6 2z" fill="${c.patch2}"/><circle cx="24" cy="40" r="4" fill="${c.patch2}"/>` : "";
  const s = `stroke="${c.line}" stroke-width="1.6"`;
  return `<svg viewBox="0 0 64 56" aria-hidden="true">
    <path class="tail" d="M15 40 C4 37 3 24 9 18" fill="none" stroke="${c.line}" stroke-width="7" stroke-linecap="round"/>
    <path class="tail" d="M15 40 C4 37 3 24 9 18" fill="none" stroke="${c.fur}" stroke-width="4.4" stroke-linecap="round" style="animation-delay:0s"/>
    <rect class="leg back a" x="17" y="43" width="6" height="10" rx="3" fill="${c.fur}" ${s}/>
    <rect class="leg back b" x="24" y="43" width="6" height="10" rx="3" fill="${c.fur}" ${s}/>
    <g class="body-g">
      <ellipse cx="30" cy="39" rx="17" ry="11" fill="${c.fur}" ${s}/>${p}
      <path d="M36 15 L38 3 L46 11 Z" fill="${c.fur}" ${s} stroke-linejoin="round"/>
      <path d="M50 11 L58 3 L59 16 Z" fill="${c.fur}" ${s} stroke-linejoin="round"/>
      <circle cx="47" cy="24" r="13" fill="${c.fur}" ${s}/>${p2}
      <path d="M38.5 8 L40 13 L43 11 Z" fill="#ffb3c8"/><path d="M53 11 L56.5 7 L57 13 Z" fill="#ffb3c8"/>
      <g class="eye-open" fill="${c.eye}"><ellipse cx="42.5" cy="24" rx="2" ry="2.6"/><ellipse cx="52" cy="24" rx="2" ry="2.6"/>
        <circle cx="43.2" cy="23" r=".7" fill="#fff"/><circle cx="52.7" cy="23" r=".7" fill="#fff"/></g>
      <g class="eye-closed" fill="none" stroke="${c.eye}" stroke-width="1.6" stroke-linecap="round"><path d="M40.5 24.5q2 1.8 4 0"/><path d="M50 24.5q2 1.8 4 0"/></g>
      <circle cx="39.5" cy="29" r="2.6" fill="#ffb3c8" opacity=".7"/><circle cx="55" cy="29" r="2.6" fill="#ffb3c8" opacity=".7"/>
      <path d="M45 28.5q1.2 1.4 2.3 0q1.1 1.4 2.3 0" fill="none" stroke="${c.eye}" stroke-width="1.2" stroke-linecap="round"/>
      <rect class="paw-up" x="40" y="30" width="6" height="9" rx="3" fill="${c.fur}" ${s}/>
      <text class="zzz" x="56" y="6" font-size="9" font-weight="800" fill="#9b6b7d">z z</text>
      ${ACC_SVG[acc] || ""}
    </g>
    <rect class="leg front a" x="35" y="43" width="6" height="10" rx="3" fill="${c.fur}" ${s}/>
    <rect class="leg front b" x="42" y="43" width="6" height="10" rx="3" fill="${c.fur}" ${s}/>
  </svg>`;
}

// ── the world: the dock is the floor, screen sides are walls ───────────────
// The left wall is the sidebar's edge on wide screens (it stays visible there).
function leftWall() {
  const sb = document.querySelector(".sidebar");
  if (!sb || !matchMedia("(min-width: 900px)").matches) return 0;
  return Math.max(0, sb.getBoundingClientRect().right);
}
function floor() {
  const nav = document.querySelector(".nav");
  const r = nav?.getBoundingClientRect();
  // (offsetParent is always null for position:fixed, so measure the box instead)
  // The dock is the floor while it's on screen; when it's hidden (scrolling, wide
  // screens) the cats stand on the bottom of the screen instead.
  if (r && r.height > 0 && r.top < innerHeight - 8) {
    return { y: r.top + 3 - H, left: r.left + 6, right: r.right - W - 6 };
  }
  const L = leftWall();
  return { y: innerHeight - H - 4, left: L + 4, right: innerWidth - W - 4 };
}

class Cat {
  constructor({ id, coat, name, acc, lines, entering = false, away = false }) {
    this.id = id; this.lines = lines; this.name = name; this.away = away;
    this.el = document.createElement("div");
    this.el.className = "cat sit";
    this.el.setAttribute("role", "img");
    this.el.setAttribute("aria-label", `${name} the cat`);
    this.el.innerHTML = catSVG(COATS[coat] || COATS.white, acc) + `<span class="cat-name">${name.replace(/[<>&]/g, "")}</span>`;
    document.body.append(this.el);
    const f = floor();
    this.x = entering ? (Math.random() < 0.5 ? -W : innerWidth) : f.left + Math.random() * (f.right - f.left);
    this.y = f.y; this.vx = 0; this.vy = 0; this.dir = 1;
    this.state = "sit"; this.until = 0; this.target = null;
    if (away) { this.x = f.right; this.idle("sleep", 30); }
    else if (entering) this.walkTo(f.left + Math.random() * (f.right - f.left), 70);
    this.bind();
  }

  set(state) {
    this.state = state;
    this.el.className = `cat ${state}${this.away ? " away" : ""}`;
    this.el.style.setProperty("--dir", this.dir);
  }
  walkTo(x, speed = 46) { this.target = x; this.speed = speed; this.dir = x >= this.x ? 1 : -1; this.set("walk"); }
  idle(state, secs) { this.set(state); this.until = performance.now() + secs * 1000; }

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
    const atEdge = this.x <= f.left + 2 || this.x >= f.right - 2;
    if (atEdge && r < 0.35) {               // climb the wall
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
        if (this.x < lw) { this.x = lw; this.vx = Math.abs(this.vx) * 0.6; }
        if (this.x > innerWidth - W) { this.x = innerWidth - W; this.vx = -Math.abs(this.vx) * 0.6; }
        if (this.y < 0) { this.y = 0; this.vy = Math.abs(this.vy) * 0.3; }
        if (this.y >= f.y) {
          this.y = f.y; this.x = Math.max(f.left, Math.min(f.right, this.x));
          if (this.vy > 900) burstAt(this.x + W / 2, this.y + H, { kind: "star", n: 8, power: 0.5, size: 9 });
          this.vx = 0; this.vy = 0; this.set("land");
          this.until = now + 600; this.state = "landed";
        }
        break;
      }
      case "landed":
        if (now > this.until) this.idle("sit", 1.5);
        break;
      case "drag":
        break;
      default:
        this.y = f.y;
        this.x = Math.max(f.left, Math.min(f.right, this.x));
        if (now > this.until) this.decide(now);
    }
    this.el.style.transform = `translate(${this.x.toFixed(1)}px, ${this.y.toFixed(1)}px)`;
  }

  bind() {
    let start = null, moved = false, hist = [];
    this.el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.el.setPointerCapture(e.pointerId);
      start = { x: e.clientX, y: e.clientY, ox: e.clientX - this.x, oy: e.clientY - this.y };
      moved = false; hist = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
    });
    this.el.addEventListener("pointermove", (e) => {
      if (!start) return;
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) { moved = true; this.set("drag"); this.say("nya?!", 900); }
      if (moved) {
        this.x = e.clientX - start.ox; this.y = e.clientY - start.oy;
        this.dir = e.clientX >= hist[hist.length - 1].x ? 1 : -1;
        this.el.style.setProperty("--dir", this.dir);
        hist.push({ x: e.clientX, y: e.clientY, t: performance.now() });
        if (hist.length > 5) hist.shift();
      }
    });
    const release = (e) => {
      if (!start) return;
      if (moved) {   // throw
        const a = hist[0], b = hist[hist.length - 1], dt = Math.max(16, b.t - a.t) / 1000;
        this.vx = Math.max(-1600, Math.min(1600, (b.x - a.x) / dt));
        this.vy = Math.max(-1600, Math.min(1600, (b.y - a.y) / dt));
        this.set("fall");
        if (Math.hypot(this.vx, this.vy) > 900) this.say("wheee!", 1200);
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
      this.say("nom nom 🐟", 1600); this.idle("eat", 1.8); play("treat");
      setTimeout(() => this.state === "eat" && this.idle("happy", 1.2), 1800);
      return;
    }
    this.pets = (this.pets || 0) + 1;
    play("pet");
    burstAt(e.clientX, e.clientY - 10, { kind: "heart", n: 10, power: 0.55, size: 12 });
    navigator.vibrate?.([10, 30, 10]);
    if (this.pets % 5 === 0) { this.say("ZOOMIES!!", 1200); this.walkTo(this.x < innerWidth / 2 ? floor().right : floor().left, 220); return; }
    this.say(this.away ? "zzz… (sleeping)" : this.lines[Math.floor(Math.random() * this.lines.length)]);
    this.idle("happy", 1.2);
    setTimeout(() => this.state === "happy" && this.idle("sit", 2), 1200);
  }

  remove() { this.el.remove(); }
}

// ── the two cats ────────────────────────────────────────────────────────────
let mine = null, theirs = null, raf = 0, last = 0, lastMeet = 0;

function catFor(user, fallbackCoat) {
  const prof = user?.profile || {};
  const coat = prof.cat_coat || fallbackCoat;
  return { coat, name: prof.cat_name || COATS[coat]?.name || "Kitty", acc: prof.cat_acc || "none" };
}
function defaultCoat(user) {
  // Stable per person, so both phones show the same cat for the same person.
  const ids = [store.me?.id, store.partner?.id].filter(Boolean).sort((a, b) => a - b);
  return ids.indexOf(user?.id) === 1 ? "caramel" : "white";
}

function loop(t) {
  const dt = Math.min(0.05, (t - last) / 1000 || 0.016);
  last = t;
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
  raf = mine || theirs ? requestAnimationFrame(loop) : 0;
}
function run() { if (!raf && (mine || theirs)) { last = performance.now(); raf = requestAnimationFrame(loop); } }

function syncPartnerCat() {
  const s = fxGet();
  if (!s.cats || s.level === "off" || !store.partner) {
    if (theirs) { theirs.remove(); theirs = null; }
    return;
  }
  const online = !!store.live.partner?.online;
  if (!theirs) {
    const c = catFor(store.partner, defaultCoat(store.partner));
    theirs = new Cat({ id: "partner", ...c, entering: online, away: !online,
      lines: [`${(store.partner?.display_name ?? "your partner")} is here!`, "mew!", "♥", "hello~", "mrrrp"] });
    if (online) theirs.say(`${(store.partner?.display_name ?? "your partner")}'s ${c.name}`, 2500);
    run();
  } else if (theirs.away === online) {
    theirs.setAway(!online);
  }
}

export function startCats() {
  const s = fxGet();
  stopCats();
  if (!s.cats || s.level === "off" || !store.me) return;
  const c = catFor(store.me, defaultCoat(store.me));
  const partner = store.partner?.display_name;
  mine = new Cat({ id: "me", ...c,
    lines: ["nya~", "mrrp?", "purrr…", "♥", "feed me?", partner ? `miss ${partner}?` : "hi!", "pet me more", "☕?"] });
  syncPartnerCat();
  run();
}
export function stopCats() {
  mine?.remove(); theirs?.remove(); mine = theirs = null;
  cancelAnimationFrame(raf); raf = 0;
}

export function initCats() {
  bus.on("live", syncPartnerCat);
  bus.on("profile", startCats);
  fxOn(startCats);
  addEventListener("resize", () => { for (const c of [mine, theirs]) if (c && c.state !== "drag") c.set("fall"); });
}
