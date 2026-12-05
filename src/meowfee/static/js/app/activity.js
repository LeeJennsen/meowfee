// app/activity — what your partner has been up to, with an unread count on the
// bell. "Seen" is remembered per device.
import { h, store, bus, sheet, ago, initial } from "../core.js";
import { metaOf, titleOf } from "./kinds.js";
import { api } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";
import { navigate } from "../ui/shell/history.js";

const SEEN_KEY = "meowfee.activity.seen";
const QUIET = new Set(["score", "place", "water", "budget", "fincfg", "account", "salary", "watch", "gift"]);
let feed = [];

const seenAt = () => { try { return Number(devicePrefs.getItem(SEEN_KEY)) || 0; } catch { return 0; } };
export const unseenCount = () => feed.filter((x) => x.updated_at > seenAt()).length;

function markSeen() {
  try { devicePrefs.setItem(SEEN_KEY, String(Date.now() / 1000)); } catch {}
  bus.emit("activity");
}

export async function loadActivity() {
  try { feed = await api("/api/activity?limit=50"); } catch { feed = []; }
  bus.emit("activity");
}

// Live: a partner's new or changed shared item goes straight into the feed.
bus.on("ws:items", (m) => {
  if (!store.me || m.by === store.me.id || !m.item || m.item.private || QUIET.has(m.kind)) return;
  if (m.action !== "create" && m.action !== "update") return;
  feed = [{ ...m.item, action: m.action === "create" ? "added" : "updated" }, ...feed.filter((x) => x.id !== m.item.id)].slice(0, 50);
  bus.emit("activity");
});
bus.on("ws:items", (m) => {
  if (m.action === "delete") { const before = feed.length; feed = feed.filter((x) => x.id !== m.id); if (feed.length !== before) bus.emit("activity"); }
});

export function activityRow(x, onGo) {
  const m = metaOf(x.kind), p = store.partner;
  const verb = x.action === "updated" ? `updated ${m.label.toLowerCase()}` : m.verb;
  return h("li.act" + (x.updated_at > seenAt() ? ".new" : ""), { onclick: () => onGo(`#/${m.route}`) },
    h("span.avatar.sm.you", p?.profile?.emoji || initial(p)),
    h("div.grow", h("span", h("b", p?.display_name || "Partner"), ` ${verb}`),
      titleOf(x) ? h("small.act-title", `${m.icon} ${titleOf(x)}`) : null),
    h("small.muted", ago(x.updated_at)));
}

export function openActivity() {
  sheet(`What ${store.partner?.display_name || "your partner"} has been up to`, (close) => {
    const go = (href) => { close(); navigate(href); };
    const now = Date.now() / 1000;
    const today = feed.filter((x) => now - x.updated_at < 86400), earlier = feed.filter((x) => now - x.updated_at >= 86400);
    const box = h("div.activity",
      feed.length ? null : h("div.search-hint", h("span", "🍃"), h("p", "Nothing new yet. When they add a plan, a photo or a note, it shows up here.")),
      today.length ? [h("h3", "Today"), h("ul.list", today.map((x) => activityRow(x, go)))] : null,
      earlier.length ? [h("h3", "Earlier"), h("ul.list", earlier.map((x) => activityRow(x, go)))] : null);
    setTimeout(markSeen, 600);
    return box;
  });
}

export const recentActivity = (n = 3) => feed.slice(0, n);
