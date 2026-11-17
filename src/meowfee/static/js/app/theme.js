// app/theme
import { THEMES } from "../data.js";

// ── theme ──────────────────────────────────────────────────────────────────
export function themeGet() { try { return JSON.parse(localStorage.getItem("meowfee.theme") || "{}"); } catch { return {}; } }
export function themeSet(t) {
  const cur = { ...themeGet(), ...t };
  try { localStorage.setItem("meowfee.theme", JSON.stringify(cur)); } catch {}
  // Not chosen yet: the light pastel (Kinari) look. "auto" follows the device.
  const mode = cur.mode === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : cur.mode === "dark" ? "dark" : "light";
  // Themes from before the redesign (rose, ocean, …) fall back to the default pair.
  const th = THEMES.find((x) => x[0] === cur.theme) || THEMES[0];
  const root = document.documentElement;
  root.dataset.theme = th[0];
  root.dataset.mode = mode;
  root.dataset.look = cur.look === "cafe" ? "cafe" : "calm";
  // status bar matches the paper of whatever look/theme/mode is active
  const paper = document.body ? getComputedStyle(document.body).backgroundColor : "";   // resolved colour, not the var() formula
  document.querySelector('meta[name="theme-color"]').content = paper || (mode === "dark" ? "#232120" : "#f5f3ef");
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => themeSet({}));
