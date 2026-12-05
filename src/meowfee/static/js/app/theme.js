// app/theme — light or dark, and personal appearance (text size, an easier-reading font,
// motion, contrast, how the tool lists show). Everything lives in one synced setting,
// meowfee.theme, and lands as data-* on <html>. bootstrap/theme-boot.js applies the same attributes
// before first paint; keep the two in step. Colours come from css/tokens.css: Kinari by
// day, Evening Kissaten at night. (The old colour themes, café look, icon styles, corners,
// spacing and background patterns were retired in Milestone 3; settings migration v2
// converts saved choices.)
import { devicePrefs } from "../application/prefs.js";

// Personal appearance: the first value of each list is the default.
export const LOOK_OPTIONS = {
  font: ["auto", "readable", "easy"],
  size: ["m", "s", "l", "xl"],
  motion: ["auto", "reduce"],
  contrast: ["normal", "more"],
  hub: ["cards", "list"],
};
const pick = (cur, k) => (LOOK_OPTIONS[k].includes(cur[k]) ? cur[k] : LOOK_OPTIONS[k][0]);

// ── theme ──────────────────────────────────────────────────────────────────
export function themeGet() { try { return JSON.parse(devicePrefs.getItem("meowfee.theme") || "{}"); } catch { return {}; } }
/** The appearance options with defaults filled in. */
export function lookGet(t = themeGet()) { return Object.fromEntries(Object.keys(LOOK_OPTIONS).map((k) => [k, pick(t, k)])); }
export function themeSet(t) {
  const cur = { ...themeGet(), ...t };
  // Light unless you chose dark. (Not "follow the phone": phones that switch dark mode on a
  // schedule or with battery saver flipped the app's colours mid-use.)
  if (cur.mode !== "dark") cur.mode = "light";
  if ((cur.season || "auto") !== (themeGet().season || "auto")) queueMicrotask(() => dispatchEvent(new CustomEvent("meowfee:season")));
  try { devicePrefs.setItem("meowfee.theme", JSON.stringify(cur)); } catch {}
  const root = document.documentElement;
  root.dataset.mode = cur.mode;
  const look = lookGet(cur);
  for (const k of Object.keys(LOOK_OPTIONS)) {
    const attr = k === "size" ? "textsize" : k;
    if (look[k] === LOOK_OPTIONS[k][0]) delete root.dataset[attr]; else root.dataset[attr] = look[k];
  }
  // status bar matches the paper
  const paper = document.body ? getComputedStyle(document.body).backgroundColor : "";
  document.querySelector('meta[name="theme-color"]').content = paper || (cur.mode === "dark" ? "#181512" : "#F6F3EC");
}
