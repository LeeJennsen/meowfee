// chat/effects — full-screen "send with effect" particles, keyword auto-effects,
// and Telegram-style animated big emoji. Self-contained: one canvas overlay, rAF loop.

export const EFFECTS = [{ id: "confetti", label: "Confetti", icon: "🎉" }, { id: "hearts", label: "Hearts", icon: "💕" }, { id: "fireworks", label: "Fireworks", icon: "🎆" }, { id: "balloons", label: "Balloons", icon: "🎈" }, { id: "snow", label: "Snow", icon: "❄️" }, { id: "kisses", label: "Kisses", icon: "💋" }, { id: "stars", label: "Shooting stars", icon: "🌠" }, { id: "petals", label: "Petals", icon: "🌸" }];

const MAX_PARTICLES = 180;
const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

const CONFETTI = ["#f0679a", "#e8a25e", "#8cc9a0", "#7c9cf0", "#ffd166", "#b28ee0", "#ff8a7a", "#5ec8d8"];
const HEARTS = ["#f0679a", "#ff4d7e", "#e0466b", "#ff8fb3", "#ff6f91", "#d63a6a"];
const BALLOONS = ["#f0679a", "#e8a25e", "#7c9cf0", "#8cc9a0", "#b28ee0", "#ff6f6f", "#ffd166"];
const FIREWORK = [["#ffb703", "#ffe08a"], ["#ff3d7f", "#ffb3cc"], ["#4f7cff", "#b9caff"], ["#22b573", "#a8ecc8"], ["#ff6a3d", "#ffc2ad"], ["#9b5cff", "#d9c2ff"], ["#00b8d9", "#a6ecf7"]];
const PETALS = ["#ff9fbd", "#ff8ab0", "#f7a1c0", "#ff7aa6", "#ffb3c9"];

// ── overlay + loop ──────────────────────────────────────────────────────────
let cv = null, ctx = null, W = 0, H = 0, dpr = 1, raf = 0, last = 0, now = 0;
let parts = [];       // live particles (each knows its own update/draw)
let bursts = [];      // timed callbacks: { at, fn }
let flashes = [];     // soft radial glows for fireworks
let washes = [];      // full-screen dusk tint so light particles read on the light app

function reduced() {
  try {
    if (document.documentElement.dataset.fx === "off") return true;
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch { return false; }
}

function resize() {
  if (!cv) return;
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function ensureCanvas() {
  if (cv) return;
  cv = document.createElement("canvas");
  cv.className = "fx-overlay";
  cv.setAttribute("aria-hidden", "true");
  ctx = cv.getContext("2d");
  document.body.appendChild(cv);
  resize();
  window.addEventListener("resize", resize);
}

function teardown() {
  cancelAnimationFrame(raf); raf = 0;
  window.removeEventListener("resize", resize);
  cv?.remove(); cv = ctx = null;
  parts = []; bursts = []; flashes = []; washes = [];
}

function add(p) {
  // Cap total particles: drop the oldest (they're usually the faintest) to make room.
  if (parts.length >= MAX_PARTICLES) parts.splice(0, parts.length - MAX_PARTICLES + 1);
  p.born = now; parts.push(p);
}
function later(ms, fn) { bursts.push({ at: now + ms, fn }); }
function wash(dur, top, mid) {
  const w = washes.find((x) => x.top === top);
  if (w) { w.dur = Math.max(w.dur, (now - w.born) / 1000 + dur); return; }
  washes.push({ born: now, dur, top, mid });
}
const DUSK = ["rgba(28,18,58,.62)", "rgba(60,30,80,.28)"];

function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000 || 0.016);
  last = t; now = t;
  for (let i = bursts.length - 1; i >= 0; i--) if (bursts[i].at <= t) { const b = bursts[i]; bursts.splice(i, 1); b.fn(); }
  ctx.clearRect(0, 0, W, H);
  for (let i = washes.length - 1; i >= 0; i--) {
    const wa = washes[i], k = (t - wa.born) / 1000;
    if (k >= wa.dur) { washes.splice(i, 1); continue; }
    ctx.globalAlpha = Math.min(1, k / 0.45, (wa.dur - k) / 0.8);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, wa.top); g.addColorStop(0.65, wa.mid); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  for (let i = flashes.length - 1; i >= 0; i--) {
    const f = flashes[i], k = (t - f.born) / 700;
    if (k >= 1) { flashes.splice(i, 1); continue; }
    const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
    g.addColorStop(0, f.c); g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.globalAlpha = (1 - k) * 0.35; ctx.fillStyle = g;
    ctx.fillRect(f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
  }
  ctx.globalAlpha = 1;
  let alive = 0;
  for (const p of parts) {
    const age = (t - p.born) / 1000;
    if (age < 0) { alive++; continue; }
    try {
      if (p.update(p, dt, age) === false || age > p.life) { p.dead = true; continue; }
      ctx.save(); p.draw(ctx, p, age); ctx.restore();
    } catch { p.dead = true; try { ctx.restore(); } catch {} continue; }   // one bad particle, not the whole effect
    alive++;
  }
  if (parts.some((p) => p.dead)) parts = parts.filter((p) => !p.dead);
  // Done, or running far longer than any effect could: take the overlay away.
  if ((!alive && !bursts.length && !flashes.length && !washes.length) || t - sessionStart > 15000) { teardown(); return; }
  raf = requestAnimationFrame(safeFrame);
}
let sessionStart = 0;
// A frame that fails takes the overlay down: a frozen half-drawn effect must never stay on screen.
function safeFrame(t) {
  try { frame(t); } catch (e) { console.error(e); teardown(); }
}

function start() {
  ensureCanvas();
  if (!raf) { last = now = sessionStart = performance.now(); raf = requestAnimationFrame(safeFrame); }
}

// ── shapes ──────────────────────────────────────────────────────────────────
function heartPath(c, s) {
  // unit heart centred on 0,0, ~s wide
  const k = s / 2;
  c.beginPath();
  c.moveTo(0, k * 0.75);
  c.bezierCurveTo(-k * 1.25, -k * 0.05, -k * 0.75, -k * 1.15, 0, -k * 0.45);
  c.bezierCurveTo(k * 0.75, -k * 1.15, k * 1.25, -k * 0.05, 0, k * 0.75);
  c.closePath();
}
function fillHeart(c, s, color) {
  heartPath(c, s);
  const g = c.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
  g.addColorStop(0, shade(color, 0.35)); g.addColorStop(1, color);
  c.fillStyle = g; c.fill();
  // glossy highlight
  c.globalAlpha *= 0.55;
  c.fillStyle = "#fff";
  c.beginPath(); c.ellipse(-s * 0.2, -s * 0.2, s * 0.11, s * 0.07, -0.6, 0, TAU); c.fill();
}
function shade(hex, amt) {
  // mix toward white by amt
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const m = (v) => Math.round(v + (255 - v) * amt);
  return `rgb(${m(r)},${m(g)},${m(b)})`;
}
function petalPath(c, s) {
  c.beginPath();
  c.moveTo(0, s * 0.5);
  c.bezierCurveTo(-s * 0.55, s * 0.15, -s * 0.45, -s * 0.4, -s * 0.12, -s * 0.5);
  c.lineTo(0, -s * 0.36);
  c.lineTo(s * 0.12, -s * 0.5);
  c.bezierCurveTo(s * 0.45, -s * 0.4, s * 0.55, s * 0.15, 0, s * 0.5);
  c.closePath();
}
function starPath(c, r, spikes = 4, inner = 0.38) {
  c.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * TAU - Math.PI / 2, rr = i % 2 ? r * inner : r;
    i ? c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : c.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  c.closePath();
}
const fadeInOut = (age, life, fin = 0.15, fout = 0.6) => clamp01(age / fin) * clamp01((life - age) / fout);

// ── effects ─────────────────────────────────────────────────────────────────
const MAKERS = {
  confetti() {
    const n = Math.min(150, Math.round(90 + W / 8));
    const spawn = (side, count, delay) => later(delay, () => {
      for (let i = 0; i < count; i++) {
        const fromLeft = side < 0;
        const ang = -rnd(Math.PI * 0.28, Math.PI * 0.46);
        const speed = rnd(1.1, 1.75) * Math.max(H, 600) * 1.1;
        const ribbon = Math.random() < 0.22;
        add({
          x: fromLeft ? rnd(-10, 20) : W - rnd(-10, 20), y: H + rnd(0, 20),
          vx: Math.cos(ang) * speed * (fromLeft ? 1 : -1) * rnd(0.55, 1), vy: Math.sin(ang) * speed,
          w: ribbon ? rnd(4, 5.5) : rnd(9, 13), h: ribbon ? rnd(16, 26) : rnd(5, 8),
          rot: rnd(0, TAU), vr: rnd(-8, 8), flip: rnd(0, TAU), vf: rnd(6, 14), sway: rnd(0, TAU),
          color: pick(CONFETTI), ribbon, life: rnd(3, 3.8),
          update(p, dt) {
            p.vy += 900 * dt; // gravity
            const drag = p.vy > 0 ? 3.2 : 1.6; // fall slowly like paper
            p.vx -= p.vx * drag * dt; p.vy -= p.vy * drag * dt * (p.vy > 0 ? 1 : 0.6);
            p.sway += dt * 4;
            p.x += (p.vx + Math.sin(p.sway) * 40) * dt; p.y += p.vy * dt;
            p.rot += p.vr * dt; p.flip += p.vf * dt;
            if (p.y > H + 40 && p.vy > 0) return false;
          },
          draw(c, p, age) {
            c.globalAlpha = fadeInOut(age, p.life, 0.05, 0.5);
            c.translate(p.x, p.y); c.rotate(p.rot);
            const sy = Math.cos(p.flip);
            c.scale(1, sy);
            c.fillStyle = Math.abs(sy) < 0.35 ? shade(p.color, 0.3) : p.color;
            if (p.ribbon) {
              c.beginPath(); c.moveTo(-p.w / 2, -p.h / 2);
              c.quadraticCurveTo(p.w * 1.6, 0, -p.w / 2, p.h / 2); c.lineTo(p.w / 2, p.h / 2);
              c.quadraticCurveTo(p.w * 2.6, 0, p.w / 2, -p.h / 2); c.closePath(); c.fill();
            } else c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          },
        });
      }
    });
    spawn(-1, Math.round(n * 0.32), 0); spawn(1, Math.round(n * 0.32), 60);
    spawn(-1, Math.round(n * 0.18), 380); spawn(1, Math.round(n * 0.18), 440);
  },

  hearts() {
    const n = 46;
    for (let i = 0; i < n; i++) later(i * 45 + rnd(0, 60), () => {
      const s = rnd(16, 40);
      add({
        x: rnd(W * 0.05, W * 0.95), y: H + s, s, vy: -rnd(160, 300) * (H / 800 + 0.4), sway: rnd(0, TAU), swayA: rnd(18, 40), swayF: rnd(1.5, 3),
        color: pick(HEARTS), life: rnd(2.4, 3.2), x0: 0,
        update(p, dt, age) { p.y += p.vy * dt; p.vy *= 1 - 0.25 * dt; p.x0 = Math.sin(p.sway + age * p.swayF) * p.swayA; },
        draw(c, p, age) {
          const pop = Math.min(1, age / 0.25);
          c.globalAlpha = fadeInOut(age, p.life, 0.12, 0.9);
          c.translate(p.x + p.x0, p.y); c.rotate(Math.sin(p.sway + age * p.swayF) * 0.25);
          const beat = 1 + Math.max(0, Math.sin(age * 9)) * 0.06;
          c.scale(pop * beat, pop * beat);
          c.shadowColor = "rgba(224,70,107,.35)"; c.shadowBlur = 8;
          fillHeart(c, p.s, p.color);
        },
      });
    });
  },

  fireworks() {
    const shots = W < 500 ? 5 : 6;
    wash(shots * 0.42 + 2.2, ...DUSK);
    for (let i = 0; i < shots; i++) later(i * 420 + rnd(0, 150), () => {
      const tx = rnd(W * 0.15, W * 0.85), ty = rnd(H * 0.12, H * 0.42);
      const [col, light] = pick(FIREWORK);
      const x0 = tx + rnd(-60, 60), dur = rnd(0.7, 0.95);
      add({
        x: x0, y: H + 10, x0, y0: H + 10, tx, ty, dur, life: dur, trail: [],
        update(p, dt, age) {
          const k = Math.min(1, age / p.dur), e = 1 - Math.pow(1 - k, 2.4);
          p.x = p.x0 + (p.tx - p.x0) * e; p.y = p.y0 + (p.ty - p.y0) * e;
          p.trail.push([p.x, p.y]); if (p.trail.length > 10) p.trail.shift();
          if (k >= 1) { explode(p.tx, p.ty, col, light); return false; }
        },
        draw(c, p) {
          c.lineCap = "round";
          for (let j = 1; j < p.trail.length; j++) {
            c.globalAlpha = j / p.trail.length * 0.9; c.strokeStyle = light; c.lineWidth = 1.2 + j * 0.3;
            c.beginPath(); c.moveTo(...p.trail[j - 1]); c.lineTo(...p.trail[j]); c.stroke();
          }
          c.globalAlpha = 1; c.fillStyle = "#fff"; c.shadowColor = light; c.shadowBlur = 10; c.beginPath(); c.arc(p.x, p.y, 3, 0, TAU); c.fill();
        },
      });
    });
    function explode(x, y, col, light) {
      flashes.push({ x, y, r: 180, c: light, born: now });
      const n = 30, speed = rnd(220, 320) * Math.min(1.25, Math.max(0.8, W / 500));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + rnd(-0.08, 0.08), v = speed * rnd(0.75, 1.05);
        add({
          x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, hist: [], color: Math.random() < 0.25 ? light : col,
          life: rnd(1.3, 1.8), tw: rnd(0, TAU),
          update(p, dt) {
            p.vx -= p.vx * 2.1 * dt; p.vy -= p.vy * 2.1 * dt; p.vy += 140 * dt;
            p.x += p.vx * dt; p.y += p.vy * dt;
            p.hist.push([p.x, p.y]); if (p.hist.length > 7) p.hist.shift();
          },
          draw(c, p, age) {
            const a = clamp01((p.life - age) / 0.7);
            c.lineCap = "round"; c.strokeStyle = p.color;
            for (let j = 1; j < p.hist.length; j++) {
              c.globalAlpha = a * (j / p.hist.length) * 0.9; c.lineWidth = 1 + j * 0.45;
              c.beginPath(); c.moveTo(...p.hist[j - 1]); c.lineTo(...p.hist[j]); c.stroke();
            }
            const tw = age > 0.6 ? 0.5 + 0.5 * Math.sin(age * 30 + p.tw) : 1;
            c.globalAlpha = a * tw; c.fillStyle = p.color;
            c.beginPath(); c.arc(p.x, p.y, 3, 0, TAU); c.fill();
            c.fillStyle = "#fff"; c.beginPath(); c.arc(p.x, p.y, 1.4, 0, TAU); c.fill();
          },
        });
      }
    }
  },

  balloons() {
    const n = W < 500 ? 12 : 16;
    const slots = [...Array(n).keys()].sort(() => Math.random() - 0.5);
    for (let i = 0; i < n; i++) later(i * 110 + rnd(0, 120), () => {
      const s = rnd(34, 54);
      add({
        x: (slots[i] + 0.5) / n * W + rnd(-16, 16), y: H + s * 1.2, s, vy: -rnd(260, 380) * (H / 800 + 0.3),
        ph: rnd(0, TAU), color: pick(BALLOONS), life: 4,
        update(p, dt) { p.y += p.vy * dt; if (p.y < -p.s * 4) return false; },
        draw(c, p, age) {
          const sway = Math.sin(age * 2 + p.ph);
          c.globalAlpha = clamp01(age / 0.2);
          c.translate(p.x + sway * 14, p.y); c.rotate(sway * 0.08);
          const rx = p.s * 0.42, ry = p.s * 0.52;
          // string
          c.strokeStyle = "rgba(91,44,63,.45)"; c.lineWidth = 1.2;
          c.beginPath(); c.moveTo(0, ry + 4);
          c.bezierCurveTo(sway * -10, ry + p.s * 0.5, sway * 10, ry + p.s * 0.9, sway * -6, ry + p.s * 1.4); c.stroke();
          // knot
          c.fillStyle = p.color; c.beginPath(); c.moveTo(-4, ry + 6); c.lineTo(4, ry + 6); c.lineTo(0, ry - 1); c.closePath(); c.fill();
          // body
          const g = c.createRadialGradient(-rx * 0.35, -ry * 0.4, 2, 0, 0, ry * 1.1);
          g.addColorStop(0, shade(p.color, 0.55)); g.addColorStop(0.45, p.color); g.addColorStop(1, darken(p.color, 0.18));
          c.fillStyle = g;
          c.beginPath(); c.moveTo(0, ry);
          c.bezierCurveTo(rx * 1.35, ry * 0.55, rx * 1.15, -ry, 0, -ry);
          c.bezierCurveTo(-rx * 1.15, -ry, -rx * 1.35, ry * 0.55, 0, ry); c.fill();
          c.globalAlpha *= 0.7; c.fillStyle = "#fff";
          c.beginPath(); c.ellipse(-rx * 0.4, -ry * 0.45, rx * 0.16, ry * 0.26, -0.5, 0, TAU); c.fill();
        },
      });
    });
  },

  snow() {
    const n = 130;
    wash(4.4, "rgba(70,96,150,.30)", "rgba(120,150,200,.10)");
    for (let i = 0; i < n; i++) later(i < 45 ? 0 : rnd(0, 1300), () => {
      const z = Math.random(), s = 1.8 + z * 4.8;
      add({
        x: rnd(-20, W + 20), y: i < 45 ? rnd(0, H * 0.7) : rnd(-40, -5), s, z,
        vy: 70 + z * 120, ph: rnd(0, TAU), rot: rnd(0, TAU), life: rnd(3.2, 4), crystal: z > 0.72,
        update(p, dt, age) { p.y += p.vy * dt; p.x += Math.sin(age * 1.4 + p.ph) * 22 * dt * (0.5 + p.z); p.rot += dt * 0.6; },
        draw(c, p, age) {
          c.globalAlpha = fadeInOut(age, p.life, 0.4, 0.9) * (0.55 + p.z * 0.45);
          c.translate(p.x, p.y);
          c.shadowColor = "rgba(70,96,150,.7)"; c.shadowBlur = 4;
          if (p.crystal) {
            c.rotate(p.rot); c.strokeStyle = "#fff"; c.lineWidth = 1.6; c.lineCap = "round";
            const r = p.s * 1.7;
            c.beginPath();
            for (let k = 0; k < 6; k++) {
              const a = (k / 6) * TAU, cx = Math.cos(a), sy = Math.sin(a);
              c.moveTo(0, 0); c.lineTo(cx * r, sy * r);
              const bx = cx * r * 0.55, by = sy * r * 0.55, a1 = a + 0.7, a2 = a - 0.7;
              c.moveTo(bx, by); c.lineTo(bx + Math.cos(a1) * r * 0.32, by + Math.sin(a1) * r * 0.32);
              c.moveTo(bx, by); c.lineTo(bx + Math.cos(a2) * r * 0.32, by + Math.sin(a2) * r * 0.32);
            }
            c.stroke();
          } else {
            const g = c.createRadialGradient(0, 0, 0, 0, 0, p.s);
            g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.6, "rgba(255,255,255,.9)"); g.addColorStop(1, "rgba(235,242,255,0)");
            c.fillStyle = g; c.beginPath(); c.arc(0, 0, p.s, 0, TAU); c.fill();
          }
        },
      });
    });
  },

  kisses() {
    const cx = W / 2, cy = H * 0.55;
    for (let i = 0; i < 22; i++) later(i * 70, () => {
      const a = rnd(-Math.PI * 0.95, -Math.PI * 0.05), v = rnd(220, 420), s = rnd(26, 46);
      add({
        x: cx + rnd(-30, 30), y: cy + rnd(-20, 20), vx: Math.cos(a) * v, vy: Math.sin(a) * v, s, rot: rnd(-0.5, 0.5), vr: rnd(-1.5, 1.5), life: rnd(2.2, 2.8),
        update(p, dt) { p.vx *= 1 - 1.6 * dt; p.vy *= 1 - 1.6 * dt; p.vy -= 30 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; },
        draw(c, p, age) {
          const pop = age < 0.3 ? 0.4 + 0.8 * Math.sin((age / 0.3) * Math.PI * 0.62) : 1;
          c.globalAlpha = fadeInOut(age, p.life, 0.08, 0.8);
          c.translate(p.x, p.y); c.rotate(p.rot); c.scale(pop, pop);
          c.font = `${p.s}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
          c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("💋", 0, 0);
        },
      });
    });
    for (let i = 0; i < 26; i++) later(200 + i * 60, () => {
      const s = rnd(10, 20);
      add({
        x: rnd(W * 0.1, W * 0.9), y: H + 20, s, vy: -rnd(180, 300), ph: rnd(0, TAU), color: pick(HEARTS), life: rnd(2.2, 2.8),
        update(p, dt) { p.y += p.vy * dt; },
        draw(c, p, age) { c.globalAlpha = fadeInOut(age, p.life, 0.2, 0.8) * 0.9; c.translate(p.x + Math.sin(age * 3 + p.ph) * 16, p.y); fillHeart(c, p.s, p.color); },
      });
    });
  },

  stars() {
    wash(3.6, ...DUSK);
    // twinkles
    for (let i = 0; i < 46; i++) later(rnd(0, 1600), () => {
      add({
        x: rnd(0, W), y: rnd(0, H * 0.7), s: rnd(3, 7), ph: rnd(0, TAU), life: rnd(1.4, 2.4), gold: Math.random() < 0.4,
        update() {},
        draw(c, p, age) {
          c.globalAlpha = Math.sin(clamp01(age / p.life) * Math.PI) * (0.6 + 0.4 * Math.sin(age * 9 + p.ph));
          c.translate(p.x, p.y); c.rotate(age * 0.6);
          c.shadowColor = p.gold ? "#ffd166" : "#c9d6ff"; c.shadowBlur = 8;
          c.fillStyle = p.gold ? "#fff1b8" : "#fff"; starPath(c, p.s); c.fill();
        },
      });
    });
    // shooting stars
    const n = 9;
    for (let i = 0; i < n; i++) later(i * 300 + rnd(0, 200), () => {
      const ang = rnd(0.42, 0.62), v = rnd(700, 1000) * Math.max(0.8, W / 700);
      add({
        x: rnd(W * 0.05, W * 0.95), y: rnd(-40, H * 0.3), vx: -Math.cos(ang) * v * (Math.random() < 0.5 ? 1 : -1), vy: Math.sin(ang) * v,
        len: rnd(140, 240), life: rnd(0.9, 1.3), tint: pick(["#ffd166", "#ffb3cc", "#b9caff"]),
        update(p, dt) { p.x += p.vx * dt; p.y += p.vy * dt; },
        draw(c, p, age) {
          const a = fadeInOut(age, p.life, 0.12, 0.45);
          const sp = Math.hypot(p.vx, p.vy), ux = p.vx / sp, uy = p.vy / sp;
          const tx = p.x - ux * p.len, ty = p.y - uy * p.len;
          const g = c.createLinearGradient(p.x, p.y, tx, ty);
          g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.25, p.tint); g.addColorStop(1, "rgba(255,255,255,0)");
          c.globalAlpha = a; c.strokeStyle = g; c.lineWidth = 3.5; c.lineCap = "round";
          c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(tx, ty); c.stroke();
          c.shadowColor = p.tint; c.shadowBlur = 14; c.fillStyle = "#fff";
          c.translate(p.x, p.y); c.rotate(age * 4); starPath(c, 7, 4, 0.35); c.fill();
        },
      });
    });
  },

  petals() {
    for (let i = 0; i < 70; i++) later(i < 22 ? 0 : rnd(0, 1500), () => {
      const s = rnd(12, 22);
      add({
        x: rnd(-W * 0.3, W * 0.9), y: i < 22 ? rnd(0, H * 0.5) : rnd(-60, -10), s, vx: rnd(50, 120), vy: rnd(130, 220), ph: rnd(0, TAU),
        rot: rnd(0, TAU), vr: rnd(-2, 2), flip: rnd(0, TAU), vf: rnd(2, 4.5), color: pick(PETALS), life: rnd(3.2, 4),
        update(p, dt, age) {
          p.x += (p.vx + Math.sin(age * 2 + p.ph) * 45) * dt; p.y += p.vy * dt;
          p.rot += p.vr * dt; p.flip += p.vf * dt;
        },
        draw(c, p, age) {
          c.globalAlpha = fadeInOut(age, p.life, 0.3, 0.9) * 0.95;
          c.translate(p.x, p.y); c.rotate(p.rot); c.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(p.flip)));
          const g = c.createLinearGradient(0, -p.s / 2, 0, p.s / 2);
          g.addColorStop(0, "#ffe3ec"); g.addColorStop(0.55, p.color); g.addColorStop(1, darken(p.color, 0.08));
          c.fillStyle = g; c.shadowColor = "rgba(160,40,90,.3)"; c.shadowBlur = 5;
          petalPath(c, p.s); c.fill();
          c.shadowBlur = 0; c.strokeStyle = "rgba(200,60,110,.4)"; c.lineWidth = 0.8;
          c.beginPath(); c.moveTo(0, p.s * 0.4); c.lineTo(0, -p.s * 0.2); c.stroke();
        },
      });
    });
  },
};

function darken(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const m = (v) => Math.round(v * (1 - amt));
  return `rgb(${m((n >> 16) & 255)},${m((n >> 8) & 255)},${m(n & 255)})`;
}

// ── reduced motion: a few emoji gently fade in the middle ───────────────────
function gentle(id) {
  const fx = EFFECTS.find((e) => e.id === id);
  if (!fx || !document.body) return;
  document.querySelector(".fx-gentle")?.remove();
  const el = document.createElement("div");
  el.className = "fx-gentle"; el.setAttribute("aria-hidden", "true");
  el.textContent = `${fx.icon} ${fx.icon} ${fx.icon}`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2000);
}

export function playEffect(id) {
  const make = MAKERS[id];
  if (!make || typeof document === "undefined" || !document.body) return;
  if (reduced()) { gentle(id); return; }
  start();
  make();
}

// ── keyword auto-effects ────────────────────────────────────────────────────
// Latin phrases match on word boundaries (Unicode-aware); CJK phrases match as substrings.
const RULES = [
  ["confetti", ["happy birthday", "happy bday", "hbd", "selamat hari jadi", "congrats", "congratulations", "congratz", "tahniah"], ["生日快乐", "生日快樂", "恭喜"]],
  ["fireworks", ["happy new year", "happy cny"], ["新年快乐", "新年快樂"]],
  ["hearts", ["i love you", "love you", "love u", "luv you", "luv u", "ily", "ilysm", "sayang you", "sayang u", "aku cinta", "aku cinta kamu"], ["我爱你", "我愛你"]],
  ["kisses", ["miss you", "miss u", "kiss", "kisses", "kissy", "mwah", "mwahh", "muah", "muahh", "mwa+h", "mua+h"], []],
  ["snow", ["merry christmas", "merry xmas"], []],
  ["stars", ["good night", "goodnight", "gn", "nighty night", "sweet dreams"], ["晚安"]],
];
const esc = (s) => s.replace(/[.*?^${}()|[\]\\]/g, "\\$&"); // "+" left unescaped on purpose: "mwa+h" = mwah, mwaah…
const COMPILED = RULES.map(([id, words, cjk]) => [
  id,
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map((w) => esc(w).replace(/ /g, "\\s+")).join("|")})(?![\\p{L}\\p{N}])`, "iu"),
  cjk,
]);

export function effectFor(text) {
  if (typeof text !== "string") return null;
  const t = text.trim();
  if (!t || t.length >= 200) return null;
  const norm = t.replace(/[’']/g, "'");
  for (const [id, re, cjk] of COMPILED) {
    if (re.test(norm) || cjk.some((w) => norm.includes(w))) return id;
  }
  return null;
}

// ── animated big emoji ──────────────────────────────────────────────────────
const ANIMS = {
  "ae-beat": ["❤", "💕", "😍", "🥰", "💖", "💗", "💓", "💘", "💝", "💞", "🧡", "💛", "💚", "💙", "💜", "🤍", "🖤", "🩷", "❣"],
  "ae-shake": ["😂", "🤣"],
  "ae-wave": ["👋"],
  "ae-pop": ["🎉", "🎊", "🥳"],
  "ae-drip": ["😢", "😭", "🥲"],
  "ae-flicker": ["🔥"],
  "ae-bump": ["👍"],
  "ae-kiss": ["😘", "💋", "😚", "😗"],
};
const LOOKUP = new Map();
for (const [cls, list] of Object.entries(ANIMS)) for (const e of list) LOOKUP.set(e, cls);

export function bigEmojiAnim(emoji) {
  if (typeof emoji !== "string") return "ae-bob";
  // strip variation selectors and skin-tone modifiers so 👋🏽 / ❤️ / ❤ all match
  const base = emoji.trim().replace(/[︎️]|\uD83C[\uDFFB-\uDFFF]/g, "");
  return LOOKUP.get(base) || "ae-bob";
}
