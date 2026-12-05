// fx/pet3d-model — the 3D pets' bodies: each species with its own anatomy, not one cat with
// parts glued on. Cute stylised realism: soft toon shading with an ink outline, sculpted from
// a small kit (tapered tubes for bodies, necks, tails, horns and wing bones; lathe hooves;
// wing membranes) and painted with per-coat textures (stripes, spots, patches, belly, scales).
//
//   buildPet(T, looks, theme, gradient) → { root, torso, headG, legs, ears, eyes, flippers,
//     tail, jaw, mouth, headY, penguin, hamster, dispose }
//
// Ground is y = 0, the pet faces +z. pet3d.js scales and centres the result to fit its canvas
// and animates the parts (legs swing at the hip, the jaw opens when it talks…).
import { coatOf, SPECIES, baseOf } from "./pets.js";

// ── anatomy profiles ───────────────────────────────────────────────────────
// len/r: the body's half-length and radius (wy squashes it vertically); bodyY: spine height;
// neck: length and how far it leans forward (radians from upright); hr: head radius, head: its
// x/y/z shape; muzzle, ears, tail, foot: kinds (see the builders below); pupil: slit | round;
// eyeSide: how far round the head the eyes sit (0 front … 1 sides).
const Q = (o) => ({ len: 0.34, r: 0.27, wy: 0.92, bodyY: 0.52, neck: [0.14, 0.55], hr: 0.4, head: [1, 0.94, 0.95],
  muzzle: ["cat", 0.06], ears: ["tri", 1], tail: ["thin", 0.7], leg: 0.085, foot: "paw", pupil: "slit", eyeSide: 0.12, ...o });
const PROFILES = {
  cat: Q({}),
  tiger: Q({ len: 0.42, r: 0.3, bodyY: 0.56, hr: 0.4, muzzle: ["cat", 0.1], ears: ["round", 0.8], tail: ["thin", 0.85], leg: 0.1, pupil: "round" }),
  lion: Q({ len: 0.42, r: 0.3, bodyY: 0.58, hr: 0.38, muzzle: ["cat", 0.12], ears: ["round", 0.75], tail: ["tuft", 0.85], leg: 0.1, pupil: "round" }),
  raccoon: Q({ len: 0.34, r: 0.3, wy: 0.88, bodyY: 0.46, hr: 0.38, head: [1.05, 0.9, 0.95], muzzle: ["pointed", 0.16], ears: ["round", 0.85], tail: ["ringed", 0.7], leg: 0.08, pupil: "round" }),
  dog: Q({ len: 0.36, r: 0.29, bodyY: 0.56, neck: [0.16, 0.5], hr: 0.38, muzzle: ["dog", 0.2], ears: ["floppy", 1], tail: ["plume", 0.6], leg: 0.095, pupil: "round" }),
  fox: Q({ len: 0.36, r: 0.25, bodyY: 0.54, neck: [0.16, 0.55], hr: 0.36, head: [1, 0.9, 0.95], muzzle: ["pointed", 0.26], ears: ["tri", 1.4], tail: ["bushy", 0.85], leg: 0.075 }),
  bear: Q({ len: 0.4, r: 0.36, wy: 0.9, bodyY: 0.56, neck: [0.1, 0.7], hr: 0.4, head: [1.05, 0.95, 0.95], muzzle: ["wide", 0.14], ears: ["round", 0.9], tail: ["stub", 1], leg: 0.13, pupil: "round" }),
  panda: Q({ len: 0.4, r: 0.37, wy: 0.9, bodyY: 0.56, neck: [0.1, 0.7], hr: 0.42, head: [1.08, 0.95, 0.95], muzzle: ["wide", 0.08], ears: ["round", 0.95], tail: ["stub", 0.8], leg: 0.13, pupil: "round" }),
  koala: Q({ len: 0.34, r: 0.35, wy: 0.95, bodyY: 0.5, neck: [0.08, 0.6], hr: 0.42, head: [1.08, 0.95, 0.95], muzzle: ["koala", 0.05], ears: ["fluffy", 1.25], tail: ["none", 0], leg: 0.11, pupil: "round" }),
  pig: Q({ len: 0.38, r: 0.34, wy: 0.9, bodyY: 0.5, neck: [0.06, 0.8], hr: 0.38, muzzle: ["snout", 0.1], ears: ["flop", 0.9], tail: ["curl", 1], leg: 0.085, foot: "trotter", pupil: "round" }),
  bunny: Q({ len: 0.26, r: 0.33, wy: 0.95, bodyY: 0.44, neck: [0.06, 0.4], hr: 0.37, muzzle: ["bunny", 0.05], ears: ["long", 1], tail: ["cotton", 1], leg: 0.07, foot: "bunny", pupil: "round", eyeSide: 0.3 }),
  hamster: Q({ len: 0.2, r: 0.36, wy: 0.88, bodyY: 0.4, neck: [0.02, 0.6], hr: 0.34, muzzle: ["cat", 0.05], ears: ["round", 0.6], tail: ["none", 0], leg: 0.05, pupil: "round", cheeks: true }),
  mouse: Q({ len: 0.24, r: 0.3, wy: 0.88, bodyY: 0.36, neck: [0.04, 0.6], hr: 0.32, muzzle: ["pointed", 0.14], ears: ["big", 1], tail: ["thin", 1.1], leg: 0.045, pupil: "round" }),
  frog: Q({ len: 0.26, r: 0.34, wy: 0.68, bodyY: 0.3, neck: [0.02, 0.9], hr: 0.38, head: [1.3, 0.74, 1], muzzle: ["frog", 0], ears: ["none", 0], tail: ["none", 0], leg: 0.07, foot: "web", pupil: "round" }),
  unicorn: Q({ len: 0.46, r: 0.27, wy: 1.05, bodyY: 0.8, neck: [0.44, 0.42], hr: 0.25, head: [0.9, 1, 1.05], muzzle: ["horse", 0.36], ears: ["horse", 1], tail: ["flow", 1], leg: 0.062, foot: "hoof", pupil: "round", eyeSide: 0.55 }),
  dragon: Q({ len: 0.42, r: 0.29, wy: 0.9, bodyY: 0.56, neck: [0.3, 0.62], hr: 0.29, head: [1, 0.86, 1.05], muzzle: ["dragon", 0.32], ears: ["fin", 1], tail: ["dragon", 1.3], leg: 0.09, foot: "claw", pupil: "slit", eyeSide: 0.3 }),
};
const DOG_EARS = { shiba: "tri", husky: "tri", corgi: "tri" };
const DOG_TAIL = { shiba: "curl", pug: "curl", husky: "plume", golden: "plume", poodle: "pom", lab: "thin", beagle: "thin", dalmatian: "thin", corgi: "stub" };
function profileOf(real, coat) {
  const base = PROFILES[real] || PROFILES[baseOf(real)] || PROFILES.cat;
  if (real !== "dog") return base;
  const p = { ...base, ears: [DOG_EARS[coat] || "floppy", coat === "corgi" ? 1.25 : 1], tail: [DOG_TAIL[coat] || "plume", 0.6] };
  if (coat === "corgi") Object.assign(p, { len: 0.44, bodyY: 0.38, leg: 0.1 });
  if (coat === "pug") Object.assign(p, { muzzle: ["wide", 0.05], hr: 0.4, len: 0.3 });
  if (coat === "poodle") Object.assign(p, { bodyY: 0.62, leg: 0.08, ears: ["floppy", 1.2] });
  if (coat === "husky") Object.assign(p, { muzzle: ["pointed", 0.24], len: 0.4 });
  return p;
}

// ── small helpers ──────────────────────────────────────────────────────────
function hashOf(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let a = seed || 1; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

// ── the sculpting kit ──────────────────────────────────────────────────────
function kit(T, gradient) {
  const geos = [], mats = new Map(), texs = [];
  const own = (g) => (geos.push(g), g);
  const G = { sphere: own(new T.SphereGeometry(1, 32, 22)), cone: own(new T.ConeGeometry(1, 1, 22)), cyl: own(new T.CylinderGeometry(1, 1, 1, 24)), torus: own(new T.TorusGeometry(1, 0.12, 12, 40)) };
  const col = (c, fb = "#ffffff") => { const x = new T.Color(); try { x.setStyle(c); } catch { x.setStyle(fb); } return x; };
  const mix = (a, b, t) => "#" + col(a).lerp(col(b), t).getHexString();
  const toon = (c, { map = null, side = T.FrontSide, emissive = 0 } = {}) => {
    const k = `t${c}|${map?.uuid || ""}|${side}|${emissive}`;
    if (!mats.has(k)) mats.set(k, new T.MeshToonMaterial({ color: map ? col("#ffffff") : col(c), map, gradientMap: gradient, side, emissive: emissive ? col(c) : col("#000000"), emissiveIntensity: emissive }));
    return mats.get(k);
  };
  const ink = (c) => { const k = "o" + c; if (!mats.has(k)) mats.set(k, new T.MeshBasicMaterial({ color: col(c, "#000000"), side: T.BackSide })); return mats.get(k); };
  const glow = (c) => { const k = "g" + c; if (!mats.has(k)) mats.set(k, new T.MeshBasicMaterial({ color: col(c) })); return mats.get(k); };
  const pearl = (c) => { const k = "p" + c; if (!mats.has(k)) mats.set(k, new T.MeshPhysicalMaterial({ color: col(c), roughness: 0.28, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.2, iridescence: 1, iridescenceIOR: 1.7, sheen: 1, sheenColor: col("#ffffff"), emissive: col(c), emissiveIntensity: 0.18 })); return mats.get(k); };
  const mesh = (g, m, p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0]) => { const x = new T.Mesh(g, m); x.position.set(...p); x.scale.set(...s); x.rotation.set(...r); return x; };
  const group = (parent, p = [0, 0, 0], r = [0, 0, 0]) => { const g = new T.Group(); g.position.set(...p); g.rotation.set(...r); parent.add(g); return g; };
  /** An ellipsoid (or cone/cylinder) with a drawn outline: a slightly bigger copy, inside out. */
  const ell = (parent, color, p, s, r = [0, 0, 0], { line = null, kind = "sphere", mat = null } = {}) => {
    const g = group(parent, p, r);
    g.add(mesh(G[kind], mat || toon(color), [0, 0, 0], s));
    if (line) g.add(mesh(G[kind], ink(line), [0, 0, 0], s.map((v) => v * 1.06 + 0.012)));
    return g;
  };
  // A tube through points whose radius changes along it (keys at the points), its cross-section
  // squashed by wx (sideways) / wy (up), with UVs (u round it, v along it) for painted coats.
  // range: only part of the curve, [t0, t1] (for tails painted in rings, tips in another colour).
  const taperGeo = (pts, radii, { wx = 1, wy = 1, radial = 16, seg = 0, range = [0, 1], cap = true } = {}) => {
    const V = pts.map((p) => new T.Vector3(...p));
    const curve = new T.CatmullRomCurve3(V, false, "centripetal");
    const lens = [0]; for (let i = 1; i < V.length; i++) lens.push(lens[i - 1] + V[i].distanceTo(V[i - 1]));
    const keys = lens.map((l) => l / lens[lens.length - 1]);
    const rAt = (t) => { for (let i = 1; i < keys.length; i++) if (t <= keys[i]) return lerp(radii[i - 1], radii[i], smooth((t - keys[i - 1]) / Math.max(1e-6, keys[i] - keys[i - 1]))); return radii[radii.length - 1]; };
    const val = (w, t) => (typeof w === "function" ? w(t) : w);
    const n = seg || Math.max(8, Math.round(V.length * 7)), pos = [], uv = [], idx = [];
    const up = new T.Vector3(), side = new T.Vector3(), top = new T.Vector3(), tan = new T.Vector3();
    for (let i = 0; i <= n; i++) {
      const t = lerp(range[0], range[1], i / n), P = curve.getPointAt(t);
      tan.copy(curve.getTangentAt(t));
      up.set(0, 1, 0); if (Math.abs(tan.y) > 0.92) up.set(0, 0, 1);
      side.crossVectors(tan, up).normalize(); top.crossVectors(side, tan).normalize();
      const r = rAt(t), a = val(wx, t), b = val(wy, t);
      for (let j = 0; j <= radial; j++) {
        const ang = (j / radial) * Math.PI * 2, cx = Math.cos(ang) * r * a, cy = Math.sin(ang) * r * b;
        pos.push(P.x + side.x * cx + top.x * cy, P.y + side.y * cx + top.y * cy, P.z + side.z * cx + top.z * cy);
        uv.push(j / radial, t);
      }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = a + radial + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    if (cap) for (const [i, flip] of [[0, true], [n, false]]) {   // close both ends with a fan
      const c = pos.length / 3, P = curve.getPointAt(lerp(range[0], range[1], i / n));
      pos.push(P.x, P.y, P.z); uv.push(0.5, i ? range[1] : range[0]);
      for (let j = 0; j < radial; j++) { const a = i * (radial + 1) + j; if (flip) idx.push(c, a + 1, a); else idx.push(c, a, a + 1); }
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return own(g);
  };
  const tube = (parent, color, pts, radii, o = {}) => {
    const g = group(parent);
    g.add(mesh(taperGeo(pts, radii, o), o.mat || toon(color, { map: o.map || null })));
    if (o.line) g.add(mesh(taperGeo(pts, radii.map((r) => r * 1.07 + 0.011), { ...o, radial: Math.max(10, (o.radial || 16) - 4) }), ink(o.line)));
    return g;
  };
  /** A flat skin stretched between points (a wing's membrane), drawn on both sides. */
  const skin = (parent, color, pts, tris) => {
    const g = own(new T.BufferGeometry());
    g.setAttribute("position", new T.Float32BufferAttribute(pts.flat(), 3));
    g.setIndex(tris.flat()); g.computeVertexNormals();
    const m = mesh(g, toon(color, { side: T.DoubleSide })); parent.add(m); return m;
  };
  const lathe = (parent, color, profile, p, s = [1, 1, 1], r = [0, 0, 0], { phi = [0, Math.PI * 2], line = null } = {}) => {
    const g = own(new T.LatheGeometry(profile.map(([x, y]) => new T.Vector2(x, y)), 20, phi[0], phi[1]));
    const m = mesh(g, toon(color, { side: T.DoubleSide }), p, s, r); parent.add(m);
    if (line) parent.add(mesh(g, ink(line), p, s.map((v) => v * 1.08), r));
    return m;
  };
  // A painted coat for a tube (u round, v along): fur, a lighter belly underneath, and the
  // coat's markings on top (stripes, spots, patches, points), or a dragon's scales and plates.
  const coatTex = (c, key, kind = "body") => {
    const W = 256, H = 256, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const x = cv.getContext("2d"), R = rng(hashOf(key + kind));
    x.fillStyle = c.fur; x.fillRect(0, 0, W, H);
    // u: 0 side, .25 top, .5 other side, .75 belly. v: 0 rear … 1 front (along the tube).
    const band = (u0, u1, color, v0 = 0, v1 = 1, soft = 0.06) => {
      const g = x.createLinearGradient(u0 * W, 0, u1 * W, 0);
      g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(Math.min(0.49, soft / Math.max(0.01, u1 - u0)), color); g.addColorStop(1 - Math.min(0.49, soft / Math.max(0.01, u1 - u0)), color); g.addColorStop(1, "rgba(0,0,0,0)");
      x.fillStyle = g; x.fillRect(u0 * W, v0 * H, (u1 - u0) * W, (v1 - v0) * H);
    };
    if (kind === "scales") {
      band(0, 0.5, mix(c.fur, c.line, 0.22), 0, 1, 0.2);    // a darker back
      x.strokeStyle = mix(c.fur, c.line, 0.45); x.lineWidth = 1.2; x.globalAlpha = 0.55;
      for (let row = 0; row < 26; row++) for (let i = 0; i < 20; i++) {   // overlapping scale scallops on top and sides
        const u = (i + (row % 2) * 0.5) / 20, v = row / 26;
        if (u > 0.58 && u < 0.92) continue;
        x.beginPath(); x.arc(u * W, v * H, 5.5, 0, Math.PI); x.stroke();
      }
      x.globalAlpha = 1;
      if (c.belly) { band(0.6, 0.9, c.belly, 0, 1, 0.03); x.strokeStyle = mix(c.belly, c.line, 0.35); x.lineWidth = 2;
        for (let v = 0.02; v < 1; v += 0.065) { x.beginPath(); x.moveTo(0.6 * W, v * H); x.quadraticCurveTo(0.75 * W, v * H + 5, 0.9 * W, v * H); x.stroke(); } }
    } else if (kind === "ring") {
      if (c.stripes || c.rings) { x.fillStyle = c.patch || c.line; for (let v = 0.06; v < 1; v += 0.16) x.fillRect(0, v * H, W, 0.07 * H); }
    } else {
      if (c.belly) band(0.6, 0.9, c.belly, 0, 1, 0.08);
      if (c.points) { const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, c.points); g.addColorStop(0.25, "rgba(0,0,0,0)"); x.fillStyle = g; x.fillRect(0, 0, W, H); }
      if (c.band) { x.fillStyle = c.band; x.fillRect(0, 0.6 * H, W, 0.22 * H); if (c.belly) band(0.62, 0.88, c.belly, 0.6, 0.82, 0.05); }
      if (c.patch && !c.stripes && !c.spots) for (const [col2, n] of [[c.patch, 3], [c.patch2, 2]]) {
        if (!col2) continue; x.fillStyle = col2;
        for (let i = 0; i < n; i++) { x.beginPath(); x.ellipse(lerp(0.08, 0.45, R()) * W, lerp(0.1, 0.9, R()) * H, lerp(22, 46, R()), lerp(20, 40, R()), R() * 3, 0, Math.PI * 2); x.fill(); }
      }
      if (c.stripes) {
        x.strokeStyle = c.patch || c.line; x.lineCap = "round";
        for (let v = 0.08; v < 0.98; v += 0.12) {
          x.lineWidth = lerp(6, 11, R()); x.beginPath();
          x.moveTo(0.02 * W, (v + 0.03) * H); x.bezierCurveTo(0.12 * W, (v - 0.03) * H, 0.2 * W, (v + 0.04) * H, 0.25 * W, v * H);
          x.bezierCurveTo(0.3 * W, (v - 0.04) * H, 0.38 * W, (v + 0.03) * H, 0.48 * W, (v + 0.03) * H); x.stroke();
        }
      }
      if (c.spots) { x.fillStyle = c.patch || c.line; for (let i = 0; i < 34; i++) { x.beginPath(); x.ellipse(lerp(0.02, 0.55, R()) * W, R() * H, lerp(4, 9, R()), lerp(4, 8, R()), 0, 0, Math.PI * 2); x.fill(); } }
    }
    const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; t.wrapS = T.RepeatWrapping; texs.push(t);
    return t;
  };
  return { G, own, col, mix, toon, ink, glow, pearl, mesh, group, ell, tube, taperGeo, skin, lathe, coatTex,
    dispose: () => { geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); texs.forEach((t) => t.dispose()); } };
}

// ── a pet ──────────────────────────────────────────────────────────────────
export function buildPet(T, looks, theme, gradient) {
  const real = looks.species in SPECIES ? looks.species : "cat", sp = baseOf(real);
  const c = { ...coatOf(real, looks.coat) };
  if (real === "panda" && looks.coat !== "red") c.band = c.mask;
  const K = kit(T, gradient);
  const { ell, tube, mesh, group, toon, G } = K;
  const line = c.line, fur = c.fur, legC = c.leg || c.points || fur;
  const P = profileOf(real, looks.coat);
  const root = new T.Group(), torso = group(root), legs = [], ears = [], eyes = [], flippers = [];
  let tail = null, headG, headY, bodyY = P.bodyY, bodyS;
  const upright = sp === "penguin";

  if (upright) {
    // Birds stand: an egg-shaped body, the head on top, flippers or folded wings.
    bodyS = [0.5, 0.64, 0.48]; bodyY = 0.72;
    tube(torso, fur, [[0, 0.1, 0], [0, 0.45, 0.02], [0, 0.85, 0.01], [0, 1.14, 0]], [0.06, 0.48, 0.47, 0.06], { line, wx: 1.04, wy: 0.95, map: K.coatTex(c, looks.coat, "plain") });
    if (c.belly) ell(torso, c.belly, [0, 0.66, 0.2], [0.38, 0.5, 0.3]);
    headY = 1.26; headG = group(root, [0, headY, 0.04]);
    const hr = 0.42;
    ell(headG, fur, [0, 0, 0], [hr, hr * 0.94, hr * 0.92], [0, 0, 0], { line });
    if (real === "owl") {   // a facial disc and ear tufts
      ell(headG, c.muzzle || c.belly || "#ffffff", [0, -0.02, hr * 0.55], [hr * 0.86, hr * 0.74, hr * 0.42]);
      for (const sx of [-1, 1]) { const e = group(headG, [sx * 0.24, hr * 0.82, 0.02], [0, 0, sx * -0.4]); ell(e, fur, [0, 0.1, 0], [0.07, 0.18, 0.05], [0, 0, 0], { line, kind: "cone" }); ears.push(e); }
    } else if (c.muzzle) ell(headG, c.muzzle, [0, -0.06, hr * 0.5], [hr * 0.72, hr * 0.62, hr * 0.5]);
    eyePair(K, headG, eyes, c, { x: real === "owl" ? 0.15 : 0.16, y: 0.05, z: hr * 0.86, size: real === "owl" ? 1.35 : 1, pupil: "round", side: 0.1 });
    if (c.cheeks) for (const sx of [-1, 1]) ell(headG, c.cheeks, [sx * 0.27, -0.12, hr * 0.62], [0.11, 0.08, 0.06]);
    const beak = group(headG, [0, -0.08, hr * 0.92]);
    beak.add(mesh(G.cone, toon(c.beak || "#f08a24"), [0, 0.02, 0.08], [0.07, 0.17, 0.05], [Math.PI / 2, 0, 0]));
    const jaw = group(headG, [0, -0.1, hr * 0.86]);
    jaw.add(mesh(G.cone, toon(K.mix(c.beak || "#f08a24", "#000000", 0.15)), [0, -0.02, 0.06], [0.055, 0.12, 0.03], [Math.PI / 2, 0, 0]));
    const mouth = mesh(G.sphere, toon("#5a2030"), [0, -0.1, hr * 0.94], [0.05, 0.03, 0.03]);
    headG.add(mouth);
    for (const sx of [-1, 1]) {
      const f = group(root, [sx * 0.18, 0.05, 0.12]); f.add(mesh(G.sphere, toon(c.beak || "#f08a24"), [0, 0, 0.06], [0.12, 0.04, 0.17]));
      for (const a of [-0.5, 0, 0.5]) f.add(mesh(G.sphere, toon(c.beak || "#f08a24"), [Math.sin(a) * 0.1, 0, 0.06 + Math.cos(a) * 0.12], [0.04, 0.03, 0.06], [0, a, 0]));
      legs.push(f);
      const w = group(torso, [sx * 0.47, 0.98, 0]); w.userData.side = sx;
      ell(w, real === "owl" ? K.mix(fur, line, 0.2) : fur, [sx * 0.04, -0.27, 0], real === "owl" ? [0.08, 0.34, 0.22] : [0.06, 0.3, 0.16], [0, 0, sx * 0.22], { line });
      flippers.push(w);
    }
    if (real === "owl") { tail = group(torso, [0, 0.3, -0.42]); ell(tail, K.mix(fur, line, 0.2), [0, -0.05, -0.04], [0.16, 0.06, 0.16], [0.6, 0, 0], { line }); }
    accessorize(K, looks, theme, { headG, torso, hr, top: hr * 0.92, bodyY, bodyS, upright, real });
    return { root, torso, headG, legs, ears, eyes, flippers, tail, jaw, mouth, headY, penguin: true, hamster: false, dispose: K.dispose };
  }

  // ── four legs ──
  const { len, r, wy } = P;
  const scales = real === "dragon";
  const bodyTex = K.coatTex(c, looks.coat, scales ? "scales" : "body");
  const front = len + r * 0.55, back = -len - r * 0.6;
  // The spine: a little lower at the hips, rising to the shoulders; rounded at both ends.
  const rise = real === "unicorn" ? 0.06 : real === "bunny" ? -0.08 : 0.03;
  const spine = [[0, bodyY - 0.02, back], [0, bodyY, back + r * 0.22], [0, bodyY + 0.01, -len * 0.45], [0, bodyY + rise * 0.6, len * 0.15], [0, bodyY + rise, len * 0.7], [0, bodyY + rise + 0.01, front - r * 0.2], [0, bodyY + rise + 0.02, front]];
  const hipK = real === "bunny" ? 1.12 : real === "frog" ? 1 : 0.96, chestK = real === "bunny" ? 0.85 : real === "unicorn" ? 1.02 : 1;
  tube(torso, fur, spine, [0.05, r * 0.72 * hipK, r * hipK, r * 0.94, r * chestK, r * 0.76 * chestK, 0.05], { line, wy, wx: real === "frog" ? 1.25 : 1, map: bodyTex, radial: 22 });
  bodyS = [r * (real === "frog" ? 1.25 : 1), r * wy, len + r * 0.5];
  if (real === "bunny") for (const sx of [-1, 1]) ell(torso, fur, [sx * r * 0.62, bodyY - r * 0.18, -len * 0.55], [r * 0.48, r * 0.62, r * 0.66], [0, 0, 0], { line, mat: toon(fur, { map: bodyTex }) });   // haunches
  if (scales) {   // belly plates along the underside and spines down the back
    const n = 7;
    for (let i = 0; i < n; i++) { const z = lerp(back + r * 0.6, front - r * 0.4, i / (n - 1)); ell(torso, c.belly || K.mix(fur, "#ffffff", 0.5), [0, bodyY - r * wy * 0.86, z], [r * 0.55, 0.03, r * 0.24], [0, 0, 0], { line: K.mix(c.belly || fur, line, 0.5) }); }
  }

  // ── neck and head ──
  const [nLen, nTilt] = P.neck, hr = P.hr;
  const nb = [0, bodyY + r * wy * 0.35 + rise, front - r * 0.45];
  const ne = [0, nb[1] + Math.cos(nTilt) * nLen, nb[2] + Math.sin(nTilt) * nLen];
  if (nLen > 0.12) {
    const mid = [0, lerp(nb[1], ne[1], 0.5) + (real === "unicorn" ? 0.03 : 0), lerp(nb[2], ne[2], 0.5) - (real === "unicorn" ? 0.03 : 0)];
    tube(torso, fur, [[0, nb[1] - 0.12, nb[2] - 0.08], nb, mid, ne], [r * 0.82, r * 0.7, hr * 0.78, hr * 0.68], { line, wx: 0.86, map: bodyTex, radial: 18 });
    if (scales) for (let i = 1; i < 4; i++) { const t = i / 4; ell(torso, c.belly || "#ffffff", [0, lerp(nb[1], ne[1], t) - hr * 0.55, lerp(nb[2], ne[2], t) + hr * 0.3], [hr * 0.44, 0.025, hr * 0.2], [-nTilt + 0.3, 0, 0], { line: K.mix(c.belly || fur, line, 0.5) }); }
  }
  headY = ne[1] + hr * 0.42; const headZ = ne[2] + hr * 0.18;
  headG = group(root, [0, headY, headZ]);
  const [hx, hy, hz] = P.head;
  ell(headG, fur, [0, 0, 0], [hr * hx, hr * hy, hr * hz], [0, 0, 0], { line });
  if (P.cheeks || c.cheeks) for (const sx of [-1, 1]) ell(headG, c.cheeks || fur, [sx * hr * 0.62, -hr * 0.3, hr * 0.38], [hr * 0.42, hr * 0.36, hr * 0.38], [0, 0, 0], { line });
  if (c.mask && real === "panda") for (const sx of [-1, 1]) ell(headG, c.mask, [sx * hr * 0.4, hr * 0.06, hr * 0.8], [hr * 0.26, hr * 0.33, hr * 0.14], [0, sx * 0.25, sx * -0.45]);
  if (c.mask && real === "raccoon") ell(headG, c.mask, [0, hr * 0.1, 0.004], [hr * hx * 1.015, hr * 0.22, hr * hz * 1.015]);   // a band hugging the head: the eyes sit on it
  if (c.mask && real === "dog") ell(headG, c.mask, [0, -hr * 0.18, hr * 0.5], [hr * 0.7, hr * 0.5, hr * 0.55]);   // husky face
  if (c.points) ell(headG, c.points, [0, -hr * 0.12, hr * 0.6], [hr * 0.55, hr * 0.46, hr * 0.42]);
  const face = muzzle(K, headG, P, c, hr, real);
  eyePair(K, headG, eyes, c, { x: hr * (0.42 + P.eyeSide * 0.35), y: hr * (P.muzzle[0] === "horse" ? 0.2 : 0.12), z: hr * hz * (0.86 - P.eyeSide * 0.32), size: hr / 0.4 * (real === "unicorn" || real === "dragon" ? 1.25 : 1), pupil: P.pupil, side: P.eyeSide });
  earsOf(K, headG, ears, P, c, hr, real, line);
  if (real === "unicorn") unicornHead(K, headG, c, hr, torso, nb, ne, line);
  if (real === "dragon") dragonHead(K, headG, c, hr, line);
  if (real === "lion") lionMane(K, headG, c, hr, line);
  if (real === "frog") for (const sx of [-1, 1]) { ell(headG, fur, [sx * hr * 0.52, hr * 0.62, hr * 0.3], [hr * 0.36, hr * 0.32, hr * 0.32], [0, 0, 0], { line }); }

  // ── legs: a pivot at the hip, the leg, the foot ──
  const legLen = bodyY - r * wy * 0.25;
  const hipY = bodyY - r * wy * 0.25;
  const spots = [[-1, 1], [1, 1], [-1, -1], [1, -1]];
  for (const [sx, sz] of spots) {
    const fr = sz > 0;
    const g = group(root, [sx * r * (real === "frog" ? 0.9 : 0.58), hipY, sz * len * (real === "bunny" ? (fr ? 0.75 : 0.55) : 0.66)]);
    const lr = P.leg * (real === "bunny" && !fr ? 1.25 : 1), L = legLen;
    if (P.foot === "web") {   // a frog: legs folded out to the side
      tube(g, legC, [[0, 0, 0], [sx * 0.12, -L * 0.3, sz * 0.02], [sx * 0.2, -L * 0.75, sz * 0.08], [sx * 0.22, -L + 0.02, sz * 0.14]], [lr * 1.3, lr * 1.1, lr * 0.9, lr * 0.7], { line, radial: 12 });
      const f = group(g, [sx * 0.22, -L + 0.015, sz * 0.16]);
      for (const a of [-0.5, 0, 0.5]) ell(f, K.mix(legC, line, 0.15), [Math.sin(a) * 0.08, 0, Math.cos(a) * 0.08], [0.045, 0.02, 0.06], [0, a, 0]);
      legs.push(g); continue;
    }
    if (real === "bunny" && !fr) {   // big hind feet, flat on the ground
      ell(g, fur, [0, -L * 0.72, 0.1], [lr * 1.3, lr * 0.7, lr * 3.2], [0, 0, 0], { line });
      legs.push(g); continue;
    }
    const knee = fr ? 0.02 : -0.05;   // hind legs bend back at the hock
    tube(g, legC, [[0, 0.05, 0], [0, -L * 0.4, knee], [0, -L * 0.78, -knee * 0.4], [0, -L + 0.06, 0.01]], [lr * 1.35, lr * 1.05, lr * 0.85, lr * 0.82], { line, radial: 12, map: legC === fur ? bodyTex : null });
    footOf(K, g, P.foot, c, lr, L, line, legC, real);
    legs.push(g);
  }

  // ── tail ──
  tail = group(torso, [0, bodyY + r * wy * 0.2, back + r * 0.15]);
  tailOf(K, tail, P, c, r, line, real, looks.coat);
  // ── wings ──
  if (real === "dragon") for (const sx of [-1, 1]) flippers.push(dragonWing(K, torso, sx, c, r, bodyY, len, line));

  accessorize(K, looks, theme, { headG, torso, hr, top: hr * hy * 0.92, bodyY, bodyS, upright: false, real });
  return { root, torso, headG, legs, ears, eyes, flippers, tail, jaw: face.jaw, mouth: face.mouth, headY, penguin: false, hamster: sp === "hamster", dispose: K.dispose };
}

// ── faces ──────────────────────────────────────────────────────────────────
function eyePair(K, headG, eyes, c, { x, y, z, size = 1, pupil = "round", side = 0.1 }) {
  const { group, mesh, G, toon, glow } = K;
  const iris = c.eye && c.eye !== "#ffffff" ? c.eye : "#3a2a30";
  for (const sx of [-1, 1]) {
    const e = group(headG, [sx * x, y, z], [0, sx * side * 1.1, 0]);
    e.add(mesh(G.sphere, toon("#fbf8f4"), [0, 0, -0.004], [0.072 * size, 0.088 * size, 0.04 * size]));   // the white, just showing
    e.add(mesh(G.sphere, toon(iris), [0, 0, 0.008], [0.064 * size, 0.08 * size, 0.04 * size]));
    e.add(mesh(G.sphere, toon("#120c10"), [0, 0, 0.022], pupil === "slit" ? [0.018 * size, 0.066 * size, 0.03 * size] : [0.038 * size, 0.046 * size, 0.03 * size]));
    e.add(mesh(G.sphere, glow("#ffffff"), [0.024 * size, 0.034 * size, 0.042 * size], [0.02 * size, 0.022 * size, 0.01 * size]));
    e.add(mesh(G.sphere, glow("#ffffff"), [-0.02 * size, -0.03 * size, 0.04 * size], [0.009 * size, 0.009 * size, 0.006 * size]));
    eyes.push(e);
  }
}

/** The nose, the muzzle and a jaw that opens (Talking Meowfee moves it); returns {jaw, mouth}. */
function muzzle(K, headG, P, c, hr, real) {
  const { ell, tube, group, mesh, G, toon, mix } = K;
  const [kind, mlen] = P.muzzle, fur = c.fur, line = c.line, mc = c.muzzle || fur;
  const nose = (p, s, color = "#3a2a2a") => ell(headG, color, p, s);
  const inside = "#5a2030";
  let jawAt, jawLen, jawW, mouthAt;
  if (kind === "cat" || kind === "bunny") {
    const z = hr * P.head[2] * 0.86;
    for (const sx of [-1, 1]) ell(headG, mc, [sx * hr * 0.15, -hr * 0.2, z + mlen * 0.5], [hr * 0.2, hr * 0.15, hr * 0.15 + mlen]);
    nose([0, -hr * 0.06, z + hr * 0.1 + mlen], [hr * 0.09, hr * 0.065, hr * 0.06], real === "tiger" || real === "lion" ? "#c9746a" : "#e98aa0");
    if (kind === "bunny") for (const sx of [-1, 1]) headG.add(mesh(G.sphere, toon("#fffdf6"), [sx * hr * 0.035, -hr * 0.36, z + 0.03], [hr * 0.04, hr * 0.07, hr * 0.02]));
    jawAt = [0, -hr * 0.3, z - hr * 0.05]; jawLen = hr * 0.22 + mlen; jawW = hr * 0.22; mouthAt = [0, -hr * 0.32, z + hr * 0.1];
  } else if (kind === "horse" || kind === "dragon") {
    const dz = hr * 0.25, L = mlen, w = kind === "dragon" ? 0.62 : 0.56, drop = kind === "dragon" ? -0.04 : -0.14;
    tube(headG, mc, [[0, 0, dz], [0, -hr * 0.05 + drop * 0.3, dz + L * 0.45], [0, -hr * 0.1 + drop, dz + L]], [hr * 0.72, hr * w, hr * (kind === "dragon" ? 0.38 : 0.46)], { line, wx: kind === "dragon" ? 1.05 : 0.88, wy: kind === "dragon" ? 0.72 : 1, radial: 18 });
    const tip = [0, -hr * 0.1 + drop, dz + L];
    for (const sx of [-1, 1]) ell(headG, kind === "dragon" ? mix(fur, line, 0.3) : "#4a3a40", [sx * hr * 0.16, tip[1] + hr * 0.1, tip[2] + hr * 0.3], [hr * 0.06, hr * 0.04, hr * 0.05], [0, sx * 0.4, 0]);   // nostrils
    jawAt = [0, tip[1] - hr * 0.28, dz + hr * 0.1]; jawLen = L * 0.92; jawW = hr * 0.4; mouthAt = [0, tip[1] - hr * 0.3, dz + L * 0.6];
  } else if (kind === "snout") {
    const z = hr * 0.88;
    headG.add(mesh(G.cyl, toon(c.ear || "#ff9fb5"), [0, -hr * 0.18, z + 0.05], [hr * 0.34, 0.1, hr * 0.26], [Math.PI / 2, 0, 0]));
    for (const sx of [-1, 1]) headG.add(mesh(G.sphere, toon(mix(c.ear || "#ff9fb5", "#000000", 0.4)), [sx * hr * 0.11, -hr * 0.18, z + 0.105], [hr * 0.05, hr * 0.08, hr * 0.02]));
    jawAt = [0, -hr * 0.42, z - 0.05]; jawLen = hr * 0.3; jawW = hr * 0.26; mouthAt = [0, -hr * 0.45, z + 0.02];
  } else if (kind === "frog") {
    jawAt = [0, -hr * 0.3, hr * 0.2]; jawLen = hr * 0.8; jawW = hr * 1.05; mouthAt = [0, -hr * 0.28, hr * 0.95];
    for (const sx of [-1, 1]) headG.add(mesh(G.sphere, toon(mix(fur, line, 0.5)), [sx * hr * 0.14, hr * 0.05, hr * 0.98], [0.015, 0.012, 0.01]));
  } else if (kind === "koala") {
    nose([0, -hr * 0.12, hr * 0.92], [hr * 0.2, hr * 0.28, hr * 0.14], "#2b2326");
    jawAt = [0, -hr * 0.42, hr * 0.62]; jawLen = hr * 0.22; jawW = hr * 0.22; mouthAt = [0, -hr * 0.47, hr * 0.84];
  } else {   // dog, pointed (fox, raccoon, mouse, husky), wide (bear, panda, pug)
    const pointed = kind === "pointed", wide = kind === "wide";
    const z = hr * P.head[2] * 0.6, L = mlen + hr * 0.25;
    const tipR = pointed ? hr * 0.16 : wide ? hr * 0.36 : hr * 0.27;
    tube(headG, mc, [[0, -hr * 0.12, z - hr * 0.15], [0, -hr * 0.18, z + L * 0.55], [0, -hr * 0.2, z + L]], [hr * (wide ? 0.52 : 0.46), hr * (pointed ? 0.3 : wide ? 0.44 : 0.36), tipR], { line, wx: wide ? 1.15 : 1, wy: 0.82, radial: 16 });
    nose([0, -hr * 0.12, z + L + tipR * 0.55], [hr * (pointed ? 0.09 : 0.13), hr * (pointed ? 0.07 : 0.095), hr * 0.08], real === "mouse" ? "#e98aa0" : "#2e2326");
    if (!pointed && !wide) headG.add(mesh(G.cyl, toon(mix(mc, line, 0.6)), [0, -hr * 0.27, z + L + tipR * 0.6], [0.006, hr * 0.14, 0.006]));
    jawAt = [0, -hr * 0.34, z - hr * 0.05]; jawLen = L * 0.88; jawW = tipR * 0.95; mouthAt = [0, -hr * 0.36, z + L * 0.75];
  }
  // the lower jaw: pivots at the back of the mouth (rotation.x opens it)
  const jaw = group(headG, jawAt);
  ell(jaw, kind === "frog" ? (c.belly || fur) : mc, [0, -jawW * 0.15, jawLen * 0.5], [jawW, jawW * 0.42, jawLen * 0.55], [0, 0, 0], { line });
  const tongue = ell(jaw, "#ee7f95", [0, jawW * 0.12, jawLen * 0.55], [jawW * 0.55, jawW * 0.12, jawLen * 0.38]);
  tongue.visible = false; jaw.userData.tongue = tongue;
  // inside of the mouth: flat at rest, it fills the gap as the jaw opens
  const mouth = mesh(G.sphere, toon(inside), mouthAt, [jawW * 0.7, 0.004, jawLen * 0.42]);
  mouth.userData.base = [jawW * 0.7, jawLen * 0.42];
  headG.add(mouth);
  return { jaw, mouth };
}

function earsOf(K, headG, ears, P, c, hr, real, line) {
  const { ell, tube, group, mesh, G, toon } = K;
  const [kind, size] = P.ears, fur = c.fur, outer = real === "panda" || real === "fox" ? (c.ear && real === "panda" ? c.ear : c.points || fur) : c.points || fur, inner = c.ear || "#ffb3c8";
  const add = (sx, p, r, make) => { const g = group(headG, p, r); make(g, sx); ears.push(g); };
  const top = hr * P.head[1];
  for (const sx of [-1, 1]) {
    if (kind === "tri" || kind === "horse") {
      const k = size * (kind === "horse" ? 0.75 : 1), tall = kind === "horse" ? 1.5 : 1;
      add(sx, [sx * hr * (kind === "horse" ? 0.42 : 0.6), top * 0.78, -hr * 0.06], [-0.12, sx * (kind === "horse" ? 0.3 : 0.15), sx * -0.3], (g) => {
        ell(g, real === "fox" ? fur : outer, [0, 0.12 * k * tall, 0], [0.15 * k, 0.3 * k * tall, 0.1 * k], [0, 0, 0], { line, kind: "cone" });
        g.add(mesh(G.cone, toon(real === "fox" ? "#3a2a24" : inner), [0, 0.1 * k * tall, 0.045 * k], [0.09 * k, 0.21 * k * tall, 0.035 * k]));
        if (real === "fox" || real === "cat") g.add(mesh(G.cone, toon("#ffffff"), [0, 0.06 * k, 0.07 * k], [0.04 * k, 0.12 * k, 0.02 * k], [0.2, 0, 0]));   // a tuft inside
      });
    } else if (kind === "round" || kind === "big" || kind === "fluffy") {
      const k = size * (kind === "big" ? 1.7 : 1);
      add(sx, [sx * hr * (kind === "big" ? 0.62 : 0.68), top * 0.74, -hr * 0.08], [0, sx * -0.2, sx * -0.35], (g) => {
        ell(g, outer, [0, 0, 0], [0.13 * k, 0.13 * k, 0.07 * k], [0, 0, 0], { line });
        g.add(mesh(G.sphere, toon(kind === "fluffy" ? "#f4f1f6" : inner), [0, 0, 0.04 * k], [0.08 * k, 0.08 * k, 0.03 * k]));
        if (kind === "fluffy") for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g.add(mesh(G.sphere, toon(c.ear || "#ffffff"), [Math.cos(a) * 0.12 * k, Math.sin(a) * 0.12 * k, 0.01], [0.045 * k, 0.045 * k, 0.04 * k])); }
        if (real === "tiger") g.add(mesh(G.sphere, toon("#ffffff"), [0, 0, -0.06 * k], [0.06 * k, 0.05 * k, 0.02 * k]));   // the white spot behind
      });
    } else if (kind === "floppy" || kind === "flop") {
      const k = size;
      add(sx, [sx * hr * 0.78, top * (kind === "flop" ? 0.62 : 0.4), -hr * 0.02], [kind === "flop" ? -0.5 : 0, 0, sx * (kind === "flop" ? -0.6 : 0.25)], (g) => {
        tube(g, c.ear || fur, [[0, 0.02, 0], [sx * 0.05 * k, -0.1 * k, 0.02], [sx * 0.07 * k, -0.24 * k, 0.03], [sx * 0.06 * k, -0.32 * k, 0.02]], [0.1 * k, 0.11 * k, 0.1 * k, 0.05 * k], { line, wx: 0.42, radial: 12 });
      });
    } else if (kind === "long") {
      add(sx, [sx * hr * 0.32, top * 0.82, -hr * 0.1], [-0.15, sx * 0.12, sx * -0.12], (g) => {
        tube(g, c.points || fur, [[0, 0, 0], [0, 0.22 * size, -0.01], [sx * 0.02, 0.46 * size, -0.05], [sx * 0.03, 0.6 * size, -0.07]], [0.08, 0.1, 0.085, 0.03], { line, wx: 0.55, radial: 14 });
        tube(g, inner, [[0, 0.06, 0.04], [0, 0.24 * size, 0.034], [sx * 0.02, 0.44 * size, 0.0]], [0.035, 0.055, 0.02], { wx: 0.3, radial: 10 });
      });
    } else if (kind === "fin") {   // a dragon's frilled ear
      add(sx, [sx * hr * 0.78, hr * 0.15, -hr * 0.2], [0, sx * -0.6, sx * -0.5], (g) => {
        for (const [i, a] of [[0, -0.3], [1, 0.15], [2, 0.6]]) g.add(mesh(G.cone, toon(i === 1 ? (c.wing || fur) : c.wing ? K.mix(c.wing, c.line, 0.2) : fur), [sx * 0.05, 0.04 + i * 0.02, -i * 0.04], [0.035, 0.18 - i * 0.03, 0.012], [0, 0, sx * (-1.1 + a)]));
      });
    }
  }
}

function footOf(K, g, kind, c, lr, L, line, legC, real) {
  const { ell, group, mesh, G, toon, lathe, mix } = K;
  const f = group(g, [0, -L + 0.02, 0.02]);
  if (kind === "hoof" || kind === "trotter") {
    const dark = c.hoof || (real === "pig" ? mix(c.fur, "#7a5050", 0.45) : mix(c.horn || "#d8c9a8", "#6a5a66", 0.55));
    const prof = [[0.001, 0], [lr * 1.18, 0], [lr * 1.1, 0.05], [lr * 0.92, 0.1], [0.001, 0.1]];
    for (const half of [0, 1]) lathe(f, dark, prof, [half ? 0.006 : -0.006, -0.02, 0.01], [1, 1, 1.12], [0, 0, 0], { phi: [half ? Math.PI * 0.02 : Math.PI * 1.02, Math.PI * 0.96] });
    if (real === "unicorn") for (const [x, z] of [[-1, 0.3], [1, 0.3], [0, 0.9], [-0.7, -0.6], [0.7, -0.6]]) ell(f, c.mane ? mix(c.mane, "#ffffff", 0.55) : "#ffffff", [x * lr * 0.7, 0.13, z * lr * 0.6], [lr * 0.7, lr * 0.9, lr * 0.7]);   // feathered fetlocks
    return;
  }
  if (kind === "bunny") { ell(f, legC, [0, 0, 0.04], [lr * 1.2, lr * 0.7, lr * 1.6], [0, 0, 0], { line }); return; }
  ell(f, c.points || legC, [0, 0, 0.04], [lr * 1.3, lr * 0.75, lr * 1.55], [0, 0, 0], { line });
  for (const a of [-0.45, 0, 0.45]) f.add(mesh(G.sphere, toon(c.points || legC), [Math.sin(a) * lr * 0.85, 0.005, 0.04 + Math.cos(a) * lr * 1.25], [lr * 0.34, lr * 0.4, lr * 0.34]));   // toes
  if (kind === "claw") for (const a of [-0.45, 0, 0.45]) f.add(mesh(G.cone, toon(c.horn || "#fff1d0"), [Math.sin(a) * lr * 0.9, 0, 0.04 + Math.cos(a) * lr * 1.55], [lr * 0.14, lr * 0.42, lr * 0.14], [Math.PI / 2 - 0.25, 0, 0]));
}

function tailOf(K, tail, P, c, r, line, real, coat) {
  const { ell, tube, mesh, G, toon, mix } = K;
  const [kind, s] = P.tail, fur = c.fur, tc = c.points || fur;
  if (kind === "none") return;
  if (kind === "stub") { ell(tail, real === "panda" ? (c.leg || "#2b2b2b") : fur, [0, -0.02, -0.04], [0.11, 0.1, 0.1], [0, 0, 0], { line }); return; }
  if (kind === "cotton") { for (const [x, y, z, k] of [[0, 0, -0.06, 1], [0.04, 0.04, -0.08, 0.7], [-0.04, 0.03, -0.08, 0.7]]) ell(tail, "#ffffff", [x, y, z], [0.13 * k, 0.13 * k, 0.12 * k], [0, 0, 0], { line: k === 1 ? line : null }); return; }
  if (kind === "pom") { tube(tail, fur, [[0, 0, 0], [0, 0.12, -0.08], [0, 0.26, -0.1]], [0.035, 0.03, 0.03], { line }); ell(tail, fur, [0, 0.3, -0.1], [0.12, 0.12, 0.12], [0, 0, 0], { line }); return; }
  if (kind === "curl") { tail.add(mesh(K.own(new K.G.torus.constructor(0.12, 0.045, 10, 26, Math.PI * 1.6)), toon(fur), [0, 0.1, -0.02], [1, 1, 1], [0, Math.PI / 2, 0.4])); return; }
  if (kind === "flow") {   // a unicorn's long, flowing tail: locks of mane
    const locks = 6;
    for (let i = 0; i < locks; i++) {
      const sx = (i - (locks - 1) / 2) * 0.035 - 0.05, w = Math.sin(i * 1.7) * 0.05, hue = i % 2 ? c.mane : mix(c.mane, "#ffffff", 0.35);
      tube(tail, rainbowOf(c, i) || hue, [[sx, 0.02, 0], [sx + w, 0.0, -0.18], [sx - w, -0.22, -0.3], [sx + w * 1.5, -0.46, -0.32], [sx, -0.6 - (i % 3) * 0.04, -0.26]], [0.06, 0.08, 0.075, 0.055, 0.01], { line: i === 0 || i === locks - 1 ? c.line : null, wx: 0.72, radial: 10 });
    }
    return;
  }
  if (kind === "dragon") {   // long, thick at the root, ending in a spade, spines along the top
    const pts = [[0, 0, 0], [0, -0.06, -0.28], [-0.12, -0.2, -0.56], [-0.3, -0.32, -0.74], [-0.52, -0.38, -0.82]];
    tube(tail, fur, pts, [r * 0.62, r * 0.48, r * 0.3, r * 0.17, 0.04], { line, wy: 0.86, map: K.coatTex(c, coat, "scales"), radial: 16 });
    const spade = K.group(tail, [-0.58, -0.38, -0.84], [0, 1.15, 0]);
    for (const dz of [1, -1]) spade.add(mesh(G.cone, toon(c.wing || c.horn || fur), [0, 0, dz * 0.07], [0.1, 0.14, 0.022], [dz * Math.PI / 2, 0, Math.PI / 2]));
    spade.add(mesh(G.cone, K.ink(line), [0, 0, 0.07], [0.115, 0.16, 0.026], [Math.PI / 2, 0, Math.PI / 2]));
    for (let i = 0; i < 4; i++) { const t = (i + 0.5) / 5, p = lerpPts(pts, t); tail.add(mesh(G.cone, toon(c.horn || "#fff1d0"), [p[0], p[1] + r * (0.42 - t * 0.3), p[2]], [0.035 - t * 0.02, 0.09 - t * 0.05, 0.02], [-0.3, 0, 0])); }
    return;
  }
  const L = s;
  const pts = kind === "bushy" ? [[0, 0, 0], [0, 0.04, -0.2 * L], [0, 0.02, -0.46 * L], [0, 0.12, -0.66 * L], [0, 0.3, -0.76 * L]]
    : kind === "plume" ? [[0, 0, 0], [0, 0.14 * L, -0.12 * L], [0, 0.32 * L, -0.18 * L], [0, 0.46 * L, -0.1 * L]]
      : kind === "ringed" ? [[0, 0, 0], [0, -0.02, -0.22 * L], [0, 0.06, -0.48 * L], [0, 0.2, -0.66 * L]]
        : [[0, 0, 0], [0, 0.04, -0.14 * L], [0, 0.22 * L, -0.26 * L], [0, 0.48 * L, -0.24 * L], [0.02, 0.62 * L, -0.12 * L]];   // thin, tuft: an S rising behind
  const rad = kind === "bushy" ? [0.05, 0.13, 0.17, 0.14, 0.02] : kind === "plume" ? [0.05, 0.085, 0.08, 0.02] : kind === "ringed" ? [0.06, 0.1, 0.1, 0.03]
    : pts.map((_, i) => (i === pts.length - 1 ? 0.018 : (real === "mouse" ? 0.022 : 0.05) * (1 - i * 0.08)));
  const ringed = kind === "ringed" || (real === "tiger");
  const map = ringed ? K.coatTex({ ...c, rings: true, patch: c.patch || c.line }, coat, "ring") : null;
  if (c.tip || kind === "bushy") {   // the tip in another colour (a fox's white tip)
    tube(tail, tc, pts, rad, { line, range: [0, 0.74], map, radial: 14 });
    tube(tail, c.tip || mix(tc, "#ffffff", 0.6), pts, rad, { line, range: [0.72, 1], radial: 14 });
  } else tube(tail, real === "mouse" ? (c.ear || tc) : tc, pts, rad, { line, map, radial: 12 });
  if (kind === "tuft") { const p = pts[pts.length - 1]; ell(tail, c.mane || c.tip || line, [p[0], p[1] + 0.02, p[2]], [0.07, 0.1, 0.07], [0, 0, 0], { line }); }
}
const lerpPts = (pts, t) => { const f = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), k = f - i; return pts[i].map((v, j) => lerp(v, pts[i + 1][j], k)); };
const RAINBOW = ["#ff9aa8", "#ffc98a", "#fff1a0", "#a8e6b0", "#8fd3ff", "#c6a8ff"];
const rainbowOf = (c, i) => (c.name === "Rainbow" ? RAINBOW[i % RAINBOW.length] : null);

// ── the special ones ───────────────────────────────────────────────────────
function unicornHead(K, headG, c, hr, torso, nb, ne, line) {
  const { tube, group, mesh, G, pearl, mix } = K;
  // a spiralled, pearly horn: a long cone with a groove winding round it
  const horn = group(headG, [0, hr * 0.82, hr * 0.42], [0.5, 0, 0]);
  const H = hr * 1.9, base = hr * 0.2;
  horn.add(mesh(K.taperGeo([[0, 0, 0], [0, H * 0.5, 0], [0, H, 0]], [base, base * 0.55, 0.004], { radial: 18 }), pearl(c.horn || "#f6cf52")));
  const spiral = []; for (let i = 0; i <= 40; i++) { const t = i / 40, a = t * Math.PI * 9, rr = lerp(base, 0.004, t) * 1.02; spiral.push([Math.cos(a) * rr, t * H, Math.sin(a) * rr]); }
  horn.add(mesh(K.taperGeo(spiral, spiral.map((_, i) => lerp(0.012, 0.002, i / 40)), { radial: 6, seg: 160 }), pearl(mix(c.horn || "#f6cf52", "#ffffff", 0.45))));
  // the mane: locks along the crest of the neck, falling to one side, and a forelock
  const n = 7, mane = c.mane || "#f29ab8";
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), p = [0, lerp(ne[1] + hr * 0.25, nb[1] + 0.02, t), lerp(ne[2] - hr * 0.35, nb[2] - 0.1, t)];
    const w = 0.06 + Math.sin(i * 2.1) * 0.015;
    for (const sx of [-1, 1]) {
      if (sx > 0 && i % 2) continue;
      const color = rainbowOf(c, i + (sx > 0 ? 3 : 0)) || ((i + (sx > 0 ? 1 : 0)) % 2 ? mane : mix(mane, "#ffffff", 0.3));
      tube(torso, color, [p, [sx * 0.06, p[1] + 0.03, p[2] - 0.05], [sx * 0.15, p[1] - 0.08, p[2] - 0.1], [sx * 0.19, p[1] - 0.24, p[2] - 0.06], [sx * 0.17, p[1] - 0.34, p[2] - 0.02]], [w, w * 1.2, w * 0.95, w * 0.5, 0.008], { line: i % 3 === 0 ? line : null, wx: 0.62, radial: 10 });
    }
  }
  for (const [i, sx] of [[0, -1], [1, 1], [2, 0.2]]) tube(headG, rainbowOf(c, i + 2) || (i % 2 ? mane : mix(mane, "#ffffff", 0.3)), [[sx * 0.02, hr * 0.85, hr * 0.05], [sx * 0.05, hr * 0.92, hr * 0.42], [sx * 0.1, hr * 0.62, hr * 0.78], [sx * 0.14, hr * 0.34, hr * 0.86]], [0.045, 0.05, 0.035, 0.006], { wx: 0.65, radial: 10, line });
}

function dragonHead(K, headG, c, hr, line) {
  const { ell, tube, mesh, G, toon, mix } = K;
  const horn = c.horn || "#fff1d0";
  for (const sx of [-1, 1]) {
    ell(headG, mix(c.fur, c.line, 0.25), [sx * hr * 0.48, hr * 0.42, hr * 0.62], [hr * 0.32, hr * 0.1, hr * 0.22], [0.25, sx * 0.35, sx * -0.35], { line });   // brow ridges
    tube(headG, horn, [[sx * hr * 0.5, hr * 0.55, -hr * 0.1], [sx * hr * 0.7, hr * 0.85, -hr * 0.45], [sx * hr * 0.78, hr * 0.92, -hr * 0.9], [sx * hr * 0.72, hr * 1.12, -hr * 1.2]], [hr * 0.16, hr * 0.12, hr * 0.07, 0.006], { line, radial: 12 });   // swept-back horns
    for (let i = 0; i < 3; i++) headG.add(mesh(G.cone, toon(horn), [sx * hr * (0.86 + i * 0.04), -hr * (0.05 + i * 0.12), -hr * (0.15 + i * 0.12)], [0.025, 0.1 - i * 0.02, 0.025], [0, 0, sx * -(1.3 + i * 0.15)]));   // cheek spikes
  }
  for (let i = 0; i < 3; i++) headG.add(mesh(G.cone, toon(horn), [0, hr * (0.82 - i * 0.12), -hr * (0.2 + i * 0.3)], [0.03, 0.09 - i * 0.015, 0.02], [-0.5 - i * 0.2, 0, 0]));   // crest
}

function lionMane(K, headG, c, hr, line) {
  const { ell, tube, mix } = K;
  const mane = c.mane || "#a8642a";
  ell(headG, mane, [0, -hr * 0.05, -hr * 0.25], [hr * 1.35, hr * 1.3, hr * 0.85], [0, 0, 0], { line });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a);
    tube(headG, i % 2 ? mane : mix(mane, "#000000", 0.12), [[x * hr * 0.8, y * hr * 0.8, -hr * 0.1], [x * hr * 1.25, y * hr * 1.2 - 0.02, -hr * 0.05], [x * hr * 1.45, y * hr * 1.35 - 0.06, -hr * 0.18]], [hr * 0.2, hr * 0.16, 0.01], { wx: 0.8, radial: 10 });
  }
}

/** A bat-like wing: arm, forearm and four finger struts with a scalloped membrane between them. */
function dragonWing(K, torso, sx, c, r, bodyY, len, line) {
  const { tube, group, skin, mesh, G, toon, mix } = K;
  const w = group(torso, [sx * r * 0.55, bodyY + r * 0.62, len * 0.35]);
  w.userData.side = sx;
  const S = [0, 0, 0], E = [sx * 0.26, 0.2, -0.08], Wr = [sx * 0.6, 0.36, -0.2];
  const F = [[sx * 0.98, 0.5, -0.34], [sx * 1.0, 0.16, -0.5], [sx * 0.8, -0.04, -0.62], [sx * 0.42, -0.06, -0.62]];
  const bone = c.horn ? mix(c.fur, c.line, 0.15) : c.line;
  tube(w, bone, [S, E, Wr], [0.05, 0.038, 0.03], { line, radial: 10 });
  for (const f of F) tube(w, bone, [Wr, [lerp(Wr[0], f[0], 0.5), lerp(Wr[1], f[1], 0.5) + 0.02, lerp(Wr[2], f[2], 0.5)], f], [0.022, 0.016, 0.005], { radial: 8 });
  w.add(mesh(G.cone, toon(c.horn || "#fff1d0"), [Wr[0] + sx * 0.02, Wr[1] + 0.05, Wr[2]], [0.02, 0.07, 0.02], [0, 0, sx * -0.6]));   // the thumb claw
  // membrane: wrist to each finger tip, scalloped between tips, and back to the body
  const pts = [S, E, Wr, ...F];
  const tris = [];
  for (let i = 0; i < F.length - 1; i++) {
    const a = F[i], b = F[i + 1], m = [lerp(a[0], b[0], 0.5), lerp(a[1], b[1], 0.5), lerp(a[2], b[2], 0.5)];
    const sc = [lerp(m[0], Wr[0], 0.28), lerp(m[1], Wr[1], 0.28), lerp(m[2], Wr[2], 0.28)];   // the scallop dips in
    pts.push(sc); const k = pts.length - 1;
    tris.push([2, 3 + i, k], [2, k, 4 + i]);
  }
  const back = [sx * 0.05, -0.05, -0.5]; pts.push(back);
  tris.push([2, 6, pts.length - 1], [1, 2, pts.length - 1], [0, 1, pts.length - 1]);
  skin(w, c.wing || mix(c.fur, "#ffffff", 0.3), pts, tris);
  w.rotation.set(0.1, 0, sx * 0.15);
  return w;
}

// ── accessories and outfits, in the theme's colours ────────────────────────
function accessorize(K, looks, theme, { headG, torso, hr, top, bodyY, bodyS, upright, real }) {
  const { mesh, G, toon, glow } = K;
  const ME = theme.me, YOU = theme.you, GOLD = "#f6cf52", own = K.own;
  const torusArc = (a, b, c2, d) => own(new G.torus.constructor(a, b, c2, d, Math.PI));
  const hemi = () => own(new G.sphere.constructor(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2));
  const box = () => own(new G.cyl.constructor(0.7071, 0.7071, 1, 4));
  const acc = {
    bow: () => { const g = K.group(headG, [hr * 0.55, top, hr * 0.25], [0, 0, -0.3]);
      for (const sx of [-1, 1]) g.add(mesh(G.cone, toon(ME), [sx * 0.09, 0, 0], [0.07, 0.15, 0.05], [0, 0, sx * Math.PI / 2])); g.add(mesh(G.sphere, toon(YOU), [0, 0, 0], [0.04, 0.04, 0.04])); },
    bell: () => { headG.add(mesh(G.torus, toon(ME), [0, -hr * 0.95, -0.12], [hr * 0.7, hr * 0.7, 0.6], [Math.PI / 2 + 0.25, 0, 0])); headG.add(mesh(G.sphere, toon(GOLD), [0, -hr * 1.08, hr * 0.5], [0.06, 0.06, 0.06])); },
    flower: () => { const g = K.group(headG, [-hr * 0.6, top * 0.9, hr * 0.35]);
      for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; g.add(mesh(G.sphere, toon(ME), [Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0], [0.045, 0.045, 0.025])); }
      g.add(mesh(G.sphere, toon(GOLD), [0, 0, 0.02], [0.035, 0.035, 0.02])); },
    scarf: () => { headG.add(mesh(G.torus, toon(ME), [0, -hr * 0.98, -0.12], [hr * 0.78, hr * 0.78, 1.1], [Math.PI / 2 + 0.25, 0, 0])); headG.add(mesh(G.sphere, toon(YOU), [hr * 0.4, -hr * 1.25, hr * 0.55], [0.07, 0.15, 0.04], [0, 0, 0.3])); },
    beret: () => { headG.add(mesh(G.cyl, toon(ME), [0.05, top, 0.02], [hr * 0.72, 0.07, hr * 0.72], [0.1, 0, 0.3])); headG.add(mesh(G.sphere, toon(ME), [0.1, top + 0.06, 0.02], [0.03, 0.04, 0.03])); },
    crown: () => { headG.add(mesh(G.cyl, toon(GOLD), [0, top + 0.03, 0], [0.2, 0.12, 0.2])); for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; headG.add(mesh(G.cone, toon(GOLD), [Math.cos(a) * 0.17, top + 0.14, Math.sin(a) * 0.17], [0.04, 0.09, 0.04])); }
      headG.add(mesh(G.sphere, toon(ME), [0, top + 0.04, 0.2], [0.03, 0.03, 0.02])); },
    glasses: () => { for (const sx of [-1, 1]) headG.add(mesh(G.torus, toon("#3b2f33"), [sx * hr * 0.45, hr * 0.12, hr * 0.9], [0.1, 0.1, 0.1])); headG.add(mesh(G.cyl, toon("#3b2f33"), [0, hr * 0.12, hr * 0.95], [0.012, hr * 0.22, 0.012], [0, 0, Math.PI / 2])); },
    shades: () => { for (const sx of [-1, 1]) headG.add(mesh(G.sphere, toon("#1d1d24"), [sx * hr * 0.45, hr * 0.1, hr * 0.92], [0.11, 0.08, 0.03])); headG.add(mesh(G.cyl, toon("#1d1d24"), [0, hr * 0.14, hr * 0.95], [0.012, hr * 0.22, 0.012], [0, 0, Math.PI / 2])); },
    headphones: () => { headG.add(mesh(torusArc(1, 0.05, 10, 30), toon(ME), [0, 0, 0], [hr * 1.05, hr * 1.05, hr * 1.05])); for (const sx of [-1, 1]) headG.add(mesh(G.cyl, toon(YOU), [sx * hr * 1.02, -0.02, 0], [0.1, 0.07, 0.1], [0, 0, Math.PI / 2])); },
    party: () => { headG.add(mesh(G.cone, toon(ME), [0.08, top + 0.14, 0], [0.13, 0.32, 0.13], [0, 0, -0.25])); headG.add(mesh(G.sphere, toon(YOU), [0.13, top + 0.3, 0], [0.05, 0.05, 0.05])); },
    bandana: () => { headG.add(mesh(G.sphere, toon(ME), [0, top * 0.7, -0.02], [hr * 1.02, hr * 0.42, hr * 0.98])); headG.add(mesh(G.sphere, toon(ME), [hr * 0.9, top * 0.5, -0.1], [0.06, 0.05, 0.08])); },
    halo: () => { headG.add(mesh(G.torus, glow(GOLD), [0, top + 0.28, 0], [0.22, 0.22, 0.4], [Math.PI / 2, 0, 0])); },
    songkok: () => { headG.add(mesh(G.cyl, toon("#1f1f24"), [0, top + 0.02, 0], [hr * 0.62, 0.2, hr * 0.62])); headG.add(mesh(G.torus, toon(GOLD), [0, top - 0.06, 0], [hr * 0.63, hr * 0.63, 0.1], [Math.PI / 2, 0, 0])); },
    cap: () => { headG.add(mesh(hemi(), toon(ME), [0, top - 0.12, 0], [hr * 0.92, hr * 0.6, hr * 0.92])); headG.add(mesh(G.cyl, toon(YOU), [0, top - 0.1, hr * 0.7], [0.2, 0.02, 0.18])); },
    beanie: () => { headG.add(mesh(hemi(), toon(ME), [0, top - 0.14, 0], [hr * 0.97, hr * 0.75, hr * 0.97])); headG.add(mesh(G.torus, toon(YOU), [0, top - 0.14, 0], [hr * 0.95, hr * 0.95, 0.6], [Math.PI / 2, 0, 0])); headG.add(mesh(G.sphere, toon(YOU), [0, top + 0.22, 0], [0.07, 0.07, 0.07])); },
    bowtie: () => { for (const sx of [-1, 1]) headG.add(mesh(G.cone, toon(ME), [sx * 0.07, -hr * 0.98, hr * 0.5], [0.06, 0.12, 0.04], [0, 0, sx * Math.PI / 2])); headG.add(mesh(G.sphere, toon(YOU), [0, -hr * 0.98, hr * 0.52], [0.03, 0.03, 0.03])); },
    eyepatch: () => { headG.add(mesh(G.sphere, toon("#1d1d24"), [hr * 0.45, hr * 0.12, hr * 0.9], [0.1, 0.09, 0.03])); headG.add(mesh(G.torus, toon("#1d1d24"), [0, 0.1, 0], [hr * 1.01, hr * 1.01, 0.12], [0.2, 0, 0.45])); },
    flowercrown: () => { headG.add(mesh(G.torus, toon("#5a9f6e"), [0, top - 0.08, 0], [hr * 0.7, hr * 0.7, 0.5], [Math.PI / 2, 0, 0])); for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; headG.add(mesh(G.sphere, toon(i % 2 ? YOU : ME), [Math.cos(a) * hr * 0.7, top - 0.06, Math.sin(a) * hr * 0.7], [0.05, 0.05, 0.05])); } },
    cowboy: () => { headG.add(mesh(G.cyl, toon("#b8742f"), [0, top, 0], [0.5, 0.02, 0.5])); headG.add(mesh(G.cyl, toon("#c98a3c"), [0, top + 0.1, 0], [0.22, 0.2, 0.22])); headG.add(mesh(G.cyl, toon(ME), [0, top + 0.04, 0], [0.225, 0.05, 0.225])); },
    chef: () => { headG.add(mesh(G.cyl, toon("#ffffff"), [0, top + 0.06, 0], [0.24, 0.18, 0.24])); headG.add(mesh(G.sphere, toon("#ffffff"), [0, top + 0.22, 0], [0.3, 0.16, 0.3])); },
    devil: () => { for (const sx of [-1, 1]) headG.add(mesh(G.cone, toon("#e34b5b"), [sx * 0.2, top + 0.04, 0.05], [0.05, 0.16, 0.05], [0, 0, sx * -0.4])); },
    monocle: () => { headG.add(mesh(G.torus, toon(GOLD), [hr * 0.45, hr * 0.12, hr * 0.92], [0.1, 0.1, 0.1])); },
    tophat: () => { headG.add(mesh(G.cyl, toon("#1f1f26"), [0, top, 0], [0.36, 0.02, 0.36])); headG.add(mesh(G.cyl, toon("#1f1f26"), [0, top + 0.19, 0], [0.22, 0.36, 0.22])); headG.add(mesh(G.cyl, toon(ME), [0, top + 0.07, 0], [0.225, 0.06, 0.225])); },
    grad: () => { headG.add(mesh(G.cyl, toon("#1f1f26"), [0, top + 0.02, 0], [0.24, 0.12, 0.24])); headG.add(mesh(box(), toon("#2b2b33"), [0, top + 0.1, 0], [0.6, 0.03, 0.6], [0, Math.PI / 4, 0])); headG.add(mesh(G.sphere, toon(GOLD), [0.28, top + 0.02, 0.1], [0.03, 0.05, 0.03])); },
    witch: () => { headG.add(mesh(G.cyl, toon("#3b2f55"), [0, top, 0], [0.5, 0.02, 0.5])); headG.add(mesh(G.cone, toon("#3b2f55"), [0.04, top + 0.28, 0], [0.24, 0.56, 0.24], [0, 0, -0.2])); headG.add(mesh(G.cyl, toon(ME), [0, top + 0.05, 0], [0.235, 0.06, 0.235])); },
    pearls: () => { for (let i = 0; i < 12; i++) { const a = Math.PI * (0.15 + i * 0.06); headG.add(mesh(G.sphere, toon("#fbf7f2"), [-Math.cos(a) * hr * 0.7, -hr * 0.92 - Math.sin(a) * 0.08, hr * 0.25 + Math.sin(a) * 0.18], [0.035, 0.035, 0.035])); } },
    tiara: () => { headG.add(mesh(G.torus, toon("#e3e9f2"), [0, top - 0.02, 0.06], [0.22, 0.22, 0.6], [Math.PI / 2 - 0.3, 0, 0])); headG.add(mesh(G.cone, toon("#e3e9f2"), [0, top + 0.1, 0.2], [0.05, 0.14, 0.03])); headG.add(mesh(G.sphere, toon(ME), [0, top + 0.08, 0.24], [0.03, 0.03, 0.02])); },
    // holiday pieces
    santahat: () => { headG.add(mesh(G.cone, toon("#d63b3b"), [0.05, top + 0.2, -0.02], [hr * 0.66, 0.46, hr * 0.66], [-0.25, 0, -0.3])); headG.add(mesh(G.torus, toon("#ffffff"), [0, top - 0.02, 0], [hr * 0.68, hr * 0.68, 1.1], [Math.PI / 2, 0, 0])); headG.add(mesh(G.sphere, toon("#ffffff"), [0.2, top + 0.36, -0.14], [0.07, 0.07, 0.07])); },
    lantern: () => { const g = K.group(headG, [hr * 0.62, top * 0.85, hr * 0.1], [0, 0, -0.35]); g.add(mesh(G.sphere, glow("#e8473b"), [0, 0, 0], [0.09, 0.11, 0.09])); g.add(mesh(G.cyl, toon(GOLD), [0, 0.11, 0], [0.04, 0.03, 0.04])); g.add(mesh(G.cyl, toon(GOLD), [0, -0.12, 0], [0.004, 0.08, 0.004])); },
    sakura: () => { const g = K.group(headG, [-hr * 0.6, top * 0.85, hr * 0.3]); for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; g.add(mesh(G.sphere, toon("#ffc4d8"), [Math.cos(a) * 0.055, Math.sin(a) * 0.055, 0], [0.04, 0.05, 0.02], [0, 0, a])); } g.add(mesh(G.sphere, toon("#e88aa8"), [0, 0, 0.015], [0.025, 0.025, 0.015])); },
    pumpkin: () => { const g = K.group(headG, [0, top + 0.06, 0]); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g.add(mesh(G.sphere, toon("#e8862e"), [Math.cos(a) * 0.08, 0.04, Math.sin(a) * 0.08], [0.1, 0.1, 0.1])); } g.add(mesh(G.cyl, toon("#4f7a3a"), [0, 0.16, 0], [0.02, 0.06, 0.02])); },
    ketupat: () => { const g = K.group(headG, [hr * 0.6, top * 0.85, hr * 0.15], [0.3, 0.6, 0.78]); g.add(mesh(box(), toon("#7fae4a"), [0, 0, 0], [0.13, 0.13, 0.13])); g.add(mesh(box(), toon("#c8d86a"), [0, 0, 0], [0.136, 0.04, 0.136])); },
  };
  if (upright && (looks.acc === "scarf" || looks.acc === "bell")) {
    // No neck: round the top of the body instead (around the head it looks like earmuffs).
    const y = bodyY + bodyS[1] * 0.62, k = Math.sqrt(1 - 0.62 ** 2);
    torso.add(mesh(G.torus, toon(ME), [0, y, 0], [bodyS[0] * k * 1.08, bodyS[2] * k * 1.08, looks.acc === "scarf" ? 1 : 0.5], [Math.PI / 2, 0, 0]));
    torso.add(mesh(G.sphere, toon(looks.acc === "scarf" ? YOU : GOLD), [0.12, y - 0.12, bodyS[2] * k * 1.05], looks.acc === "scarf" ? [0.07, 0.14, 0.04] : [0.06, 0.06, 0.06]));
  } else acc[looks.acc]?.();

  // outfits: a shell over the body
  const shellMat = (color) => toon(color, { side: 2 });
  const shell = (color, from = 0, len = 0.62) => torso.add(mesh(own(new G.sphere.constructor(1, 28, 16, 0, Math.PI * 2, from * Math.PI, len * Math.PI)), shellMat(color), [0, bodyY, 0], bodyS.map((v) => v * 1.07)));
  const band = (color, y, w = 0.06) => { const k = Math.sqrt(Math.max(0.15, 1 - (y / bodyS[1]) ** 2)); torso.add(mesh(G.torus, toon(color), [0, bodyY + y, 0], [bodyS[0] * 1.07 * k, bodyS[2] * 1.07 * k, w * 3], [Math.PI / 2, 0, 0])); };
  const skirt = (color, y, h, wide) => torso.add(mesh(own(new G.cone.constructor(1, 1, 24, 1, true)), shellMat(color), [0, bodyY + y, 0], [bodyS[0] * wide, h, bodyS[2] * wide]));
  const dots = (color, pts, s = 0.05, m = toon(color)) => pts.forEach(([x, y, z]) => torso.add(mesh(G.sphere, m, [x * bodyS[0] / 0.5, bodyY + y, z * bodyS[2] / 0.62], [s, s, s])));
  const outfit = {
    tee: () => shell(ME), hoodie: () => { shell(ME, 0, 0.75); headG.add(mesh(own(new G.sphere.constructor(1, 20, 12, Math.PI * 0.6, Math.PI * 0.8)), toon(ME), [0, -0.05, -0.05], [hr * 1.12, hr * 1.05, hr * 1.12])); },
    sweater: () => { shell(ME, 0, 0.7); band("#ffffff", 0.05); band("#ffffff", -0.12); },
    raincoat: () => shell("#f6cf3a", 0, 0.8), dress: () => { shell(ME, 0, 0.55); skirt(ME, -0.18, 0.42, 1.25); },
    kimono: () => { shell(ME, 0, 0.8); band(YOU, -0.05, 0.08); },
    cape: () => torso.add(mesh(own(new G.cyl.constructor(1, 1.25, 1, 20, 1, true, Math.PI * 0.5, Math.PI)), shellMat(ME), [0, bodyY + 0.12, -0.05], [bodyS[0] * 1.15, 0.7, bodyS[2] * 1.15])),
    sailor: () => { shell("#ffffff", 0, 0.75); band("#2f5aa8", 0.28, 0.05); torso.add(mesh(G.cone, toon("#e34b5b"), [0, bodyY + 0.2, bodyS[2] * 0.95], [0.05, 0.12, 0.03], [Math.PI, 0, 0])); },
    baju: () => { shell(ME, 0, 0.8); band(YOU, -0.18, 0.09); },
    overalls: () => { shell("#4f74b3", 0.45, 0.55); for (const sx of [-1, 1]) torso.add(mesh(G.cyl, toon("#4f74b3"), [sx * 0.2, bodyY + 0.22, 0.25], [0.04, 0.36, 0.04], [0.5, 0, 0])); },
    pajamas: () => { shell("#cfe6ff", 0, 0.8); dots(ME, [[0.3, 0.25, 0.25], [-0.25, 0.3, -0.1], [0.1, 0.35, -0.35], [-0.32, 0.1, 0.3]]); },
    tuxedo: () => { shell("#1f1f26", 0, 0.8); torso.add(mesh(G.sphere, toon("#ffffff"), [0, bodyY + 0.08, bodyS[2] * 0.85], [0.16, 0.24, 0.12])); torso.add(mesh(G.sphere, toon("#e34b5b"), [0, bodyY + 0.3, bodyS[2] * 0.95], [0.08, 0.04, 0.04])); },
    santa: () => { shell("#d63b3b", 0, 0.85); band("#2b2b2b", -0.04, 0.07); torso.add(mesh(G.sphere, toon(GOLD), [0, bodyY - 0.04, bodyS[2] * 1.08], [0.07, 0.06, 0.03])); band("#ffffff", -0.3, 0.07); },
    jersey: () => { shell(ME, 0, 0.75); band("#ffffff", 0.18, 0.05); },
    apron: () => { torso.add(mesh(G.sphere, toon("#ffffff"), [0, bodyY - 0.02, bodyS[2] * 0.82], [0.22, 0.3, 0.14])); band(ME, 0.02, 0.03); },
    tutu: () => { shell(ME, 0, 0.5); torso.add(mesh(G.torus, toon(YOU), [0, bodyY - 0.06, 0], [bodyS[0] * 1.2, bodyS[2] * 1.2, 1.4], [Math.PI / 2, 0, 0])); },
    hawaiian: () => { shell("#2fb3a8", 0, 0.75); dots(ME, [[0.3, 0.2, 0.2], [-0.28, 0.25, -0.1], [0.05, 0.3, -0.38], [-0.2, 0.05, 0.36], [0.32, 0.0, -0.3]], 0.07); },
    labcoat: () => { shell("#fbfbfd", 0, 0.88); torso.add(mesh(G.cone, toon("#c9ccd6"), [0, bodyY + 0.22, bodyS[2] * 0.9], [0.08, 0.16, 0.03], [Math.PI, 0, 0])); },
    puffer: () => { shell(ME, 0, 0.8); for (const y of [0.18, 0.02, -0.14]) band(ME, y, 0.08); },
    bee: () => { shell("#f6cf3a", 0, 0.85); for (const y of [0.12, -0.08]) band("#2b2b2b", y, 0.07); for (const sx of [-1, 1]) torso.add(mesh(G.sphere, glow("#e8f4ff"), [sx * 0.2, bodyY + 0.42, -0.12], [0.18, 0.04, 0.12], [0, 0, sx * 0.5])); },
    jacket: () => { shell("#3a3036", 0, 0.8); band("#5a4e55", 0.26, 0.05); },
    ninja: () => { shell("#22222a", 0, 0.85); band(ME, -0.02, 0.07); },
    cheongsam: () => { shell(ME, 0, 0.85); band(YOU, 0.3, 0.04); torso.add(mesh(G.sphere, toon(GOLD), [0.1, bodyY + 0.22, bodyS[2] * 0.98], [0.03, 0.03, 0.03])); },
    wizard: () => { shell("#4b3a8f", 0, 0.9); band(GOLD, -0.06, 0.04); dots(GOLD, [[0.3, 0.2, 0.2], [-0.28, 0.25, -0.1], [0.1, 0.3, -0.36]], 0.04, glow(GOLD)); },
    gown: () => { shell(ME, 0, 0.55); skirt(ME, -0.25, 0.6, 1.4); band(YOU, 0.12, 0.04); },
    armor: () => { shell("#b9c2cc", 0, 0.85); for (const y of [0.18, 0.0, -0.18]) band("#8a96a3", y, 0.04); band(ME, 0.3, 0.04); },
    astronaut: () => { shell("#f4f4f6", 0, 0.9); torso.add(mesh(box(), toon("#d9dde6"), [0, bodyY + 0.1, bodyS[2] * 0.95], [0.18, 0.14, 0.05])); band(ME, -0.2, 0.05); },
    // holiday outfits
    wintercozy: () => { shell("#c8483f", 0, 0.8); band("#ffffff", 0.16, 0.06); band("#2f6b4a", -0.02, 0.05); dots("#ffffff", [[0.3, 0.25, 0.2], [-0.3, 0.22, -0.15], [0.1, 0.32, -0.36], [-0.12, 0.3, 0.32]], 0.04); },
    tangsuit: () => { shell("#c0282d", 0, 0.82); band(GOLD, 0.26, 0.04); for (let i = 0; i < 3; i++) torso.add(mesh(G.sphere, toon(GOLD), [0.06, bodyY + 0.22 - i * 0.12, bodyS[2] * 1.04], [0.025, 0.025, 0.02])); },
    bajumelayu: () => { shell("#2f8a6a", 0, 0.82); skirt("#1f5a44", -0.12, 0.3, 1.18); band(GOLD, -0.12, 0.035); },
    yukata: () => { shell("#f3d5e2", 0, 0.82); band("#7a4f9a", -0.04, 0.09); dots("#e88aa8", [[0.3, 0.2, 0.2], [-0.28, 0.24, -0.12], [0.08, 0.3, -0.36], [-0.25, 0.05, 0.34]], 0.045); },
    vampire: () => { shell("#1f1a24", 0, 0.82); torso.add(mesh(own(new G.cyl.constructor(1, 1.3, 1, 20, 1, true, Math.PI * 0.5, Math.PI)), shellMat("#8a1f2b"), [0, bodyY + 0.1, -0.05], [bodyS[0] * 1.18, 0.72, bodyS[2] * 1.18])); band("#8a1f2b", 0.28, 0.04); },
  };
  outfit[looks.outfit]?.();
}
