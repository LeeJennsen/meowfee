// app/updates — Updates: announcements from the team about new features, improvements,
// fixes and what's planned. Everyone reads them (a badge shows new ones, and a new one
// gets a short note when you open the app); admins add, edit, pin and delete them.
// Also counts which parts of the app you open (numbers only) for the admin dashboard.
import { h, toast, fail, sheet, confirmBox, store } from "../core.js";
import { services } from "../application/services.js";
import { segmented, empty, button } from "../ui/kit.js";
import { api, del, patch, post } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";
import { navigate } from "../ui/shell/history.js";
import { apkUpdate, apkBanner } from "./apkupdate.js";

const SEEN = "meowfee.updates.seen";
export const KIND = { feature: ["✨", "New"], update: ["🔧", "Improved"], fix: ["🐞", "Fixed"], plan: ["🗺️", "Coming"], notice: ["📣", "Notice"] };
let items = null;
const seenAt = () => Number(devicePrefs.getItem(SEEN) || 0);
const markSeen = () => { const top = Math.max(0, ...(items || []).map((x) => x.at)); try { devicePrefs.setItem(SEEN, String(top)); } catch {} paintBadge(); };
// A newer Android app counts too, until it's installed or dismissed.
const unseen = () => (items || []).filter((x) => x.at > seenAt()).length + (apkUpdate() ? 1 : 0);

export function paintBadge() {
  const n = unseen();
  for (const b of document.querySelectorAll("#side-updates-badge")) { b.textContent = n > 9 ? "9+" : String(n); b.classList.toggle("hidden", !n); }
}

async function load() { items = (await api("/api/announcements", { quiet: true })).items; return items; }

/** On start: fetch, show the badge, and mention the newest one you haven't seen. */
export async function initAnnouncements() {
  try { await load(); } catch { return; }
  const first = !devicePrefs.getItem(SEEN);
  if (first) { markSeen(); return; }   // a new device: don't toast the whole history
  paintBadge();
  const fresh = items.filter((x) => x.at > seenAt() && x.kind !== "plan").sort((a, b) => b.at - a.at)[0];
  if (fresh && !location.hash.startsWith("#/updates")) setTimeout(() => toast(`${KIND[fresh.kind]?.[0] || "✨"} ${fresh.title}`, { ms: 7000, action: { label: "See what's new", fn: () => { navigate("#/updates"); } } }), 2500);
}

export const updatesRoutes = { updates: { title: () => "Updates", render: renderUpdates } };

async function renderUpdates(view) {
  const admin = store.account?.role === "admin";
  let filter = "all";
  const box = h("div.stack", h("div.chat-loading", h("span.spinner"), "Loading…"));
  const tabs = h("div");
  view.append(h("div.updates-page", apkBanner(), h("p.muted", "New features, improvements, fixes and what's coming to Meowfee."),
    admin ? button("Write an announcement", () => editor(null, draw), { icon: "add", kind: "" }) : null, tabs, box));
  const before = seenAt();
  async function draw() {
    try { await load(); } catch (e) { box.replaceChildren(empty({ icon: "alert", title: "Couldn't load updates", text: e.message })); return; }
    tabs.replaceChildren(segmented([["all", "All"], ["feature", "New"], ["update", "Improved"], ["fix", "Fixed"], ["plan", "Coming"]], filter, (v) => { filter = v; draw(); }, { label: "Show", small: true }));
    const list = items.filter((x) => filter === "all" || x.kind === filter);
    box.replaceChildren(...(list.length ? list.map((x) => post_(x, before, admin, draw)) : [h("p.muted", "Nothing here yet.")]));
    markSeen();
  }
  await draw();
}

function post_(x, before, admin, draw) {
  const [emoji, label] = KIND[x.kind] || KIND.notice;
  return h("article.card.update" + (x.pinned ? ".pinned" : "") + (x.at > before ? ".fresh" : ""),
    h("div.update-top", h("span.update-kind.k-" + x.kind, emoji, " ", label), x.pinned ? h("span.update-pin", "Pinned") : null, x.at > before ? h("span.update-new", "NEW") : null,
      h("span.grow"), h("small.muted", new Date(x.at * 1000).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })),
      admin ? h("button.icon-btn", { type: "button", "aria-label": "Edit", onclick: () => editor(x, draw) }, "✎") : null),
    h("h3.no-i18n", x.title), x.body ? h("p.update-body.no-i18n", x.body) : null);
}

function editor(x, draw) {
  sheet(x ? "Edit announcement" : "New announcement", (close) => {
    const title = h("input.no-i18n", { maxlength: 120, placeholder: "Title, e.g. New: Watch Together rooms", value: x?.title || "" });
    const body = h("textarea.no-i18n", { rows: 6, maxlength: 5000, placeholder: "What changed and how to use it" }); body.value = x?.body || "";
    let kind = x?.kind || "feature";
    const kinds = h("div.chips", Object.entries(KIND).map(([k, [e, l]]) => { const b = h("button.chip" + (k === kind ? ".on" : ""), { type: "button", onclick: () => { kind = k; kinds.querySelectorAll(".chip").forEach((c) => c.classList.remove("on")); b.classList.add("on"); } }, `${e} ${l}`); return b; }));
    const pin = h("input", { type: "checkbox", checked: !!x?.pinned });
    const save = async () => {
      if (!title.value.trim()) return toast("Add a title");
      const data = { title: title.value.trim(), body: body.value.trim(), kind, pinned: pin.checked };
      try { x ? await patch(`/api/announcements/${x.id}`, data) : await post("/api/announcements", data); close(); toast(x ? "Saved" : "Published"); draw(); } catch (e) { fail(e); }
    };
    return h("div.stack", title, body, kinds, h("label.row", pin, h("span", "Pin to the top")),
      h("div.row", x ? h("button.btn.line", { type: "button", onclick: async () => { if (await confirmBox("Delete this announcement?", { danger: true, ok: "Delete" })) { try { await del(`/api/announcements/${x.id}`); close(); draw(); } catch (e) { fail(e); } } } }, "Delete") : null,
        h("button.btn", { type: "button", onclick: save }, x ? "Save" : "Publish")));
  });
}

// ── usage counts (for the admin dashboard) ───────────────────────────────────
let counts = {}, timer = 0;
export function countArea(key) {
  const area = String(key || "home").split("/").slice(0, 2).join("/").toLowerCase().replace(/[^a-z0-9_/-]/g, "").slice(0, 40);
  if (!area) return;
  counts[area] = (counts[area] || 0) + 1;
  clearTimeout(timer); timer = setTimeout(flushUsage, 60000);
}
export function flushUsage() {
  const areas = counts; counts = {};
  if (!Object.keys(areas).length || !store.me) return;
  services.remote.beacon("/api/usage", { areas });   // survives the page closing
}
addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushUsage(); });
