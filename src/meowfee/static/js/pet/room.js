// pet/room — a pet's own room: wallpaper, floor, windows with the real sky,
// furniture and decor, and the pet living in it (walking, napping in its bed,
// eating at its bowl, chasing toys). Also the decorating mode: drag things
// around (touch or mouse), or use the buttons and arrow keys.
//
// Room space is 400 × 300 units (see catalog.js); everything is positioned in
// percentages of that, so the room scales from a 360 px phone to a desktop.
import { h } from "../core.js";
import { petSVG } from "../fx/pets.js";
import { upgrade3D } from "../fx/pet3d.js";
import { fxGet, fxOn } from "../fx/state.js";
import { burstAt } from "../fx/particles.js";
import { petVoice } from "../fx/sound.js";
import { item, itemSVG, roomBackSVG, phaseNow, foodIcon } from "./catalog.js";

export const RW = 400, RH = 300, WALL = 184, FLOOR_TOP = 204;
const PW = 64, PH = 56;
const pct = (v, of) => `${(v / of) * 100}%`;
const still = () => fxGet().level === "off";
const rnd = (a, b) => a + Math.random() * (b - a);

/** Where an item sits (room units): left/top/width/height. */
export function boxOf(k, x, y) {
  const it = item(k);
  if (!it) return { left: x, top: y, w: 0, h: 0 };
  return { left: x - it.w / 2, top: it.zone === "wall" ? y - it.h / 2 : y - it.h, w: it.w, h: it.h };
}
/** Keep an item inside its zone: things hang on the wall, stand on the floor. */
export function clampPos(k, x, y) {
  const it = item(k);
  if (!it) return { x, y };
  const cx = Math.max(it.w / 2 - 6, Math.min(RW - it.w / 2 + 6, x));
  if (it.zone === "wall") return { x: cx, y: Math.max(it.h / 2 + 2, Math.min(WALL - it.h / 2, y)) };
  if (it.zone === "rug") return { x: cx, y: Math.max(FLOOR_TOP + it.h * 0.4, Math.min(RH, y)) };
  return { x: cx, y: Math.max(FLOOR_TOP, Math.min(RH - 2, y)) };
}
const zOf = (k, y) => { const z = item(k)?.zone; return z === "rug" ? 2 : z === "wall" ? 4 : 10 + Math.round(y); };

// ── the pet that lives here ─────────────────────────────────────────────────
class Actor {
  constructor(room, looks, { guest = false } = {}) {
    this.room = room; this.guest = guest; this.looks = looks;
    this.el = h("div.rpet.sit", { "aria-hidden": "true" });
    this.draw();
    this.x = guest ? rnd(250, 330) : rnd(140, 260); this.y = rnd(240, 285);
    this.dir = guest ? -1 : 1; this.state = "sit"; this.until = performance.now() + 1500; this.path = null; this.onArrive = null;
    this.seat = null;   // the furniture it's on (sofa, cat tree…), if any
    this.place();
  }
  draw() {
    const l = this.looks;
    this.el.dataset.species = l.species;
    // A live 3D pet just changes its looks in place: the canvas stays, so nothing flashes.
    if (this.p3?.alive?.()) {
      this.el.querySelector(":scope > svg")?.remove();
      this.el.querySelector(".rpet-name").textContent = l.name;
      this.el.insertAdjacentHTML("afterbegin", petSVG(l.species, l.coat, l.acc, l.outfit));
      this.p3.setLooks(l);
      return;
    }
    this.p3?.destroy();
    this.el.innerHTML = petSVG(l.species, l.coat, l.acc, l.outfit);
    this.el.append(h("span.rpet-name.no-i18n", l.name));
    this.p3 = upgrade3D(this.el, l);   // the 3D pet, once it's ready (the drawing, hidden, until then)
  }
  setLooks(l) { if (JSON.stringify(l) !== JSON.stringify(this.looks)) { this.looks = l; this.draw(); this.set(this.state); } }
  place() {
    this.el.style.left = pct(this.x - PW / 2, RW);
    this.el.style.top = pct(this.y - PH, RH);
    this.el.style.zIndex = String(12 + Math.round(this.y) + (this.seat ? 40 : 0));
  }
  set(state, secs) {
    this.state = state;
    this.el.className = `rpet ${state}${this.guest ? " guest" : ""}`;
    this.el.style.setProperty("--dir", this.dir);
    if (secs != null) this.until = performance.now() + secs * 1000;
  }
  walkTo(x, y, then, speed = 46) {
    if (this.seat) this.hopDown();
    x = Math.max(PW / 2, Math.min(RW - PW / 2, x)); y = Math.max(FLOOR_TOP + 14, Math.min(RH - 4, y));
    this.path = { x, y, speed }; this.onArrive = then || null;
    this.dir = x >= this.x ? 1 : -1;
    this.set(speed > 80 ? "chase" : "walk");
    if (still()) { this.x = x; this.y = y; this.place(); this.arrive(); }
  }
  arrive() {
    this.path = null;
    const f = this.onArrive; this.onArrive = null;
    if (f) f(); else this.set("sit", rnd(2, 5));
  }
  hopOn(it) {
    const spot = useSpot(it);
    this.seat = it; this.x = spot.x; this.y = spot.y; this.place();
    this.set("land", 0.5);
  }
  hopDown() { if (!this.seat) return; this.y = Math.min(RH - 4, this.seat.y + 6); this.seat = null; this.place(); }
  step(dt) {
    if (!this.path) return;
    const dx = this.path.x - this.x, dy = this.path.y - this.y, d = Math.hypot(dx, dy), v = this.path.speed * dt;
    if (d <= v) { this.x = this.path.x; this.y = this.path.y; this.place(); this.arrive(); return; }
    this.x += (dx / d) * v; this.y += (dy / d) * v;
    if (Math.abs(dx) > 1) { const nd = dx > 0 ? 1 : -1; if (nd !== this.dir) { this.dir = nd; this.el.style.setProperty("--dir", nd); } }
    this.place();
  }
  /** Screen position of its head (for hearts and bubbles). */
  screen() { const r = this.el.getBoundingClientRect(); return { x: r.left + r.width * (this.dir > 0 ? 0.72 : 0.28), y: r.top + r.height * 0.3 }; }
}

// where a pet goes to use a thing
function useSpot(it) {
  const def = item(it.k) || {};
  if (def.use === "bed") return { x: it.x, y: it.y - def.h * (it.k === "bed_house" ? 0.02 : 0.3) };
  if (def.use === "seat") return { x: it.x + (it.f ? 8 : -8), y: it.y - def.h * 0.28 };
  if (def.use === "perch") return { x: it.x + (it.f ? 6 : -6), y: it.y - def.h + 26 };
  if (def.use === "bowl") { const left = it.x - 36 > 30; return { x: left ? it.x - 34 : it.x + 34, y: Math.min(RH - 4, it.y + 3), dir: left ? 1 : -1 }; }
  return { x: it.x + (Math.random() < 0.5 ? -24 : 24), y: Math.min(RH - 4, it.y + 4) };
}

/**
 * Show a room in `host`.
 * opts: room {wall, floor, items}, looks, state (pet state: needs, asleep…),
 *       guest (the visiting pet's looks, or null), label, onStroke(), onTapFloor()
 */
export function mountRoom(host, opts) {
  let room = clone(opts.room), state = opts.state || {}, phase = phaseNow();
  const el = h("div.room", { role: "group", "aria-label": opts.label || "Pet room" });
  const back = h("div.room-back");
  const layer = h("div.room-layer");
  const dark = h("div.room-dark");
  const glow = h("div.room-glow");
  const fx = h("div.room-fx", { "aria-hidden": "true" });
  el.append(back, layer, dark, glow, fx);
  host.append(el);

  const me = new Actor(el, opts.looks);
  let guest = null;
  layer.append(me.el);
  const nodes = [];
  let foodIn = null, editing = null, alive = true;

  function lit() { return phase !== "day" || state.asleep; }
  function drawBack() { back.innerHTML = roomBackSVG(room.wall, room.floor, phase); }
  function drawItems() {
    for (const n of nodes.splice(0)) n.remove();
    room.items.forEach((it, i) => {
      const def = item(it.k);
      if (!def) return;
      const b = boxOf(it.k, it.x, it.y);
      const n = h("div.ritem", { "data-i": i, "data-k": it.k, "data-zone": def.zone,
        style: { left: pct(b.left, RW), top: pct(b.top, RH), width: pct(b.w, RW), height: pct(b.h, RH), zIndex: String(zOf(it.k, it.y)) } });
      const inner = h("div.ritem-art", { style: { transform: `rotate(${it.r || 0}deg) scaleX(${it.f ? -1 : 1})` } });
      inner.innerHTML = itemSVG(it.k, { phase, lit: lit(), food: def.use === "bowl" && foodIn, time: new Date() });
      n.append(inner);
      if (editing) {
        n.tabIndex = 0; n.setAttribute("role", "button"); n.setAttribute("aria-label", def.name);
        if (editing.sel === i) n.classList.add("sel");
        bindDrag(n, i);
      }
      nodes.push(n); layer.append(n);
    });
    drawLight();
  }
  function drawLight() {
    const level = state.asleep ? (phase === "day" ? 0.42 : 0.6) : phase === "night" ? 0.3 : phase === "dusk" ? 0.1 : 0;
    dark.style.opacity = String(editing ? Math.min(level, 0.15) : level);
    glow.replaceChildren();
    if (!lit()) return;
    for (const it of room.items) {
      const def = item(it.k);
      if (!def?.light) continue;
      const [lx, ly, r] = def.light, b = boxOf(it.k, it.x, it.y);
      const cx = b.left + (it.f ? def.w - lx : lx), cy = b.top + ly;
      glow.append(h("i", { style: { left: pct(cx - r * 1.6, RW), top: pct(cy - r * 1.6, RH), width: pct(r * 3.2, RW), height: pct(r * 3.2, RH) } }));
    }
  }
  drawBack(); drawItems();

  // ── the pet's little life ──
  const find = (use) => room.items.filter((it) => item(it.k)?.use === use);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  function goSleep(a = me) {
    const bed = pick(find("bed"));
    if (bed) a.walkTo(bed.x, bed.y + 4, () => { const s = useSpot(bed); a.seat = bed; a.x = s.x; a.y = s.y; a.place(); a.set("sleep", 9999); });
    else a.set("sleep", 9999);
  }
  function think(a, t) {
    if (a.path || t < a.until) return;
    if (!a.guest && state.asleep) { if (a.state !== "sleep") goSleep(a); return; }
    if (a.state === "sleep" && !a.guest && !state.asleep && a.until > t) return;
    const n = state.needs || {}, r = Math.random();
    if (!a.guest && (n.energy ?? 80) < 30 && r < 0.3) { goSleep(a); a.until = t + 12000; return; }
    const seats = [...find("seat"), ...find("perch")], toys = find("toy");
    if (r < 0.38) a.walkTo(rnd(40, 360), rnd(FLOOR_TOP + 16, RH - 6));
    else if (r < 0.52) a.set("sit", rnd(3, 6));
    else if (r < 0.62) a.set("groom", 2.5);
    else if (r < 0.68) a.set("stretch", 2.2);
    else if (r < 0.8 && toys.length) { const toy = pick(toys); a.walkTo(toy.x + (Math.random() < 0.5 ? -26 : 26), Math.min(RH - 4, toy.y + 4), () => { a.dir = toy.x > a.x ? 1 : -1; a.set("happy", 2.5); }); }
    else if (r < 0.9 && seats.length) { const s = pick(seats); a.walkTo(s.x, Math.min(RH - 4, s.y + 4), () => { a.hopOn(s); setTimeout(() => a.state === "land" && a.set("sit", rnd(5, 9)), 500); }); }
    else if (guest && a === me) { const o = guest; a.walkTo(o.x + (o.x > 200 ? -40 : 40), o.y, () => { a.dir = o.x > a.x ? 1 : -1; a.set("happy", 2.5); o.dir = -a.dir; o.set("happy", 2.5); heartsAt(a); }); }
    else a.set("sit", rnd(2, 4));
  }
  let raf = 0, last = 0;
  function loop(t) {
    if (!alive) return;
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t;
    if (!editing) for (const a of [me, guest]) if (a) { a.step(dt); think(a, t); }
    raf = requestAnimationFrame(loop);
  }
  function startLoop() { if (!still() && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); } }
  if (state.asleep) { const bed = find("bed")[0]; if (bed) { const s = useSpot(bed); me.seat = bed; me.x = s.x; me.y = s.y; me.place(); } me.set("sleep", 9999); }
  startLoop();
  // the sky and clock follow real time
  // Turning 3D on or off in Settings swaps the pets straight away.
  let d3Was = fxGet().d3;
  const offFx = fxOn((s) => { if ((s.d3 === "off") !== (d3Was === "off")) { for (const a of [me, guest]) if (a) { a.draw(); a.set(a.state); } } d3Was = s.d3; });
  const tick = setInterval(() => { const p = phaseNow(); if (p !== phase) { phase = p; drawBack(); } if (!editing) drawItems(); }, 60000);

  // ── touch: stroke the pet, tap the floor to call it over ──
  let stroke = null;
  me.el.addEventListener("pointerdown", (e) => { if (editing) return; stroke = { x: e.clientX, y: e.clientY, d: 0 }; me.el.setPointerCapture?.(e.pointerId); });
  me.el.addEventListener("pointermove", (e) => {
    if (!stroke) return;
    stroke.d += Math.hypot(e.clientX - stroke.x, e.clientY - stroke.y); stroke.x = e.clientX; stroke.y = e.clientY;
    if (stroke.d > 90) { stroke.d = 0; stroke.moved = true; me.set("happy", 2); heartsAt(me, 6); opts.onStroke?.(); }
  });
  const endStroke = () => { if (stroke && !stroke.moved) { petVoice(me.looks.species, "meow"); me.set("happy", 1.5); heartsAt(me, 4); } stroke = null; };
  me.el.addEventListener("pointerup", endStroke);
  me.el.addEventListener("pointercancel", () => (stroke = null));
  el.addEventListener("click", (e) => {
    if (editing || e.target.closest(".rpet, .room-mode") || state.asleep || mode?.kind === "laser") return;
    const r = el.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * RW, y = ((e.clientY - r.top) / r.height) * RH;
    if (mode?.kind === "ball") return;   // the ball handles its own taps and swipes
    if (y > FLOOR_TOP) me.walkTo(x, y);
  });

  // Bursts only while the pet is on the page: after you leave mid-action it would read as the corner.
  function heartsAt(a, n = 10) { if (!alive || !a.el.isConnected) return; const p = a.screen(); burstAt(p.x, p.y, { kind: "heart", n, power: 0.5, size: 12 }); }
  const starsAt = (a, opts) => { if (!alive || !a.el.isConnected) return; const p = a.screen(); burstAt(p.x, p.y, { kind: "star", n: 12, power: 0.6, size: 10, ...opts }); };
  function popup(html, x, y, cls = "") {
    const s = h(`span.room-pop${cls}`, { style: { left: pct(x, RW), top: pct(y, RH) } });
    s.innerHTML = html; fx.append(s);
    setTimeout(() => s.remove(), 1800);
    return s;
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, still() ? Math.min(ms, 300) : ms));
  const walk = (x, y, speed) => new Promise((r) => me.walkTo(x, y, r, speed));

  // ── care reactions ──
  async function feed(food = "kibble") {
    const bowl = find("bowl")[0];
    me.set("sit"); me.until = performance.now() + 60000;
    if (bowl) {
      foodIn = food; drawItems();
      popup(foodIcon(food), bowl.x - 12, bowl.y - 40, ".drop");
      const s = useSpot(bowl);
      await walk(s.x, s.y, 95);
      me.dir = s.dir; me.set("eat");
    } else {
      popup(foodIcon(food), me.x - 12, me.y - 70, ".drop");
      me.set("eat");
    }
    petVoice(me.looks.species, "munch");
    await wait(2600);
    foodIn = null; drawItems();
    me.set("happy", 2); heartsAt(me, 8);
  }
  // ── play modes (ball, laser): one at a time, always cleaned up, with a Done bar ──
  let mode = null;   // { kind, end(), throwTo? }
  function endMode() { const m = mode; mode = null; m?.end(); }
  function modeBar(text, onStop) {
    const bar = h("div.room-mode", { role: "status" }, h("span", text),
      h("button.room-mode-stop", { type: "button", onclick: (e) => { e.stopPropagation(); onStop(); } }, "Done"));
    el.append(bar);
    return bar;
  }
  // While a toy is out, a finger drag in the room plays with it instead of scrolling the page.
  const grabTouch = () => { const was = el.style.touchAction; el.style.touchAction = "none"; return () => { el.style.touchAction = was; }; };
  const roomPoint = (e) => { const r = el.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * RW, y: ((e.clientY - r.top) / r.height) * RH }; };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  /** Ball: it waits by your pet. Tap the floor to throw it there, or swipe to fling it; throw
   *  again any time (even mid-fetch) and your pet turns to chase the new throw. */
  function ballMode() {
    return new Promise((done) => {
      endMode();
      const ball = h("div.room-ball");
      ball.innerHTML = itemSVG("toy_ball");
      fx.append(ball);
      let bx = 0, by = 0, lift = 0;   // where it is (room units) and how high above the floor
      const draw = () => { const k = el.clientWidth / RW; ball.style.transform = `translate(${(bx - 9) * k}px, ${(by - 18 - lift) * k}px)`; };
      const atPaws = () => { bx = clamp(me.x + 16 * (me.dir || 1), 16, RW - 16); by = me.y - 4; lift = 0; ball.classList.remove("rolling"); draw(); };
      me.hopDown?.(); atPaws();
      let flight = 0, throws = 0, idle = 0, start = null;
      const stop = () => { if (mode?.kind === "ball") endMode(); };
      const restartIdle = () => { clearTimeout(idle); idle = setTimeout(stop, 25000); };
      const bar = modeBar("Tap or swipe to throw", stop);
      const release = grabTouch();
      // A quick arc from wherever the ball is now, then a little bounce.
      const fly = (x, y) => {
        const id = ++flight, sx = bx, sy = by, sl = lift, dist = Math.hypot(x - sx, y - sy);
        const dur = still() ? 0 : Math.min(560, 200 + dist * 1.1), peak = Math.min(80, 16 + dist * 0.3), t0 = performance.now();
        ball.classList.add("rolling");
        const frame = (t) => {
          if (id !== flight || !ball.isConnected) return;
          const p = dur ? Math.min(1, (t - t0) / dur) : 1, e = 1 - (1 - p) * (1 - p);
          bx = sx + (x - sx) * e; by = sy + (y - sy) * e;
          lift = sl * (1 - p) + 4 * peak * p * (1 - p);
          draw();
          if (p < 1) return requestAnimationFrame(frame);
          const b0 = performance.now();   // bounce
          const hop = (t2) => {
            if (id !== flight || !ball.isConnected) return;
            const q = Math.min(1, (t2 - b0) / 220); lift = 4 * 9 * q * (1 - q); draw();
            if (q < 1) requestAnimationFrame(hop); else ball.classList.remove("rolling");
          };
          if (!still()) requestAnimationFrame(hop);
        };
        requestAnimationFrame(frame);
        return id;
      };
      const throwTo = (x, y) => {
        x = clamp(x, 24, RW - 24); y = clamp(y, FLOOR_TOP + 16, RH - 6);
        throws++; restartIdle();
        const id = fly(x, y);
        // Off it goes straight away, faster the further it has to run.
        const run = Math.hypot(x - me.x, y - me.y);
        setTimeout(() => {
          if (id !== flight || mode?.kind !== "ball") return;
          me.walkTo(x + (x > me.x ? -14 : 14), Math.min(RH - 4, y + 2), () => {
            if (id !== flight || mode?.kind !== "ball") return;
            me.dir = x > me.x ? 1 : -1; me.set("happy", 1); heartsAt(me, 3); atPaws();
          }, clamp(run * 1.4, 150, 240));
        }, still() ? 0 : 90);
      };
      const down = (e) => {
        if (e.target.closest(".room-mode") || e.button > 0) return;
        start = { ...roomPoint(e), t: performance.now(), id: e.pointerId };
        el.setPointerCapture?.(e.pointerId);
      };
      const up = (e) => {
        if (!start || e.pointerId !== start.id) return;
        const p = roomPoint(e), dx = p.x - start.x, dy = p.y - start.y, len = Math.hypot(dx, dy);
        const ms = Math.max(16, performance.now() - start.t);
        start = null;
        if (len < 14) return throwTo(p.x, p.y);   // a tap: throw it there
        // A swipe: fling it that way, further for a faster flick.
        const reach = clamp((len / ms) * 260, 80, 380);
        throwTo(bx + (dx / len) * reach, by + (dy / len) * reach);
      };
      const cancel = () => { start = null; };
      el.addEventListener("pointerdown", down); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", cancel);
      addEventListener("resize", draw);
      mode = {
        kind: "ball",
        end() {
          flight++; clearTimeout(idle); ball.remove(); bar.remove(); release();
          el.removeEventListener("pointerdown", down); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", cancel);
          removeEventListener("resize", draw);
          me.set("happy", 2); starsAt(me, { n: 10 });
          petVoice(me.looks.species, "trill");
          done(throws);
        },
      };
      restartIdle();
    });
  }
  async function play(toy) {
    if (!toy || toy === "toy_ball") return ballMode();
    endMode();
    me.until = performance.now() + 60000;
    {
      const placed = room.items.find((it) => it.k === toy);
      const at = placed || { x: rnd(80, 320), y: rnd(240, 290) };
      let tmp = null;
      if (!placed) { tmp = popup(itemSVG(toy), at.x - 12, at.y - 22, ".toy"); }
      await walk(at.x + (at.x > me.x ? -26 : 26), Math.min(RH - 4, at.y + 4), 90);
      me.dir = at.x > me.x ? 1 : -1;
      me.set("dance"); await wait(1800); tmp?.remove();
    }
    me.set("happy", 2); starsAt(me);
    petVoice(me.looks.species, "trill");
  }
  /** Laser pointer: the dot sits right under your finger (or mouse) every frame, or wanders
   *  by itself until you touch the room; your pet races after it. Until Done. */
  function laserPlay(ms = 30000) {
    return new Promise((done) => {
      endMode();
      const dot = h("div.room-laser.auto");
      fx.append(dot);
      let tx = rnd(60, 340), ty = rnd(220, 290), auto = true, raf = 0;
      const draw = () => { const k = el.clientWidth / RW; dot.style.transform = `translate(${(tx - 4) * k}px, ${(ty - 4) * k}px)`; };
      const chase = () => {
        const px = tx, py = Math.max(FLOOR_TOP + 14, ty + 12), d = Math.hypot(me.x - px, me.y - py);
        if (d < 8) { if (!me.path && me.state !== "happy") me.set("happy"); return; }
        me.walkTo(px, py, () => me.set("happy"), clamp(d * 2.4, 130, 280));   // closes in fast, slows near the dot
      };
      const frame = () => { raf = 0; draw(); chase(); };
      const schedule = () => { if (!raf) raf = requestAnimationFrame(frame); };
      const at = (e) => {
        if (e.target.closest?.(".room-mode")) return;
        const p = roomPoint(e);
        if (auto) { auto = false; dot.classList.remove("auto"); }
        tx = clamp(p.x, 4, RW - 4); ty = clamp(p.y, FLOOR_TOP - 40, RH - 4);
        schedule();
      };
      const down = (e) => { if (e.target.closest(".room-mode")) return; el.setPointerCapture?.(e.pointerId); at(e); };
      el.addEventListener("pointerdown", down); el.addEventListener("pointermove", at);
      addEventListener("resize", draw);
      const release = grabTouch();
      const stop = () => { if (mode?.kind === "laser") endMode(); };
      const bar = modeBar("Move your finger", stop);
      const t0 = performance.now();
      const iv = setInterval(() => {
        if (auto && Math.random() < 0.25) { tx = rnd(40, 360); ty = rnd(200, 292); schedule(); }
        else if (me.path || Math.hypot(me.x - tx, me.y - Math.max(FLOOR_TOP + 14, ty + 12)) > 8) schedule();   // keep chasing a still dot
        if (performance.now() - t0 > ms) stop();
      }, 250);
      me.hopDown?.(); draw(); chase();
      mode = { kind: "laser", end() {
        clearInterval(iv); cancelAnimationFrame(raf); release();
        el.removeEventListener("pointerdown", down); el.removeEventListener("pointermove", at); removeEventListener("resize", draw);
        dot.remove(); bar.remove(); me.set("sit", 3); heartsAt(me, 6); done();
      } };
    });
  }
  async function bathe() {
    me.until = performance.now() + 60000; me.set("groom");
    for (let i = 0; i < 14; i++) {
      const b = h("i.room-bubble", { style: { left: pct(me.x + rnd(-30, 22), RW), top: pct(me.y - rnd(10, 50), RH), "--s": rnd(0.6, 1.4).toFixed(2), animationDelay: `${(i * 0.12).toFixed(2)}s` } });
      fx.append(b); setTimeout(() => b.remove(), 2600);
    }
    await wait(2600);
    starsAt(me, { n: 14, colors: ["#ffffff", "#c9e4f6", "#fff3c4"] });
    me.set("happy", 2);
  }
  async function cuddle() { me.until = performance.now() + 3000; me.set("happy", 2.5); heartsAt(me, 14); petVoice(me.looks.species, "purr"); }

  // ── decorating ──
  function bindDrag(n, i) {
    n.addEventListener("pointerdown", (e) => {
      e.preventDefault(); select(i);
      const r = el.getBoundingClientRect(), it = room.items[i], start = { x: e.clientX, y: e.clientY, ix: it.x, iy: it.y };
      try { n.setPointerCapture?.(e.pointerId); } catch { /* a pointer that's already gone */ } n.classList.add("drag");
      const mv = (ev) => {
        const dx = ((ev.clientX - start.x) / r.width) * RW, dy = ((ev.clientY - start.y) / r.height) * RH;
        moveTo(i, start.ix + dx, start.iy + dy, true);
      };
      const up = () => { n.removeEventListener("pointermove", mv); n.removeEventListener("pointerup", up); n.removeEventListener("pointercancel", up); n.classList.remove("drag"); moveTo(i, room.items[i].x, room.items[i].y); };
      n.addEventListener("pointermove", mv); n.addEventListener("pointerup", up); n.addEventListener("pointercancel", up);
    });
    n.addEventListener("keydown", (e) => {
      const step = e.shiftKey ? 20 : 5, m = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (m) { e.preventDefault(); nudge(m[0], m[1]); }
      else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeSel(); }
      else if (e.key === "f") flip();
      else if (e.key === "r") rotate();
    });
    n.addEventListener("focus", () => { if (editing && editing.sel !== i) select(i); });
  }
  function moveTo(i, x, y, live = false) {
    const it = room.items[i];
    let p = clampPos(it.k, x, y);
    if (!live && editing?.snap) p = clampPos(it.k, Math.round(p.x / 10) * 10, Math.round(p.y / 10) * 10);
    it.x = Math.round(p.x * 10) / 10; it.y = Math.round(p.y * 10) / 10;
    const n = nodes[i], b = boxOf(it.k, it.x, it.y);
    if (n) { n.style.left = pct(b.left, RW); n.style.top = pct(b.top, RH); n.style.zIndex = String(zOf(it.k, it.y)); }
    if (!live) { drawLight(); editing?.onChange?.(); }
  }
  function select(i) {
    if (!editing) return;
    editing.sel = i;
    nodes.forEach((n, j) => n.classList.toggle("sel", j === i));
    editing.onSelect?.(i == null ? null : room.items[i]);
  }
  const sel = () => (editing && editing.sel != null ? room.items[editing.sel] : null);
  function nudge(dx, dy) { const it = sel(); if (it) { moveTo(editing.sel, it.x + dx, it.y + dy); nodes[editing.sel]?.focus(); } }
  function flip() { const it = sel(); if (!it) return; it.f = it.f ? 0 : 1; if (!it.f) delete it.f; redrawKeep(); }
  function rotate() { const it = sel(); if (!it) return; let r = (it.r || 0) + 15; if (r > 45) r = -45; it.r = r; if (!r) delete it.r; redrawKeep(); }
  function layer2(dir) {   // forward/back among wall things (floor things sort by depth)
    const i = editing?.sel; if (i == null) return;
    const j = Math.max(0, Math.min(room.items.length - 1, i + dir));
    const [it] = room.items.splice(i, 1); room.items.splice(j, 0, it); editing.sel = j; redrawKeep();
  }
  function redrawKeep() { const i = editing?.sel; drawItems(); if (i != null) { select(i); nodes[i]?.focus(); } editing?.onChange?.(); }
  function removeSel() {
    const i = editing?.sel; if (i == null) return;
    room.items.splice(i, 1); editing.sel = null; drawItems(); select(null); editing.onChange?.();
  }
  function addThing(k) {
    const def = item(k); if (!def) return;
    const y = def.zone === "wall" ? rnd(50, 130) : def.zone === "rug" ? rnd(250, 285) : rnd(225, 292);
    const p = clampPos(k, rnd(50, 350), y);
    room.items.push({ k, x: Math.round(p.x), y: Math.round(p.y) });
    editing.sel = room.items.length - 1; drawItems(); select(editing.sel); nodes[editing.sel]?.focus(); editing.onChange?.();
  }
  const ctlEdit = {
    start({ onSelect, onChange } = {}) {
      editing = { sel: null, snap: false, onSelect, onChange, before: clone(room) };
      el.classList.add("editing"); me.path = null; me.set("sit"); drawItems();
    },
    stop(keep = true) {
      if (!editing) return;
      if (!keep) room = editing.before;
      editing = null; el.classList.remove("editing"); drawBack(); drawItems();
    },
    get room() { return clone(room); },
    get selected() { return sel(); },
    count: (k) => room.items.filter((x) => x.k === k).length,
    setSnap(on) { if (editing) { editing.snap = on; el.classList.toggle("grid", on); } },
    setWall(k) { room.wall = k; drawBack(); editing?.onChange?.(); },
    setFloor(k) { room.floor = k; drawBack(); editing?.onChange?.(); },
    add: addThing, flip, rotate, nudge, remove: removeSel, forward: () => layer2(1), backward: () => layer2(-1), select,
  };

  setGuest(opts.guest || null);
  return {
    el,
    feed, play, laser: laserPlay, bathe, cuddle,
    sleep(on) { if (on) endMode(); state = { ...state, asleep: on }; drawItems(); if (on) goSleep(); else { me.set("stretch", 2.2); } },
    stopPlay: endMode,
    update(o) {
      if (o.state) { const was = state.asleep; state = o.state; if (was !== state.asleep) { drawItems(); if (state.asleep) goSleep(); else me.set("stretch", 2.2); } }
      if (o.looks) me.setLooks(o.looks);
      if (o.room && !editing) { room = clone(o.room); drawBack(); drawItems(); }
      if ("guest" in o) setGuest(o.guest);
    },
    // The decorating controls (start, stop, add, move…). Opening them puts away any toy that's out.
    get edit() { endMode(); return ctlEdit; },
    destroy() { endMode(); alive = false; cancelAnimationFrame(raf); clearInterval(tick); offFx(); me.p3?.destroy(); guest?.p3?.destroy(); el.remove(); },
  };

  function setGuest(g) {
    if (!g && guest) { guest.el.remove(); guest = null; return; }
    if (!g) return;
    if (guest) { guest.setLooks(g); return; }
    guest = new Actor(el, g, { guest: true });
    guest.x = 380; guest.place(); layer.append(guest.el);
    guest.walkTo(rnd(240, 320), rnd(250, 285));
    startLoop();
  }
}
function clone(r) { return { wall: r?.wall || "wp_cream", floor: r?.floor || "fl_wood", items: (r?.items || []).map((x) => ({ ...x })) }; }
