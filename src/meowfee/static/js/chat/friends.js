// chat/friends — Friends, a place of its own: your friends, friend requests (incoming
// and sent), and adding people by their exact username. Chatting with a friend happens
// in Chat, next to your partner and your notes. Nothing from your couple space is
// shown to friends.
//   #/friends            your friends
//   #/friends/requests   requests you got and sent
//   #/friends/add        add a friend, and how friends see you
// and the chat itself: friendChat() for #/chat/f/<id>
import { h, bus, store, toast, fail, sheet } from "../core.js";
import { pickImage, uploadPicture } from "../app/layout.js";
import { card, list, button, glyph, segmented, empty } from "../ui/kit.js";
import {
  S,
  sapi,
  post,
  loadMe,
  setUnread,
  refreshUnread,
  personRow,
  personSheet,
  handle,
  avatar,
  dmHref,
  presenceLine,
} from "../community/shared.js";
import { conversation, newGroup } from "../community/chat.js";
import { pinChat } from "./pane.js";
import { patch } from "../application/remote.js";
import { navigate } from "../ui/shell/history.js";

/** A chat with a friend (or a group), pinned to the screen like the partner chat. */
export async function friendChat(view, id, split = false) {
  const box = h("div.chat.f-conv");
  view.append(box);
  const hook = {};
  const pin = pinChat({ split, el: box, onResize: () => hook.resized?.() });
  const stop = await conversation(box, id, (t) => { const el = document.querySelector(".appbar .title"); if (el && box.isConnected) el.textContent = t; }, { fit: () => pin.fit(), hook });
  return () => { pin.stop(); stop?.(); };
}

const SECTIONS = ["", "requests", "add"];
export const friendsRoutes = { friends: { title: () => "Friends", render: friendsScreen } };

async function friendsScreen(view, params = []) {
  const tab = SECTIONS.includes(params[0]) ? params[0] : "";
  const tabs = h("div.friends-tabs");
  const body = h("div.friends-body", h("div.chat-loading", h("span.spinner"), "Loading…"));
  view.append(h("div.friends-page", tabs, body));
  let seq = 0;
  const draw = async () => {
    const mine = ++seq;
    try {
      await loadMe(true);
      const fr = await sapi("/friends");
      if (mine !== seq) return;
      const n = fr.incoming.length;
      tabs.replaceChildren(segmented([["", "Friends", "users"], ["requests", n ? `Requests (${n})` : "Requests", "bell"], ["add", "Add", "add"]], tab,
        (v) => { navigate(v ? `#/friends/${v}` : "#/friends"); }, { label: "Friends" }));
      setUnread({ friends: n });
      const out = tab === "requests" ? requestsTab(fr, draw) : tab === "add" ? [addCard(draw), youCard(draw)] : friendsTab(fr, draw);
      body.replaceChildren(...out.filter(Boolean));
    } catch (e) {
      if (mine === seq) body.replaceChildren(h("div.card.center", h("p", "Couldn't load your friends."), h("small.muted", e.message), h("div.spacer"), button("Try again", draw)));
    }
  };
  // Friend requests are the notifications here (with the community off, the only kind).
  if (!store.features?.community && S.unread?.notifications) post("/notifications/read").then((r) => setUnread(r.unread)).catch(() => {});
  await draw();
  const off = bus.on("ws:social", (m) => { if (m.what === "graph" || m.what === "notif") draw(); });
  return () => off();
}

const message = (p) => async (e) => { e?.stopPropagation(); try { const c = await post(`/chats/dm/${p.id}`); navigate(dmHref(c)); } catch (err) { fail(err); } };
const answer = (path, msg, redraw) => async () => { try { await post(path); if (msg) toast(msg); redraw(); refreshUnread(); } catch (e) { fail(e); } };

function friendsTab(fr, redraw) {
  if (!fr.friends.length) {
    return [empty({ icon: "users", title: "No friends yet", text: "Add people by their username. Once they accept, you can chat with them in Chat.",
      action: { label: "Add a friend", onclick: () => { navigate("#/friends/add"); } } }),
    fr.incoming.length ? card({}, h("p", `You have ${fr.incoming.length} friend request${fr.incoming.length > 1 ? "s" : ""}.`), button("See requests", () => { navigate("#/friends/requests"); }, { kind: "" })) : null];
  }
  const q = h("input.no-i18n", { type: "search", placeholder: `Search ${fr.friends.length} friends`, "aria-label": "Search friends", autocomplete: "off" });
  const rows = fr.friends.map((p) => {
    const r = personRow(p, { onclick: () => personSheet(p.username, redraw), sub: h("span", handle(p), p.presence ? " · " : "", presenceLine(p.presence)),
      trailing: h("button.icon-btn", { type: "button", "aria-label": `Message ${p.name}`, title: "Message", onclick: message(p) }, glyph("chat")) });
    r.dataset.name = `${p.name} ${p.username}`.toLowerCase();
    return r;
  });
  const none = h("p.muted.hidden", "No friends match");
  q.addEventListener("input", () => {
    const t = q.value.trim().toLowerCase(); let shown = 0;
    rows.forEach((r) => { const on = !t || r.dataset.name.includes(t); r.classList.toggle("hidden", !on); shown += on; });
    none.classList.toggle("hidden", shown > 0);
  });
  return [
    h("div.friends-tools", fr.friends.length > 5 ? q : null,
      h("div.row.wrap", button("Add friend", () => { navigate("#/friends/add"); }, { icon: "add", kind: "" }), button("New group", () => newGroup(), { icon: "users" }))),
    card({ title: `Friends (${fr.friends.length})`, icon: "users" }, list(rows), none),
  ];
}

function requestsTab(fr, redraw) {
  if (!fr.incoming.length && !fr.outgoing.length) return [empty({ icon: "bell", title: "No friend requests", text: "When someone adds you, it shows up here.", action: { label: "Add a friend", onclick: () => { navigate("#/friends/add"); } } })];
  return [
    fr.incoming.length ? card({ title: `Wants to be friends (${fr.incoming.length})`, icon: "bell" }, list(fr.incoming.map((p) => personRow(p, {
      onclick: () => personSheet(p.username, redraw),
      trailing: h("span.row", button("Accept", answer(`/friends/${p.id}/accept`, `You and ${p.name} are friends`, redraw), { kind: "" }), button("Decline", answer(`/friends/${p.id}/decline`, null, redraw))) })))) : null,
    fr.outgoing.length ? card({ title: `Sent (${fr.outgoing.length})`, icon: "clock" }, h("small.muted", "Waiting for them to accept."), list(fr.outgoing.map((p) => personRow(p, {
      onclick: () => personSheet(p.username, redraw), trailing: button("Cancel", answer(`/friends/${p.id}/cancel`, "Request cancelled", redraw)) })))) : null,
  ];
}

// You, as friends see you: your picture and "About me" (the same as on your profile).
function youCard(redraw) {
  const me = S.me || {};
  const photo = async () => {
    const f = await pickImage(); if (!f) return;
    try { toast("Uploading your picture…"); await uploadPicture("avatar", f); await loadMe(true); toast("Profile picture updated"); redraw(); } catch (e) { fail(e); }
  };
  const editBio = () => sheet("About me", (close) => {
    const t = h("textarea.no-i18n", { rows: 3, maxlength: 300, placeholder: "A line about you" }); t.value = store.me?.profile?.bio || "";
    return h("div.stack", t, h("small.muted", "Your partner and your friends see this."),
      h("button.btn.block", { onclick: async () => {
        try { const r = await patch("/api/me", { profile: { bio: t.value.trim().slice(0, 300) } }); store.me = r.user; await loadMe(true); close(); toast("Saved"); redraw(); } catch (e) { fail(e); }
      } }, "Save"));
  });
  return card({ title: "How friends see you", icon: "user", cls: "f-you" },
    h("div.f-you-row",
      h("button.f-you-av", { type: "button", onclick: photo, "aria-label": "Change profile picture" }, avatar(me, "lg"), h("i.av-cam", "📷")),
      h("div.grow", h("b.no-i18n", me.name || store.me?.display_name || ""), h("div", handle(me)),
        me.bio ? h("p.f-you-bio.no-i18n", me.bio) : h("small.muted", "No “About me” yet"))),
    h("div.row.f-you-acts", button("Change photo", photo), button(me.bio ? "Edit about me" : "Add about me", editBio)));
}

// Add a friend: their exact username (so nobody can be found by guessing names).
function addCard(redraw) {
  const input = h("input.no-i18n", { type: "text", placeholder: "their username", autocapitalize: "none", autocomplete: "off", spellcheck: "false", maxlength: 40, "aria-label": "Username" });
  const go = h("button.btn", { type: "submit" }, "Add");
  const form = h("form.f-add", { onsubmit: async (e) => {
    e.preventDefault();
    const name = input.value.trim().toLowerCase().replace(/^@/, "");
    if (name.length < 2) return toast("Type their username");
    if (name === store.me?.username) return toast("That's you!");
    go.disabled = true;
    try {
      const found = (await sapi(`/search?q=${encodeURIComponent(name)}`)).find((p) => p.username === name);
      if (!found) return toast(`No one has the username @${name}`);
      if (found.friend) { toast(`You're already friends with ${found.name}`); return personSheet(found.username, redraw); }
      const r = await post(`/friends/${found.id}/request`);
      toast(r.friend === "friends" ? `You and ${found.name} are friends` : `Friend request sent to ${found.name}`);
      input.value = ""; redraw();
    } catch (err) { fail(err); } finally { go.disabled = false; }
  } }, h("span.f-at", "@"), input, go);
  requestAnimationFrame(() => { if (input.isConnected && matchMedia("(min-width: 900px)").matches) input.focus({ preventScroll: true }); });
  return card({ title: "Add a friend", icon: "add" },
    h("small.muted", "Type their exact username. They'll get a request, and you can chat once they accept."), form,
    h("div.f-mine", h("small.muted", "Your username: "), handle({ username: store.me?.username }),
      button("Share", () => share(store.me?.username), { icon: "share" })));
}

async function share(u) {
  const text = `Add me on Meowfee: @${u}`;
  try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(`@${u}`); toast("Username copied"); } } catch {}
}
