// ui/ambient — the holiday layer: a quiet, continuous canvas behind the content (snow,
// drifting blossoms, lantern glow, sparkles, autumn leaves) in the holiday's own accent.
// Low density, ~24 fps, pointer-events: none (css/ambient.css), paused while the app is
// hidden, and off with reduced motion or Settings › Little touches › Holiday layer.

/** Which drift each holiday gets. */
export const KIND_OF = {
  christmas: "snow", newyear: "sparkle", cny: "lantern", valentine: "petal", ramadan: "lantern", raya: "lantern", haji: "lantern",
  deepavali: "lantern", midautumn: "lantern", vesak: "petal", easter: "petal", halloween: "leaf",
  merdeka: "sparkle", sgday: "sparkle", idday: "sparkle", birthday: "sparkle", anniversary: "petal",
};

/** Pure: how many particles for a screen (fewer on small or weak devices). */
export function densityFor(width, height, { weak = false } = {}) {
  const n = Math.round((width * height) / 42000);
  return Math.max(6, Math.min(weak ? 14 : 28, n));
}

const FPS = 24;
let state = null;

function reduced() {
  return matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduce" || document.documentElement.dataset.fx === "off";
}
const rand = (a, b) => a + Math.random() * (b - a);

function spawn(kind, W, H, anywhere) {
  const p = { x: rand(0, W), y: anywhere ? rand(0, H) : rand(-40, -10), r: 0, vx: 0, vy: 0, a: rand(0, Math.PI * 2), va: rand(-0.01, 0.01), o: rand(0.35, 0.85), t: rand(0, 1000) };
  if (kind === "snow") Object.assign(p, { r: rand(1.2, 3), vy: rand(0.25, 0.6), vx: rand(-0.15, 0.15) });
  else if (kind === "petal") Object.assign(p, { r: rand(4, 7), vy: rand(0.3, 0.6), vx: rand(0.1, 0.35) });
  else if (kind === "leaf") Object.assign(p, { r: rand(5, 8), vy: rand(0.35, 0.7), vx: rand(-0.2, 0.25) });
  else if (kind === "lantern") Object.assign(p, { r: rand(10, 22), vy: -rand(0.08, 0.2), vx: rand(-0.05, 0.05), y: anywhere ? rand(0, H) : H + rand(10, 40), o: rand(0.18, 0.4) });
  else Object.assign(p, { r: rand(1.2, 2.4), vy: rand(0.05, 0.15), vx: rand(-0.05, 0.05), y: rand(0, H) });   // sparkle
  return p;
}

function draw(ctx, kind, p, color) {
  ctx.globalAlpha = p.o;
  ctx.fillStyle = color;
  if (kind === "snow") { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill(); return; }
  if (kind === "petal" || kind === "leaf") {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a);
    ctx.beginPath(); ctx.ellipse(0, 0, p.r, p.r * (kind === "leaf" ? 0.45 : 0.6), 0, 0, 7); ctx.fill(); ctx.restore(); return;
  }
  if (kind === "lantern") {
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
    g.addColorStop(0, color); g.addColorStop(1, "transparent");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill(); return;
  }
  // sparkle: a soft twinkle
  const tw = 0.5 + 0.5 * Math.sin(p.t / 18);
  ctx.globalAlpha = p.o * tw;
  ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
}

function step(p, kind, W, H) {
  p.t++; p.a += p.va;
  p.x += p.vx + (kind === "petal" || kind === "leaf" ? Math.sin(p.t / 40) * 0.3 : kind === "snow" ? Math.sin(p.t / 60) * 0.15 : 0);
  p.y += p.vy;
  const gone = kind === "lantern" ? p.y < -p.r * 2 : kind === "sparkle" ? p.t > 2000 : p.y > H + 20;
  return gone || p.x < -40 || p.x > W + 40;
}

/** Start (or switch) the layer for a holiday id; null stops it. */
export function setAmbient(season, { weak = false } = {}) {
  const kind = season ? KIND_OF[season] : null;
  if (!kind || reduced()) return stopAmbient();
  if (state?.kind === kind) return;
  stopAmbient();
  const canvas = document.createElement("canvas");
  canvas.id = "ambient"; canvas.setAttribute("aria-hidden", "true");
  document.body.prepend(canvas);
  const ctx = canvas.getContext("2d");
  const s = state = { kind, canvas, ctx, parts: [], raf: 0, last: 0, color: "", W: 0, H: 0 };
  const size = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    s.W = innerWidth; s.H = innerHeight;
    canvas.width = Math.round(s.W * dpr); canvas.height = Math.round(s.H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const want = densityFor(s.W, s.H, { weak });
    while (s.parts.length < want) s.parts.push(spawn(kind, s.W, s.H, true));
    s.parts.length = Math.min(s.parts.length, want);
  };
  const paint = () => {
    s.color = getComputedStyle(document.documentElement).getPropertyValue(kind === "snow" ? "--ink-muted" : "--accent-brand").trim() || "#9C9389";
  };
  s.onResize = size; s.onTheme = paint;
  s.onVis = () => { if (document.hidden) cancelAnimationFrame(s.raf); else s.raf = requestAnimationFrame(tick); };
  addEventListener("resize", size); document.addEventListener("visibilitychange", s.onVis);
  s.observer = new MutationObserver(paint);
  s.observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mode", "data-season", "data-contrast"] });
  size(); paint();
  function tick(t) {
    if (state !== s) return;
    s.raf = requestAnimationFrame(tick);
    if (t - s.last < 1000 / FPS) return;
    s.last = t;
    ctx.clearRect(0, 0, s.W, s.H);
    for (let i = 0; i < s.parts.length; i++) {
      const p = s.parts[i];
      if (step(p, kind, s.W, s.H)) s.parts[i] = spawn(kind, s.W, s.H, false);
      draw(ctx, kind, p, s.color);
    }
    ctx.globalAlpha = 1;
  }
  s.raf = requestAnimationFrame(tick);
}

export function stopAmbient() {
  if (!state) return;
  cancelAnimationFrame(state.raf);
  removeEventListener("resize", state.onResize);
  document.removeEventListener("visibilitychange", state.onVis);
  state.observer.disconnect();
  state.canvas.remove();
  state = null;
}
export const ambientKind = () => state?.kind || null;
