// fx/cafe3d — the 3D café table on Home: a cat-eared cup with a cat-face latte, paw
// prints on the saucer, steam, glossy hearts and macarons floating around, all in the
// active theme's colours. Drag to spin, tap a heart to pop it, tap the cup to say hi.
// Renders only while visible; falls back to an emoji cup without WebGL.
import { catArt } from "../ui/brand.js";
import { burstAt } from "./particles.js";
import { fxGet } from "./state.js";

let THREE = null;
async function three() {
  THREE ||= await import("/static/vendor/three/three.module.min.js");
  return THREE;
}
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

function latteTexture(T) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(128, 128, 20, 128, 128, 128);
  grd.addColorStop(0, "#d9a77c"); grd.addColorStop(0.75, "#a8673f"); grd.addColorStop(1, "#7a4429");
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  // cat-face latte art: round head, two ears (toward the top of the texture), eyes, a heart nose
  g.fillStyle = "#fff4ea";
  g.beginPath(); g.moveTo(64, 112); g.lineTo(70, 52); g.lineTo(112, 84); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(192, 112); g.lineTo(186, 52); g.lineTo(144, 84); g.closePath(); g.fill();
  g.beginPath(); g.ellipse(128, 144, 74, 62, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#6b4630";
  g.beginPath(); g.ellipse(100, 138, 6, 9, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(156, 138, 6, 9, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#c98a6b";
  g.beginPath(); g.moveTo(128, 166); g.bezierCurveTo(116, 155, 120, 152, 128, 156); g.bezierCurveTo(136, 152, 140, 155, 128, 166); g.fill();
  g.strokeStyle = "#6b4630"; g.lineWidth = 3.5; g.lineCap = "round";
  g.beginPath(); g.moveTo(128, 166); g.lineTo(128, 172); g.moveTo(116, 178); g.quadraticCurveTo(122, 184, 128, 172); g.quadraticCurveTo(134, 184, 140, 178); g.stroke();
  g.strokeStyle = "rgba(107,70,48,.45)"; g.lineWidth = 2.5;
  for (const sx of [-1, 1]) for (const dy of [0, 9]) { g.beginPath(); g.moveTo(128 + sx * 52, 156 + dy); g.lineTo(128 + sx * 84, 152 + dy * 1.4); g.stroke(); }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}
function softDot(T) {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,255,255,.9)"); grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return new T.CanvasTexture(c);
}
// a rounded-triangle cat ear, flat and a little thick, standing on its base
function earGeo(T, w, h, depth) {
  const sh = new T.Shape();
  sh.moveTo(-w, 0); sh.lineTo(w, 0); sh.quadraticCurveTo(w * 0.55, h * 0.6, 0.02, h); sh.quadraticCurveTo(-w * 0.55, h * 0.6, -w, 0);
  const g = new T.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 3, curveSegments: 6 });
  g.translate(0, 0, -depth / 2);
  return g;
}
function heartGeo(T) {
  const s = new T.Shape();
  s.moveTo(0, -0.35);
  s.bezierCurveTo(-0.05, -0.3, -0.5, 0.05, -0.5, 0.28);
  s.bezierCurveTo(-0.5, 0.55, -0.1, 0.6, 0, 0.32);
  s.bezierCurveTo(0.1, 0.6, 0.5, 0.55, 0.5, 0.28);
  s.bezierCurveTo(0.5, 0.05, 0.05, -0.3, 0, -0.35);
  const g = new T.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.07, bevelSegments: 6, curveSegments: 24 });
  g.center();
  return g;
}

export async function mountCafe(host) {
  if (fxGet().level !== "full") return fallback(host);
  let T;
  try { T = await three(); } catch { return fallback(host); }
  const canvas = document.createElement("canvas");
  host.prepend(canvas);
  let renderer;
  try { renderer = new T.WebGLRenderer({ canvas, antialias: (devicePixelRatio || 1) < 2, alpha: true, powerPreference: "low-power" }); } catch { canvas.remove(); return fallback(host); }
  renderer.setPixelRatio(Math.min(1.5, devicePixelRatio || 1));   // sharp enough, much lighter on phones
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(36, 1, 0.1, 100);
  camera.position.set(0, 2.3, 6.2);
  camera.lookAt(0, 0.35, 0);
  const meC = new T.Color(css("--me") || "#d8c3a5"), youC = new T.Color(css("--you") || "#b8946b");
  const tint = (c, k) => c.clone().lerp(new T.Color(0xffffff), k);
  scene.add(new T.HemisphereLight(0xffffff, tint(meC, 0.45), 1.6));
  const sun = new T.DirectionalLight(0xffffff, 2.2);
  sun.position.set(3, 5, 4);
  scene.add(sun);
  const rim = new T.PointLight(meC, 6, 12);
  rim.position.set(-3, 2, -2);
  scene.add(rim);

  const table = new T.Group();
  scene.add(table);
  const porcelain = new T.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08 });
  const pinkGlaze = new T.MeshPhysicalMaterial({ color: meC, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 });

  // saucer
  const saucer = new T.Mesh(new T.CylinderGeometry(1.45, 1.2, 0.12, 64), porcelain);
  saucer.position.y = 0.06;
  table.add(saucer);
  const rimRing = new T.Mesh(new T.TorusGeometry(1.4, 0.05, 16, 64), pinkGlaze);
  rimRing.rotation.x = Math.PI / 2; rimRing.position.y = 0.12;
  table.add(rimRing);
  // cup (lathe profile) with a pink band and a handle
  const prof = [[0, 0], [0.62, 0], [0.7, 0.08], [0.82, 0.5], [0.92, 1.0], [0.95, 1.08], [0.88, 1.08], [0.8, 0.55], [0.7, 0.12], [0, 0.12]]
    .map(([x, y]) => new T.Vector2(x, y));
  const cup = new T.Mesh(new T.LatheGeometry(prof, 64), porcelain);
  cup.position.y = 0.12;
  table.add(cup);
  const band = new T.Mesh(new T.CylinderGeometry(0.885, 0.84, 0.16, 64, 1, true), pinkGlaze);
  band.position.y = 0.12 + 0.75;
  table.add(band);
  const handle = new T.Mesh(new T.TorusGeometry(0.32, 0.075, 16, 40, Math.PI * 1.25), porcelain);
  handle.position.set(0.98, 0.72, 0); handle.rotation.z = -Math.PI * 0.62;
  table.add(handle);
  // cat ears peeking over the back rim (the latte face looks up at them), with an inner-ear tint
  const earMat = new T.MeshStandardMaterial({ color: tint(meC, 0.25), roughness: 0.5 });
  const ears = [];
  for (const sx of [-1, 1]) {
    const ear = new T.Group();
    const outer = new T.Mesh(earGeo(T, 0.25, 0.5, 0.1), porcelain);
    const inner = new T.Mesh(earGeo(T, 0.14, 0.3, 0.02), earMat); inner.position.set(0, 0.03, 0.065);
    ear.add(outer, inner);
    ear.position.set(sx * 0.56, 1.36, -0.66); ear.rotation.set(-0.22, 0, -sx * 0.32);
    ear.userData.rz = ear.rotation.z; ear.userData.sx = sx;
    table.add(ear); ears.push(ear);
  }
  // paw prints on the saucer
  const pawMat = new T.MeshStandardMaterial({ color: tint(meC, 0.1), roughness: 0.6 });
  const pawGeo = new T.SphereGeometry(1, 12, 8);
  const addPaw = (x, z, rot) => {
    const p = new T.Group();
    const part = (px, pz, r) => { const m = new T.Mesh(pawGeo, pawMat); m.scale.set(r, 0.012, r * 1.15); m.position.set(px, 0, pz); p.add(m); };
    part(0, 0.03, 0.065);
    [[-0.07, -0.045], [-0.025, -0.085], [0.025, -0.085], [0.07, -0.045]].forEach(([px, pz]) => part(px, pz, 0.03));
    p.position.set(x, 0.126, z); p.rotation.y = rot; table.add(p);
  };
  addPaw(-0.2, 1.22, 0.3); addPaw(0.15, 1.3, -0.25);
  const coffee = new T.Mesh(new T.CircleGeometry(0.86, 64), new T.MeshStandardMaterial({ map: latteTexture(T), roughness: 0.45 }));
  coffee.rotation.x = -Math.PI / 2; coffee.position.y = 0.12 + 0.98;
  table.add(coffee);

  // steam
  const steamN = 26, steamPos = new Float32Array(steamN * 3), steamSeed = [];
  for (let i = 0; i < steamN; i++) steamSeed.push({ t: Math.random() * 3, x: (Math.random() - 0.5) * 0.6, z: (Math.random() - 0.5) * 0.6 });
  const steamGeo = new T.BufferGeometry();
  steamGeo.setAttribute("position", new T.BufferAttribute(steamPos, 3));
  const steam = new T.Points(steamGeo, new T.PointsMaterial({ size: 0.42, map: softDot(T), transparent: true, opacity: 0.55, depthWrite: false }));
  table.add(steam);

  // floating hearts + macarons
  const hGeo = heartGeo(T);
  const heartColors = [meC, tint(meC, 0.5), youC, tint(youC, 0.45)];
  const floaters = [];
  for (let i = 0; i < 6; i++) {
    const m = new T.Mesh(hGeo, new T.MeshPhysicalMaterial({ color: new T.Color(heartColors[i % heartColors.length]), roughness: 0.2, clearcoat: 1, sheen: 0.5 }));
    m.scale.setScalar(0.42 + Math.random() * 0.2);
    m.userData = { kind: "heart", a: (i / 6) * Math.PI * 2, r: 1.9 + Math.random() * 0.5, h: 0.9 + Math.random() * 1.1, sp: 0.25 + Math.random() * 0.2, bob: Math.random() * 6 };
    table.add(m); floaters.push(m);
  }
  const macColors = [tint(meC, 0.5), tint(youC, 0.45), "#f3e8d6", meC.clone().lerp(youC, 0.5)];
  for (let i = 0; i < 3; i++) {
    const g = new T.Group();
    const shell = new T.MeshStandardMaterial({ color: macColors[i], roughness: 0.6 });
    const top = new T.Mesh(new T.SphereGeometry(0.3, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), shell);
    top.scale.y = 0.55; top.position.y = 0.06;
    const bot = top.clone(); bot.rotation.x = Math.PI; bot.position.y = -0.06;
    const cream = new T.Mesh(new T.CylinderGeometry(0.27, 0.27, 0.1, 32), new T.MeshStandardMaterial({ color: 0xfff7ef, roughness: 0.8 }));
    g.add(top, bot, cream);
    g.userData = { kind: "macaron", a: Math.PI / 3 + (i / 3) * Math.PI * 2, r: 2.35, h: 0.25 + i * 0.35, sp: -0.18, bob: i * 2 };
    table.add(g); floaters.push(g);
  }

  // ── interaction: drag to spin, tap a heart to pop it ──────────────────────
  let spin = 0, spinV = 0.12, dragging = false, lastX = 0, tiltX = 0, tiltY = 0;
  const ray = new T.Raycaster(), ptr = new T.Vector2();
  canvas.addEventListener("pointerdown", (e) => { dragging = true; lastX = e.clientX; canvas.setPointerCapture(e.pointerId); downAt = e.clientX; });
  let downAt = 0;
  canvas.addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect();
    tiltX = (e.clientX - r.left) / r.width - 0.5; tiltY = (e.clientY - r.top) / r.height - 0.5;
    if (!dragging) return;
    spinV = (e.clientX - lastX) * 0.012; spin += spinV; lastX = e.clientX;
  });
  canvas.addEventListener("pointerup", (e) => {
    dragging = false;
    if (Math.abs(e.clientX - downAt) > 6) return;
    const r = canvas.getBoundingClientRect();
    ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ptr, camera);
    const hit = ray.intersectObjects(floaters, true)[0];
    if (hit) {
      let o = hit.object; while (o.parent && !o.userData.kind) o = o.parent;
      o.userData.popped = performance.now();
      burstAt(e.clientX, e.clientY, { kind: o.userData.kind === "heart" ? "heart" : "mix", n: 22, power: 0.9, size: 14 });
      navigator.vibrate?.(12);
    } else {
      cup.userData.sip = performance.now();   // a little wobble, and the ears twitch with a "mew"
      ears.forEach((x) => { x.userData.twitch = performance.now(); });
      mew(host, e.clientX, e.clientY);
      burstAt(e.clientX, e.clientY, { kind: "star", n: 8, power: 0.5, size: 10 });
    }
  });

  // ── render loop, only while on screen ─────────────────────────────────────
  let visible = true, raf = 0, t0 = performance.now(), alive = true;
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start(); });
  io.observe(host);
  const resize = () => {
    const w = host.clientWidth, h = host.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  resize();
  const ro = new ResizeObserver(resize); ro.observe(host);

  function frame(now) {
    // 30 frames a second is plenty for a gently spinning cup, and halves the work
    const nowT = performance.now();
    if (nowT - (frame.last || 0) < 32) { raf = visible && document.visibilityState === "visible" ? requestAnimationFrame(frame) : 0; return; }
    frame.last = nowT;
    if (!alive) return;
    const t = (now - t0) / 1000;
    if (!dragging) { spinV += (0.12 * 0.016 - spinV) * 0.03; spin += spinV; }
    table.rotation.y = spin;
    camera.position.x += (tiltX * 1.2 - camera.position.x) * 0.05;
    camera.position.y += (2.3 - tiltY * 0.8 - camera.position.y) * 0.05;
    camera.lookAt(0, 0.45, 0);
    const sip = cup.userData.sip ? (now - cup.userData.sip) / 1000 : 9;
    const wob = sip < 0.8 ? Math.sin(sip * 22) * 0.06 * (1 - sip / 0.8) : 0;
    for (const m of [cup, band, handle, coffee]) m.rotation.z = (m === handle ? -Math.PI * 0.62 : 0) + wob;
    for (const ear of ears) {   // an ear flicks now and then, and when the cup is tapped
      const tw = ear.userData.twitch ? (now - ear.userData.twitch) / 1000 : 9;
      const idle = Math.sin(t * 0.7 + ear.userData.sx) > 0.985 ? Math.sin(t * 40) * 0.12 : 0;
      ear.rotation.z = ear.userData.rz + (tw < 0.7 ? Math.sin(tw * 26) * 0.28 * (1 - tw / 0.7) : idle);
    }
    for (const f of floaters) {
      const u = f.userData;
      u.a += u.sp * 0.016;
      f.position.set(Math.cos(u.a) * u.r, u.h + Math.sin(t * 1.6 + u.bob) * 0.15, Math.sin(u.a) * u.r);
      f.rotation.y = t * (u.kind === "heart" ? 1.4 : 0.6) + u.bob;
      f.rotation.x = u.kind === "macaron" ? 0.5 : Math.sin(t + u.bob) * 0.25;
      if (u.popped) {   // pop: shrink away, then grow back in a new place
        const p = (now - u.popped) / 1000;
        const s = p < 0.25 ? 1 + p * 2 : p < 0.45 ? Math.max(0.001, 1.5 - (p - 0.25) * 7.5) : p < 2 ? 0.001 : Math.min(1, (p - 2) * 2);
        f.scale.setScalar((u.base ||= f.scale.x) * s);
        if (p > 2.5) { u.popped = 0; u.a = Math.random() * Math.PI * 2; f.scale.setScalar(u.base); }
      }
    }
    for (let i = 0; i < steamN; i++) {
      const s = steamSeed[i];
      s.t += 0.016;
      if (s.t > 3) { s.t = 0; s.x = (Math.random() - 0.5) * 0.6; s.z = (Math.random() - 0.5) * 0.6; }
      steamPos[i * 3] = s.x + Math.sin(s.t * 2 + i) * 0.12 * s.t;
      steamPos[i * 3 + 1] = 1.15 + s.t * 0.55;
      steamPos[i * 3 + 2] = s.z;
    }
    steamGeo.attributes.position.needsUpdate = true;
    steam.material.opacity = 0.5;
    renderer.render(scene, camera);
    raf = visible && document.visibilityState === "visible" ? requestAnimationFrame(frame) : 0;
  }
  function start() { if (!raf && alive) raf = requestAnimationFrame(frame); }
  const onVis = () => document.visibilityState === "visible" && start();
  document.addEventListener("visibilitychange", onVis);
  start();

  return () => {
    alive = false; cancelAnimationFrame(raf); io.disconnect(); ro.disconnect();
    document.removeEventListener("visibilitychange", onVis);
    scene.traverse((o) => { o.geometry?.dispose(); if (o.material) [].concat(o.material).forEach((m) => { m.map?.dispose(); m.dispose(); }); });
    renderer.dispose(); canvas.remove();
  };
}

function fallback(host) {
  const f = document.createElement("div");
  f.className = "fallback";
  f.append(catArt("cup"));
  host.prepend(f);
  return () => f.remove();
}

// a small "mew" bubble where you tapped the cup
function mew(host, x, y) {
  const r = host.getBoundingClientRect();
  const b = document.createElement("span");
  b.className = "cafe-mew"; b.textContent = ["mew!", "nyan~", "purr…", "meow!"][Math.floor(Math.random() * 4)];
  b.style.left = `${x - r.left}px`; b.style.top = `${y - r.top}px`;
  host.append(b);
  setTimeout(() => b.remove(), 1100);
}
