// fx/cafe3d — the 3D café table on Home: a latte with heart latte-art, steam,
// glossy hearts and macarons floating around. Drag to spin, tap a heart to pop it.
// Renders only while visible; falls back to an emoji cup without WebGL.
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
  // heart latte art
  g.fillStyle = "#fff4ea";
  g.beginPath();
  g.moveTo(128, 190);
  g.bezierCurveTo(60, 140, 60, 80, 100, 78);
  g.bezierCurveTo(118, 77, 128, 92, 128, 104);
  g.bezierCurveTo(128, 92, 138, 77, 156, 78);
  g.bezierCurveTo(196, 80, 196, 140, 128, 190);
  g.fill();
  g.strokeStyle = "rgba(168,103,63,.55)"; g.lineWidth = 5;
  g.beginPath(); g.moveTo(128, 95); g.lineTo(128, 186); g.stroke();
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
  scene.add(new T.HemisphereLight(0xffffff, 0xffc4d6, 1.6));
  const sun = new T.DirectionalLight(0xffffff, 2.2);
  sun.position.set(3, 5, 4);
  scene.add(sun);
  const rim = new T.PointLight(new T.Color(css("--me") || "#f0679a"), 6, 12);
  rim.position.set(-3, 2, -2);
  scene.add(rim);

  const table = new T.Group();
  scene.add(table);
  const porcelain = new T.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08 });
  const pinkGlaze = new T.MeshPhysicalMaterial({ color: new T.Color(css("--me") || "#f0679a"), roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 });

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
  const heartColors = [css("--me") || "#f0679a", "#ffb3c8", css("--you") || "#e8a25e", "#ff8fb1"];
  const floaters = [];
  for (let i = 0; i < 6; i++) {
    const m = new T.Mesh(hGeo, new T.MeshPhysicalMaterial({ color: new T.Color(heartColors[i % heartColors.length]), roughness: 0.2, clearcoat: 1, sheen: 0.5 }));
    m.scale.setScalar(0.42 + Math.random() * 0.2);
    m.userData = { kind: "heart", a: (i / 6) * Math.PI * 2, r: 1.9 + Math.random() * 0.5, h: 0.9 + Math.random() * 1.1, sp: 0.25 + Math.random() * 0.2, bob: Math.random() * 6 };
    table.add(m); floaters.push(m);
  }
  const macColors = ["#ffc1d3", "#c9e7c3", "#ffe0a3", "#d9c8f2"];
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
      cup.userData.sip = performance.now();   // a little wobble when you tap the cup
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
  f.className = "fallback"; f.textContent = "☕";
  host.prepend(f);
  return () => f.remove();
}
