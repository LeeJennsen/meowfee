// app/theme
import { THEMES } from "../data.js";

// ── theme ──────────────────────────────────────────────────────────────────
export function themeGet() { try { return JSON.parse(localStorage.getItem("voi.theme") || "{}"); } catch { return {}; } }
export function themeSet(t) {
  const cur = { ...themeGet(), ...t };
  try { localStorage.setItem("voi.theme", JSON.stringify(cur)); } catch {}
  const mode = !cur.mode || cur.mode === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : cur.mode;
  // Themes from before the redesign (rose, ocean, …) fall back to the default pair.
  const th = THEMES.find((x) => x[0] === cur.theme) || THEMES[0];
  document.documentElement.dataset.theme = th[0];
  document.documentElement.dataset.mode = mode;
  document.querySelector('meta[name="theme-color"]').content = mode === "dark" ? "#2a1c22" : "#fff6f8";
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => themeSet({}));
