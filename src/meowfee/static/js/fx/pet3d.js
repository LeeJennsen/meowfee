// fx/pet3d — the pet as a real 3D model (three.js, bundled): every species in its
// coat's colours, markings and outline, with accessories and outfits as 3D pieces
// in the theme's colours, animated for every state the 2D pet has.
//
//   upgrade3D(host, looks, { spin }) puts a 3D pet in an element that already
//   shows the 2D drawing. With WebGL the drawing is hidden straight away (data-p3),
//   so it never flashes up while the 3D pet loads; it comes back for good only if
//   3D is off, WebGL is missing or anything fails. The pet follows the
//   element: its class says the state (sit, walk, chase, sleep, eat, happy, groom,
//   stretch, dance, land…) and its --dir style which way it faces.
//
// One shared WebGL renderer draws every pet on screen into its own small canvas,
// only while it's on screen and the app is visible (30 fps in the lighter mode).
import { buildPet as buildModel } from "./pet3d-model.js";
import { fxGet, fxOn } from "./state.js";
import { loop as onFrame } from "../core/frame.js";
import { makeKeeper } from "./keep.js";

let T = null, loading = null, R = null, gradient = null, glLost = false;
const SIZE = 512;
const live = new Set();
let stopFrames = null;   // the loop on the shared frame (core/frame), running only while a pet is on screen

const supportsGL = (() => {
  let ok = null;
  return () => {
    if (ok !== null) return ok;
    try { const c = document.createElement("canvas"); ok = !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { ok = false; }
    return ok;
  };
})();
export const can3D = () => fxGet().d3 !== "off" && !glLost && supportsGL();
/** The pet walking on screen and Talking Meowfee are 3D too, wherever the pets are (the one
 *  shared renderer keeps a phone's GPU memory small; "lite" draws at 30 fps). This asked for a
 *  "full" effects level that no longer exists, so they were always drawings. */
export const full3D = () => can3D();

async function three() {
  if (T) return T;
  loading ||= import("/static/vendor/three/three.module.min.js").then((m) => {
    T = m;
    const cv = document.createElement("canvas");
    cv.width = cv.height = SIZE;
    R = new T.WebGLRenderer({ canvas: cv, alpha: true, antialias: true, powerPreference: "low-power" });
    R.setPixelRatio(1); R.setSize(SIZE, SIZE, false); R.setClearColor(0x000000, 0);
    R.outputColorSpace = T.SRGBColorSpace;
    // The GPU took the context back (a phone short of memory): every pet goes back to its drawing.
    cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); glLost = true; for (const p of [...live]) p.destroy(); });
    gradient = new T.DataTexture(new Uint8Array([120, 168, 214, 255]), 4, 1, T.RedFormat);   // four soft tones
    gradient.minFilter = gradient.magFilter = T.NearestFilter; gradient.needsUpdate = true;
    return T;
  });
  return loading;
}

const cssVar = (n, fb) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || fb;
const safeColor = (c, fb) => { try { const x = new T.Color(); x.setStyle(c); return x; } catch { return new T.Color(fb); } };

// ── building a pet ──────────────────────────────────────────────────────────
// The bodies live in fx/pet3d-model (each species its own anatomy). Here: fit it to the canvas
// (a unicorn is taller than a hamster) and keep the parts the animation moves.
function buildPet(looks, theme) {
  const m = buildModel(T, looks, theme, gradient);
  m.root.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(m.root), size = box.getSize(new T.Vector3());
  // seen three-quarters on: the depth counts about half as much as the height
  const k = Math.min(1.68 / Math.max(0.1, size.y), 2.5 / Math.max(0.1, size.z * 0.5 + size.x * 0.7));
  const outer = new T.Group();
  outer.add(m.root); outer.scale.setScalar(k);
  outer.position.set(0, -box.min.y * k, -((box.min.z + box.max.z) / 2) * k * 0.6);
  m.outer = outer;
  return m;
}

// ── moving ──────────────────────────────────────────────────────────────────
function animate(p, t, dt) {
  const m = p.model, st = p.state;
  const walk = st === "walk" || st === "chase", speed = st === "chase" ? 17 : 10;
  const since = t - p.stateAt;
  // turn smoothly to face where it's going (three-quarters toward you)
  p.yaw += ((p.dir >= 0 ? 0.5 : -0.5) - p.yaw) * Math.min(1, dt * 7);
  m.root.rotation.set(0, p.yaw + p.spin, 0);
  m.root.position.y = 0;
  m.torso.position.set(0, 0, 0); m.torso.rotation.set(0, 0, 0); m.torso.scale.set(1, 1, 1);
  m.headG.position.set(0, m.headY, m.headG.position.z); m.headG.rotation.set(0, Math.sin(t * 0.6) * 0.18, 0);
  for (const l of m.legs) l.rotation.set(0, 0, 0);
  for (const e of m.ears) e.rotation.y = 0;
  const breathe = Math.sin(t * (st === "sleep" ? 1.4 : 2.4)) * (st === "sleep" ? 0.04 : 0.022);
  m.torso.scale.y = 1 + breathe; m.torso.scale.x = 1 - breathe * 0.5;
  let tailSpeed = 2.6, tailAmp = 0.35, eyesOpen = 1;
  // blinking
  if (t > p.nextBlink) { p.blinkAt = t; p.nextBlink = t + 2.5 + Math.random() * 3; }
  if (t - p.blinkAt < 0.13) eyesOpen = 0.12;
  switch (st) {
    case "walk": case "chase": {
      m.legs.forEach((l, i) => { l.rotation.x = Math.sin(t * speed + (i === 0 || i === 3 ? 0 : Math.PI)) * (m.penguin ? 0.3 : 0.7); });
      const bob = Math.abs(Math.sin(t * speed)) * 0.06;
      m.torso.position.y = bob; m.headG.position.y += bob;
      if (m.penguin) m.root.rotation.z = Math.sin(t * speed) * 0.12;
      tailSpeed = 8; tailAmp = 0.5;
      break;
    }
    case "sleep":
      m.torso.position.y = -0.17; m.headG.position.y -= 0.26; m.headG.rotation.set(0.35, 0.3, 0.15);
      m.legs.forEach((l, i) => { l.rotation.x = i < 2 ? -1.1 : 1.1; });
      eyesOpen = 0.08; tailSpeed = 0.8; tailAmp = 0.15;
      break;
    case "eat":
      m.headG.rotation.x = 0.45 + Math.sin(t * 14) * 0.12; m.headG.position.y -= 0.1;
      break;
    case "happy": {
      const hop = Math.abs(Math.sin(t * 7)) * 0.18;
      m.root.position.y = hop; tailSpeed = 18; tailAmp = 0.7; eyesOpen = 0.45;
      for (const f of m.flippers) f.rotation.z = (f.userData.side || 1) * Math.sin(t * 18) * 0.5;
      for (const e of m.ears) e.rotation.y = Math.sin(t * 10) * 0.15;
      break;
    }
    case "groom":
      if (m.legs[1]) m.legs[1].rotation.x = -1.9 + Math.sin(t * 9) * 0.25;
      m.headG.rotation.set(0.15, 0.2, 0.25); eyesOpen = 0.3;
      break;
    case "stretch": {
      const k = Math.min(1, since / 0.6) * Math.max(0, Math.min(1, (2.2 - since) / 0.6));
      m.torso.rotation.x = 0.25 * k; m.headG.position.y -= 0.12 * k; m.headG.rotation.x = -0.2 * k;
      if (m.legs[0]) m.legs[0].rotation.x = -0.9 * k; if (m.legs[1]) m.legs[1].rotation.x = -0.9 * k;
      eyesOpen = 1 - 0.7 * k;
      break;
    }
    case "dance":
      m.root.rotation.z = Math.sin(t * 6) * 0.18; m.root.position.y = Math.abs(Math.sin(t * 6)) * 0.08;
      m.headG.rotation.z = Math.sin(t * 6 + 1) * 0.25; m.legs.forEach((l, i) => { l.rotation.x = Math.sin(t * 6 + i) * 0.4; });
      tailSpeed = 12; tailAmp = 0.6;
      break;
    case "land": {
      const k = Math.max(0, 1 - since / 0.45);
      m.torso.scale.y = 1 - 0.2 * k; m.torso.scale.x = 1 + 0.14 * k; m.headG.position.y -= 0.12 * k;
      break;
    }
    case "drag": case "hang": case "fall": case "cling": case "climb":
      m.legs.forEach((l, i) => { l.rotation.x = Math.sin(t * 6 + i) * 0.5; }); eyesOpen = 0.8;
      break;
    default:   // sitting, idle: the occasional ear twitch
      if (Math.sin(t * 0.9) > 0.985) for (const e of m.ears) e.rotation.y = Math.sin(t * 40) * 0.2;
  }
  // Wings fold and breathe when nothing else moves them.
  if (st !== "happy") for (const f of m.flippers) if (f.userData.side) f.rotation.z = f.userData.side * (0.15 + Math.sin(t * (walk ? 9 : 1.6)) * (walk ? 0.35 : 0.06));
  // Listening (Talking Meowfee): ears up and forward, the head tilted, eyes wide.
  p.listenK += ((p.listen ? 1 : 0) - p.listenK) * Math.min(1, dt * 8);
  if (p.listenK > 0.01) {
    const k = p.listenK;
    m.headG.rotation.z += Math.sin(t * 1.3) * 0.05 * k + 0.18 * k; m.headG.rotation.x -= 0.08 * k;
    for (const e of m.ears) { e.rotation.y += Math.sin(t * 7 + e.position.x * 9) * 0.12 * k; }
    eyesOpen = Math.max(eyesOpen, 1.12 * k);
  }
  // Talking: the jaw opens with the sound, the tongue shows, the head bobs a little.
  const talk = p.talk || 0;
  p.talkK += (talk - p.talkK) * Math.min(1, dt * 22);
  if (m.jaw) {
    const o = p.talkK;
    m.jaw.rotation.x = o * 0.55;
    if (m.jaw.userData.tongue) m.jaw.userData.tongue.visible = o > 0.08;
    if (m.mouth) { const [w, d] = m.mouth.userData.base || [0.06, 0.06]; m.mouth.visible = o > 0.03; m.mouth.scale.set(w * (0.7 + o * 0.4), 0.004 + o * w * 0.9, d); }
    if (o > 0.02) { m.headG.rotation.x -= o * 0.12; m.headG.position.y += o * 0.02; }
  }
  for (const e of m.eyes) e.scale.y = eyesOpen;
  if (m.tail) { m.tail.rotation.y = Math.sin(t * tailSpeed) * tailAmp; m.tail.rotation.x = st === "sleep" ? 0.6 : Math.sin(t * tailSpeed * 0.5) * 0.1; }
}

// ── the shared loop ─────────────────────────────────────────────────────────
// It runs on the shared frame (core/frame) only while at least one pet is on screen, at 30
// frames a second on "lite". Each canvas's size comes from a ResizeObserver, so drawing never
// measures the page.
function petFrame(now, dt) {
  const t = now / 1000;
  for (const p of [...live]) {
    if (!p.visible) continue;
    try {
      const w = Math.min(SIZE, Math.round(p.cw * p.dpr)), hgt = Math.min(SIZE, Math.round(p.ch * p.dpr));
      if (!w || !hgt) continue;
      if (p.canvas.width !== w || p.canvas.height !== hgt) { p.canvas.width = w; p.canvas.height = hgt; p.camera.aspect = w / hgt; p.camera.updateProjectionMatrix(); }
      animate(p, t, dt);
      R.setViewport(0, 0, w, hgt); R.setScissor(0, 0, w, hgt); R.setScissorTest(true);
      R.clear(); R.render(p.scene, p.camera);
      p.ctx.clearRect(0, 0, w, hgt);
      p.ctx.drawImage(R.domElement, 0, SIZE - hgt, w, hgt, 0, 0, w, hgt);
      if (!p.shown) { p.shown = true; p.host.dataset.has3d = "1"; }   // (a data attribute: the room rewrites the class)
    } catch (e) { console.error(e); p.destroy(); }   // the 2D drawing comes back
  }
}
function syncLoop() {
  const any = [...live].some((p) => p.visible);
  if (any && !stopFrames) stopFrames = onFrame(petFrame, { fps: fxGet().d3 === "lite" ? 32 : 0, onError: () => { stopFrames = null; }, yieldNav: true });
  else if (!any && stopFrames) { stopFrames(); stopFrames = null; }
}

const io = typeof IntersectionObserver === "function" ? new IntersectionObserver((entries) => {
  for (const e of entries) { const p = e.target._pet3d; if (p) p.visible = e.isIntersecting; }
  syncLoop();
}) : null;
// Sizes for drawing, and pets taken off the page: let go of one still gone a moment later
// (a page redrawing itself may put it straight back).
const sizes = new ResizeObserver((entries) => {
  for (const e of entries) {
    const p = e.target._pet3d;
    if (!p) continue;
    p.cw = e.contentRect.width; p.ch = e.contentRect.height;
    if (!p.canvas.isConnected) setTimeout(() => { if (!p.canvas.isConnected) p.destroy(); }, 1500);
  }
});

/** Give a pet element a 3D pet. Returns a handle ({ destroy, setLooks }) or null if 3D isn't available. */
export function upgrade3D(host, looks, { spin = false } = {}) {
  if (!host || !can3D()) return null;
  const p = { host, looks, state: "sit", stateAt: 0, dir: 1, yaw: 0.5, spin: 0, nextBlink: 0, blinkAt: -1, visible: !io, shown: false, cw: 0, ch: 0, dpr: Math.min(2, devicePixelRatio || 1),
    talk: 0, talkK: 0, listen: false, listenK: 0 };
  if (fxGet().d3 === "lite") p.dpr = Math.min(1.5, p.dpr);
  p.canvas = document.createElement("canvas");
  p.canvas.className = "pet3d";
  p.canvas.setAttribute("aria-hidden", "true");
  p.ctx = p.canvas.getContext("2d");
  p.canvas._pet3d = p;
  host._p3 = p;
  const readState = () => {
    const cls = host.className || "";
    const st = ["chase", "walk", "sleep", "eat", "happy", "groom", "stretch", "dance", "land", "drag", "hang", "fall", "cling", "climb"].find((k) => new RegExp(`(^|\\s)${k}(\\s|$)`).test(cls)) || "sit";
    if (st !== p.state) { p.state = st; p.stateAt = performance.now() / 1000; }
    const d = parseFloat(host.style.getPropertyValue("--dir") || getComputedStyle(host).getPropertyValue("--dir")) || 1;
    p.dir = d < 0 ? -1 : 1;
  };
  host.dataset.p3 = "1";   // hides the drawing (CSS) while the 3D pet loads
  const mo = new MutationObserver(readState);
  mo.observe(host, { attributes: true, attributeFilter: ["class", "style"] });
  readState();
  let alive = true;
  const build = () => {
    const theme = { me: cssVar("--me", "#f0679a"), you: cssVar("--you", "#e8a25e") };
    const old = p.model;
    p.model = buildPet(p.looks, theme);
    p.scene ||= new T.Scene();
    if (old) { p.scene.remove(old.outer); old.dispose(); }
    if (!p.lit) {
      p.scene.add(new T.HemisphereLight(0xffffff, 0xffe6ee, 1.25));
      const sun = new T.DirectionalLight(0xffffff, 1.4); sun.position.set(2.5, 4, 3.5); p.scene.add(sun);
      p.lit = true;
    }
    p.scene.add(p.model.outer);
    p.camera ||= new T.PerspectiveCamera(30, 1, 0.1, 50);
    p.camera.position.set(0, 1.15, 4.6); p.camera.lookAt(0, 0.92, 0);
  };
  const themeWatch = new MutationObserver(() => alive && T && build());
  three().then(() => {
    if (!alive) return;
    build();
    host.append(p.canvas);
    io?.observe(p.canvas); sizes.observe(p.canvas);
    live.add(p); syncLoop();
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-mode", "data-look"] });
  }).catch(() => { alive = false; mo.disconnect(); delete host.dataset.p3; });   // no 3D: show the drawing
  if (spin) {
    // Drag to turn it round; a tap makes it happy for a moment.
    let start = null;
    p.canvas.style.touchAction = "pan-y";
    p.canvas.addEventListener("pointerdown", (e) => { start = { x: e.clientX, spin: p.spin, at: performance.now() }; p.canvas.setPointerCapture?.(e.pointerId); });
    p.canvas.addEventListener("pointermove", (e) => { if (start) p.spin = start.spin + (e.clientX - start.x) / 60; });
    p.canvas.addEventListener("pointerup", (e) => {
      if (start && Math.abs(e.clientX - start.x) < 6 && performance.now() - start.at < 300) { const was = p.state; p.state = "happy"; p.stateAt = performance.now() / 1000; setTimeout(() => { p.state = was; readState(); }, 1500); }
      start = null;
    });
  }
  p.destroy = () => {
    if (!alive && !live.has(p)) return;
    alive = false; live.delete(p); mo.disconnect(); themeWatch.disconnect(); io?.unobserve(p.canvas); sizes.unobserve(p.canvas); syncLoop();
    p.canvas.remove(); delete host.dataset.has3d; delete host.dataset.p3;
    if (p.model) { p.scene.remove(p.model.outer); p.model.dispose(); p.model = null; }
  };
  p.alive = () => alive;
  p.setLooks = (l) => { p.looks = l; if (T && alive) build(); };
  /** Talking Meowfee: how open the mouth is (0…1, from the voice's loudness), and listening. */
  p.setTalk = (v) => { p.talk = Math.max(0, Math.min(1, Number(v) || 0)); };
  p.setListening = (on) => { p.listen = !!on; };
  return p;
}

/** Keep one pet element (and its 3D canvas) per key across redraws (fx/keep). */
export const keep3D = makeKeeper();

// Turning 3D off puts every pet back to its drawing.
fxOn((s) => {
  if (s.d3 === "off") for (const p of [...live]) p.destroy();
  else if (stopFrames) { stopFrames(); stopFrames = null; syncLoop(); }   // lite <-> full: the new frame rate
});
