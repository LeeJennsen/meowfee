// app/layout — the frame around every screen:
//  - the rail on wide screens (collapsible to icons); phones use the tab bar
//  - the top bar slides away while you scroll down and comes back when you scroll up
//  - your profile picture (both of you see it)
import { h, store, initial } from "../core.js";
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

// ── rail (768px and wider): 220px, or 72px of icons when collapsed ───────────
export function setSideCollapsed(on) {
  root.classList.toggle("side-collapsed", on);
  try { devicePrefs.setItem(SIDE_KEY, on ? "collapsed" : "open"); } catch {}
}
export const toggleSidebar = () => setSideCollapsed(!root.classList.contains("side-collapsed"));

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
  addEventListener("hashchange", () => root.classList.remove("bars-hidden"));
}
