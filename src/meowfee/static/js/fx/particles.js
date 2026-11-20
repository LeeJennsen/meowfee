// fx/particles — two canvases: ambient petals/hearts drifting behind the app, and
// bursts + a sparkle trail in front of it. Pauses when the tab is hidden.
//
// With 3D on, every particle has a depth: bursts explode as a sphere (some fly
// toward you and grow, some away and shrink), confetti and petals flip and tumble
// in 3D, and far ambient petals turn into soft bokeh. With glow on they shine in
// the theme's colours (neon: brighter, additive light).
//
// Robust by design: a particle that fails to draw is dropped (never the loop), the
// front canvas is cleared whenever it stops, and bursts at an impossible spot (an
// element that has just left the page reads as 0,0) are ignored.
import { fxGet, fxOn } from "./state.js";

const DPR = Math.min(2, window.devicePixelRatio || 1);
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const FOCAL = 520;   // perspective distance in px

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
  ctx.beginPath(); ctx.ellipse(0, -s * 0.1, Math.max(0.1, s * 0.08), Math.max(0.1, s * 0.25), 0, 0, Math.PI * 2); ctx.fill();
}
function star(ctx, s) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? s * 0.18 : s * 0.5, a = (i * Math.PI) / 4;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath(); ctx.fill();
}
function circle(ctx, s) { ctx.beginPath(); ctx.arc(0, 0, Math.max(0.1, s * 0.35), 0, Math.PI * 2); ctx.fill(); }
function rect(ctx, s) { ctx.fillRect(-s * 0.4, -s * 0.2, s * 0.8, s * 0.4); }
// A soft round light (far petals in 3D, glowing sparks).
function bokeh(ctx, s, color) {
  const r = Math.max(0.5, s * 0.6);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, color); g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
}
const SHAPES = { heart, petal, star, circle, confetti: rect };

// ── state ───────────────────────────────────────────────────────────────────
let back, bctx, front, fctx, W = 0, H = 0, ambient = [], live = [], running = false, last = 0;
let tiltX = 0, tiltY = 0;
let S = fxGet();
const finite = (...v) => v.every((x) => Number.isFinite(x));

function resize() {
  W = innerWidth; H = innerHeight;
  for (const c of [back, front]) { c.width = W * DPR; c.height = H * DPR; }
  bctx.setTransform(DPR, 0, 0, DPR, 0, 0); fctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}

function seedAmbient() {
  S = fxGet();
  const n = S.level === "full" ? Math.round(Math.min(S.d3 === "lite" ? 28 : 46, (W * H) / 16000)) : 0;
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
    flip: Math.random() * 6, vflip: 0.6 + Math.random() * 1.8,   // turning over in 3D
    color: kind === "star" ? "#ffffff" : Math.random() < 0.75 ? pink : warm, a: kind === "star" ? 0.9 : 0.35 + Math.random() * 0.35,
  };
}

// ── bursts ──────────────────────────────────────────────────────────────────
export function burstAt(x, y, { kind = "heart", n = 14, colors, power = 1, gravity = 380, size = 14 } = {}) {
  if (S.level === "off" || !finite(x, y)) return;
  // A burst at the very corner comes from an element that has just left the page.
  if (x <= 1 && y <= 1) return;
  if (S.d3 === "lite") n = Math.ceil(n * 0.7);
  const pal = colors || [css("--me"), css("--you"), "#ffffff", "#ffd1e0"];
  const d3 = S.d3 !== "off";
  for (let i = 0; i < n; i++) {
    // A direction on a sphere (3D) or in the plane (flat).
    const a = Math.random() * Math.PI * 2, b = d3 ? Math.acos(2 * Math.random() - 1) : Math.PI / 2;
    const sp = (120 + Math.random() * 260) * power;
    const k = kind === "mix" ? ["heart", "star", "circle", "confetti"][i % 4] : kind;
    live.push({
      kind: k, ox: x, oy: y, x, y, z: 0,
      vx: Math.cos(a) * Math.sin(b) * sp, vy: Math.sin(a) * Math.sin(b) * sp - 160 * power, vz: d3 ? Math.cos(b) * sp * 1.4 : 0, g: gravity,
      s: size * (0.6 + Math.random() * 0.8), rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10,
      flip: Math.random() * 6, vflip: d3 ? 4 + Math.random() * 8 : 0,
      color: pal[i % pal.length], life: 0, max: 0.9 + Math.random() * 0.8,
    });
  }
  wake();
}
// Confetti from the top of the screen, for big moments.
export function confetti(n = 90) {
  if (S.level === "off") return;
  if (S.d3 === "lite") n = Math.ceil(n * 0.6);
  const pal = [css("--me"), css("--you"), "#ffffff", "#ffd1e0", "#8cc9a0", "#ffd36b"];
  const d3 = S.d3 !== "off";
  for (let i = 0; i < n; i++) {
    const x = Math.random() * W, y = -20 - Math.random() * 120;
    live.push({
      kind: i % 3 ? "confetti" : "heart", ox: x, oy: y, x, y, z: d3 ? (Math.random() - 0.5) * 500 : 0,
      vx: (Math.random() - 0.5) * 120, vy: 80 + Math.random() * 160, vz: 0, g: 90, s: 10 + Math.random() * 8,
      rot: Math.random() * 6, vr: (Math.random() - 0.5) * 8, flip: Math.random() * 6, vflip: d3 ? 3 + Math.random() * 6 : 0,
      color: pal[i % pal.length], life: 0, max: 3 + Math.random() * 1.5, flutter: true, free: true,
    });
  }
  wake();
}
function trail(x, y) {
  if (S.level !== "full" || live.length > 300) return;
  live.push({ kind: Math.random() < 0.3 ? "heart" : "star", ox: x, oy: y, x, y, z: 0, vx: (Math.random() - 0.5) * 40, vy: -20 - Math.random() * 40, vz: 0, g: 30,
    s: 6 + Math.random() * 6, rot: 0, vr: (Math.random() - 0.5) * 4, flip: 0, vflip: 0, color: Math.random() < 0.5 ? "#ffffff" : css("--me"), life: 0, max: 0.6 });
  wake();
}

// ── drawing ─────────────────────────────────────────────────────────────────
function glowOn(ctx, color, strength = 1) {
  if (S.glow === "off") return;
  ctx.shadowColor = color;
  ctx.shadowBlur = (S.glow === "neon" ? 16 : 8) * strength;
}
// One particle at (sx, sy) and scale k (3D perspective), turned by rot and flipped by flip.
function draw(ctx, p, sx, sy, k, alpha) {
  ctx.save();
  ctx.translate(sx, sy); ctx.rotate(p.rot);
  if (p.vflip) ctx.scale(Math.cos(p.flip) || 0.05, 1);   // turning over: narrows, then shows its back
  ctx.scale(k, k);
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.fillStyle = p.color;
  glowOn(ctx, p.color, p.kind === "star" ? 1.3 : 1);
  (SHAPES[p.kind] || circle)(ctx, p.s);
  ctx.restore();
}

function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000 || 0.016);
  last = t;
  const d3 = S.d3 !== "off";
  bctx.clearRect(0, 0, W, H);
  for (const p of ambient) {
    p.sway += dt;
    p.x += (p.vx + Math.sin(p.sway) * 18) * dt * p.depth;
    p.y += p.vy * dt * p.depth;
    p.rot += p.vr * dt;
    p.flip += p.vflip * dt;
    if (p.y > H + 30 || p.x > W + 30) Object.assign(p, newAmbient(p.color, p.color), { x: Math.random() * W * 0.8 - 40 });
    try {
      const px = p.x + tiltX * 14 * p.depth, py = p.y + tiltY * 14 * p.depth;
      if (d3 && p.depth < 0.55 && p.kind !== "star") {   // far away: a soft blurred light
        bctx.save(); bctx.translate(px, py); bctx.globalAlpha = p.a * 0.7; bokeh(bctx, p.s * 1.2, p.color); bctx.restore();
      } else draw(bctx, d3 ? p : { ...p, vflip: 0 }, px, py, d3 ? 0.7 + p.depth * 0.45 : 1, p.a);
    } catch { /* a bad particle never stops the others */ }
  }
  fctx.clearRect(0, 0, W, H);
  if (S.glow === "neon") fctx.globalCompositeOperation = "lighter";
  live = live.filter((p) => {
    p.life += dt;
    if (p.life > p.max || !finite(p.x, p.y, p.z)) return false;
    p.vy += p.g * dt;
    if (p.flutter) { p.vx += Math.sin(p.life * 6 + p.rot) * 30 * dt; p.vy = Math.min(p.vy, 140); }
    else { p.vx *= 0.985; p.vz *= 0.97; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.vr * dt; p.flip += p.vflip * dt;
    // Perspective: positive z comes toward you (bigger, further from the burst's centre).
    const k = d3 ? Math.max(0.25, Math.min(3, FOCAL / Math.max(80, FOCAL - p.z))) : 1;
    const sx = p.free ? p.x : p.ox + (p.x - p.ox) * k, sy = p.free ? p.y : p.oy + (p.y - p.oy) * k;
    try { draw(fctx, p, sx, sy, k, Math.min(1, (p.max - p.life) * 2.5) * (k < 0.6 ? 0.7 : 1)); } catch { return false; }
    return true;
  });
  fctx.globalCompositeOperation = "source-over";
  if (ambient.length || live.length) requestAnimationFrame(safeFrame);
  else { running = false; fctx.clearRect(0, 0, W, H); bctx.clearRect(0, 0, W, H); }
}
// Whatever happens in a frame, the loop goes on (or stops cleanly with clear canvases).
function safeFrame(t) {
  try { frame(t); }
  catch (e) {
    console.error(e);
    live = []; running = false;
    try { fctx.clearRect(0, 0, W, H); } catch {}
    setTimeout(wake, 500);
  }
}
function wake() {
  if (!running && document.visibilityState === "visible" && (ambient.length || live.length)) { running = true; last = performance.now(); requestAnimationFrame(safeFrame); }
}

export function initParticles() {
  back = canvas("back"); front = canvas("front");
  bctx = back.getContext("2d"); fctx = front.getContext("2d");
  resize(); seedAmbient(); wake();
  addEventListener("resize", () => { resize(); seedAmbient(); wake(); });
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
