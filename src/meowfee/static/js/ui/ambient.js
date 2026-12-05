// ui/ambient — the holiday layer: a continuous canvas behind the content, a scene for each
// holiday in its own palette (snow crystals and fairy lights, red-gold lanterns and gold motes,
// ketupat, crescents and emerald-gold shimmer, sakura petals, bats and mist…). ~24 fps, pointer-events: none (css/ambient.css), paused while the app is
// hidden, and off with reduced motion or Settings › Little touches › Holiday layer.

/** Which drift each holiday gets. */
export const KIND_OF = {
  sakura: "sakura",
  christmas: "snow", newyear: "sparkle", cny: "lantern", valentine: "petal", ramadan: "lantern", raya: "lantern", haji: "lantern",
  deepavali: "lantern", midautumn: "lantern", vesak: "petal", easter: "petal", halloween: "leaf",
  merdeka: "sparkle", sgday: "sparkle", idday: "sparkle", birthday: "sparkle", anniversary: "petal",
};

/** Pure: how many particles for a screen (fewer on small or weak devices). */
export function densityFor(width, height, { weak = false } = {}) {
  const n = Math.round((width * height) / 42000);
  return Math.max(6, Math.min(weak ? 14 : 28, n));
}

// Each holiday's scene: its main drift plus livelier layers ([kind, share of the density]).
// Colours come from the holiday palette in css/ambient.css (--season-c1/2/3).
export const SCENES = {
  christmas: [["snow", 1], ["crystal", 0.3], ["fairy", 0.35]],
  newyear: [["sparkle", 0.8], ["mote", 0.5], ["star", 0.25]],
  cny: [["lantern", 0.45], ["mote", 0.8], ["sparkle", 0.3]],
  ramadan: [["ketupat", 0.3], ["crescent", 0.12], ["shimmer", 0.8]],
  raya: [["ketupat", 0.4], ["crescent", 0.12], ["shimmer", 0.8]],
  haji: [["ketupat", 0.3], ["shimmer", 0.8]],
  deepavali: [["glow", 0.35], ["mote", 0.8], ["sparkle", 0.3]],
  midautumn: [["lantern", 0.4], ["glow", 0.2], ["mote", 0.5]],
  sakura: [["sakura", 1], ["glow", 0.18]],
  vesak: [["petal", 0.9], ["glow", 0.2]], easter: [["petal", 0.9], ["sparkle", 0.3]],
  valentine: [["heart", 0.7], ["petal", 0.5]],
  halloween: [["leaf", 0.7], ["bat", 0.18], ["mist", 0.25]],
  merdeka: [["sparkle", 0.6], ["confetti", 0.6]], sgday: [["sparkle", 0.6], ["confetti", 0.6]], idday: [["sparkle", 0.6], ["confetti", 0.6]],
  birthday: [["confetti", 0.8], ["sparkle", 0.5]], anniversary: [["heart", 0.6], ["petal", 0.5]],
};
/** The burst each holiday celebrates with (page changes, saving something): fx/particles kinds. */
export const BURST_OF = {
  christmas: "star", newyear: "star", cny: "circle", ramadan: "star", raya: "star", haji: "star", deepavali: "star", midautumn: "circle",
  sakura: "petal", vesak: "petal", easter: "petal", valentine: "heart", halloween: "circle", merdeka: "confetti", sgday: "confetti", idday: "confetti",
  birthday: "confetti", anniversary: "heart",
};

const FPS = 24;
let state = null;

function reduced() {
  return matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduce" || document.documentElement.dataset.fx === "off";
}
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];

function spawn(kind, W, H, anywhere) {
  const p = { kind, x: rand(0, W), y: anywhere ? rand(0, H) : rand(-40, -10), r: 0, vx: 0, vy: 0, a: rand(0, Math.PI * 2), va: rand(-0.01, 0.01), o: rand(0.35, 0.85), t: rand(0, 1000), c: Math.floor(rand(0, 3)) };
  if (kind === "snow") Object.assign(p, { r: rand(1.2, 3.2), vy: rand(0.25, 0.65), vx: rand(-0.15, 0.15) });
  else if (kind === "crystal") Object.assign(p, { r: rand(4, 8), vy: rand(0.2, 0.45), vx: rand(-0.1, 0.1), va: rand(-0.012, 0.012), o: rand(0.4, 0.75) });
  else if (kind === "fairy") Object.assign(p, { r: rand(2.5, 4.5), x: rand(0, W), y: rand(70, 150), vy: 0, vx: 0, o: rand(0.5, 0.9), life: rand(300, 900) });
  else if (kind === "petal" || kind === "sakura") Object.assign(p, { r: rand(4, 7.5), vy: rand(0.3, 0.65), vx: rand(0.1, 0.4), va: rand(-0.03, 0.03) });
  else if (kind === "leaf") Object.assign(p, { r: rand(5, 8), vy: rand(0.35, 0.7), vx: rand(-0.2, 0.25) });
  else if (kind === "heart") Object.assign(p, { r: rand(4, 8), vy: -rand(0.2, 0.45), vx: rand(-0.08, 0.08), y: anywhere ? rand(0, H) : H + rand(10, 30) });
  else if (kind === "lantern") Object.assign(p, { r: rand(9, 16), vy: -rand(0.1, 0.24), vx: rand(-0.06, 0.06), y: anywhere ? rand(0, H) : H + rand(20, 50), o: rand(0.4, 0.75), c: 0 });
  else if (kind === "glow") Object.assign(p, { r: rand(14, 26), vy: -rand(0.05, 0.14), vx: rand(-0.05, 0.05), y: anywhere ? rand(0, H) : H + rand(10, 40), o: rand(0.15, 0.35) });
  else if (kind === "mote") Object.assign(p, { r: rand(1, 2.4), vy: -rand(0.15, 0.4), vx: rand(-0.1, 0.1), y: anywhere ? rand(0, H) : H + rand(5, 20), c: Math.random() < 0.7 ? 1 : 2 });
  else if (kind === "ketupat") Object.assign(p, { r: rand(5, 8), vy: rand(0.2, 0.45), vx: rand(-0.12, 0.12), va: rand(-0.015, 0.015), c: Math.random() < 0.6 ? 0 : 1 });
  else if (kind === "crescent") Object.assign(p, { r: rand(5, 9), x: rand(20, W - 20), y: rand(80, H * 0.6), vy: 0, vx: 0, o: rand(0.35, 0.65), life: rand(800, 1600), c: 1 });
  else if (kind === "shimmer" || kind === "star") Object.assign(p, { r: rand(1.4, 3), vy: rand(-0.05, 0.08), vx: rand(-0.05, 0.05), y: rand(0, H), c: Math.random() < 0.5 ? 1 : 0, life: rand(500, 1400) });
  else if (kind === "bat") Object.assign(p, { r: rand(7, 12), x: Math.random() < 0.5 ? -20 : W + 20, y: rand(80, H * 0.55), vx: 0, vy: rand(-0.1, 0.1), o: rand(0.45, 0.75), c: 1 });
  else if (kind === "mist") Object.assign(p, { r: rand(60, 120), x: rand(-60, W), y: rand(H * 0.7, H + 30), vx: rand(0.08, 0.2), vy: 0, o: rand(0.08, 0.16), c: 1 });
  else if (kind === "confetti") Object.assign(p, { r: rand(3, 5), vy: rand(0.35, 0.7), vx: rand(-0.2, 0.2), va: rand(-0.06, 0.06) });
  else Object.assign(p, { r: rand(1.2, 2.4), vy: rand(0.05, 0.15), vx: rand(-0.05, 0.05), y: rand(0, H) });   // sparkle
  if (kind === "bat") p.vx = p.x < 0 ? rand(0.6, 1.1) : -rand(0.6, 1.1);
  return p;
}

function draw(ctx, p, pal) {
  const kind = p.kind, color = kind === "snow" ? pal.snow : pal.c[p.c % 3];
  ctx.globalAlpha = p.o;
  ctx.fillStyle = color; ctx.strokeStyle = color;
  if (kind === "snow") { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill(); return; }
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a);
  if (kind === "crystal") {   // a six-armed snow crystal
    ctx.strokeStyle = pal.snow; ctx.lineWidth = 1.1; ctx.lineCap = "round"; ctx.beginPath();
    for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3, cx = Math.cos(a), sy = Math.sin(a); ctx.moveTo(0, 0); ctx.lineTo(cx * p.r, sy * p.r);
      const b = 0.55; ctx.moveTo(cx * p.r * b, sy * p.r * b); ctx.lineTo(cx * p.r * b + Math.cos(a + 0.6) * p.r * 0.3, sy * p.r * b + Math.sin(a + 0.6) * p.r * 0.3);
      ctx.moveTo(cx * p.r * b, sy * p.r * b); ctx.lineTo(cx * p.r * b + Math.cos(a - 0.6) * p.r * 0.3, sy * p.r * b + Math.sin(a - 0.6) * p.r * 0.3); }
    ctx.stroke();
  } else if (kind === "fairy" || kind === "shimmer" || kind === "star" || kind === "sparkle") {   // twinkling points of light
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(p.t / (kind === "fairy" ? 26 : 18)));
    ctx.globalAlpha = p.o * tw;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, p.r * 3); g.addColorStop(0, color); g.addColorStop(1, "transparent");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, p.r * 3, 0, 7); ctx.fill();
    ctx.fillStyle = color; ctx.globalAlpha = p.o * tw;
    if (kind === "star" || kind === "shimmer") { ctx.beginPath(); for (let i = 0; i < 8; i++) { const rr = i % 2 ? p.r * 0.35 : p.r * 1.6, a = (i * Math.PI) / 4; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } ctx.fill(); }
    else { ctx.beginPath(); ctx.arc(0, 0, p.r * 0.7, 0, 7); ctx.fill(); }
  } else if (kind === "petal" || kind === "leaf") {
    ctx.beginPath(); ctx.ellipse(0, 0, p.r, p.r * (kind === "leaf" ? 0.45 : 0.6), 0, 0, 7); ctx.fill();
  } else if (kind === "sakura") {   // a cherry petal, notched at the tip
    ctx.beginPath(); ctx.moveTo(0, p.r); ctx.bezierCurveTo(p.r * 0.9, p.r * 0.4, p.r * 0.7, -p.r * 0.8, p.r * 0.15, -p.r);
    ctx.lineTo(0, -p.r * 0.7); ctx.lineTo(-p.r * 0.15, -p.r); ctx.bezierCurveTo(-p.r * 0.7, -p.r * 0.8, -p.r * 0.9, p.r * 0.4, 0, p.r); ctx.fill();
  } else if (kind === "heart") {
    const s = p.r; ctx.rotate(-p.a); ctx.beginPath(); ctx.moveTo(0, s * 0.35);
    ctx.bezierCurveTo(-s, -s * 0.2, -s * 0.45, -s, 0, -s * 0.4); ctx.bezierCurveTo(s * 0.45, -s, s, -s * 0.2, 0, s * 0.35); ctx.fill();
  } else if (kind === "lantern") {   // a red lantern with gold caps and a swaying tassel
    ctx.rotate(-p.a + Math.sin(p.t / 50) * 0.12);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, p.r * 2); g.addColorStop(0, pal.c[1]); g.addColorStop(1, "transparent");
    ctx.globalAlpha = p.o * 0.35; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, p.r * 2, 0, 7); ctx.fill();
    ctx.globalAlpha = p.o; ctx.fillStyle = pal.c[0]; ctx.beginPath(); ctx.ellipse(0, 0, p.r, p.r * 0.85, 0, 0, 7); ctx.fill();
    ctx.fillStyle = pal.c[1]; ctx.fillRect(-p.r * 0.45, -p.r * 0.95, p.r * 0.9, p.r * 0.2); ctx.fillRect(-p.r * 0.45, p.r * 0.75, p.r * 0.9, p.r * 0.2);
    ctx.strokeStyle = pal.c[1]; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, p.r * 0.95); ctx.lineTo(Math.sin(p.t / 30) * 2, p.r * 1.6); ctx.stroke();
  } else if (kind === "glow") {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, p.r); g.addColorStop(0, color); g.addColorStop(1, "transparent");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, p.r, 0, 7); ctx.fill();
  } else if (kind === "mote") {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, p.r * 3); g.addColorStop(0, color); g.addColorStop(1, "transparent");
    ctx.globalAlpha = p.o * (0.6 + 0.4 * Math.sin(p.t / 14)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, p.r * 3, 0, 7); ctx.fill();
  } else if (kind === "ketupat") {   // a woven diamond
    ctx.beginPath(); ctx.moveTo(0, -p.r); ctx.lineTo(p.r, 0); ctx.lineTo(0, p.r); ctx.lineTo(-p.r, 0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = pal.c[1]; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(-p.r / 2, -p.r / 2); ctx.lineTo(p.r / 2, p.r / 2); ctx.moveTo(p.r / 2, -p.r / 2); ctx.lineTo(-p.r / 2, p.r / 2); ctx.stroke();
  } else if (kind === "crescent") {
    ctx.globalAlpha = p.o * (0.7 + 0.3 * Math.sin(p.t / 40));
    ctx.beginPath(); ctx.arc(0, 0, p.r, 0.6, Math.PI * 2 - 0.6); ctx.arc(p.r * 0.45, 0, p.r * 0.8, Math.PI * 2 - 0.9, 0.9, true); ctx.fill();
  } else if (kind === "bat") {   // flapping across
    ctx.rotate(-p.a); if (p.vx < 0) ctx.scale(-1, 1);
    const f = Math.sin(p.t / 4) * 0.6, s = p.r;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-s * 0.6, -s * (0.7 + f), -s * 1.4, -s * 0.2 * (1 + f)); ctx.quadraticCurveTo(-s * 0.9, s * 0.1, -s * 0.4, s * 0.25);
    ctx.lineTo(0, s * 0.2); ctx.lineTo(s * 0.4, s * 0.25); ctx.quadraticCurveTo(s * 0.9, s * 0.1, s * 1.4, -s * 0.2 * (1 + f)); ctx.quadraticCurveTo(s * 0.6, -s * (0.7 + f), 0, 0); ctx.fill();
  } else if (kind === "mist") {
    ctx.rotate(-p.a);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, p.r); g.addColorStop(0, pal.c[1]); g.addColorStop(1, "transparent");
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, p.r * 1.6, p.r * 0.5, 0, 0, 7); ctx.fill();
  } else if (kind === "confetti") {
    ctx.fillRect(-p.r, -p.r * 0.4, p.r * 2, p.r * 0.8 * Math.abs(Math.cos(p.t / 9)));
  }
  ctx.restore();
}

function step(p, W, H) {
  const kind = p.kind;
  p.t++; p.a += p.va;
  p.x += p.vx + (kind === "petal" || kind === "leaf" || kind === "sakura" || kind === "confetti" ? Math.sin(p.t / 40) * 0.3 : kind === "snow" || kind === "crystal" ? Math.sin(p.t / 60) * 0.15 : kind === "lantern" || kind === "heart" ? Math.sin(p.t / 70) * 0.12 : 0);
  p.y += p.vy + (kind === "bat" ? Math.sin(p.t / 18) * 0.5 : 0);
  if (p.life && p.t > p.life + 1000) return true;   // the lights and stars come and go
  const gone = kind === "lantern" || kind === "glow" || kind === "mote" || kind === "heart" ? p.y < -p.r * 2
    : kind === "sparkle" ? p.t > 2000 : kind === "mist" ? p.x > W + p.r * 2 : p.y > H + 20;
  return gone || p.x < -p.r * 3 - 40 || p.x > W + p.r * 3 + 40;
}

/** Start (or switch) the layer for a holiday id; null stops it. */
export function setAmbient(season, { weak = false } = {}) {
  const kind = season ? KIND_OF[season] || (SCENES[season] ? SCENES[season][0][0] : null) : null;
  if (!kind || reduced()) return stopAmbient();
  if (state?.season === season) return;
  stopAmbient();
  const scene = SCENES[season] || [[kind, 1]];
  const canvas = document.createElement("canvas");
  canvas.id = "ambient"; canvas.setAttribute("aria-hidden", "true");
  document.body.prepend(canvas);
  const ctx = canvas.getContext("2d");
  const s = state = { kind, season, canvas, ctx, parts: [], raf: 0, last: 0, pal: { snow: "", c: [] }, W: 0, H: 0 };
  const size = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    s.W = innerWidth; s.H = innerHeight;
    canvas.width = Math.round(s.W * dpr); canvas.height = Math.round(s.H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const base = densityFor(s.W, s.H, { weak });
    s.parts = s.parts.filter((p) => scene.some(([k]) => k === p.kind));
    for (const [k, share] of scene) {
      const want = Math.max(1, Math.round(base * share)), have = s.parts.filter((p) => p.kind === k);
      for (let i = have.length; i < want; i++) s.parts.push(spawn(k, s.W, s.H, true));
      if (have.length > want) s.parts = s.parts.filter((p) => p.kind !== k || have.indexOf(p) < want);
    }
  };
  const paint = () => {
    const st = getComputedStyle(document.documentElement), v = (n, fb) => st.getPropertyValue(n).trim() || fb;
    const accent = v("--accent-brand", "#9C9389");
    s.pal = { snow: document.documentElement.dataset.mode === "dark" ? v("--ink-secondary", "#c8c0b6") : v("--ink-muted", "#9C9389"), c: [v("--season-c1", accent), v("--season-c2", accent), v("--season-c3", accent)] };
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
      if (step(p, s.W, s.H)) s.parts[i] = spawn(p.kind, s.W, s.H, false);
      try { draw(ctx, s.parts[i], s.pal); } catch { s.parts[i] = spawn(p.kind, s.W, s.H, false); }
    }
    ctx.globalAlpha = 1;
  }
  s.raf = requestAnimationFrame(tick);
}

/** The holiday's palette, for celebrations elsewhere (bursts): [c1, c2, c3], or null. */
export function seasonPalette() {
  if (!state) return null;
  return state.pal.c.length ? [...state.pal.c, "#ffffff"] : null;
}
export const seasonNow = () => state?.season || null;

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
