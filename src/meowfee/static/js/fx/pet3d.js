// fx/pet3d — the pet as a real 3D model (three.js, bundled): every species in its
// coat's colours, markings and outline, with accessories and outfits as 3D pieces
// in the theme's colours, animated for every state the 2D pet has.
//
//   upgrade3D(host, looks, { spin }) puts a 3D pet in an element that already
//   shows the 2D drawing. The drawing stays until the 3D pet is ready (and for
//   good if 3D is off, WebGL is missing or anything fails). The pet follows the
//   element: its class says the state (sit, walk, chase, sleep, eat, happy, groom,
//   stretch, dance, land…) and its --dir style which way it faces.
//
// One shared WebGL renderer draws every pet on screen into its own small canvas,
// only while it's on screen and the app is visible (30 fps in the lighter mode).
import { coatOf, SPECIES, baseOf, extrasOf } from "./pets.js";
import { fxGet, fxOn } from "./state.js";
import { loop as onFrame } from "../core/frame.js";

let T = null, loading = null, R = null, gradient = null;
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
export const can3D = () => fxGet().d3 !== "off" && supportsGL();
/** Effects at full blast (full motion, full 3D, not a low-powered phone): the pet walking
 *  on screen and Talking Meowfee are 3D too. Otherwise they stay as drawings. */
export const full3D = () => { const s = fxGet(); return s.level === "full" && s.d3 === "on" && !s.weak && supportsGL(); };

async function three() {
  if (T) return T;
  loading ||= import("/static/vendor/three/three.module.min.js").then((m) => {
    T = m;
    const cv = document.createElement("canvas");
    cv.width = cv.height = SIZE;
    R = new T.WebGLRenderer({ canvas: cv, alpha: true, antialias: true, powerPreference: "low-power" });
    R.setPixelRatio(1); R.setSize(SIZE, SIZE, false); R.setClearColor(0x000000, 0);
    R.outputColorSpace = T.SRGBColorSpace;
    gradient = new T.DataTexture(new Uint8Array([110, 190, 255]), 3, 1, T.RedFormat);
    gradient.minFilter = gradient.magFilter = T.NearestFilter; gradient.needsUpdate = true;
    return T;
  });
  return loading;
}

const cssVar = (n, fb) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || fb;
const safeColor = (c, fb) => { try { const x = new T.Color(); x.setStyle(c); return x; } catch { return new T.Color(fb); } };

// ── building a pet ──────────────────────────────────────────────────────────
function builder(theme) {
  const geo = { sphere: new T.SphereGeometry(1, 28, 20), cone: new T.ConeGeometry(1, 1, 20), cyl: new T.CylinderGeometry(1, 1, 1, 24), torus: new T.TorusGeometry(1, 0.12, 12, 40) };
  const mats = new Map();
  const toon = (c) => { const k = "t" + c; if (!mats.has(k)) mats.set(k, new T.MeshToonMaterial({ color: safeColor(c, "#ffffff"), gradientMap: gradient })); return mats.get(k); };
  const ink = (c) => { const k = "o" + c; if (!mats.has(k)) mats.set(k, new T.MeshBasicMaterial({ color: safeColor(c, "#000000"), side: T.BackSide })); return mats.get(k); };
  const glow = (c) => { const k = "g" + c; if (!mats.has(k)) mats.set(k, new T.MeshBasicMaterial({ color: safeColor(c, "#ffffff") })); return mats.get(k); };
  const mesh = (g, m, p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0]) => { const x = new T.Mesh(g, m); x.position.set(...p); x.scale.set(...s); x.rotation.set(...r); return x; };
  // A soft shape with a drawn outline (a slightly bigger copy, inside out, in the line colour).
  const blob = (parent, color, line, p, s, r = [0, 0, 0], kind = "sphere") => {
    const g = new T.Group(); g.position.set(...p); g.rotation.set(...r);
    g.add(mesh(geo[kind], toon(color), [0, 0, 0], s));
    if (line) g.add(mesh(geo[kind], ink(line), [0, 0, 0], s.map((v) => v * 1.07 + 0.012)));
    parent.add(g); return g;
  };
  return { geo, toon, ink, glow, mesh, blob, me: theme.me, you: theme.you, dispose: () => { Object.values(geo).forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); } };
}

const DOG_POINTY = new Set(["shiba", "husky", "corgi"]);

function buildPet(looks, theme) {
  const real = looks.species in SPECIES ? looks.species : "cat", sp = baseOf(real), X = extrasOf(real);
  const c = coatOf(real, looks.coat);
  const B = builder(theme);
  const { blob, mesh, geo, toon } = B;
  const line = c.line, fur = c.fur, points = c.points, legC = c.leg || points || fur;
  const root = new T.Group();
  const torso = new T.Group(); root.add(torso);
  const headG = new T.Group(); root.add(headG);
  const legs = [], ears = [], eyes = [], flippers = [];
  let tail = null;

  const penguin = sp === "penguin", hamster = sp === "hamster";
  // body
  const bodyS = penguin ? [0.52, 0.64, 0.5] : hamster ? [0.6, 0.5, 0.62] : sp === "bear" || sp === "panda" ? [0.56, 0.47, 0.64] : [0.5, 0.42, 0.62];
  const bodyY = penguin ? 0.72 : hamster ? 0.55 : 0.64;
  blob(torso, fur, line, [0, bodyY, 0], bodyS);
  if (c.belly || penguin) blob(torso, c.belly || "#ffffff", null, [0, bodyY - 0.06, penguin ? 0.26 : 0.32], penguin ? [0.4, 0.52, 0.3] : [0.32, 0.28, 0.32]);
  if (c.patch && !c.stripes && !c.spots) blob(torso, c.patch, null, [0.24, bodyY + 0.16, -0.12], [0.3, 0.24, 0.32]);
  if (c.patch2) blob(torso, c.patch2, null, [-0.26, bodyY + 0.1, -0.26], [0.26, 0.22, 0.26]);
  if (c.stripes) for (const z of [-0.36, -0.08, 0.2]) torso.add(mesh(geo.torus, toon(c.patch || line), [0, bodyY, z], [bodyS[0] * 0.98, bodyS[1] * 0.98, 0.5]));
  if (c.spots) [[0.3, 0.2, 0.1], [-0.25, 0.28, -0.2], [0.1, 0.36, -0.35], [-0.32, 0.12, 0.22], [0.36, 0.05, -0.32], [-0.05, 0.4, 0.15]].forEach(([x, y, z]) =>
    torso.add(mesh(geo.sphere, toon(c.patch || line), [x, bodyY + y, z], [0.07, 0.05, 0.07])));

  // head
  const headY = penguin ? 1.28 : hamster ? 0.98 : 1.12, headZ = penguin ? 0.06 : hamster ? 0.3 : 0.42, hr = penguin ? 0.42 : hamster ? 0.4 : 0.46;
  headG.position.set(0, headY, headZ);
  blob(headG, fur, line, [0, 0, 0], [hr, hr * 0.94, hr * 0.92]);
  if (points) blob(headG, points, null, [0, -0.06, hr * 0.62], [hr * 0.52, hr * 0.45, hr * 0.38]);
  if (c.mask && sp === "panda") for (const sx of [-1, 1]) blob(headG, c.mask, null, [sx * 0.17, 0.04, hr * 0.78], [0.13, 0.16, 0.08], [0, 0, sx * -0.4]);
  if (c.mask && sp !== "panda") blob(headG, c.mask, null, [0, -0.12, hr * 0.6], [hr * 0.6, hr * 0.42, hr * 0.42]);
  const snout = { dog: 0.1, fox: 0.12, bear: 0.07, panda: 0.04 }[sp] || 0;
  const muzzleC = c.muzzle;
  if (muzzleC || snout) blob(headG, muzzleC || fur, null, [0, -0.12, hr * 0.74 + snout * 0.35], [0.16 + snout * 0.3, 0.11, 0.1 + snout * 0.5]);
  // eyes (dark, with a shine) and blush
  const eyeC = c.eye || "#3a2a30";
  for (const sx of [-1, 1]) {
    const e = new T.Group(); e.position.set(sx * 0.17, 0.05, hr * 0.86); headG.add(e);
    e.add(mesh(geo.sphere, toon(eyeC === "#ffffff" ? "#2b2b2b" : eyeC), [0, 0, 0], [0.07, 0.095, 0.04]));
    e.add(mesh(geo.sphere, B.glow("#ffffff"), [0.025, 0.035, 0.03], [0.022, 0.022, 0.012]));
    eyes.push(e);
    if (!hamster && !penguin) headG.add(mesh(geo.sphere, toon("#ffb3c8"), [sx * 0.3, -0.12, hr * 0.7], [0.07, 0.04, 0.03]));
    if (c.cheeks) blob(headG, c.cheeks, null, [sx * 0.28, -0.14, hr * 0.62], [0.17, 0.14, 0.14]);
  }
  // nose or beak
  if (penguin) headG.add(mesh(geo.cone, toon(c.beak || "#f08a24"), [0, -0.08, hr * 0.98], [0.08, 0.2, 0.06], [Math.PI / 2, 0, 0]));
  else headG.add(mesh(geo.sphere, toon(sp === "cat" || sp === "bunny" || sp === "hamster" ? "#e98aa0" : "#3a2a2a"), [0, -0.04 + (snout ? -0.03 : 0), hr * 0.93 + snout * 0.75], [0.045, 0.035, 0.035]));

  // ears
  const earInner = c.ear || "#ffb3c8", earOuter = sp === "panda" ? (c.ear || "#2b2b2b") : points || fur;
  const addEar = (sx, make) => { const g = new T.Group(); headG.add(g); make(g, sx); ears.push(g); };
  const bigEar = X.has("bigears") ? (real === "koala" ? 1.6 : 1.9) : 1;
  if (X.has("noears")) { /* a frog: eye bumps instead (below) */ } else if (sp === "cat" || sp === "fox" || (sp === "dog" && DOG_POINTY.has(looks.coat))) {
    const big = sp === "fox" ? 1.35 : 1;
    for (const sx of [-1, 1]) addEar(sx, (g) => {
      g.position.set(sx * 0.27, hr * 0.72, -0.02); g.rotation.set(-0.15, 0, sx * -0.32);
      blob(g, earOuter, line, [0, 0.12 * big, 0], [0.15 * big, 0.3 * big, 0.11], [0, 0, 0], "cone");
      g.add(mesh(geo.cone, toon(earInner), [0, 0.1 * big, 0.05], [0.09 * big, 0.2 * big, 0.04]));
    });
  } else if (sp === "dog") {
    for (const sx of [-1, 1]) addEar(sx, (g) => { g.position.set(sx * 0.4, 0.08, 0.02); g.rotation.set(0, 0, sx * 0.35); blob(g, c.ear || fur, line, [0, -0.14, 0], [0.11, 0.24, 0.15]); });
  } else if (sp === "bunny") {
    for (const sx of [-1, 1]) addEar(sx, (g) => {
      g.position.set(sx * 0.16, hr * 0.8, -0.04); g.rotation.set(-0.2, 0, sx * -0.12);
      blob(g, points || fur, line, [0, 0.3, 0], [0.1, 0.36, 0.07]);
      g.add(mesh(geo.sphere, toon(earInner), [0, 0.3, 0.05], [0.055, 0.28, 0.03]));
    });
  } else if (sp === "bear" || sp === "panda") {
    for (const sx of [-1, 1]) addEar(sx, (g) => { g.position.set(sx * (0.32 + (bigEar - 1) * 0.12), hr * 0.78, 0); g.scale.setScalar(bigEar); blob(g, earOuter, line, [0, 0, 0], [0.14, 0.14, 0.09]); g.add(mesh(geo.sphere, toon(earInner), [0, 0, 0.05], [0.08, 0.08, 0.04])); });
  } else if (hamster) {
    for (const sx of [-1, 1]) addEar(sx, (g) => { g.position.set(sx * (0.27 + (bigEar - 1) * 0.06), hr * 0.78, 0); g.scale.setScalar(bigEar); blob(g, fur, line, [0, 0, 0], [0.1, 0.1, 0.05]); g.add(mesh(geo.sphere, toon(earInner), [0, 0, 0.03], [0.06, 0.06, 0.03])); });
  }

  // the newer animals' own features
  if (X.has("mane")) blob(headG, c.mane, line, [0, -0.02, -0.1], [hr * 1.38, hr * 1.32, hr * 0.8]);
  if (X.has("eyebumps")) for (const sx of [-1, 1]) blob(headG, fur, line, [sx * 0.18, hr * 0.72, hr * 0.35], [0.15, 0.14, 0.14]);
  if (X.has("tufts")) for (const sx of [-1, 1]) blob(headG, fur, line, [sx * 0.26, hr * 0.9, 0], [0.08, 0.2, 0.06], [0, 0, sx * -0.35], "cone");
  if (X.has("horn")) headG.add(mesh(geo.cone, toon(c.horn || "#f6cf52"), [0, hr * 1.08, hr * 0.38], [0.06, 0.34, 0.06], [0.45, 0, 0]));
  if (X.has("horns")) for (const sx of [-1, 1]) headG.add(mesh(geo.cone, toon(c.horn || "#fff1d0"), [sx * 0.2, hr * 0.98, 0.04], [0.05, 0.2, 0.05], [-0.3, 0, sx * -0.35]));
  if (X.has("forelock")) { blob(headG, c.mane, null, [0, hr * 0.45, -hr * 0.6], [0.12, hr * 0.75, 0.26]); blob(headG, c.mane, null, [0.1, hr * 0.78, hr * 0.42], [0.16, 0.08, 0.1], [0, 0, -0.5]); }
  if (X.has("snout")) headG.add(mesh(geo.cyl, toon(c.ear || "#ff9fb5"), [0, -0.1, hr * 0.94], [0.13, 0.08, 0.1], [Math.PI / 2, 0, 0]));
  if (X.has("bignose")) headG.add(mesh(geo.sphere, toon("#2b2326"), [0, -0.05, hr * 0.96], [0.09, 0.11, 0.06]));
  if (X.has("bandit")) blob(headG, c.mask || "#2b2b30", null, [0, 0.05, hr * 0.7], [hr * 0.78, 0.1, hr * 0.32]);

  // legs (pivot at the hip, so they swing) or a penguin's feet and flippers
  if (penguin) {
    for (const sx of [-1, 1]) {
      const f = new T.Group(); f.position.set(sx * 0.18, 0.05, 0.12); root.add(f);
      f.add(mesh(geo.sphere, toon(c.beak || "#f08a24"), [0, 0, 0.06], [0.12, 0.04, 0.17])); legs.push(f);
      const w = new T.Group(); w.position.set(sx * 0.5, 0.98, 0); torso.add(w);
      blob(w, fur, line, [sx * 0.04, -0.26, 0], [0.07, 0.3, 0.17], [0, 0, sx * 0.25]); flippers.push(w);
    }
  } else {
    const hip = hamster ? 0.24 : 0.36, len = hamster ? 0.12 : 0.2;
    for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const g = new T.Group(); g.position.set(sx * 0.25, hip, sz * (hamster ? 0.26 : 0.34)); root.add(g);
      blob(g, legC, line, [0, -len * 0.7, 0], [0.12, len, 0.12]);
      g.add(mesh(geo.sphere, toon(points || c.leg || fur), [0, -len * 1.45, 0.03], [0.12, 0.07, 0.14]));
      legs.push(g);
    }
  }

  if (X.has("wings")) for (const sx of [-1, 1]) {
    const w = new T.Group(); w.position.set(sx * 0.3, bodyY + 0.3, -0.12); torso.add(w);
    blob(w, c.wing || fur, line, [sx * 0.2, 0.12, -0.05], [0.04, 0.28, 0.36], [0.3, 0, sx * -0.9]); flippers.push(w);
  }
  if (X.has("thintail")) {
    tail = new T.Group(); tail.position.set(0, bodyY, -bodyS[2] * 0.95); torso.add(tail);
    let parent = tail;
    for (let i = 0; i < 6; i++) { const seg = new T.Group(); seg.position.set(0, i ? 0.1 : 0, i ? -0.03 : 0); seg.rotation.x = -0.4; parent.add(seg); seg.add(mesh(geo.cyl, toon(c.ear || fur), [0, 0.05, 0], [0.018, 0.1, 0.018])); parent = seg; }
  }
  // tail
  if (!hamster && !penguin) {
    tail = new T.Group(); tail.position.set(0, bodyY + 0.14, -bodyS[2] * 0.92); torso.add(tail);
    const tc = real === "unicorn" ? c.mane : points || fur, tip = c.tip || (X.has("tuft") ? c.mane : null);
    if (X.has("curl")) tail.add(mesh(geo.torus, toon(fur), [0, 0, -0.06], [0.07, 0.07, 0.35], [0, Math.PI / 2, 0]));
    else if (sp === "bunny") blob(tail, "#ffffff", line, [0, 0, -0.06], [0.16, 0.16, 0.14]);
    else if (sp === "bear" || sp === "panda") blob(tail, sp === "panda" ? "#2b2b2b" : fur, line, [0, -0.04, -0.04], [0.11, 0.11, 0.1]);
    else {
      const bushy = sp === "fox" ? 1.8 : sp === "dog" && looks.coat !== "pug" ? 1.2 : 1;
      let parent = tail;
      const n = 6;
      for (let i = 0; i < n; i++) {
        const seg = new T.Group(); seg.position.set(0, i ? 0.11 : 0, i ? -0.04 : 0); seg.rotation.x = -0.32; parent.add(seg);
        const r = 0.065 * bushy * (sp === "fox" ? 0.6 + Math.sin((i / (n - 1)) * Math.PI) * 0.9 : 1);
        blob(seg, i === n - 1 && tip ? tip : X.has("rings") && i % 2 ? c.patch || line : tc, line, [0, 0.05, 0], [r, 0.08, r]);
        parent = seg;
      }
    }
  }

  // accessories (on the head) in the theme's colours
  const ME = theme.me, YOU = theme.you, GOLD = "#f6cf52", top = hr * 0.92;
  const acc = {
    bow: () => { const g = new T.Group(); g.position.set(0.24, top, 0.12); g.rotation.z = -0.3; headG.add(g);
      for (const sx of [-1, 1]) g.add(mesh(geo.cone, toon(ME), [sx * 0.09, 0, 0], [0.07, 0.15, 0.05], [0, 0, sx * Math.PI / 2])); g.add(mesh(geo.sphere, toon(YOU), [0, 0, 0], [0.04, 0.04, 0.04])); },
    bell: () => { headG.add(mesh(geo.torus, toon(ME), [0, -hr * 0.95, -0.12], [0.3, 0.3, 0.6], [Math.PI / 2 + 0.25, 0, 0])); headG.add(mesh(geo.sphere, toon(GOLD), [0, -hr * 1.08, 0.2], [0.06, 0.06, 0.06])); },
    flower: () => { const g = new T.Group(); g.position.set(-0.28, top * 0.9, 0.16); headG.add(g);
      for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; g.add(mesh(geo.sphere, toon(ME), [Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0], [0.045, 0.045, 0.025])); }
      g.add(mesh(geo.sphere, toon(GOLD), [0, 0, 0.02], [0.035, 0.035, 0.02])); },
    scarf: () => { headG.add(mesh(geo.torus, toon(ME), [0, -hr * 0.98, -0.12], [0.32, 0.32, 1.1], [Math.PI / 2 + 0.25, 0, 0])); headG.add(mesh(geo.sphere, toon(YOU), [0.16, -hr * 1.25, 0.24], [0.07, 0.15, 0.04], [0, 0, 0.3])); },
    beret: () => { headG.add(mesh(geo.cyl, toon(ME), [0.05, top, 0.02], [0.3, 0.07, 0.3], [0.1, 0, 0.3])); headG.add(mesh(geo.sphere, toon(ME), [0.1, top + 0.06, 0.02], [0.03, 0.04, 0.03])); },
    crown: () => { headG.add(mesh(geo.cyl, toon(GOLD), [0, top + 0.03, 0], [0.2, 0.12, 0.2])); for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; headG.add(mesh(geo.cone, toon(GOLD), [Math.cos(a) * 0.17, top + 0.14, Math.sin(a) * 0.17], [0.04, 0.09, 0.04])); }
      headG.add(mesh(geo.sphere, toon(ME), [0, top + 0.04, 0.2], [0.03, 0.03, 0.02])); },
    glasses: () => { for (const sx of [-1, 1]) headG.add(mesh(geo.torus, toon("#3b2f33"), [sx * 0.17, 0.05, hr * 0.9], [0.1, 0.1, 0.1])); headG.add(mesh(geo.cyl, toon("#3b2f33"), [0, 0.05, hr * 0.92], [0.012, 0.08, 0.012], [0, 0, Math.PI / 2])); },
    shades: () => { for (const sx of [-1, 1]) headG.add(mesh(geo.sphere, toon("#1d1d24"), [sx * 0.17, 0.04, hr * 0.9], [0.11, 0.08, 0.03])); headG.add(mesh(geo.cyl, toon("#1d1d24"), [0, 0.06, hr * 0.92], [0.012, 0.08, 0.012], [0, 0, Math.PI / 2])); },
    headphones: () => { headG.add(mesh(new T.TorusGeometry(1, 0.05, 10, 30, Math.PI), toon(ME), [0, 0, 0], [hr * 1.05, hr * 1.05, hr * 1.05])); for (const sx of [-1, 1]) headG.add(mesh(geo.cyl, toon(YOU), [sx * hr * 1.02, -0.02, 0], [0.1, 0.07, 0.1], [0, 0, Math.PI / 2])); },
    party: () => { headG.add(mesh(geo.cone, toon(ME), [0.08, top + 0.14, 0], [0.13, 0.32, 0.13], [0, 0, -0.25])); headG.add(mesh(geo.sphere, toon(YOU), [0.13, top + 0.3, 0], [0.05, 0.05, 0.05])); },
    bandana: () => { headG.add(mesh(geo.sphere, toon(ME), [0, top * 0.7, -0.02], [hr * 1.02, hr * 0.42, hr * 0.98])); headG.add(mesh(geo.sphere, toon(ME), [hr * 0.9, top * 0.5, -0.1], [0.06, 0.05, 0.08])); },
    halo: () => { headG.add(mesh(geo.torus, B.glow(GOLD), [0, top + 0.28, 0], [0.22, 0.22, 0.4], [Math.PI / 2, 0, 0])); },
    songkok: () => { headG.add(mesh(geo.cyl, toon("#1f1f24"), [0, top + 0.02, 0], [0.26, 0.2, 0.26])); headG.add(mesh(geo.torus, toon(GOLD), [0, top - 0.06, 0], [0.265, 0.265, 0.1], [Math.PI / 2, 0, 0])); },
    cap: () => { headG.add(mesh(new T.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), toon(ME), [0, top - 0.12, 0], [hr * 0.92, hr * 0.6, hr * 0.92])); headG.add(mesh(geo.cyl, toon(YOU), [0, top - 0.1, hr * 0.7], [0.2, 0.02, 0.18])); },
    beanie: () => { headG.add(mesh(new T.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), toon(ME), [0, top - 0.14, 0], [hr * 0.97, hr * 0.75, hr * 0.97])); headG.add(mesh(geo.torus, toon(YOU), [0, top - 0.14, 0], [hr * 0.95, hr * 0.95, 0.6], [Math.PI / 2, 0, 0])); headG.add(mesh(geo.sphere, toon(YOU), [0, top + 0.22, 0], [0.07, 0.07, 0.07])); },
    bowtie: () => { for (const sx of [-1, 1]) headG.add(mesh(geo.cone, toon(ME), [sx * 0.07, -hr * 0.98, 0.22], [0.06, 0.12, 0.04], [0, 0, sx * Math.PI / 2])); headG.add(mesh(geo.sphere, toon(YOU), [0, -hr * 0.98, 0.24], [0.03, 0.03, 0.03])); },
    eyepatch: () => { headG.add(mesh(geo.sphere, toon("#1d1d24"), [0.17, 0.05, hr * 0.9], [0.1, 0.09, 0.03])); headG.add(mesh(geo.torus, toon("#1d1d24"), [0, 0.1, 0], [hr * 1.01, hr * 1.01, 0.12], [0.2, 0, 0.45])); },
    flowercrown: () => { headG.add(mesh(geo.torus, toon("#5a9f6e"), [0, top - 0.08, 0], [hr * 0.7, hr * 0.7, 0.5], [Math.PI / 2, 0, 0])); for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; headG.add(mesh(geo.sphere, toon(i % 2 ? YOU : ME), [Math.cos(a) * hr * 0.7, top - 0.06, Math.sin(a) * hr * 0.7], [0.05, 0.05, 0.05])); } },
    cowboy: () => { headG.add(mesh(geo.cyl, toon("#b8742f"), [0, top, 0], [0.5, 0.02, 0.5])); headG.add(mesh(geo.cyl, toon("#c98a3c"), [0, top + 0.1, 0], [0.22, 0.2, 0.22])); headG.add(mesh(geo.cyl, toon(ME), [0, top + 0.04, 0], [0.225, 0.05, 0.225])); },
    chef: () => { headG.add(mesh(geo.cyl, toon("#ffffff"), [0, top + 0.06, 0], [0.24, 0.18, 0.24])); headG.add(mesh(geo.sphere, toon("#ffffff"), [0, top + 0.22, 0], [0.3, 0.16, 0.3])); },
    devil: () => { for (const sx of [-1, 1]) headG.add(mesh(geo.cone, toon("#e34b5b"), [sx * 0.2, top + 0.04, 0.05], [0.05, 0.16, 0.05], [0, 0, sx * -0.4])); },
    monocle: () => { headG.add(mesh(geo.torus, toon(GOLD), [0.17, 0.05, hr * 0.92], [0.1, 0.1, 0.1])); },
    tophat: () => { headG.add(mesh(geo.cyl, toon("#1f1f26"), [0, top, 0], [0.36, 0.02, 0.36])); headG.add(mesh(geo.cyl, toon("#1f1f26"), [0, top + 0.19, 0], [0.22, 0.36, 0.22])); headG.add(mesh(geo.cyl, toon(ME), [0, top + 0.07, 0], [0.225, 0.06, 0.225])); },
    grad: () => { headG.add(mesh(geo.cyl, toon("#1f1f26"), [0, top + 0.02, 0], [0.24, 0.12, 0.24])); headG.add(mesh(new T.BoxGeometry(1, 1, 1), toon("#2b2b33"), [0, top + 0.1, 0], [0.6, 0.03, 0.6], [0, Math.PI / 4, 0])); headG.add(mesh(geo.sphere, toon(GOLD), [0.28, top + 0.02, 0.1], [0.03, 0.05, 0.03])); },
    witch: () => { headG.add(mesh(geo.cyl, toon("#3b2f55"), [0, top, 0], [0.5, 0.02, 0.5])); headG.add(mesh(geo.cone, toon("#3b2f55"), [0.04, top + 0.28, 0], [0.24, 0.56, 0.24], [0, 0, -0.2])); headG.add(mesh(geo.cyl, toon(ME), [0, top + 0.05, 0], [0.235, 0.06, 0.235])); },
    pearls: () => { for (let i = 0; i < 12; i++) { const a = Math.PI * (0.15 + i * 0.06); headG.add(mesh(geo.sphere, toon("#fbf7f2"), [-Math.cos(a) * 0.3, -hr * 0.92 - Math.sin(a) * 0.08, 0.1 + Math.sin(a) * 0.18], [0.035, 0.035, 0.035])); } },
    tiara: () => { headG.add(mesh(geo.torus, toon("#e3e9f2"), [0, top - 0.02, 0.06], [0.22, 0.22, 0.6], [Math.PI / 2 - 0.3, 0, 0])); headG.add(mesh(geo.cone, toon("#e3e9f2"), [0, top + 0.1, 0.2], [0.05, 0.14, 0.03])); headG.add(mesh(geo.sphere, toon(ME), [0, top + 0.08, 0.24], [0.03, 0.03, 0.02])); },
  };
  if (penguin && (looks.acc === "scarf" || looks.acc === "bell")) {
    // No neck: round the top of the body instead (around the head it looks like earmuffs).
    const y = bodyY + bodyS[1] * 0.62, k = Math.sqrt(1 - 0.62 ** 2);
    torso.add(mesh(geo.torus, toon(ME), [0, y, 0], [bodyS[0] * k * 1.08, bodyS[2] * k * 1.08, looks.acc === "scarf" ? 1 : 0.5], [Math.PI / 2, 0, 0]));
    torso.add(mesh(geo.sphere, toon(looks.acc === "scarf" ? YOU : GOLD), [0.12, y - 0.12, bodyS[2] * k * 1.05], looks.acc === "scarf" ? [0.07, 0.14, 0.04] : [0.06, 0.06, 0.06]));
  } else acc[looks.acc]?.();

  // outfits (over the body)
  const shell = (color, from = 0, len = 0.62) => torso.add(mesh(new T.SphereGeometry(1, 28, 16, 0, Math.PI * 2, from * Math.PI, len * Math.PI), new T.MeshToonMaterial({ color: safeColor(color, "#ffffff"), gradientMap: gradient, side: T.DoubleSide }), [0, bodyY, 0], bodyS.map((v) => v * 1.06)));
  const band = (color, y, w = 0.06) => {
    const k = Math.sqrt(Math.max(0.15, 1 - (y / bodyS[1]) ** 2));   // narrower toward the top and bottom of the body
    torso.add(mesh(geo.torus, toon(color), [0, bodyY + y, 0], [bodyS[0] * 1.06 * k, bodyS[2] * 1.06 * k, w * 3], [Math.PI / 2, 0, 0]));
  };
  const outfit = {
    tee: () => shell(ME), hoodie: () => { shell(ME, 0, 0.75); headG.add(mesh(new T.SphereGeometry(1, 20, 12, Math.PI * 0.6, Math.PI * 0.8), toon(ME), [0, -0.05, -0.05], [hr * 1.12, hr * 1.05, hr * 1.12])); },
    sweater: () => { shell(ME, 0, 0.7); band("#ffffff", 0.05); band("#ffffff", -0.12); },
    raincoat: () => shell("#f6cf3a", 0, 0.8), dress: () => { shell(ME, 0, 0.55); torso.add(mesh(new T.ConeGeometry(1, 1, 24, 1, true), new T.MeshToonMaterial({ color: safeColor(ME, "#f0679a"), gradientMap: gradient, side: T.DoubleSide }), [0, bodyY - 0.18, 0], [bodyS[0] * 1.25, 0.42, bodyS[2] * 1.25])); },
    kimono: () => { shell(ME, 0, 0.8); band(YOU, -0.05, 0.08); },
    cape: () => torso.add(mesh(new T.CylinderGeometry(1, 1.25, 1, 20, 1, true, Math.PI * 0.5, Math.PI), new T.MeshToonMaterial({ color: safeColor(ME, "#f0679a"), gradientMap: gradient, side: T.DoubleSide }), [0, bodyY + 0.12, -0.05], [bodyS[0] * 1.15, 0.7, bodyS[2] * 1.15])),
    sailor: () => { shell("#ffffff", 0, 0.75); band("#2f5aa8", 0.28, 0.05); torso.add(mesh(geo.cone, toon("#e34b5b"), [0, bodyY + 0.2, bodyS[2] * 0.95], [0.05, 0.12, 0.03], [Math.PI, 0, 0])); },
    baju: () => { shell(ME, 0, 0.8); band(YOU, -0.18, 0.09); },
    overalls: () => { shell("#4f74b3", 0.45, 0.55); for (const sx of [-1, 1]) torso.add(mesh(geo.cyl, toon("#4f74b3"), [sx * 0.2, bodyY + 0.22, 0.25], [0.04, 0.36, 0.04], [0.5, 0, 0])); },
    pajamas: () => { shell("#cfe6ff", 0, 0.8); [[0.3, 0.25, 0.25], [-0.25, 0.3, -0.1], [0.1, 0.35, -0.35], [-0.32, 0.1, 0.3]].forEach(([x, y, z]) => torso.add(mesh(geo.sphere, toon(ME), [x, bodyY + y, z], [0.05, 0.05, 0.05]))); },
    tuxedo: () => { shell("#1f1f26", 0, 0.8); torso.add(mesh(geo.sphere, toon("#ffffff"), [0, bodyY + 0.08, bodyS[2] * 0.85], [0.16, 0.24, 0.12])); torso.add(mesh(geo.sphere, toon("#e34b5b"), [0, bodyY + 0.3, bodyS[2] * 0.95], [0.08, 0.04, 0.04])); },
    santa: () => { shell("#d63b3b", 0, 0.85); band("#2b2b2b", -0.04, 0.07); torso.add(mesh(geo.sphere, toon(GOLD), [0, bodyY - 0.04, bodyS[2] * 1.08], [0.07, 0.06, 0.03])); band("#ffffff", -0.3, 0.07); },
    jersey: () => { shell(ME, 0, 0.75); band("#ffffff", 0.18, 0.05); },
    apron: () => { torso.add(mesh(geo.sphere, toon("#ffffff"), [0, bodyY - 0.02, bodyS[2] * 0.82], [0.22, 0.3, 0.14])); band(ME, 0.02, 0.03); },
    tutu: () => { shell(ME, 0, 0.5); torso.add(mesh(geo.torus, toon(YOU), [0, bodyY - 0.06, 0], [bodyS[0] * 1.2, bodyS[2] * 1.2, 1.4], [Math.PI / 2, 0, 0])); },
    hawaiian: () => { shell("#2fb3a8", 0, 0.75); [[0.3, 0.2, 0.2], [-0.28, 0.25, -0.1], [0.05, 0.3, -0.38], [-0.2, 0.05, 0.36], [0.32, 0.0, -0.3]].forEach(([x, y, z]) => torso.add(mesh(geo.sphere, toon(ME), [x, bodyY + y, z], [0.07, 0.07, 0.07]))); },
    labcoat: () => { shell("#fbfbfd", 0, 0.88); torso.add(mesh(geo.cone, toon("#c9ccd6"), [0, bodyY + 0.22, bodyS[2] * 0.9], [0.08, 0.16, 0.03], [Math.PI, 0, 0])); },
    puffer: () => { shell(ME, 0, 0.8); for (const y of [0.18, 0.02, -0.14]) band(ME, y, 0.08); },
    bee: () => { shell("#f6cf3a", 0, 0.85); for (const y of [0.12, -0.08]) band("#2b2b2b", y, 0.07); for (const sx of [-1, 1]) torso.add(mesh(geo.sphere, B.glow("#e8f4ff"), [sx * 0.2, bodyY + 0.42, -0.12], [0.18, 0.04, 0.12], [0, 0, sx * 0.5])); },
    jacket: () => { shell("#3a3036", 0, 0.8); band("#5a4e55", 0.26, 0.05); },
    ninja: () => { shell("#22222a", 0, 0.85); band(ME, -0.02, 0.07); },
    cheongsam: () => { shell(ME, 0, 0.85); band(YOU, 0.3, 0.04); torso.add(mesh(geo.sphere, toon(GOLD), [0.1, bodyY + 0.22, bodyS[2] * 0.98], [0.03, 0.03, 0.03])); },
    wizard: () => { shell("#4b3a8f", 0, 0.9); band(GOLD, -0.06, 0.04); [[0.3, 0.2, 0.2], [-0.28, 0.25, -0.1], [0.1, 0.3, -0.36]].forEach(([x, y, z]) => torso.add(mesh(geo.sphere, B.glow(GOLD), [x, bodyY + y, z], [0.04, 0.04, 0.04]))); },
    gown: () => { shell(ME, 0, 0.55); torso.add(mesh(new T.ConeGeometry(1, 1, 24, 1, true), new T.MeshToonMaterial({ color: safeColor(ME, "#f0679a"), gradientMap: gradient, side: T.DoubleSide }), [0, bodyY - 0.25, 0], [bodyS[0] * 1.4, 0.6, bodyS[2] * 1.4])); band(YOU, 0.12, 0.04); },
    armor: () => { shell("#b9c2cc", 0, 0.85); for (const y of [0.18, 0.0, -0.18]) band("#8a96a3", y, 0.04); band(ME, 0.3, 0.04); },
    astronaut: () => { shell("#f4f4f6", 0, 0.9); torso.add(mesh(new T.BoxGeometry(1, 1, 1), toon("#d9dde6"), [0, bodyY + 0.1, bodyS[2] * 0.95], [0.18, 0.14, 0.05])); band(ME, -0.2, 0.05); },
  };
  outfit[looks.outfit]?.();

  return { root, torso, headG, legs, ears, eyes, flippers, tail, headY, penguin, hamster, dispose: B.dispose };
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
      for (const f of m.flippers) f.rotation.z = Math.sin(t * 18) * 0.5;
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
  const p = { host, looks, state: "sit", stateAt: 0, dir: 1, yaw: 0.5, spin: 0, nextBlink: 0, blinkAt: -1, visible: !io, shown: false, cw: 0, ch: 0, dpr: Math.min(2, devicePixelRatio || 1) };
  if (fxGet().d3 === "lite") p.dpr = Math.min(1.5, p.dpr);
  p.canvas = document.createElement("canvas");
  p.canvas.className = "pet3d";
  p.canvas.setAttribute("aria-hidden", "true");
  p.ctx = p.canvas.getContext("2d");
  p.canvas._pet3d = p;
  const readState = () => {
    const cls = host.className || "";
    const st = ["chase", "walk", "sleep", "eat", "happy", "groom", "stretch", "dance", "land", "drag", "hang", "fall", "cling", "climb"].find((k) => new RegExp(`(^|\\s)${k}(\\s|$)`).test(cls)) || "sit";
    if (st !== p.state) { p.state = st; p.stateAt = performance.now() / 1000; }
    const d = parseFloat(host.style.getPropertyValue("--dir") || getComputedStyle(host).getPropertyValue("--dir")) || 1;
    p.dir = d < 0 ? -1 : 1;
  };
  const mo = new MutationObserver(readState);
  mo.observe(host, { attributes: true, attributeFilter: ["class", "style"] });
  readState();
  let alive = true;
  const build = () => {
    const theme = { me: cssVar("--me", "#f0679a"), you: cssVar("--you", "#e8a25e") };
    const old = p.model;
    p.model = buildPet(p.looks, theme);
    p.scene ||= new T.Scene();
    if (old) { p.scene.remove(old.root); old.dispose(); }
    if (!p.lit) {
      p.scene.add(new T.HemisphereLight(0xffffff, 0xffe6ee, 1.25));
      const sun = new T.DirectionalLight(0xffffff, 1.4); sun.position.set(2.5, 4, 3.5); p.scene.add(sun);
      p.lit = true;
    }
    p.scene.add(p.model.root);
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
  }).catch(() => { alive = false; });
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
    p.canvas.remove(); delete host.dataset.has3d;
    if (p.model) { p.scene.remove(p.model.root); p.model.dispose(); p.model = null; }
  };
  p.setLooks = (l) => { p.looks = l; if (T && alive) build(); };
  return p;
}

// Turning 3D off puts every pet back to its drawing.
fxOn((s) => {
  if (s.d3 === "off") for (const p of [...live]) p.destroy();
  else if (stopFrames) { stopFrames(); stopFrames = null; syncLoop(); }   // lite <-> full: the new frame rate
});
