// fx/particles — two canvases: ambient petals/hearts drifting behind the app,
// and bursts + a sparkle trail in front of it. Pauses when the tab is hidden.
import { fxGet, fxOn } from "./state.js";

const DPR = Math.min(2, window.devicePixelRatio || 1);
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function canvas(cls) {
  const c = document.createElement("canvas");
  c.className = `fx-canvas ${cls}`;
  c.setAttribute("aria-hidden", "true");
  document.body.prepend(c);
  return c;
}

// ── shapes ──────────────────────────────────────────────────────────────────
function heart(ctx, s) {
  ctx.beginPath();
  ctx.moveTo(0, s * 0.3);
  ctx.bezierCurveTo(-s * 0.05, s * 0.25, -s * 0.5, -s * 0.05, -s * 0.5, -s * 0.28);
  ctx.bezierCurveTo(-s * 0.5, -s * 0.55, -s * 0.1, -s * 0.6, 0, -s * 0.3);
  ctx.bezierCurveTo(s * 0.1, -s * 0.6, s * 0.5, -s * 0.55, s * 0.5, -s * 0.28);
  ctx.bezierCurveTo(s * 0.5, -s * 0.05, s * 0.05, s * 0.25, 0, s * 0.3);
  ctx.fill();
}
function petal(ctx, s) {
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.5);
  ctx.quadraticCurveTo(s * 0.5, -s * 0.1, 0, s * 0.5);
  ctx.quadraticCurveTo(-s * 0.5, -s * 0.1, 0, -s * 0.5);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.5)";
  ctx.beginPath(); ctx.ellipse(0, -s * 0.1, s * 0.08, s * 0.25, 0, 0, Math.PI * 2); ctx.fill();
}
function star(ctx, s) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? s * 0.18 : s * 0.5, a = (i * Math.PI) / 4;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath(); ctx.fill();
}
function circle(ctx, s) { ctx.beginPath(); ctx.arc(0, 0, s * 0.35, 0, Math.PI * 2); ctx.fill(); }
function rect(ctx, s) { ctx.fillRect(-s * 0.4, -s * 0.2, s * 0.8, s * 0.4); }
const SHAPES = { heart, petal, star, circle, confetti: rect };

// ── ambient layer ───────────────────────────────────────────────────────────
let back, bctx, front, fctx, W = 0, H = 0, ambient = [], live = [], running = false, last = 0;
let tiltX = 0, tiltY = 0;

function resize() {
  W = innerWidth; H = innerHeight;
  for (const c of [back, front]) { c.width = W * DPR; c.height = H * DPR; }
  bctx.setTransform(DPR, 0, 0, DPR, 0, 0); fctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}

function seedAmbient() {
  const lvl = fxGet().level;
  const n = lvl === "full" ? Math.round(Math.min(46, (W * H) / 16000)) : 0;
  const pink = css("--me") || "#f0679a", warm = css("--you") || "#e8a25e";
  ambient = Array.from({ length: n }, () => newAmbient(pink, warm, true));
}
function newAmbient(pink, warm, anywhere = false) {
  const kind = Math.random() < 0.55 ? "petal" : Math.random() < 0.6 ? "heart" : "star";
  return {
    kind, x: Math.random() * W, y: anywhere ? Math.random() * H : -20,
    s: kind === "star" ? 6 + Math.random() * 6 : 9 + Math.random() * 12,
    vx: 8 + Math.random() * 14, vy: 14 + Math.random() * 22,
    rot: Math.random() * 6, vr: (Math.random() - 0.5) * 1.6, sway: Math.random() * 6, depth: 0.4 + Math.random() * 0.8,
    color: kind === "star" ? "#ffffff" : Math.random() < 0.75 ? pink : warm, a: kind === "star" ? 0.9 : 0.35 + Math.random() * 0.35,
  };
}

// ── bursts ──────────────────────────────────────────────────────────────────
export function burstAt(x, y, { kind = "heart", n = 14, colors, power = 1, gravity = 380, size = 14 } = {}) {
  if (fxGet().level === "off") return;
  const pal = colors || [css("--me"), css("--you"), "#ffffff", "#ffd1e0"];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = (120 + Math.random() * 260) * power;
    const k = kind === "mix" ? ["heart", "star", "circle", "confetti"][i % 4] : kind;
    live.push({
      kind: k, x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 160 * power, g: gravity,
      s: size * (0.6 + Math.random() * 0.8), rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10,
      color: pal[i % pal.length], life: 0, max: 0.9 + Math.random() * 0.8,
    });
  }
  wake();
}
// Confetti from the top of the screen, for big moments.
export function confetti(n = 90) {
  if (fxGet().level === "off") return;
  const pal = [css("--me"), css("--you"), "#ffffff", "#ffd1e0", "#8cc9a0", "#ffd36b"];
  for (let i = 0; i < n; i++) {
    live.push({
      kind: i % 3 ? "confetti" : "heart", x: Math.random() * W, y: -20 - Math.random() * 120,
      vx: (Math.random() - 0.5) * 120, vy: 80 + Math.random() * 160, g: 90, s: 10 + Math.random() * 8,
      rot: Math.random() * 6, vr: (Math.random() - 0.5) * 8, color: pal[i % pal.length], life: 0, max: 3 + Math.random() * 1.5, flutter: true,
    });
  }
  wake();
}
function trail(x, y) {
  if (fxGet().level !== "full" || live.length > 300) return;
  live.push({ kind: Math.random() < 0.3 ? "heart" : "star", x, y, vx: (Math.random() - 0.5) * 40, vy: -20 - Math.random() * 40, g: 30,
    s: 6 + Math.random() * 6, rot: 0, vr: (Math.random() - 0.5) * 4, color: Math.random() < 0.5 ? "#ffffff" : css("--me"), life: 0, max: 0.6 });
  wake();
}

// ── loop ────────────────────────────────────────────────────────────────────
function draw(ctx, p, alpha) {
  ctx.save();
  ctx.translate(p.x, p.y); ctx.rotate(p.rot);
  ctx.globalAlpha = alpha; ctx.fillStyle = p.color;
  (SHAPES[p.kind] || circle)(ctx, p.s);
  ctx.restore();
}
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000 || 0.016);
  last = t;
  bctx.clearRect(0, 0, W, H);
  for (const p of ambient) {
    p.sway += dt;
    p.x += (p.vx + Math.sin(p.sway) * 18) * dt * p.depth;
    p.y += p.vy * dt * p.depth;
    p.rot += p.vr * dt;
    if (p.y > H + 30 || p.x > W + 30) Object.assign(p, newAmbient(p.color, p.color), { x: Math.random() * W * 0.8 - 40 });
    bctx.save();
    bctx.translate(tiltX * 14 * p.depth, tiltY * 14 * p.depth);
    draw(bctx, p, p.a);
    bctx.restore();
  }
  fctx.clearRect(0, 0, W, H);
  live = live.filter((p) => {
    p.life += dt;
    if (p.life > p.max) return false;
    p.vy += p.g * dt;
    if (p.flutter) { p.vx += Math.sin(p.life * 6 + p.rot) * 30 * dt; p.vy = Math.min(p.vy, 140); }
    else { p.vx *= 0.985; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    draw(fctx, p, Math.min(1, (p.max - p.life) * 2.5));
    return true;
  });
  if (ambient.length || live.length) requestAnimationFrame(frame);
  else running = false;
}
function wake() {
  if (!running && document.visibilityState === "visible") { running = true; last = performance.now(); requestAnimationFrame(frame); }
}

export function initParticles() {
  back = canvas("back"); front = canvas("front");
  bctx = back.getContext("2d"); fctx = front.getContext("2d");
  resize(); seedAmbient(); wake();
  addEventListener("resize", () => { resize(); seedAmbient(); });
  document.addEventListener("visibilitychange", wake);
  fxOn(() => { seedAmbient(); wake(); });
  new MutationObserver(() => seedAmbient()).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-mode"] });
  let lastTrail = 0;
  addEventListener("pointermove", (e) => {
    tiltX = e.clientX / W - 0.5; tiltY = e.clientY / H - 0.5;
    if (e.buttons || e.pointerType === "mouse") {
      const now = performance.now();
      if (now - lastTrail > 28) { lastTrail = now; trail(e.clientX, e.clientY); }
    }
  }, { passive: true });
  // Tilting the phone moves the petals a little (3D parallax).
  addEventListener("deviceorientation", (e) => {
    if (e.gamma == null) return;
    tiltX = Math.max(-1, Math.min(1, e.gamma / 45)); tiltY = Math.max(-1, Math.min(1, (e.beta - 40) / 45));
  }, { passive: true });
}
