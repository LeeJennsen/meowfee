// app/layout — the frame around every screen:
//  - sidebar: a full menu on wide screens (collapsible to an icon rail), a slide-in
//    drawer on phones (opened from the ☰ button)
//  - bars that slide away while you scroll down and come back when you scroll up
//  - your own photos: profile picture (both of you see it) and app background
import { h, store, initial, backLayer } from "../core.js";
import { api } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";

const root = document.documentElement;
const SIDE_KEY = "meowfee.side";

// ── avatars ────────────────────────────────────────────────────────────────
export const safeMedia = (u) => (typeof u === "string" && /^\/media\/[a-f0-9]{32}\.(jpg|png|webp|gif)$/.test(u) ? u : null);
/** Content for a .avatar: the profile picture if there is one, else emoji/initial. */
export function avatarFill(user) {
  const src = safeMedia(user?.profile?.avatar);
  const emoji = typeof user?.profile?.emoji === "string" ? user.profile.emoji.slice(0, 8) : "";
  return src ? h("img.av-img", { src, alt: "", loading: "lazy", decoding: "async" }) : (emoji || initial(user));
}
/** Same as HTML (for Leaflet map pins). */
export function avatarHTML(user) {
  const src = safeMedia(user?.profile?.avatar);
  const emoji = typeof user?.profile?.emoji === "string" ? user.profile.emoji.slice(0, 8) : "";
  return src ? `<img class="av-img" src="${src}" alt="">` : String(emoji || initial(user)).replace(/[<>&"']/g, "");
}

// ── background photo ───────────────────────────────────────────────────────
export function applyWallpaper() {
  const p = store.me?.profile || {};
  // wall_off: you picked a pattern instead; the photo stays saved to switch back to.
  const src = p.wall_off ? "" : safeMedia(p.wallpaper);
  root.classList.toggle("has-wall", !!src);
  if (src) {
    root.style.setProperty("--wall", `url("${src}")`);
    root.style.setProperty("--wall-dim", String(Math.min(0.9, Math.max(0.1, Number(p.wall_dim ?? 0.55)))));
  } else root.style.removeProperty("--wall");
}

// Shrink a photo on the phone before upload: smaller, and it drops the hidden
// location (EXIF) data. Avatars are cropped to a square.
export async function shrinkImage(file, { max, square = false }) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  let sx = 0, sy = 0, sw = bmp.width, sh = bmp.height;
  if (square) { const s = Math.min(sw, sh); sx = (sw - s) / 2; sy = (sh - s) / 2; sw = sh = s; }
  const scale = Math.min(1, max / Math.max(sw, sh));
  const c = document.createElement("canvas");
  c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
  c.getContext("2d").drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
  bmp.close?.();
  return new Promise((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error("Couldn't read that photo"))), "image/jpeg", 0.86));
}
export async function uploadPicture(kind, file) {
  const blob = await shrinkImage(file, kind === "avatar" ? { max: 512, square: true } : { max: 1800 });
  const r = await api(`/api/me/picture/${kind}`, { method: "POST", raw: blob, type: "image/jpeg", label: kind === "avatar" ? "Profile picture" : "Cover picture" });
  store.me = { ...store.me, profile: r.profile };
  return r.profile;
}
export async function removePicture(kind) {
  const r = await api(`/api/me/picture/${kind}`, { method: "DELETE" });
  store.me = { ...store.me, profile: r.profile };
  return r.profile;
}
export function pickImage() {
  return new Promise((resolve) => {
    const inp = h("input", { type: "file", accept: "image/*" });
    inp.addEventListener("change", () => resolve(inp.files?.[0] || null), { once: true });
    inp.click();
  });
}

// ── sidebar / drawer ───────────────────────────────────────────────────────
const wide = () => matchMedia("(min-width: 900px)").matches;
export function setSideCollapsed(on) {
  root.classList.toggle("side-collapsed", on);
  try { devicePrefs.setItem(SIDE_KEY, on ? "collapsed" : "open"); } catch {}
}
let drawerRelease = null;
export function toggleSidebar() {
  if (wide()) setSideCollapsed(!root.classList.contains("side-collapsed"));
  else if (root.classList.contains("drawer-open")) closeDrawer();
  else { root.classList.add("drawer-open"); drawerRelease = backLayer(() => { drawerRelease = null; root.classList.remove("drawer-open"); }); }
}
export function closeDrawer() {
  root.classList.remove("drawer-open");
  const r = drawerRelease; drawerRelease = null; r?.();
}

// ── bars that get out of the way while scrolling ───────────────────────────
let barsOn = false;
export function initLayout() {
  try { root.classList.toggle("side-collapsed", devicePrefs.getItem(SIDE_KEY) === "collapsed"); } catch {}
  if (barsOn) return;
  barsOn = true;
  let last = scrollY, ticking = false;
  addEventListener("scroll", () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const y = scrollY, d = y - last;
      // a chat fills the screen under the bars and never scrolls the page: the bars stay
      // (the page only moves there when a phone pans it for the keyboard)
      if (document.body.classList.contains("in-chat")) { root.classList.remove("bars-hidden"); last = y; ticking = false; return; }
      if (y < 64 || d < -8) root.classList.remove("bars-hidden");                 // near the top, or scrolling up
      else if (d > 8 && !document.querySelector(".sheet-bg")) root.classList.add("bars-hidden");
      if (Math.abs(d) > 8) last = y;
      ticking = false;
    });
  }, { passive: true });
  addEventListener("hashchange", () => { root.classList.remove("bars-hidden"); closeDrawer(); });
  addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });
}
