// community/shared — what every community screen uses: the API, people (avatars,
// names, rows), safe rich text (#tags and @mentions as links, never HTML), times,
// uploads, menus for a person, and the unread counts behind the badges.
//
// Everything people write (names, bios, posts, comments, messages) is shown with
// the no-i18n class, so the app's translation never rewrites it.
import { isNative } from "../core/native.js";
import { h, bus, store, toast, fail, ago, sheet, confirmBox } from "../core.js";
import { row, choose } from "../ui/kit.js";
import { checkSize } from "../core/limits.js";
import { api } from "../application/remote.js";
import { navigate } from "../ui/shell/history.js";

export const BASE = "#/community";
// Friend chats live in Chat (next to your partner), whether or not the community is on.
export const CHATS = "#/chat";
export const chatHref = (id) => `#/chat/f/${id}`;
/** Where a 1-on-1 chat opens: your partner's is the partner chat; anyone else's, their friend chat. */
export const dmHref = (c) => (c?.partner ? c.href || "#/chat/partner" : chatHref(c.id));
export const S = { me: null, joined: null, community: false, unread: { notifications: 0, chats: 0, requests: 0, friends: 0 } };
/** The community is switched on for this server and you've joined it. */
export const communityOn = () => !!(store.features?.community && S.joined);

export const sapi = (path, opts) => api(`/api/social${path}`, opts);
export const post = (path, body) => sapi(path, { method: "POST", body: body ?? {} });
export const del = (path) => sapi(path, { method: "DELETE" });
export const patchSocial = (path, body) => sapi(path, { method: "PATCH", body });

/** Your community profile (cached; force to ask again). Updates the badges. */
export async function loadMe(force = false) {
  if (S.joined !== null && !force) return S;
  const r = await sapi("/me");
  S.joined = !!r.joined;
  S.community = !!r.community;
  S.me = r.me ? { ...r.me, counts: r.counts, admin: r.admin } : null;
  if (r.unread) setUnread(r.unread);
  return S;
}

// ── badges ──
export function setUnread(u) {
  S.unread = { ...S.unread, ...(u || {}) };
  const n = (S.unread.notifications || 0) + (S.unread.chats || 0) + (S.unread.requests || 0);
  const b = document.getElementById("side-community-badge");
  if (b) { b.textContent = n > 99 ? "99+" : n; b.classList.toggle("hidden", !n); }
  paintFriendsBadge();
  bus.emit("community:unread", S.unread);
}
let summaryTimer = 0;
export function refreshUnread() {
  clearTimeout(summaryTimer);
  summaryTimer = setTimeout(() => { if (S.me) sapi("/summary").then((r) => setUnread(r.unread)).catch(() => {}); }, 250);
}

// ── people ──
/**
 * A community photo, video or voice note's address as this page must ask for it, or null when it
 * isn't one. In the Android app the page runs on https://localhost and only /api/… and /media/…
 * GETs are passed on to the server, so there it's the /api/social/media/… copy of the address.
 */
export function socialSrc(u) {
  if (typeof u !== "string" || !/^\/social\/media\/s[a-f0-9]{32}\.[a-z0-9]{2,5}$/.test(u)) return null;
  return isNative ? "/api" + u : u;
}
const safeUrl = socialSrc;
export const initialOf = (p) => (p?.name || p?.username || "?").trim().charAt(0).toUpperCase() || "?";

/** A round picture: their photo, or their initial on the theme colour. */
export function avatar(p, size = "") {
  const src = safeUrl(p?.avatar);
  const el = h("span.avatar.c-av" + (size ? "." + size : ""), { "aria-hidden": "true" });
  if (src) {
    const img = h("img.av-img", { src, alt: "", loading: "lazy", decoding: "async" });
    img.addEventListener("error", () => img.replaceWith(initialOf(p)), { once: true });
    el.append(img);
  } else el.append(initialOf(p));
  return el;
}
export const nameOf = (p) => h("span.no-i18n", p?.name || "Someone");
export const handle = (p) => h("span.c-handle.no-i18n", `@${p?.username || ""}`);
export const profileUrl = (p) => `${BASE}/u/${encodeURIComponent(p.username)}`;

/** Friend chats with new messages, and message requests: counted on Chat's badge. */
export function friendsUnread() {
  const u = S.unread || {};
  return (u.chats || 0) + (u.requests || 0);
}
/** Friend requests waiting for you: the badge on Friends. */
export function paintFriendsBadge() {
  const n = S.unread?.friends || 0;
  for (const b of document.querySelectorAll("#side-friends-badge, #inbox-friends-badge")) { b.textContent = n > 99 ? "99+" : String(n); b.classList.toggle("hidden", !n); }
}
bus.on("chat:friends-badge", paintFriendsBadge);

/** Someone's profile: their community page, or (friends only) a sheet. */
export function openPerson(p) {
  if (!p?.username) return;
  if (communityOn()) { navigate(profileUrl(p)); return; }
  personSheet(p.username);
}
export async function personSheet(username, after) {
  let r;
  try { r = await sapi(`/people/${encodeURIComponent(username)}`); } catch (e) { return fail(e); }
  const p = r.person, rel = r.relation || {};
  sheet(null, (close) => {
    const act = async (action, msg) => { try { await post(`/friends/${p.id}/${action}`); if (msg) toast(msg); close(); after?.(); } catch (e) { fail(e); } };
    const message = async () => { try { const c = await post(`/chats/dm/${p.id}`); close(); navigate(dmHref(c)); } catch (e) { fail(e); } };
    const friendBtn = r.me ? null
      : rel.friend === "friends" ? h("button.btn.ghost.block", { onclick: async () => { if (await confirmBox(`Remove ${p.name} as a friend?`)) act("remove", "Removed"); } }, "Unfriend")
      : rel.friend === "sent" ? h("button.btn.ghost.block", { onclick: () => act("cancel", "Request cancelled") }, "Cancel friend request")
      : rel.friend === "received" ? h("div.row", h("button.btn.grow", { onclick: () => act("accept", `You and ${p.name} are friends`) }, "Accept"), h("button.btn.ghost.grow", { onclick: () => act("decline") }, "Decline"))
      : h("button.btn.block", { onclick: () => act("request", "Friend request sent") }, "Add friend");
    return h("div.profile-sheet",
      h("div.ps-head", avatar(p, "xl"), h("h2.no-i18n", p.name), h("div.muted.no-i18n", `@${p.username}`), p.bio ? h("p.ps-bio.no-i18n", p.bio) : null,
        rel.friend === "friends" ? h("span.chip.on", "Friends") : null),
      h("div.ps-actions",
        r.me ? null : h("button.btn.block", { onclick: message }, r.message_is_request ? "Send a message request" : "Message"),
        friendBtn,
        r.me ? null : h("button.btn.line.block", { onclick: () => { close(); personMenu(p, rel, after); } }, "More…")));
  });
}

/** A person as a list row: picture, name, @username (and whatever `sub` adds). */
export function personRow(p, { sub, trailing, onclick } = {}) {
  return row({ lead: avatar(p), title: h("span", nameOf(p), p.private ? h("span.c-lock", { title: "Private account", "aria-label": "Private account" }, " 🔒") : null),
    sub: sub ?? h("span", handle(p)), trailing, chevron: !trailing, onclick: onclick || (() => openPerson(p)) });
}

// ── text ──
// Text people wrote, with #tags and @mentions as links. Built from text nodes only.
const TOKEN = /(#[\p{L}\p{N}_]{2,40}|@[a-z0-9_.]{3,32}|https?:\/\/[^\s<>"']{3,200})/giu;
export function rich(text, tag = "div.c-text") {
  const el = h(tag + ".no-i18n");
  let last = 0;
  for (const m of String(text || "").matchAll(TOKEN)) {
    if (m.index > last) el.append(text.slice(last, m.index));
    const t = m[0];
    if (t[0] === "#") el.append(communityOn() ? h("a.c-tag", { href: `${BASE}/feed?q=${encodeURIComponent(t.toLowerCase())}` }, t) : t);
    else if (t[0] === "@") el.append(communityOn() ? h("a.c-tag", { href: `${BASE}/u/${encodeURIComponent(t.slice(1).toLowerCase())}` }, t) : h("button.c-tag.linklike", { type: "button", onclick: () => personSheet(t.slice(1).toLowerCase()) }, t));
    else el.append(h("a.c-link", { href: t, target: "_blank", rel: "noopener noreferrer nofollow" }, t.replace(/^https?:\/\//, "").slice(0, 60)));
    last = m.index + t.length;
  }
  if (last < String(text || "").length) el.append(String(text).slice(last));
  return el;
}

export const when = (ts) => (ts ? ago(ts) : "");
/** A friend's presence ("Online", "Last seen 5 min ago"), or "" when they don't share it. */
export const presenceText = (pr) => (!pr ? "" : pr.online ? "Online" : pr.last_seen ? `Last seen ${ago(pr.last_seen)}` : "");
/** The same as a small line with a green dot when online. */
export function presenceLine(pr) {
  const t = presenceText(pr);
  return t ? h("span.c-pres" + (pr.online ? ".on" : ""), h("i", { "aria-hidden": "true" }), t) : null;
}
// The community's topic flairs and post reactions (the server checks the same lists).
export const FLAIRS = { daily_life: "Daily Life", finance: "Finance", wellbeing: "Wellbeing", food: "Food", pets: "Pets", ask: "Ask Community" };
export const REACTIONS = ["❤️", "👏", "😂", "🔥", "🫂"];

// ── files ──
/** Pick a file from the phone (photos, or photos and videos, or audio). */
export function pickFile(accept = "image/*", capture = "") {
  return new Promise((resolve) => {
    const inp = h("input", { type: "file", accept });
    if (capture) inp.setAttribute("capture", capture);   // opens the camera on phones
    inp.addEventListener("change", () => resolve(inp.files?.[0] || null), { once: true });
    inp.click();
  });
}
/** Shrink a photo before sending (drops hidden location data); videos and audio go as they are. */
async function prepare(file) {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  try {
    const { shrinkImage } = await import("../app/layout.js");
    return await shrinkImage(file, { max: 1800 });
  } catch { return file; }
}
// keep: send the file as it is (a chat photo that was already sized, e.g. in HD)
export async function upload(file, kind, { keep = false } = {}) {
  if (!file) return null;
  const k = kind === "chat" ? "file" : "photo";
  if (!file.type?.startsWith("image/")) checkSize(file, k);   // videos and files: as they are
  const blob = keep ? file : await prepare(file);
  checkSize({ size: blob.size, type: blob.type || file.type }, k);   // photos: once shrunk
  const name = file.name ? `&name=${encodeURIComponent(file.name.slice(0, 200))}` : "";   // lets the server tell Office files apart
  return sapi(`/upload?kind=${kind}${name}`, { method: "POST", raw: blob, type: blob.type || file.type || "application/octet-stream", label: file.name || "File" });
}

// ── what you can do about a person ──
export async function blockPerson(p, after) {
  if (!(await confirmBox(`Block ${p.name}? You won't see each other here, can't message each other, and your friendship and follows end. They aren't told.`, { ok: "Block", danger: true }))) return;
  try { await post(`/block/${p.id}`); toast(`Blocked ${p.name}`); after?.(); } catch (e) { fail(e); }
}
const REASONS = [["spam", "Spam"], ["harassment", "Bullying or harassment"], ["hate", "Hate speech"], ["nudity", "Nudity or sexual content"],
  ["violence", "Violence or threats"], ["scam", "Scam or fraud"], ["self_harm", "Self-harm"], ["other", "Something else"]];
/** Report a person, post, comment or message to the admins. */
export function report(target, id, what = "this") {
  sheet(`Report ${what}`, (close) => {
    const note = h("textarea", { rows: 3, maxlength: 500, placeholder: "Anything the admins should know (optional)" });
    let reason = "";
    const pick = h("div.c-reasons", REASONS.map(([k, l]) => h("button.chip", { type: "button", onclick: (e) => {
      reason = k; pick.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c === e.currentTarget)); } }, l)));
    return h("div.stack",
      h("p.muted", "Reports go to the people who run this Meowfee. They don't tell anyone who reported."),
      pick, note,
      h("button.btn.block", { type: "button", onclick: async () => {
        if (!reason) return toast("Pick a reason");
        try { await post("/reports", { target, target_id: id, reason, note: note.value.trim() }); close(); toast("Thanks. The admins will take a look."); } catch (e) { fail(e); }
      } }, "Send report"));
  });
}
export function personMenu(p, rel, after) {
  const items = [];
  if (rel?.friend === "friends") items.push({ icon: "user", label: "Unfriend", onclick: async () => { if (await confirmBox(`Remove ${p.name} as a friend?`)) { await post(`/friends/${p.id}/remove`).catch(fail); after?.(); } } });
  if (rel?.follows_you === "accepted") items.push({ icon: "users", label: "Remove follower", onclick: async () => { await post(`/follow/${p.id}/remove_follower`).catch(fail); after?.(); } });
  items.push({ icon: "alert", label: "Report", onclick: () => report("user", p.id, p.name) });
  items.push(rel?.blocked ? { icon: "unlock", label: "Unblock", onclick: async () => { await del(`/block/${p.id}`).catch(fail); after?.(); } }
    : { icon: "lock", label: "Block", onclick: () => blockPerson(p, after) });
  choose(p.name, items);
}

export const isMine = (p) => p?.id === store.me?.id;
