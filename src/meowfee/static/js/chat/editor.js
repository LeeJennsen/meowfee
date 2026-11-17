// chat/editor — full-screen doodle + draw-on-photo editor.
//   openEditor({ image, title }) → Promise<Blob|null>
// Model: a document (photo or blank paper) + strokes (drawn on their own layer, so the eraser
// never touches the photo) + floating items (text / emoji stickers). Every change is a snapshot
// on an undo stack. The DOM never receives user text via innerHTML.

const PALETTE = [
  ["#ffffff", "White"], ["#1d1418", "Black"], ["#f0679a", "Pink"], ["#e8a25e", "Caramel"], ["#8cc9a0", "Matcha"],
  ["#7cc4f0", "Sky"], ["#e0466b", "Cherry"], ["#ffd166", "Lemon"], ["#b28ee0", "Lavender"], ["#5b2c3f", "Berry"],
];
const PAPERS = [["white", "#ffffff", "White paper"], ["pink", "#ffe8ef", "Pink paper"], ["dark", "#2a1c22", "Dark paper"]];
const STICKERS = ["❤️", "💕", "😘", "🥰", "😂", "🥺", "✨", "🌸", "🍓", "🎀", "🔥", "⭐", "👑", "🐱", "💋", "👍"];
const EMOJI_FONT = `"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
const MAX_EDGE = 2048, BLANK = 1080, HISTORY = 60;

const ICONS = {
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 000 11H13"/>',
  pen: '<path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19z"/><path d="M14.5 6.5l3 3"/>',
  hl: '<path d="M9 15l-4 4h5l2-2"/><path d="M9 15l7.5-10.5a2 2 0 013 2.2L13 18z"/><path d="M8 21h12" opacity=".5"/>',
  eraser: '<path d="M8 20h12"/><path d="M5.5 15.5l9-9a2 2 0 012.8 0l2.2 2.2a2 2 0 010 2.8L12 19H9z"/><path d="M9.5 11.5l5 5"/>',
  text: '<path d="M5 6V4h14v2"/><path d="M12 4v16"/><path d="M9 20h6"/>',
  sticker: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 007 0"/><path d="M9 9.5h.01M15 9.5h.01" stroke-width="2.6"/>',
  rotate: '<path d="M20 12a8 8 0 11-2.3-5.7"/><path d="M20 4v5h-5"/>',
  crop: '<path d="M6 2v16h16"/><path d="M2 6h16v16"/>',
  clear: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
  send: '<path d="M4 12l16-8-6 16-3-7z"/><path d="M11 13l9-9"/>',
};

// ── tiny DOM helpers (no innerHTML for anything user-supplied) ──────────────
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "style") for (const [sk, sv] of Object.entries(v)) n.style.setProperty(sk, sv);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c);
  return n;
}
function icon(name) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.setAttribute("focusable", "false");
  s.innerHTML = ICONS[name]; // constant markup only
  return s;
}
const canvas = (w = 1, h = 1) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
let uid = 0;

function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

async function loadBitmap(blob) {
  try { return await createImageBitmap(blob, { imageOrientation: "from-image" }); } catch {}
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 0); }
}

// ── stroke + item painting (document coordinates) ───────────────────────────
function tracePath(c, pts) {
  c.beginPath();
  c.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 1) { c.lineTo(pts[0][0] + 0.01, pts[0][1]); return; }
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i], [nx, ny] = pts[i + 1];
    c.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  const l = pts[pts.length - 1];
  c.lineTo(l[0], l[1]);
}

function drawStroke(c, s) {
  const pts = s.pts;
  if (!pts.length) return;
  c.save();
  c.lineCap = "round"; c.lineJoin = "round";
  if (s.tool === "eraser") {
    c.globalCompositeOperation = "destination-out";
    c.strokeStyle = "#000"; c.lineWidth = s.size * 2;
    tracePath(c, pts); c.stroke();
  } else if (s.tool === "hl") {
    c.globalAlpha = 0.42; c.strokeStyle = s.color; c.lineWidth = s.size * 2.6; c.lineCap = "butt";
    if (pts.length === 1) c.lineCap = "round";
    tracePath(c, pts); c.stroke();
  } else {
    c.strokeStyle = s.color; c.fillStyle = s.color;
    if (pts.length < 3) { c.lineWidth = pts[0][2]; tracePath(c, pts); c.stroke(); c.restore(); return; }
    // variable width: each smoothed segment stroked separately (opaque, so joins are seamless)
    let px = pts[0][0], py = pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      const [x, y, w] = pts[i];
      c.beginPath(); c.moveTo(px, py); c.lineWidth = w;
      if (i < pts.length - 1) {
        const mx = (x + pts[i + 1][0]) / 2, my = (y + pts[i + 1][1]) / 2;
        c.quadraticCurveTo(x, y, mx, my); px = mx; py = my;
      } else { c.lineTo(x, y); px = x; py = y; }
      c.stroke();
    }
  }
  c.restore();
}

let FONT_FAMILY = `"Mochiy Pop One","M PLUS Rounded 1c",ui-rounded,sans-serif`;
const fontFor = (it) => (it.type === "text" ? `${Math.round(it.size)}px ${FONT_FAMILY}` : `${Math.round(it.size)}px ${EMOJI_FONT}`);
const measureCtx = canvas().getContext("2d");
function measureItem(it) {
  measureCtx.font = fontFor(it);
  if (it.type === "text") return { w: measureCtx.measureText(it.text).width + it.size * 0.7, h: it.size * 1.55 };
  const w = Math.max(measureCtx.measureText(it.text).width, it.size) * 1.2;
  return { w, h: it.size * 1.3 };
}
function drawItem(c, it) {
  c.font = fontFor(it); c.textAlign = "center"; c.textBaseline = "middle";
  if (it.type === "text") {
    const light = luminance(it.color) > 0.62;
    c.lineJoin = "round"; c.miterLimit = 2;
    c.strokeStyle = light ? "rgba(42,28,34,.9)" : "#ffffff";
    c.lineWidth = it.size * 0.2;
    c.strokeText(it.text, 0, it.size * 0.04);
    c.fillStyle = it.color; c.fillText(it.text, 0, it.size * 0.04);
  } else {
    c.fillText(it.text, 0, it.size * 0.06);
  }
}

// paper backgrounds are cached per (bg, w, h)
const paperCache = new Map();
function paperCanvas(bg, w, h) {
  const key = `${bg}:${w}x${h}`;
  if (paperCache.has(key)) return paperCache.get(key);
  const c = canvas(w, h), x = c.getContext("2d");
  const [, color] = PAPERS.find((p) => p[0] === bg) || PAPERS[0];
  x.fillStyle = color; x.fillRect(0, 0, w, h);
  if (bg === "pink") {
    const step = Math.round(Math.max(w, h) / 30);
    x.fillStyle = "#f7cfdc";
    for (let yy = step / 2; yy < h; yy += step) for (let xx = step / 2; xx < w; xx += step) { x.beginPath(); x.arc(xx, yy, step * 0.07, 0, Math.PI * 2); x.fill(); }
  }
  if (paperCache.size > 6) paperCache.clear();
  paperCache.set(key, c);
  return c;
}

function rotateCanvas(src) {
  const c = canvas(src.height, src.width), x = c.getContext("2d");
  x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(src, 0, 0);
  return c;
}

// ── the editor ──────────────────────────────────────────────────────────────
export function openEditor({ image = null, title = "Doodle" } = {}) {
  return new Promise((resolve) => { start(image, title, resolve); });
}

async function start(image, title, resolve) {
  const photo = !!image;
  let base = null, w = BLANK, h = BLANK;
  if (photo) {
    let bmp;
    try { bmp = await loadBitmap(image); } catch (err) { console.warn("Meowfee editor: could not read image", err); resolve(null); return; }
    const nw = bmp.width || bmp.naturalWidth, nh = bmp.height || bmp.naturalHeight;
    const k = Math.min(1, MAX_EDGE / Math.max(nw, nh));
    w = Math.max(1, Math.round(nw * k)); h = Math.max(1, Math.round(nh * k));
    base = canvas(w, h);
    const bx = base.getContext("2d");
    bx.fillStyle = "#fff"; bx.fillRect(0, 0, w, h);
    bx.imageSmoothingQuality = "high"; bx.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
  }
  try {
    const fam = getComputedStyle(document.documentElement).getPropertyValue("--display").trim();
    if (fam) FONT_FAMILY = fam;
  } catch {}

  // state ---------------------------------------------------------------------
  let doc = { base, w, h, bg: "white", square: false, strokes: [], items: [] };
  const snap = (d) => ({ ...d, strokes: d.strokes.slice(), items: d.items.map((i) => ({ ...i })) });
  let history = [snap(doc)], hi = 0;
  let tool = "pen", color = photo ? "#f0679a" : "#5b2c3f", brush = 6;
  let selected = null;          // item id
  let cur = null;               // stroke in progress
  let scale = 1, dpr = 1, dw = 1, dh = 1, crop = { x: 0, y: 0, w, h };
  let busy = false, closed = false, rq = 0;

  const L = canvas(w, h), Lx = L.getContext("2d");   // committed strokes (doc resolution)
  const I = canvas(), Ix = I.getContext("2d");        // live ink composite (display resolution)

  // DOM -----------------------------------------------------------------------
  const D = el("canvas", { class: "ved-canvas", "aria-hidden": "true" });
  const Dx = D.getContext("2d");
  const itemsLayer = el("div", { class: "ved-items" });
  const wrap = el("div", { class: "ved-wrap" }, D, itemsLayer);
  const stage = el("div", { class: "ved-stage", role: "application", "aria-label": "Drawing area" }, wrap);

  const btn = (name, label, onclick, extra = {}) => el("button", { type: "button", class: "ved-ibtn", "aria-label": label, title: label, onclick, ...extra }, icon(name));
  const undoBtn = btn("undo", "Undo", () => undo());
  const redoBtn = btn("redo", "Redo", () => redo());
  const doneBtn = el("button", { type: "button", class: "btn small ved-done", "aria-label": "Done, send", onclick: () => finish() }, icon("send"), el("span", {}, "Send"));
  const top = el("div", { class: "ved-top" },
    btn("close", "Cancel", () => close(null)),
    el("div", { class: "ved-title", id: `ved-title-${++uid}` }, String(title)),
    el("div", { class: "ved-hist" }, undoBtn, redoBtn),
    doneBtn);

  const toolBtns = {};
  const toolBtn = (id, name, label) => (toolBtns[id] = btn(name, label, () => setTool(id), { "aria-pressed": "false", "data-tool": id }));
  const swatches = PALETTE.map(([hex, name]) => el("button", {
    type: "button", class: "ved-swatch", "aria-label": `${name} colour`, title: name, "aria-pressed": "false", style: { "--c": hex },
    onpointerdown: (e) => e.preventDefault(), // keep the text input focused while choosing a colour
    onclick: () => setColor(hex),
  }));
  const palette = el("div", { class: "ved-palette", role: "group", "aria-label": "Colour" }, swatches);
  const stickerRow = el("div", { class: "ved-stickers", role: "group", "aria-label": "Stickers", hidden: true },
    STICKERS.map((e) => el("button", { type: "button", class: "ved-sticker", "aria-label": `Add ${e} sticker`, onclick: () => addSticker(e) }, e)));
  const sizeDot = el("span", { class: "ved-dot", "aria-hidden": "true" });
  const slider = el("input", { type: "range", class: "ved-range", min: "2", max: "40", step: "1", value: String(brush), "aria-label": "Brush size" });
  const paperBtns = PAPERS.map(([id, hex, name]) => el("button", {
    type: "button", class: "ved-paper", "aria-label": name, title: name, "aria-pressed": "false", style: { "--c": hex }, onclick: () => setPaper(id),
  }));
  const sizeRow = el("div", { class: "ved-sizerow" }, sizeDot, slider,
    photo ? null : el("div", { class: "ved-papers", role: "group", "aria-label": "Paper" }, paperBtns));
  const tools = el("div", { class: "ved-tools", role: "toolbar", "aria-label": "Tools" },
    toolBtn("pen", "pen", "Pen"), toolBtn("hl", "hl", "Highlighter"), toolBtn("eraser", "eraser", "Eraser"),
    toolBtn("text", "text", "Text"), toolBtn("sticker", "sticker", "Stickers"),
    el("span", { class: "ved-sep", "aria-hidden": "true" }),
    btn("rotate", "Rotate 90°", () => rotate()),
    photo ? (toolBtns.crop = btn("crop", "Crop to square", () => toggleCrop(), { "aria-pressed": "false" })) : null,
    btn("clear", "Clear drawing", () => clearAll()));
  const panel = el("div", { class: "ved-panel" }, el("div", { class: "ved-ctx" }, palette, stickerRow), sizeRow, tools);

  // text entry sheet
  const textInput = el("input", { type: "text", class: "ved-text-input", maxlength: "120", enterkeyhint: "done", autocomplete: "off", placeholder: "Type something sweet…", "aria-label": "Text" });
  const textSheet = el("div", { class: "ved-textsheet", hidden: true }, textInput,
    el("div", { class: "ved-text-hint" }, "Enter to place · tap a colour to change it"));

  const root = el("div", { class: "ved", role: "dialog", "aria-modal": "true", "aria-labelledby": top.children[1].id, tabindex: "-1", "data-tool": tool },
    top, stage, panel, textSheet);

  const prevFocus = document.activeElement;
  const prevOverflow = document.documentElement.style.overflow;
  document.documentElement.style.overflow = "hidden";
  document.body.append(root);

  // back button closes the editor
  let pushed = false;
  try { history_push(); } catch {}
  function history_push() { window.history.pushState({ ...(window.history.state || {}), vedEditor: true }, ""); pushed = true; }
  const onPop = () => { pushed = false; close(null); };
  window.addEventListener("popstate", onPop);

  // geometry -------------------------------------------------------------------
  function layout() {
    crop = doc.square ? { x: (doc.w - Math.min(doc.w, doc.h)) / 2, y: (doc.h - Math.min(doc.w, doc.h)) / 2, w: Math.min(doc.w, doc.h), h: Math.min(doc.w, doc.h) } : { x: 0, y: 0, w: doc.w, h: doc.h };
    const pad = 12, sw = Math.max(40, stage.clientWidth - pad * 2), sh = Math.max(40, stage.clientHeight - pad * 2);
    scale = Math.min(sw / crop.w, sh / crop.h);
    dw = Math.max(1, Math.round(crop.w * scale)); dh = Math.max(1, Math.round(crop.h * scale));
    scale = dw / crop.w;
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    Object.assign(wrap.style, { width: `${dw}px`, height: `${dh}px` });
    D.width = I.width = Math.round(dw * dpr); D.height = I.height = Math.round(dh * dpr);
    D.style.width = `${dw}px`; D.style.height = `${dh}px`;
    renderItems(); render();
    updateDot();
  }
  const unit = () => Math.max(crop.w, crop.h) / 360; // brush/text sizes scale with the document
  const toDoc = (cx, cy) => { const r = wrap.getBoundingClientRect(); return { x: crop.x + (cx - r.left) / scale, y: crop.y + (cy - r.top) / scale }; };

  // rendering ------------------------------------------------------------------
  function requestRender() { if (!rq) rq = requestAnimationFrame(() => { rq = 0; render(); }); }
  function docTransform(c) { c.setTransform(dpr * scale, 0, 0, dpr * scale, -crop.x * dpr * scale, -crop.y * dpr * scale); }
  function render() {
    if (closed) return;
    Dx.setTransform(1, 0, 0, 1, 0, 0); Dx.clearRect(0, 0, D.width, D.height);
    Dx.imageSmoothingQuality = "high";
    docTransform(Dx);
    Dx.drawImage(doc.base || paperCanvas(doc.bg, doc.w, doc.h), 0, 0);
    if (cur) {
      Ix.setTransform(1, 0, 0, 1, 0, 0); Ix.clearRect(0, 0, I.width, I.height);
      docTransform(Ix); Ix.drawImage(L, 0, 0); drawStroke(Ix, cur);
      Dx.setTransform(1, 0, 0, 1, 0, 0); Dx.drawImage(I, 0, 0);
    } else Dx.drawImage(L, 0, 0);
  }
  function renderStrokes() {
    if (L.width !== doc.w || L.height !== doc.h) { L.width = doc.w; L.height = doc.h; } else Lx.clearRect(0, 0, L.width, L.height);
    for (const s of doc.strokes) drawStroke(Lx, s);
  }

  // items as DOM (each paints itself on a little canvas so it matches the export exactly)
  const itemEls = new Map();
  function renderItems() {
    const ids = new Set(doc.items.map((i) => i.id));
    for (const [id, n] of itemEls) if (!ids.has(id)) { n.remove(); itemEls.delete(id); }
    for (const it of doc.items) paintItemEl(it);
  }
  function paintItemEl(it) {
    let n = itemEls.get(it.id);
    if (!n) {
      const del = el("button", { type: "button", class: "ved-item-del", "aria-label": "Remove", onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); removeItem(it.id); } }, icon("close"));
      n = el("div", { class: "ved-item", "data-id": it.id, role: "img" }, el("canvas"), del);
      itemEls.set(it.id, n); itemsLayer.append(n);
    }
    n.setAttribute("aria-label", it.type === "text" ? `Text: ${it.text}` : `Sticker ${it.text}`);
    const key = `${it.text}|${it.color}|${it.size}|${scale}|${dpr}`;
    if (n._key !== key) {
      n._key = key;
      const m = measureItem(it), c = n.firstChild;
      c.width = Math.max(1, Math.ceil(m.w * scale * dpr)); c.height = Math.max(1, Math.ceil(m.h * scale * dpr));
      c.style.width = `${m.w * scale}px`; c.style.height = `${m.h * scale}px`;
      const x = c.getContext("2d");
      x.setTransform(scale * dpr, 0, 0, scale * dpr, c.width / 2, c.height / 2);
      drawItem(x, it);
    }
    n.style.transform = `translate(${(it.x - crop.x) * scale}px, ${(it.y - crop.y) * scale}px) translate(-50%, -50%) rotate(${it.rot}rad)`;
    n.classList.toggle("sel", it.id === selected);
    n.hidden = !!it.editing;
  }
  const findItem = (id) => doc.items.find((i) => i.id === id);

  // history --------------------------------------------------------------------
  function commit() {
    history = history.slice(0, hi + 1);
    history.push(snap(doc)); if (history.length > HISTORY) history.shift();
    hi = history.length - 1; syncButtons();
  }
  function restore(s) {
    const resized = s.w !== doc.w || s.h !== doc.h || s.square !== doc.square;
    doc = snap(s);
    if (selected && !findItem(selected)) selected = null;
    renderStrokes();
    if (resized) layout(); else { renderItems(); render(); }
    syncButtons();
  }
  function undo() { if (cur || hi <= 0) return; hi--; restore(history[hi]); }
  function redo() { if (cur || hi >= history.length - 1) return; hi++; restore(history[hi]); }

  function syncButtons() {
    undoBtn.disabled = hi <= 0; redoBtn.disabled = hi >= history.length - 1;
    root.dataset.tool = tool;
    for (const [id, b] of Object.entries(toolBtns)) if (id !== "crop") b.setAttribute("aria-pressed", String(id === tool));
    if (toolBtns.crop) { toolBtns.crop.setAttribute("aria-pressed", String(doc.square)); toolBtns.crop.setAttribute("aria-label", doc.square ? "Show original shape" : "Crop to square"); toolBtns.crop.title = toolBtns.crop.getAttribute("aria-label"); }
    swatches.forEach((s, i) => s.setAttribute("aria-pressed", String(PALETTE[i][0] === color)));
    paperBtns.forEach((b, i) => b.setAttribute("aria-pressed", String(PAPERS[i][0] === doc.bg)));
    const isSticker = tool === "sticker";
    palette.hidden = isSticker; stickerRow.hidden = !isSticker;
    const sel = selected && findItem(selected);
    slider.setAttribute("aria-label", sel ? (sel.type === "text" ? "Text size" : "Sticker size") : "Brush size");
    if (sel) slider.value = String(clamp(Math.round(sel.size / unit() / 3), 2, 40));
    else slider.value = String(brush);
    sizeRow.classList.toggle("for-item", !!sel);
    updateDot();
  }
  function updateDot() {
    const sel = selected && findItem(selected);
    const px = sel ? 22 : clamp(brush * (tool === "hl" ? 2.6 : 2) * unit() * scale, 3, 34);
    sizeDot.style.setProperty("--s", `${px}px`);
    sizeDot.style.setProperty("--c", tool === "eraser" ? "#ffffff" : color);
    sizeDot.classList.toggle("is-eraser", tool === "eraser" && !sel);
    sizeDot.classList.toggle("is-item", !!sel);
    sizeDot.textContent = sel ? (sel.type === "text" ? "A" : sel.text) : "";
  }

  // tools ----------------------------------------------------------------------
  function setTool(t) {
    tool = t;
    if (!(t === "text" || t === "sticker")) select(null);
    syncButtons();
  }
  function setColor(hex) {
    color = hex;
    if (!textSheet.hidden) textInput.style.color = hex, textInput.style.setProperty("--outline", luminance(hex) > 0.62 ? "rgba(42,28,34,.9)" : "#fff");
    const sel = selected && findItem(selected);
    if (sel && sel.type === "text" && sel.color !== hex && textSheet.hidden) { sel.color = hex; paintItemEl(sel); commit(); }
    if (tool === "eraser" || tool === "sticker") tool = "pen";
    syncButtons();
  }
  function setPaper(id) { if (doc.bg === id) return; doc.bg = id; render(); commit(); }
  function select(id) {
    selected = id;
    for (const it of doc.items) itemEls.get(it.id)?.classList.toggle("sel", it.id === id);
    syncButtons();
  }
  function removeItem(id) {
    doc.items = doc.items.filter((i) => i.id !== id);
    if (selected === id) selected = null;
    renderItems(); commit();
  }
  function addSticker(e) {
    const it = { id: `i${++uid}`, type: "sticker", text: e, color: "", x: crop.x + crop.w / 2 + (Math.random() - 0.5) * crop.w * 0.2, y: crop.y + crop.h / 2 + (Math.random() - 0.5) * crop.h * 0.2, size: unit() * 72, rot: (Math.random() - 0.5) * 0.4 };
    doc.items.push(it); selected = it.id; paintItemEl(it); select(it.id); commit();
  }
  function rotate() {
    if (cur) return;
    const H0 = doc.h;
    const mapP = (x, y) => [H0 - y, x];
    doc.strokes = doc.strokes.map((s) => ({ ...s, pts: s.pts.map(([x, y, pw]) => [...mapP(x, y), pw]) }));
    doc.items = doc.items.map((i) => { const [x, y] = mapP(i.x, i.y); return { ...i, x, y, rot: i.rot + Math.PI / 2 }; });
    if (doc.base) doc.base = rotateCanvas(doc.base);
    [doc.w, doc.h] = [doc.h, doc.w];
    renderStrokes(); layout(); commit();
  }
  function toggleCrop() { doc.square = !doc.square; layout(); commit(); }
  function clearAll() {
    if (!doc.strokes.length && !doc.items.length) return;
    doc.strokes = []; doc.items = []; selected = null;
    renderStrokes(); renderItems(); render(); commit();
  }

  slider.addEventListener("input", () => {
    const v = +slider.value, sel = selected && findItem(selected);
    if (sel) { sel.size = v * 3 * unit(); paintItemEl(sel); } else brush = v;
    updateDot();
  });
  slider.addEventListener("change", () => { if (selected) commit(); });

  // text entry -----------------------------------------------------------------
  let editing = null; // { item, isNew }
  function openText(item, isNew) {
    editing = { item, isNew };
    item.editing = true; paintItemEl(item);
    color = item.color; syncButtons();
    textInput.value = item.text;
    textInput.style.color = item.color;
    textInput.style.setProperty("--outline", luminance(item.color) > 0.62 ? "rgba(42,28,34,.9)" : "#fff");
    textSheet.hidden = false; root.classList.add("ved-typing");
    textInput.focus({ preventScroll: true });
    if (!isNew) textInput.select();
  }
  function closeText(save) {
    if (!editing) return;
    const { item, isNew } = editing; editing = null;
    textSheet.hidden = true; root.classList.remove("ved-typing");
    const txt = textInput.value.replace(/\s+/g, " ").trim();
    delete item.editing;
    if (save && txt) {
      const changed = isNew || txt !== item.text || color !== item.color;
      item.text = txt; item.color = color;
      if (isNew) doc.items.push(item);
      paintItemEl(item); select(item.id);
      if (changed) commit();
    } else if (isNew) { itemEls.get(item.id)?.remove(); itemEls.delete(item.id); }
    else paintItemEl(item);
    root.focus({ preventScroll: true });
  }
  textInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); closeText(true); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeText(false); }
  });
  textInput.addEventListener("blur", () => setTimeout(() => { if (editing && document.activeElement !== textInput) closeText(true); }, 120));
  textSheet.addEventListener("pointerdown", (e) => { if (e.target === textSheet) { e.preventDefault(); closeText(true); } });

  // pointers -------------------------------------------------------------------
  const pointers = new Map();
  let mode = null, gesture = null;
  stage.addEventListener("pointerdown", (e) => {
    if (busy || editing || (e.button && e.pointerType === "mouse")) return;
    try { stage.setPointerCapture(e.pointerId); } catch {}
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (mode === "draw") {
      // a second finger: keep a real stroke, drop an accidental smudge, then ignore until all lift
      if (cur && (performance.now() - cur.t0 < 220 || cur.pts.length < 6)) cur = null; else endStroke();
      cur = null; mode = "ignore"; render(); return;
    }
    if (mode === "item") { if (pointers.size === 2) beginPinch(); return; }
    if (mode) return;
    const itemEl = e.target.closest?.(".ved-item");
    const interactive = tool === "text" || tool === "sticker";
    if (itemEl && interactive) {
      const it = findItem(itemEl.dataset.id);
      if (!it) return;
      const wasSel = selected === it.id;
      select(it.id);
      mode = "item";
      gesture = { id: it.id, before: { x: it.x, y: it.y, size: it.size, rot: it.rot }, start: { x: e.clientX, y: e.clientY }, moved: false, wasSel };
      return;
    }
    if (tool === "pen" || tool === "hl" || tool === "eraser") {
      mode = "draw"; beginStroke(e); return;
    }
    mode = "tap"; gesture = { start: { x: e.clientX, y: e.clientY } };
  });
  stage.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (mode === "draw" && cur) {
      const evs = e.getCoalescedEvents?.() || [e];
      for (const ev of evs.length ? evs : [e]) addPoint(ev);
      requestRender();
    } else if (mode === "item") moveItem();
  });
  const up = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (mode === "draw") { if (e.type === "pointercancel") { cur = null; render(); } else endStroke(); mode = pointers.size ? "ignore" : null; return; }
    if (mode === "item") {
      if (pointers.size === 1) { // pinch → drag with the remaining finger
        const it = findItem(gesture.id); const [p] = pointers.values();
        gesture.pinch = null; gesture.base = { x: it.x, y: it.y }; gesture.start = { ...p };
        return;
      }
      if (pointers.size) return;
      const it = findItem(gesture.id), b = gesture.before;
      if (it && (it.x !== b.x || it.y !== b.y || it.size !== b.size || it.rot !== b.rot)) { commit(); syncButtons(); }
      else if (it && gesture.wasSel && !gesture.moved && it.type === "text" && tool === "text" && e.type !== "pointercancel") openText(it, false);
      mode = null; gesture = null; return;
    }
    if (mode === "tap" && !pointers.size) {
      const moved = gesture && Math.hypot(e.clientX - gesture.start.x, e.clientY - gesture.start.y) > 8;
      mode = null;
      if (moved || e.type === "pointercancel") return;
      if (selected) { select(null); return; }
      if (tool === "text") {
        const p = toDoc(e.clientX, e.clientY);
        const it = { id: `i${++uid}`, type: "text", text: "", color, x: clamp(p.x, crop.x, crop.x + crop.w), y: clamp(p.y, crop.y, crop.y + crop.h), size: unit() * 28, rot: 0 };
        openText(it, true);
      }
      return;
    }
    if (!pointers.size) mode = null;
  };
  stage.addEventListener("pointerup", up);
  stage.addEventListener("pointercancel", up);

  function beginStroke(e) {
    const size = brush * unit();
    cur = { tool, color, size, pts: [], t0: performance.now(), last: null };
    addPoint(e);
    requestRender();
  }
  function addPoint(ev) {
    const p = toDoc(ev.clientX, ev.clientY), t = ev.timeStamp || performance.now();
    const pts = cur.pts, last = cur.last;
    if (last && Math.hypot(p.x - last.x, p.y - last.y) * scale < 1.2) return;
    let wdt = cur.size;
    if (cur.tool === "pen") {
      if (ev.pointerType === "pen" && ev.pressure > 0 && ev.pressure < 1) wdt = cur.size * (0.35 + ev.pressure * 1.1);
      else if (last) {
        const v = Math.hypot(p.x - last.x, p.y - last.y) * scale / Math.max(1, t - last.t); // screen px per ms
        wdt = cur.size * clamp(1.25 - v * 0.22, 0.55, 1.25);
      }
      if (last) wdt = last.w + (wdt - last.w) * 0.3;
    }
    pts.push([p.x, p.y, wdt]);
    cur.last = { x: p.x, y: p.y, t, w: wdt };
  }
  function endStroke() {
    if (!cur) return;
    const s = { tool: cur.tool, color: cur.color, size: cur.size, pts: cur.pts };
    cur = null;
    if (s.pts.length) { doc.strokes.push(s); drawStroke(Lx, s); commit(); }
    render();
  }

  function beginPinch() {
    const it = findItem(gesture.id); if (!it) return;
    const [a, b] = [...pointers.values()];
    gesture.pinch = { d: Math.max(10, dist(a, b)), ang: Math.atan2(b.y - a.y, b.x - a.x), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, size: it.size, rot: it.rot, x: it.x, y: it.y };
    gesture.moved = true;
  }
  function moveItem() {
    const it = findItem(gesture.id); if (!it) return;
    if (gesture.pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()], g = gesture.pinch;
      const k = dist(a, b) / g.d, mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      it.size = clamp(g.size * k, unit() * 8, unit() * 260);
      it.rot = g.rot + Math.atan2(b.y - a.y, b.x - a.x) - g.ang;
      it.x = g.x + (mid.x - g.mid.x) / scale; it.y = g.y + (mid.y - g.mid.y) / scale;
    } else {
      const [p] = pointers.values();
      const base = gesture.base || gesture.before;
      const dx = p.x - gesture.start.x, dy = p.y - gesture.start.y;
      if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
      gesture.moved = true;
      it.x = clamp(base.x + dx / scale, crop.x, crop.x + crop.w); it.y = clamp(base.y + dy / scale, crop.y, crop.y + crop.h);
    }
    paintItemEl(it);
  }

  // keyboard + focus trap ------------------------------------------------------
  function onKey(e) {
    if (closed) return;
    const mod = e.ctrlKey || e.metaKey;
    const inInput = e.target === textInput;
    if (e.key === "Escape") { e.preventDefault(); if (editing) closeText(false); else close(null); return; }
    if (mod && !inInput && (e.key === "z" || e.key === "Z")) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && !inInput && (e.key === "y" || e.key === "Y")) { e.preventDefault(); redo(); return; }
    if (!inInput && selected && (e.key === "Delete" || e.key === "Backspace") && e.target.tagName !== "INPUT") { e.preventDefault(); removeItem(selected); return; }
    if (e.key === "Tab") {
      const f = [...root.querySelectorAll("button, input, [tabindex]:not([tabindex='-1'])")].filter((n) => !n.disabled && n.offsetParent !== null && !n.closest("[hidden]"));
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (i === f.length - 1 || i === -1)) { e.preventDefault(); f[0].focus(); }
    }
  }
  document.addEventListener("keydown", onKey, true);
  const ro = new ResizeObserver(() => layout());
  ro.observe(stage);

  // finish ---------------------------------------------------------------------
  async function finish() {
    if (busy || closed) return;
    if (editing) closeText(true);
    busy = true; doneBtn.disabled = true; root.classList.add("busy");
    try {
      const out = canvas(Math.round(crop.w), Math.round(crop.h)), x = out.getContext("2d");
      x.imageSmoothingQuality = "high";
      x.translate(-crop.x, -crop.y);
      x.drawImage(doc.base || paperCanvas(doc.bg, doc.w, doc.h), 0, 0);
      x.drawImage(L, 0, 0);
      for (const it of doc.items) { x.save(); x.translate(it.x, it.y); x.rotate(it.rot); drawItem(x, it); x.restore(); }
      const blob = await new Promise((res) => out.toBlob(res, photo ? "image/jpeg" : "image/png", photo ? 0.9 : undefined));
      close(blob || null);
    } catch (err) {
      console.warn("Meowfee editor: export failed", err);
      busy = false; doneBtn.disabled = false; root.classList.remove("busy");
    }
  }
  function close(result) {
    if (closed) return;
    closed = true;
    if (rq) cancelAnimationFrame(rq);
    ro.disconnect();
    document.removeEventListener("keydown", onKey, true);
    window.removeEventListener("popstate", onPop);
    if (pushed && window.history.state?.vedEditor) { pushed = false; window.history.back(); }
    root.classList.add("closing");
    document.documentElement.style.overflow = prevOverflow;
    setTimeout(() => root.remove(), 160);
    try { prevFocus?.focus?.({ preventScroll: true }); } catch {}
    resolve(result);
  }

  // go -------------------------------------------------------------------------
  syncButtons();
  layout();
  document.fonts?.load?.(`28px ${FONT_FAMILY}`).then(() => { for (const n of itemEls.values()) n._key = ""; renderItems(); }).catch(() => {});
  requestAnimationFrame(() => root.focus({ preventScroll: true }));
}
