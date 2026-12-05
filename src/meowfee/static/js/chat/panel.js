// chat/panel — the expression panel under the message box, like WhatsApp's:
// Emoji · GIFs · Stickers. Stickers are built-in packs, text stickers, and the
// couple's own library (saved from chat or made from a photo). GIF search runs
// through the Meowfee server (KLIPY/GIPHY), so phones never contact the provider.
import { h, toast, fail, sheet, bus, lazy } from "../core.js";
import { emojiPicker } from "./emoji.js";
import { PACKS, stickerEl, textStickerEl, TEXT_STYLES, findStickers } from "./stickers.js";
import { uploadChatFile, imageSize } from "./media.js";
import { api, del, post } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";
// The photo editor (doodles, stickers, edit photo) loads the first time it's opened.
const openEditor = lazy(new URL("./editor.js", import.meta.url), "openEditor");

const TAB = "meowfee.panel.tab", RECENT = "meowfee.stickers.recent";
const load = (k, d) => { try { return JSON.parse(devicePrefs.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { devicePrefs.setItem(k, JSON.stringify(v)); } catch {} };

let libCache = null;
export async function getLibrary(force = false) {
  if (!libCache || force) libCache = await api("/api/chat/library").catch(() => []);
  return libCache;
}
bus.on("ws:library", () => { libCache = null; bus.emit("library"); });

// Render any sticker message's meta at a size (pack, text, image or emoji).
export function renderSticker(m, size = 140) {
  const meta = m.meta || {};
  if (meta.pack) return stickerEl(meta.pack, meta.id, { size }) || h("span.sticker", "🧸");
  if (meta.text) return textStickerEl(meta.text, meta.style, { size });
  if (meta.file) return h("img.sticker-img", { src: `/media/${meta.file}`, alt: m.body || "Sticker", loading: "lazy", width: size, height: size });
  return h("span.sticker", m.body);
}

function remember(entry) {
  const key = JSON.stringify(entry);
  save(RECENT, [entry, ...load(RECENT, []).filter((e) => JSON.stringify(e) !== key)].slice(0, 24));
}

// Square sticker with a white die-cut edge from any image (optionally decorated first).
async function makeSticker(file) {
  const decorated = await openEditor({ image: file, title: "Make a sticker" });
  if (!decorated) return null;
  const img = await createImageBitmap(decorated);
  const S = 512, pad = 18, c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  const side = Math.min(img.width, img.height), sx = (img.width - side) / 2, sy = (img.height - side) / 2;
  const r = 96;
  const round = (x, y, w, hh, rr) => { g.beginPath(); g.roundRect(x, y, w, hh, rr); };
  g.save(); g.shadowColor = "rgba(91,44,63,.25)"; g.shadowBlur = 14; g.shadowOffsetY = 4;
  round(pad / 2, pad / 2, S - pad, S - pad, r); g.fillStyle = "#fff"; g.fill(); g.restore();
  g.save(); round(pad, pad, S - pad * 2, S - pad * 2, r - 10); g.clip();
  g.drawImage(img, sx, sy, side, side, pad, pad, S - pad * 2, S - pad * 2); g.restore();
  const blob = await new Promise((r2) => c.toBlob(r2, "image/webp", 0.92) );
  return blob?.type === "image/webp" ? blob : await new Promise((r2) => c.toBlob(r2, "image/png"));
}

// opts: { onEmoji(e), send({kind, body, meta}) }
export function expressionPanel({ onEmoji, send }) {
  const body = h("div.xp-body");
  const tabs = h("div.xp-tabs", { role: "tablist" });
  const TABS = [["emoji", "😊", "Emoji"], ["gif", "GIF", "GIFs"], ["sticker", "🧸", "Stickers"]];
  const show = (k) => {
    save(TAB, k);
    [...tabs.children].forEach((b) => b.setAttribute("aria-selected", String(b.dataset.k === k)));
    body.replaceChildren(k === "emoji" ? emojiPicker(onEmoji) : k === "gif" ? gifTab() : stickerTab());
  };
  TABS.forEach(([k, icon, label]) => tabs.append(h("button", { role: "tab", "data-k": k, "aria-label": label, title: label, onclick: () => show(k) }, icon)));

  const sendSticker = (meta, label = "") => { remember(meta); send({ kind: "sticker", body: label, meta }); };

  // ── GIFs ──
  function gifTab() {
    const q = h("input", { type: "search", placeholder: "Search GIFs", "aria-label": "Search GIFs", enterkeyhint: "search" });
    const grid = h("div.gif-grid");
    const note = h("small.muted.xp-note");
    const fileIn = h("input", { type: "file", accept: "image/gif,image/webp", class: "hidden" });
    let timer, seq = 0, page = 1, more = false, term = "";
    fileIn.addEventListener("change", async () => {
      const f = fileIn.files[0]; fileIn.value = "";
      if (!f) return;
      try { const up = await uploadChatFile(f, f.name); send({ kind: "gif", body: "", meta: { file: up.file, ...(await imageSize(f)) } }); }
      catch (e) { fail(e); }
    });
    const tile = (src, alt, onPick, onLong) => {
      const b = h("button.gif", { "aria-label": alt || "GIF", onclick: onPick }, h("img", { src, alt: "", loading: "lazy" }));
      if (onLong) b.addEventListener("contextmenu", (e) => { e.preventDefault(); onLong(); });
      return b;
    };
    async function saved() {
      const lib = (await getLibrary()).filter((x) => x.kind === "gif");
      return lib.map((x) => tile(`/media/${x.file}`, "Saved GIF", () => send({ kind: "gif", body: "", meta: { file: x.file, w: x.w, h: x.h } }), () => removeFromLibrary(x.file)));
    }
    async function run(append = false) {
      const mine = ++seq;
      if (!append) { page = 1; grid.replaceChildren(h("small.muted", "Loading…")); }
      term = q.value.trim();
      try {
        const r = await api(`/api/chat/gifs?kind=gifs&page=${page}&q=${encodeURIComponent(term)}`);
        if (mine !== seq) return;
        const own = append ? [] : await saved();
        if (!r.enabled) {
          note.textContent = "GIF search is off on this server (set MEOWFEE_GIF_KEY). Saved GIFs and GIFs from your phone still work.";
          grid.replaceChildren(...own, ...(own.length ? [] : [h("p.muted.center", "Long-press a GIF or photo in the chat and tap ⭐ Save to keep it here.")]));
          return;
        }
        note.textContent = term ? "" : "Trending";
        const items = r.items.map((g) => tile(g.thumb, g.title, async () => {
          try {
            toast("Sending GIF…");
            const up = await post("/api/chat/gifs/save", { url: g.url, kind: "gifs" });
            send({ kind: "gif", body: "", meta: { file: up.file, w: g.w, h: g.h, title: g.title } });
          } catch (e) { fail(e); }
        }));
        if (append) grid.append(...items); else grid.replaceChildren(...(term ? [] : own), ...items);
        more = r.items.length >= 20;
        if (!r.items.length && !append) grid.append(h("p.muted.center", "No GIFs found"));
      } catch (e) { if (mine === seq) grid.replaceChildren(h("p.muted.center", e.message || "GIFs unavailable")); }
    }
    grid.addEventListener("scroll", () => { if (more && grid.scrollTop + grid.clientHeight > grid.scrollHeight - 200) { more = false; page++; run(true); } });
    q.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => run(), 350); });
    run();
    return h("div.xp-pane", h("div.xp-search", q, h("button.btn.small.ghost", { onclick: () => fileIn.click(), title: "Send a GIF from this device" }, "From device")), note, grid, fileIn);
  }

  // ── stickers ──
  function stickerTab() {
    const q = h("input", { type: "search", placeholder: "Search stickers", "aria-label": "Search stickers" });
    const grid = h("div.stk-grid");
    const strip = h("div.stk-strip");
    const fileIn = h("input", { type: "file", accept: "image/*", class: "hidden" });
    let current = load("meowfee.stickers.tab", "recent");
    fileIn.addEventListener("change", async () => {
      const f = fileIn.files[0]; fileIn.value = "";
      if (!f) return;
      try {
        const blob = await makeSticker(f);
        if (!blob) return;
        const up = await uploadChatFile(blob, "sticker." + blob.type.split("/")[1]);
        libCache = await post("/api/chat/library", { file: up.file, kind: "sticker" });
        toast("Sticker made ✨"); open("mine");
      } catch (e) { fail(e); }
    });
    const btn = (el, label, onPick) => h("button.stk-btn", { "aria-label": label, title: label, onclick: onPick }, el);
    async function open(k) {
      current = k; save("meowfee.stickers.tab", k);
      [...strip.children].forEach((b) => b.classList.toggle("on", b.dataset.k === k));
      grid.classList.toggle("text-mode", k === "text");
      if (k === "recent") {
        const r = load(RECENT, []);
        grid.replaceChildren(...(r.length ? r.map((meta) => btn(renderSticker({ meta }, 72), "Recent sticker", () => sendSticker(meta))) : [h("p.muted.center", "Stickers you send show up here.")]));
      } else if (k === "mine") {
        const lib = (await getLibrary()).filter((x) => x.kind === "sticker");
        grid.replaceChildren(
          h("button.stk-btn.make", { onclick: () => fileIn.click(), "aria-label": "Make a sticker from a photo" }, h("span", "＋"), h("small", "Make")),
          ...lib.map((x) => {
            const b = btn(h("img", { src: `/media/${x.file}`, alt: "", loading: "lazy" }), "Your sticker", () => sendSticker({ file: x.file, w: x.w, h: x.h }));
            b.addEventListener("contextmenu", (e) => { e.preventDefault(); removeFromLibrary(x.file).then(() => open("mine")); });
            return b;
          }));
        if (!lib.length) grid.append(h("p.muted.xp-tip", "Make stickers from your photos, or long-press any sticker, GIF or photo in the chat and tap ⭐ Save as sticker. Right-click / long-press one here to remove it."));
      } else if (k === "text") {
        grid.replaceChildren(textMaker());
      } else {
        const pack = PACKS.find((p) => p.id === k) || PACKS[0];
        grid.replaceChildren(...pack.stickers.map((s) => btn(stickerEl(pack.id, s.id, { size: 72, animate: false }), s.label, () => sendSticker({ pack: pack.id, id: s.id }, s.label))));
      }
      grid.scrollTop = 0;
    }
    function textMaker() {
      const t = h("input", { placeholder: "Type your sticker…", maxlength: 40, "aria-label": "Sticker text" });
      const previews = h("div.tstk-row");
      const paint = () => previews.replaceChildren(...TEXT_STYLES.map((st) => h("button.stk-btn", { "aria-label": `Send in ${st.name} style`, title: st.name, onclick: () => {
        if (!t.value.trim()) return toast("Type something first");
        sendSticker({ text: t.value.trim(), style: st.id }, t.value.trim());
      } }, textStickerEl(t.value.trim() || "Love you", st.id, { size: 96 }))));
      let tt; t.addEventListener("input", () => { clearTimeout(tt); tt = setTimeout(paint, 150); });
      paint();
      return h("div.tstk-maker", t, previews);
    }
    q.addEventListener("input", () => {
      const term = q.value.trim();
      if (!term) return open(current);
      const hits = findStickers(term);
      grid.replaceChildren(...(hits.length ? hits.map((s) => btn(stickerEl(s.pack, s.id, { size: 72, animate: false }), s.label, () => sendSticker({ pack: s.pack, id: s.id }, s.label))) : [h("p.muted.center", "No stickers match")]));
    });
    const stripBtn = (k, el, label) => h("button", { "data-k": k, "aria-label": label, title: label, onclick: () => { q.value = ""; open(k); } }, el);
    strip.append(stripBtn("recent", "🕘", "Recent"), stripBtn("mine", "⭐", "Your stickers"), stripBtn("text", "Aa", "Text sticker"),
      ...PACKS.map((p) => stripBtn(p.id, stickerEl(p.id, p.icon, { size: 30, animate: false }) || p.name.slice(0, 2), p.name)));
    open(current);
    return h("div.xp-pane", h("div.xp-search", q), strip, grid, fileIn);
  }

  show(load(TAB, "emoji"));
  return h("div.xp", body, tabs);
}

export async function saveToLibrary(file, kind = "sticker") {
  try { libCache = await post("/api/chat/library", { file, kind }); toast(kind === "gif" ? "Saved to your GIFs ⭐" : "Saved to your stickers ⭐"); bus.emit("library"); }
  catch (e) { fail(e); }
}
async function removeFromLibrary(file) {
  return new Promise((resolve) => sheet(null, (close) => h("div.stack", h("h2", "Remove from your collection?"),
    h("div.grid2", h("button.btn.ghost", { onclick: () => { close(); resolve(false); } }, "Keep"),
      h("button.btn.danger", { onclick: async () => {
        close();
        try { libCache = await del(`/api/chat/library/${file}`); toast("Removed"); resolve(true); } catch (e) { fail(e); resolve(false); }
      } }, "Remove")))));
}
