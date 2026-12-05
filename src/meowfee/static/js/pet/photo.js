// pet/photo — "Make my pet from a photo": take or pick a photo of your pet (or any
// animal or toy), and this works out its coat on the phone, with a canvas and no
// outside service: it finds the animal (roughly, weighted to the middle), groups
// its colours and looks at how the markings are laid out (solid, two-tone, tabby
// stripes, spots or tuxedo). You confirm or change the animal, the colours and the
// pattern, and it's saved as a coat of your own (drawn in 2D and 3D).
// If the server has Claude set up, "Ask Claude" also suggests the animal, breed and
// markings: only then is a smaller copy of the photo sent. The photo itself is not
// kept, unless you choose to keep it as your pet's portrait.
import { h, toast, fail, sheet, store, bus } from "../core.js";
import { SPECIES, petSVG, makeCoat } from "../fx/pets.js";
import { upgrade3D } from "../fx/pet3d.js";
import { compressImage } from "../chat/media.js";
import { uploadPicture } from "../app/layout.js";
import { ownedCount, petCall } from "./state.js";
import { api } from "../application/remote.js";

const SIDE = 160;

// ── colour maths ─────────────────────────────────────────────────────────────
const lum = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;
const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const hex = ([r, g, b]) => `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;

/** k-means on [r,g,b] samples (deterministic start: spread over brightness). */
export function kmeans(px, k, rounds = 8) {
  if (!px.length) return { centers: [], label: [], n: [] };
  const sorted = [...px].sort((a, b) => lum(a) - lum(b));
  let cs = Array.from({ length: k }, (_, i) => [...sorted[Math.floor(((i + 0.5) / k) * sorted.length)]]);
  let label = new Array(px.length).fill(0);
  for (let r = 0; r < rounds; r++) {
    const sum = cs.map(() => [0, 0, 0, 0]);
    px.forEach((p, i) => {
      let best = 0, bd = Infinity;
      cs.forEach((c, j) => { const d = dist2(p, c); if (d < bd) { bd = d; best = j; } });
      label[i] = best; const s = sum[best]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    });
    cs = sum.map((s, j) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : cs[j]));
  }
  const n = cs.map((_, j) => label.filter((l) => l === j).length);
  return { centers: cs, label, n };
}

/** Look at a photo (ImageData) and guess the coat: { fur, mark, belly, eye, pattern, box }. */
export function analysePixels({ data, width: W, height: H }) {
  const at = (x, y) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  // 1. the background: colours around the edge
  const ring = [], edge = Math.max(2, Math.round(Math.min(W, H) * 0.08));
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (x < edge || y < edge || x >= W - edge || y >= H - edge) ring.push(at(x, y));
  const bg = kmeans(ring, 3).centers || [];
  // 2. the subject: unlike the background, and nearer the middle counts more
  const mask = new Uint8Array(W * H), cx = W / 2, cy = H / 2;
  let count = 0;
  const pick = (thresh) => {
    count = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const w = Math.exp(-(((x - cx) / (0.42 * W)) ** 2 + ((y - cy) / (0.42 * H)) ** 2));
      const p = at(x, y), d = Math.min(...bg.map((c) => dist2(p, c)));
      const on = w > 0.2 && d * w > thresh;
      mask[y * W + x] = on ? 1 : 0; if (on) count++;
    }
  };
  pick(38 * 38);
  if (count < W * H * 0.06) pick(20 * 20);
  if (count < W * H * 0.06) {   // plain photo, or the animal fills it: take the middle
    count = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const on = ((x - cx) / (0.34 * W)) ** 2 + ((y - cy) / (0.38 * H)) ** 2 < 1; mask[y * W + x] = on ? 1 : 0; if (on) count++; }
  }
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  const px = [], pos = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    px.push(at(x, y)); pos.push([x, y]);
  }
  // 3. its colours
  const km = kmeans(px, 4);
  const groups = km.centers.map((c, j) => ({ c, n: km.n[j], j })).filter((g) => g.n > 0).sort((a, b) => b.n - a.n);
  const total = px.length || 1;
  const fur = groups[0];
  const others = groups.slice(1).filter((g) => g.n / total > 0.08 && dist2(g.c, fur.c) > 45 * 45);
  const mark = others.sort((a, b) => dist2(b.c, fur.c) * b.n - dist2(a.c, fur.c) * a.n)[0] || null;
  const light = groups.filter((g) => g !== fur && g.n / total > 0.08 && lum(g.c) > lum(fur.c) + 40).sort((a, b) => lum(b.c) - lum(a.c))[0] || null;
  // 4. the pattern
  let pattern = "s";
  if (mark) {
    const isMark = new Uint8Array(W * H);
    // nearer the marking colour than the coat colour (so shades of one colour count as one)
    pos.forEach(([x, y], i) => { if (dist2(px[i], mark.c) < dist2(px[i], fur.c)) isMark[y * W + x] = 1; });
    let th = 0, tv = 0, cells = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0 + 1; x <= x1; x++) if (mask[y * W + x] && mask[y * W + x - 1]) { cells++; if (isMark[y * W + x] !== isMark[y * W + x - 1]) th++; }
    for (let x = x0; x <= x1; x++) for (let y = y0 + 1; y <= y1; y++) if (mask[y * W + x] && mask[(y - 1) * W + x]) { if (isMark[y * W + x] !== isMark[(y - 1) * W + x]) tv++; }
    const fh = th / (cells || 1), fv = tv / (cells || 1);
    // pieces of marking (flood fill)
    const seen = new Uint8Array(W * H); let pieces = 0, markN = 0;
    for (let i = 0; i < W * H; i++) if (isMark[i] && !seen[i]) {
      let size = 0; const st = [i]; seen[i] = 1;
      while (st.length) { const q = st.pop(); size++; const x = q % W, y = (q - x) / W;
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) { const n = ny * W + nx; if (nx >= 0 && ny >= 0 && nx < W && ny < H && isMark[n] && !seen[n]) { seen[n] = 1; st.push(n); } } }
      if (size >= 4) { pieces++; markN += size; }
    }
    const avgPiece = markN / (pieces || 1);
    // tuxedo: a dark coat with a light patch low in the middle (chest and face)
    let lightLow = false;
    if (light) { let sy = 0, m = 0; pos.forEach(([, y], i) => { if (dist2(px[i], light.c) < dist2(px[i], fur.c)) { sy += y; m++; } }); lightLow = m && sy / m > (y0 + y1) / 2 - (y1 - y0) * 0.05; }
    if (lum(fur.c) < 80 && light && lum(light.c) > 170 && lightLow && light.n / total < 0.5) pattern = "x";
    else {
      // edge per marking pixel: big blobs have little edge (two-tone), stripes and spots a lot;
      // stripes run one way (edges mostly across them), spots are many small round pieces
      const edgy = (th + tv) / (markN || 1), across = Math.max(fh, fv) / Math.max(0.0005, Math.min(fh, fv));
      pattern = edgy < 0.14 ? "t" : pieces >= 8 && across < 1.8 && avgPiece < total * 0.03 ? "d" : "b";
    }
  }
  const markC = mark ? mark.c : fur.c;
  const bellyC = pattern === "x" ? light.c : light && light !== mark ? light.c : fur.c;
  return {
    pattern, fur: hex(fur.c), mark: hex(markC), belly: hex(bellyC),
    eye: lum(fur.c) < 90 ? "#9ee07a" : "#4a2a35",
    box: { x: x0 / W, y: y0 / H, w: (x1 - x0) / W, h: (y1 - y0) / H },
  };
}

async function readPhoto(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(8, Math.round(bmp.width * k)); c.height = Math.max(8, Math.round(bmp.height * k));
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return { canvas: c, image: g.getImageData(0, 0, c.width, c.height) };
}

const PATTERNS = [["s", "Solid"], ["t", "Two-tone"], ["b", "Tabby stripes"], ["d", "Spots"], ["x", "Tuxedo"]];
const AI_PATTERN = { solid: "s", "two-tone": "t", tabby: "b", spots: "d", tuxedo: "x" };

/** Open the photo maker. `onSaved(looks)` runs after the new look is saved. */
export function photoMaker({ species, name, onSaved }) {
  sheet("Make my pet from a photo", (close) => {
    const st = { species, file: null, coat: null, keep: false, ai: null };
    const take = h("input", { type: "file", accept: "image/*", capture: "environment", hidden: true });
    const pickF = h("input", { type: "file", accept: "image/*", hidden: true });
    const body = h("div.stack");
    const intro = h("div.stack",
      h("p.muted", h("small", "A clear photo with your pet in the middle works best. It's read on this phone: nothing is uploaded unless you ask Claude or keep it as a portrait.")),
      h("div.grid2",
        h("button.btn", { type: "button", onclick: () => take.click() }, "Take a photo"),
        h("button.btn.ghost", { type: "button", onclick: () => pickF.click() }, "Choose a photo")));
    for (const inp of [take, pickF]) inp.addEventListener("change", () => { const f = inp.files?.[0]; inp.value = ""; if (f) load(f); });
    let aiOn = null;
    api("/api/vision").then((r) => { aiOn = !!r.enabled; if (st.coat) draw(); }).catch(() => { aiOn = false; });

    async function load(file) {
      try {
        const { canvas, image } = await readPhoto(file);
        const a = analysePixels(image);
        st.file = file; st.coat = a; st.ai = null; st.thumb = canvas;
        draw();
      } catch (e) { fail(e.message ? e : new Error("Couldn't read that photo")); }
    }
    async function askClaude(btn) {
      btn.disabled = true; btn.textContent = "Asking Claude…";
      try {
        const blob = await compressImage(st.file, 1280, 0.85);
        const r = await api("/api/pet/photo", { method: "POST", raw: blob, type: "image/jpeg", label: "Pet photo" });
        st.ai = r;
        if (!r.is_animal) toast("Claude couldn't see an animal in that photo");
        if (r.species && SPECIES[r.species]) st.species = r.species;
        if (r.pattern && AI_PATTERN[r.pattern]) st.coat.pattern = AI_PATTERN[r.pattern];
        if (r.colours?.[0]) st.coat.fur = r.colours[0];
        if (r.colours?.[1]) st.coat.mark = r.colours[1];
        if (r.colours?.[2]) st.coat.belly = r.colours[2];
        if (r.eye) st.coat.eye = r.eye;
      } catch (e) { fail(e); }
      draw();
    }
    const coatKey = () => makeCoat(st.coat);
    function draw() {
      if (!st.coat) { body.replaceChildren(intro); return; }
      const c = st.coat;
      // the photo, with the part read as your pet outlined
      const thumb = h("div.pp-thumb");
      const shot = st.thumb; shot.className = "pp-shot";
      const box = h("i.pp-box", { style: { left: `${c.box.x * 100}%`, top: `${c.box.y * 100}%`, width: `${c.box.w * 100}%`, height: `${c.box.h * 100}%` } });
      thumb.append(shot, box);
      const preview = h("div.pet-preview.pp-preview");
      preview.innerHTML = petSVG(st.species, coatKey(), "none", "none");
      upgrade3D(preview, { species: st.species, coat: coatKey(), acc: "none", outfit: "none" }, { spin: true });
      const colour = (k, label) => {
        const i = h("input", { type: "color", value: c[k], "aria-label": label });
        i.addEventListener("change", () => { c[k] = i.value; draw(); });
        return h("label.pp-swatch", i, h("small", label));
      };
      const owned = Object.entries(SPECIES).filter(([k]) => ownedCount(k, "species"));
      const locked = Object.entries(SPECIES).filter(([k]) => !ownedCount(k, "species"));
      const aiBox = aiOn === null ? null : aiOn
        ? h("div.card.pp-ai", st.ai
          ? h("small", h("b", "Claude's guess: "), [SPECIES[st.ai.species]?.name || "an animal", st.ai.breed, st.ai.markings].filter(Boolean).join(" · "))
          : [h("small.muted", "Not sure? Claude can suggest the animal, breed and markings. A smaller copy of this photo is sent for that, and not kept."),
            h("button.btn.small.ghost", { type: "button", onclick: (e) => askClaude(e.currentTarget) }, "Ask Claude")])
        : h("small.muted", "AI suggestions aren't set up on this server: the colours above were worked out on your phone.");
      body.replaceChildren(
        h("div.pp-row", thumb, preview),
        h("div.field", h("span", "Animal"), h("div.chips", owned.map(([k, x]) => h("button.chip" + (st.species === k ? ".on" : ""), { type: "button", onclick: () => { st.species = k; draw(); } }, `${x.icon} ${x.name}`)),
          locked.length ? h("small.muted", ` 🔒 ${locked.map(([, x]) => x.name).join(", ")}: in the shop`) : null)),
        h("div.field", h("span", "Pattern"), h("div.chips", PATTERNS.map(([k, l]) => h("button.chip" + (c.pattern === k ? ".on" : ""), { type: "button", onclick: () => { c.pattern = k; draw(); } }, l)))),
        h("div.field", h("span", "Colours"), h("div.pp-swatches", colour("fur", "Coat"), c.pattern !== "s" && c.pattern !== "x" ? colour("mark", "Markings") : null, colour("belly", c.pattern === "x" ? "Chest" : "Tummy"), colour("eye", "Eyes"))),
        aiBox,
        h("label.row.pp-keep", h("input", { type: "checkbox", checked: st.keep, onchange: (e) => (st.keep = e.target.checked) }), h("small", ` Keep this photo as ${name}'s portrait (otherwise it's forgotten)`)),
        h("div.grid2",
          h("button.btn.ghost", { type: "button", onclick: () => { st.coat = null; draw(); } }, "Another photo"),
          h("button.btn", { type: "button", onclick: save }, "Save this look")));
    }
    async function save() {
      const coat = coatKey();
      const r = await petCall("looks", { species: st.species, coat });
      if (!r) return;
      store.me.profile = { ...store.me.profile, cat_species: st.species, cat_coat: coat };
      if (st.keep && st.file) {
        try { await uploadPicture("pet_photo", st.file); } catch (e) { fail(e); }
      }
      st.file = null;   // let the photo go
      bus.emit("profile");
      toast(`${name} has a new look from your photo 📷`);
      close(); onSaved?.(r);
    }
    draw();
    return h("div", take, pickF, body);
  });
}
