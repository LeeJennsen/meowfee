// app/theme — colours, look and personal appearance (icons, font, text size, layout).
// Everything lives in one synced setting, meowfee.theme, and lands as data-* on <html>.
// theme-boot.js applies the same attributes before first paint; keep the two in step.
import { THEMES } from "../data.js";
import { devicePrefs } from "../application/prefs.js";

// Personal appearance: the first value of each list is the default.
export const LOOK_OPTIONS = {
  icons: ["line", "soft", "emoji"],
  font: ["auto", "clean", "readable", "easy", "playful"],
  size: ["m", "s", "l", "xl"],
  density: ["comfy", "compact"],
  corners: ["round", "soft", "sharp"],
  motion: ["auto", "reduce"],
  contrast: ["normal", "more"],
  hub: ["cards", "list"],
  // background pattern; "auto" = the look's own (dot paper for Calm, gingham for Café)
  bg: ["auto", "plain", "dots", "grid", "lined", "gingham", "hearts", "stars", "stripes", "waves", "linen", "wood"],
};
const pick = (cur, k) => (LOOK_OPTIONS[k].includes(cur[k]) ? cur[k] : LOOK_OPTIONS[k][0]);

// Google Fonts for the rounded Japanese-style faces; the others are self-hosted
// (static/fonts) and only download once a screen uses them.
const GOOGLE = "https://fonts.googleapis.com/css2?family=";
const CALM_FONTS = GOOGLE + "Kiwi+Maru:wght@400;500&family=Zen+Maru+Gothic:wght@400;500;700&display=swap";
export function ensureCalmFonts() {
  if (document.getElementById("calm-fonts")) return;
  const l = document.createElement("link");
  l.id = "calm-fonts"; l.rel = "stylesheet"; l.href = CALM_FONTS;
  document.head.append(l);
}

// ── theme ──────────────────────────────────────────────────────────────────
export function themeGet() { try { return JSON.parse(devicePrefs.getItem("meowfee.theme") || "{}"); } catch { return {}; } }
/** The appearance options with defaults filled in. */
export function lookGet(t = themeGet()) { return Object.fromEntries(Object.keys(LOOK_OPTIONS).map((k) => [k, pick(t, k)])); }
export function themeSet(t) {
  const before = themeGet().icons;
  const cur = { ...themeGet(), ...t };
  // Light unless you chose dark. (There's no "follow the phone" any more: phones that switch
  // dark mode on a schedule or with battery saver flipped the app's colours mid-use.)
  if (cur.mode !== "dark") cur.mode = "light";
  if (cur.icons !== before) queueMicrotask(() => dispatchEvent(new CustomEvent("meowfee:look")));
  if ((cur.season || "auto") !== (themeGet().season || "auto")) queueMicrotask(() => dispatchEvent(new CustomEvent("meowfee:season")));
  try { devicePrefs.setItem("meowfee.theme", JSON.stringify(cur)); } catch {}
  const mode = cur.mode;
  // Themes from before the redesign (rose, ocean, …) fall back to the default pair.
  const th = THEMES.find((x) => x[0] === cur.theme) || THEMES[0];
  const root = document.documentElement;
  root.dataset.theme = th[0];
  root.dataset.mode = mode;
  root.dataset.look = cur.look === "cafe" ? "cafe" : "calm";
  // personal appearance: defaults leave no attribute, so the stylesheets stay as they were
  const look = lookGet(cur);
  for (const k of Object.keys(LOOK_OPTIONS)) {
    const attr = k === "size" ? "textsize" : k;
    if (look[k] === LOOK_OPTIONS[k][0]) delete root.dataset[attr]; else root.dataset[attr] = look[k];
  }
  root.dataset.icons = look.icons;
  if (look.font === "auto" && root.dataset.look === "calm") ensureCalmFonts();
  // status bar matches the paper of whatever look/theme/mode is active
  const paper = document.body ? getComputedStyle(document.body).backgroundColor : "";   // resolved colour, not the var() formula
  document.querySelector('meta[name="theme-color"]').content = paper || (mode === "dark" ? "#262220" : "#f6f3ee");
}
