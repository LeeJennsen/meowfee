// chat/inbox — every conversation in one list, like WhatsApp or Messenger: your partner
// and your notes pinned on top, then message requests, then your friend chats and
// groups, newest first. On a phone it's its own screen (tap a chat to open it, ‹ to
// come back); on a computer it stays on the left of the open chat.
import { h, bus, store, fail, ago } from "../core.js";
import { avatarFill } from "../app/layout.js";
import { single } from "../app/solo.js";
import { button, glyph } from "../ui/kit.js";
import { sapi, loadMe, avatar, S as SS } from "../community/shared.js";
import { newChat, newGroup } from "../community/chat.js";
import { plain, callIcon, callText } from "./format.js";
import { api } from "../application/remote.js";
import { navigate } from "../ui/shell/history.js";

const LABEL = { photo: "📷 Photo", video: "🎥 Video", voice: "🎤 Voice message", file: "📄 Document", poll: "📊 Poll", location: "📍 Location", gif: "GIF", sticker: "Sticker", event: "📅 Event", checklist: "📝 List", post: "↗ Shared a post" };
const mine = (uid) => uid === store.me?.id;
function line(m, { group = false, members = [] } = {}) {
  if (!m) return "";
  if (m.deleted) return "Message unsent";
  if (m.kind === "system") return plain(m.body || "");
  const who = mine(m.user_id ?? m.user) ? "You: " : group ? `${members.find((x) => x.id === m.user)?.name?.split(" ")[0] || "Someone"}: ` : "";
  if (m.kind === "call") return [who, callIcon(m.meta || {}), " ", callText(m.body)];   // the icon follows the icon style
  const text = m.kind === "text" ? plain(m.body || "") : `${LABEL[m.kind] || ""}${m.body && m.kind !== "sticker" && m.kind !== "post" ? " " + plain(m.body) : ""}`;
  return who + text;
}

// What was drawn last, so switching chats on a computer doesn't flash an empty list.
let cache = null;

async function load() {
  const partner = single() ? null : store.partner;
  const notesQs = partner ? "&thread=notes" : "";
  const [last, lastNote, social] = await Promise.all([
    partner ? api("/api/messages?limit=1", { quiet: true }).catch(() => []) : Promise.resolve([]),
    api(`/api/messages?limit=1${notesQs}`, { quiet: true }).catch(() => []),
    loadMe().then(() => sapi("/chats", { quiet: true })).catch(() => ({ chats: [], requests: [] })),
  ]);
  cache = { partner, last: last[0] || null, note: lastNote[0] || null, chats: social.chats || [], requests: social.requests || [] };
  return cache;
}

/** The list. `current`: "partner" | "notes" | friend chat id (highlighted). */
export function inbox({ current = null, side = false } = {}) {
  const q = h("input.bare.no-i18n", { type: "search", placeholder: "Search chats", "aria-label": "Search chats", autocomplete: "off" });
  const body = h("div.inbox-body");
  const friendsBadge = h("span.badge.hidden", { id: "inbox-friends-badge" });
  const el = h("section.inbox" + (side ? ".inbox-side" : ""), { "aria-label": "Chats" },
    h("div.inbox-head",
      h("div.inbox-search", glyph("search"), q),
      h("div.inbox-acts",
        h("a.icon-btn.inbox-friends", { href: "#/friends", "aria-label": "Friends", title: "Friends" }, "👋", friendsBadge),
        h("button.icon-btn", { type: "button", "aria-label": "New chat", title: "New chat", onclick: () => newChat() }, glyph("add")),
        h("button.icon-btn", { type: "button", "aria-label": "New group", title: "New group", onclick: () => newGroup() }, glyph("users")))),
    body);

  const paintFriends = () => { const n = SS.unread?.friends || 0; friendsBadge.textContent = n > 9 ? "9+" : String(n); friendsBadge.classList.toggle("hidden", !n); };
  const item = ({ key, href, lead, title, sub, at, unread, muted, bold }) => h("a.inbox-row" + (current === key ? ".on" : "") + (unread ? ".unread" : ""),
    { href, "aria-current": current === key ? "page" : null, "data-name": String(title).toLowerCase() },
    h("span.inbox-av", lead),
    h("span.inbox-text", h("b.no-i18n", title), h("small.no-i18n" + (bold ? ".hl" : ""), sub || "")),
    h("span.inbox-meta", at ? h("small", ago(at)) : null, unread ? h("span.c-count", unread > 99 ? "99+" : String(unread)) : muted ? h("small", "🔕") : null));

  const draw = (d) => {
    if (!d) { body.replaceChildren(h("div.chat-loading", h("span.spinner"), "Loading chats…")); return; }
    const pinned = [];
    if (d.partner) pinned.push(item({ key: "partner", href: "#/chat/partner", lead: h("span.avatar.you", avatarFill(d.partner)), title: d.partner.display_name,
      sub: store.unread && d.last && !mine(d.last.user_id) ? line(d.last) : line(d.last) || "Say hi 💕", at: d.last?.created_at, unread: store.unread, bold: !!store.unread }));
    pinned.push(item({ key: "notes", href: d.partner ? "#/chat/notes" : "#/chat/notes", lead: h("span.avatar.notes-av", "🔖"), title: "Notes",
      sub: d.note ? line({ ...d.note, user_id: -1 }) : "Only you can see these", at: d.note?.created_at }));
    const friend = (c) => item({ key: c.id, href: `#/chat/f/${c.id}`, lead: avatar({ name: c.title, avatar: c.avatar }), title: c.title,
      sub: c.last ? line(c.last, { group: c.kind === "group", members: c.members || [] }) : c.state === "request" ? "Wants to message you" : "Say hi 👋",
      at: c.at, unread: c.muted ? 0 : c.unread, muted: c.muted, bold: !!c.unread && !c.muted });
    body.replaceChildren(
      h("div.inbox-group", pinned),
      d.requests.length ? [h("div.inbox-h", `Message requests (${d.requests.length})`), h("div.inbox-group", d.requests.map(friend))] : null,
      d.chats.length ? [h("div.inbox-h", "Friends & groups"), h("div.inbox-group", d.chats.map(friend))]
        : h("div.inbox-empty", h("p.muted", "Chat with friends here too."),
          h("div.row.wrap", button("Find friends", () => { navigate("#/friends/add"); }, { icon: "add", kind: "" }), button("New group", () => newGroup(), { icon: "users" }))),
      h("p.inbox-none.muted.hidden", "No chats match"));
    filter();
  };
  const filter = () => {
    const t = q.value.trim().toLowerCase();
    let shown = 0;
    body.querySelectorAll(".inbox-row").forEach((r) => { const on = !t || r.dataset.name.includes(t); r.classList.toggle("hidden", !on); shown += on; });
    body.querySelectorAll(".inbox-h").forEach((x) => x.classList.toggle("hidden", !!t));
    body.querySelector(".inbox-none")?.classList.toggle("hidden", !t || shown > 0);
  };
  q.addEventListener("input", filter);

  draw(cache);
  let seq = 0, timer = 0;
  const refresh = () => { const my = ++seq; load().then((d) => { if (my === seq) draw(d); }).catch((e) => { if (!cache) fail(e); }); };
  const soon = () => { clearTimeout(timer); timer = setTimeout(refresh, 300); };
  refresh();
  paintFriends();
  const offs = [
    bus.on("ws:msg", soon), bus.on("ws:msg_hide", soon), bus.on("unread", soon),
    bus.on("ws:social", (m) => { if (m.what === "message" || m.what === "read" || m.chat) soon(); }),
    bus.on("community:unread", paintFriends),
  ];
  return { el, stop: () => { clearTimeout(timer); offs.forEach((o) => o()); } };
}
