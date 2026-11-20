// chat/friends — Chat → Friends: add people by their exact username, answer friend
// requests, and chat with friends one-to-one or in groups. Works whether or not the
// community is switched on; nothing from your couple space is shown to friends.
//   #/chat/friends   requests, your chats and your friends
//   #/chat/f/<id>    a chat with a friend (or a group)
import { h, bus, store, toast, fail } from "../core.js";
import { card, list, button, glyph } from "../ui/kit.js";
import { S, sapi, post, loadMe, setUnread, refreshUnread, personRow, personSheet, handle } from "../community/shared.js";
import { chatList, conversation } from "../community/chat.js";
import { chatTabs } from "./index.js";

export async function friendsScreen(view, params = []) {
  const id = params[0] === "f" ? Number(params[1]) : 0;
  const tabs = chatTabs();
  if (id) {
    const box = h("div.f-conv");
    view.append(h("div.friends-page.f-chatpage", tabs, box));
    const stop = await conversation(box, id, (t) => { const el = document.querySelector(".topbar .title"); if (el) el.textContent = t; });
    return stop;
  }
  const body = h("div.friends-body", h("div.chat-loading", h("span.spinner"), "Loading…"));
  view.append(h("div.friends-page", tabs, body));
  let seq = 0;
  const draw = async () => {
    const mine = ++seq;
    try {
      const out = await friendsPage(draw);
      if (mine === seq) body.replaceChildren(...out.filter(Boolean));
    } catch (e) {
      if (mine === seq) body.replaceChildren(h("div.card.center", h("p", "Couldn't load your friends."), h("small.muted", e.message), h("div.spacer"), button("Try again", draw)));
    }
  };
  await draw();
  const off = bus.on("ws:social", (m) => { if (m.what === "graph" || m.what === "notif" || m.chat) draw(); });
  return () => off();
}

async function friendsPage(redraw) {
  await loadMe(true);
  const [fr] = await Promise.all([sapi("/friends")]);
  // Friend requests are the notifications here (with the community off, the only kind).
  if (!store.features?.community && S.unread?.notifications) post("/notifications/read").then((r) => setUnread(r.unread)).catch(() => {});
  const answer = (path, msg) => async () => { try { await post(path); if (msg) toast(msg); redraw(); refreshUnread(); } catch (e) { fail(e); } };
  const message = (p) => async (e) => { e?.stopPropagation(); try { const c = await post(`/chats/dm/${p.id}`); location.hash = `#/chat/f/${c.id}`; } catch (err) { fail(err); } };
  const chats = await chatList(redraw);
  return [
    addCard(redraw),
    fr.incoming.length ? card({ title: `Friend requests (${fr.incoming.length})`, icon: "bell" }, list(fr.incoming.map((p) => personRow(p, {
      onclick: () => personSheet(p.username, redraw),
      trailing: h("span.row", button("Accept", answer(`/friends/${p.id}/accept`, `You and ${p.name} are friends`), { kind: "" }), button("Decline", answer(`/friends/${p.id}/decline`))) })))) : null,
    ...chats,
    card({ title: `Friends (${fr.friends.length})`, icon: "users" }, fr.friends.length ? list(fr.friends.map((p) => personRow(p, {
      onclick: () => personSheet(p.username, redraw),
      trailing: h("button.icon-btn", { type: "button", "aria-label": `Message ${p.name}`, onclick: message(p) }, glyph("chat")) })))
      : h("p.muted", "No friends yet. Add someone by their username above.")),
    fr.outgoing.length ? card({ title: "Sent requests", icon: "clock" }, list(fr.outgoing.map((p) => personRow(p, {
      onclick: () => personSheet(p.username, redraw), trailing: button("Cancel", answer(`/friends/${p.id}/cancel`)) })))) : null,
  ];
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
  return card({ title: "Add a friend", icon: "add" },
    h("small.muted", "Type their exact username. They'll get a request, and you can chat once they accept."), form,
    h("div.f-mine", h("small.muted", "Your username: "), handle({ username: store.me?.username }),
      button("Share", () => share(store.me?.username))));
}

async function share(u) {
  const text = `Add me on Meowfee: @${u}`;
  try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(`@${u}`); toast("Username copied"); } } catch {}
}
