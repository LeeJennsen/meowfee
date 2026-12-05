// ui/shell/sections — which main section each tool lives in, and where old addresses go.
// Pure (no DOM), so tests/js can run it.
//
// Main tabs: Today · Together · Finance · Life · Play.
// Every tool has one address: #/<section>/<tool>[/<page>…]. Older addresses (bookmarks,
// notifications, emails, Android widgets) are sent to the new one by the router:
//   #/home → #/today · #/wellbeing/<tool>, #/plans/<tool> → #/life/<tool>
//   #/life/<tool> of a tool that lives elsewhere (#/life/weather) → its section
export const SECTION_OF = {
  // Life (Wellbeing and Plans & Memories, together since Milestone 3)
  plan: "life", food: "life", exercise: "life", sleep: "life", water: "life", weight: "life",
  period: "life", calm: "life", health: "life", moods: "life", habits: "life", insights: "life",
  calendar: "life", countdowns: "life", lists: "life", wishes: "life", diary: "life", memos: "life", voice: "life",
  photos: "life", story: "life", letters: "life", family: "life", notes: "life", memories: "life", alarms: "life",
  // Play › Discover
  library: "play", facts: "play", learn: "play", calc: "play",
  // Today's helpers (and the profile menu's My apps / Devices)
  weather: "today", outfit: "today", news: "today", media: "today", apps: "today", devices: "today",
};
// Tools merged into another one: their pages live inside it, as #/life/<host>/<tool>/…
//   Notes = Diary + Memos + Voice memos · Memories = Story (its overview) + Photos + Letters
//   Calendar + Countdowns + Alarms & reminders · Lists + Wishlist
export const MERGED = { notes: ["diary", "memos", "voice"], memories: ["photos", "letters"], calendar: ["countdowns", "alarms"], lists: ["wishes"] };
export const HOST_OF = { ...Object.fromEntries(Object.entries(MERGED).flatMap(([host, kids]) => kids.map((k) => [k, host]))), story: "memories" };
export const sectionOf = (key) => SECTION_OF[key] || "today";
/** A tool's address: #/life/water, #/life/calendar… (Finance is its own section). */
export function toolPath(key) {
  if (key === "budget") return "#/finance";
  if (key === "story") return "#/life/memories";   // Memories opens on your story
  const host = HOST_OF[key];
  return host ? `#/${sectionOf(host)}/${host}/${key}` : `#/${sectionOf(key)}/${key}`;
}

/** The main section a route belongs to (for the menu and tabs): chat → together, pet → play. */
const TOP = { home: "today", chat: "together", friends: "together", rooms: "together", map: "together", community: "together", pet: "play",
  wellbeing: "life", plans: "life", tools: "today", settings: "today", updates: "today", faq: "today", feedback: "today" };
export const topOf = (routeKey) => { const k = String(routeKey || "today").split("/")[0]; return TOP[k] || k; };

/** Pages of the profile menu (behind your avatar): they belong to no tab, so none lights up. */
export const MENU_PAGES = new Set(["settings", "tools", "updates", "faq", "feedback"]);
/** The tab (or rail link) a route lights up: "life" for #/life/water, "tools" (the rail's own
 *  link) for #/tools, nothing for Settings / Updates / Help / Feedback. */
export const tabOf = (routeKey) => { const k = String(routeKey || "today").split("/")[0]; return MENU_PAGES.has(k) ? k : topOf(k); };

/** Where an old address goes now, or null when it's current. */
export function redirectOf(hash) {
  const h = String(hash || "");
  if (h === "" || h === "#" || h === "#/") return null;
  if (/^#\/home(\/|$)/.test(h)) return h.replace(/^#\/home/, "#/today");
  if (h.startsWith("#/life/budget")) return h.replace("#/life/budget", "#/finance");
  if (/^#\/life\/money(\/|$)/.test(h)) return h.replace("#/life/money", "#/finance");
  // The two sections that became Life.
  const old = /^#\/(wellbeing|plans)(\/.*)?$/.exec(h);
  if (old) return redirectOf(`#/life${old[2] || ""}`) || `#/life${old[2] || ""}`;
  const merged = mergedRedirect(h);
  if (merged) return merged;
  const m = /^#\/life\/([a-z0-9]+)(\/.*)?$/.exec(h);
  if (!m || m[1] === "log" || !SECTION_OF[m[1]] || sectionOf(m[1]) === "life") return null;
  return `${toolPath(m[1])}${m[2] || ""}`;   // a tool that lives in another section (#/life/weather)
}
/** A pinned or much-used tool that was merged counts as its new home (Diary → Notes). */
export const mergedKey = (key) => (key === "story" ? "memories" : HOST_OF[key] || key);
// Addresses of tools before they were merged (#/life/diary → #/life/notes/diary,
// #/today/alarms → #/life/calendar/alarms).
function mergedRedirect(h) {
  const m = /^#\/(life|today)\/([a-z0-9]+)(\/.*)?$/.exec(h);
  if (!m || !HOST_OF[m[2]]) return null;
  return `${toolPath(m[2])}${m[3] || ""}`;
}

// Sidebar groups saved before the new layout ("life", "pet") → their new sections: one
// version, kept with the settings migrations.
export { migrateOpenGroups } from "../../application/settings/migratePrefs.js";
