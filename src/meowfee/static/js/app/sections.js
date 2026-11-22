// app/sections — which main section each tool lives in, and where old addresses go.
// Pure (no DOM, no imports) so tests/js can run it.
//
// Main sections: Today · Together · Finance · Wellbeing · Plans & Memories · Play.
// Every tool has one address: #/<section>/<tool>[/<page>…]. Tools used to live under
// #/life/<tool>, and Home was #/home: those links (bookmarks, notifications, emails)
// are sent to the new address by the router.
export const SECTION_OF = {
  // Wellbeing
  plan: "wellbeing", food: "wellbeing", exercise: "wellbeing", sleep: "wellbeing", water: "wellbeing", weight: "wellbeing",
  period: "wellbeing", calm: "wellbeing", health: "wellbeing", moods: "wellbeing", habits: "wellbeing", insights: "wellbeing",
  // Plans & Memories
  calendar: "plans", countdowns: "plans", lists: "plans", wishes: "plans", diary: "plans", memos: "plans", voice: "plans",
  photos: "plans", story: "plans", letters: "plans", family: "plans", notes: "plans", memories: "plans", alarms: "plans",
  // Play › Discover
  library: "play", facts: "play", learn: "play", calc: "play",
  // Today's helpers (and the profile menu's My apps / Devices)
  weather: "today", outfit: "today", news: "today", media: "today", apps: "today", devices: "today",
};
// Tools merged into another one: their pages live inside it, as #/plans/<host>/<tool>/…
//   Notes = Diary + Memos + Voice memos · Memories = Story (its overview) + Photos + Letters
//   Calendar + Countdowns + Alarms & reminders · Lists + Wishlist
export const MERGED = { notes: ["diary", "memos", "voice"], memories: ["photos", "letters"], calendar: ["countdowns", "alarms"], lists: ["wishes"] };
export const HOST_OF = { ...Object.fromEntries(Object.entries(MERGED).flatMap(([host, kids]) => kids.map((k) => [k, host]))), story: "memories" };
export const sectionOf = (key) => SECTION_OF[key] || "today";
/** A tool's address: #/wellbeing/water, #/plans/calendar… (Finance is its own section). */
export function toolPath(key) {
  if (key === "budget") return "#/finance";
  if (key === "story") return "#/plans/memories";   // Memories opens on your story
  const host = HOST_OF[key];
  return host ? `#/${sectionOf(host)}/${host}/${key}` : `#/${sectionOf(key)}/${key}`;
}

/** The main section a route belongs to (for the menu and tabs): chat → together, pet → play. */
const TOP = { home: "today", chat: "together", friends: "together", rooms: "together", map: "together", community: "together", pet: "play", life: "tools" };
export const topOf = (routeKey) => { const k = String(routeKey || "today").split("/")[0]; return TOP[k] || k; };

/** Where an old address goes now, or null when it's current. */
export function redirectOf(hash) {
  const h = String(hash || "");
  if (h === "" || h === "#" || h === "#/") return null;
  const merged = mergedRedirect(h);
  if (merged) return merged;
  if (/^#\/home(\/|$)/.test(h)) return h.replace(/^#\/home/, "#/today");
  if (h.startsWith("#/life/budget")) return h.replace("#/life/budget", "#/finance");
  const m = /^#\/life(?:\/([a-z0-9]+))?(\/.*)?$/.exec(h);
  if (!m) return null;
  if (!m[1]) return "#/tools" + (m[2] || "");
  if (!SECTION_OF[m[1]]) return null;
  return `${toolPath(m[1])}${m[2] || ""}`;
}
/** A pinned or much-used tool that was merged counts as its new home (Diary → Notes). */
export const mergedKey = (key) => (key === "story" ? "memories" : HOST_OF[key] || key);
// Addresses of tools before they were merged (#/plans/diary → #/plans/notes/diary,
// #/today/alarms → #/plans/calendar/alarms).
function mergedRedirect(h) {
  const m = /^#\/(plans|today)\/([a-z0-9]+)(\/.*)?$/.exec(h);
  if (!m || !HOST_OF[m[2]]) return null;
  return `${toolPath(m[2])}${m[3] || ""}`;
}

/** Sidebar groups saved before the new layout ("life", "pet") → their new sections. */
export function migrateOpenGroups(list) {
  if (!Array.isArray(list)) return [];
  const out = new Set();
  for (const k of list) {
    if (k === "life") { out.add("wellbeing"); out.add("plans"); } else if (k === "pet") out.add("play"); else out.add(k);
  }
  return [...out];
}
