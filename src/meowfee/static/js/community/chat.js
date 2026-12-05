// community/chat — your chats and message requests, starting a chat or a group, and
// a conversation with friends that works like the partner chat (see conversation()).
import { h, bus, store, toast, fail, sheet, confirmBox, dateLabel, dayKey, timeOf, backLayer, lazy, backend, CREDENTIALS } from "../core.js";
import { card, list, row, empty, button, choose, glyph, banner } from "../ui/kit.js";
import { BASE, CHATS, chatHref, dmHref, presenceText, openPerson, sapi, post, del, avatar, nameOf as personName, when, pickFile, upload, report, blockPerson, setUnread, refreshUnread } from "./shared.js";
import { voicePlayer } from "../chat/voice.js";
import { clock, fileSize, fileIcon, rich, plain, emojiCount, callLine } from "../chat/format.js";
import { startCall } from "../chat/calls.js";
import { plainIcon } from "../ui/primitives/icons.js";
import { catArt } from "../ui/brand.js";
import { compressImage, imageSize, videoMeta, viewPhoto, viewGallery } from "../chat/media.js";
import { useEmoji, emojiPicker } from "../chat/emoji.js";
import { openSearch, markTerm } from "../chat/search.js";
import { expressionPanel, renderSticker } from "../chat/panel.js";
import { EFFECTS, playEffect, effectFor, bigEmojiAnim } from "../chat/effects.js";
// The photo editor (doodles, stickers, edit photo) loads the first time it's opened.
const openEditor = lazy(new URL("../chat/editor.js", import.meta.url), "openEditor");
import { eventSheet, eventBlock, checklistSheet, checklistBlock, pollSheet, pollBlock, recordVideoNote, downloadIcs } from "../chat/extras.js";
import { SEND_SVG, MIC_SVG, svgBtn, attachSheet, effectsSheet, mediaSendSheet, recordVoice, voiceFile, shareLocation, dictate, canDictate } from "../chat/compose.js";
import { play } from "../fx/sound.js";

const EFFECT_KINDS = ["text", "sticker", "gif", "photo"];
const chatAvatar = (c) => avatar({ name: c.title, avatar: c.avatar });
const preview = (c) => {
  const m = c.last;
  if (!m) return c.state === "request" ? "Wants to message you" : "Say hi 👋";
  if (m.deleted) return "Message unsent";
  const who = m.user === store.me.id ? "You: " : c.kind === "group" ? `${c.members.find((x) => x.id === m.user)?.name?.split(" ")[0] || "Someone"}: ` : "";
  return who + ({ photo: "📷 Photo", video: "🎬 Video", voice: "🎤 Voice message", file: `📎 ${m.meta?.name || "File"}`, call: m.body || "📞 Call", post: "↗ Shared a post", system: m.body }[m.kind] || m.body);
};

// ── the list ──
export async function chatList(redraw) {
  let r;
  try { r = await sapi("/chats"); } catch (e) { return [empty({ icon: "alert", title: "Couldn't load your chats", text: e.message })]; }
  const item = (c) => row({ lead: chatAvatar(c), title: h("span.no-i18n", c.title),
    sub: h("span.no-i18n" + (c.unread ? ".c-unread-t" : ""), preview(c)), value: when(c.at),
    badge: c.unread && !c.muted ? h("span.c-count", String(c.unread)) : c.muted ? "🔕" : null,
    onclick: () => (location.hash = chatHref(c.id)) });
  return [
    h("div.row.c-chat-tools", button("New chat", () => newChat(), { icon: "add", kind: "" }), button("New group", () => newGroup(), { icon: "users" })),
    r.requests.length ? card({ title: `Message requests (${r.requests.length})`, icon: "bell", cls: "c-requests" },
      h("small.muted", "From people who aren't your friends. They won't know you've seen it until you accept."), list(r.requests.map(item))) : null,
    r.chats.length ? card({}, list(r.chats.map(item)))
      : empty({ icon: "chat", title: "No chats yet", text: "Message a friend, or make a group.", action: { label: "New chat", onclick: () => newChat() } }),
  ];
}

async function friendsList() { return (await sapi("/friends")).friends; }

export async function newChat() {
  let friends = [];
  try { friends = await friendsList(); } catch (e) { return fail(e); }
  sheet("New chat", (close) => {
    const q = h("input", { type: "search", placeholder: "Search friends or anyone by name", "aria-label": "Search" });
    const box = h("div");
    const draw = async () => {
      const t = q.value.trim().toLowerCase();
      let people = friends.filter((f) => !t || f.name.toLowerCase().includes(t) || f.username.includes(t));
      if (t.length >= 2) { try { const more = await sapi(`/search?q=${encodeURIComponent(t)}`); people = [...people, ...more.filter((m) => !people.some((p) => p.id === m.id))]; } catch {} }
      box.replaceChildren(people.length ? list(people.map((p) => row({ lead: avatar(p), title: personName(p), sub: h("span.no-i18n", `@${p.username}${friends.some((f) => f.id === p.id) ? " · friend" : ""}`), chevron: true,
        onclick: async () => { try { const c = await post(`/chats/dm/${p.id}`); close(); location.hash = dmHref(c); } catch (e) { fail(e); } } })))
        : h("p.muted", t ? "No one found" : "Add friends first, or search for someone."));
    };
    let tm = 0;
    q.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(draw, 250); });
    draw();
    return h("div.stack", q, box);
  });
}

export async function newGroup(preset = []) {
  let friends = [];
  try { friends = await friendsList(); } catch (e) { return fail(e); }
  if (!friends.length) return toast("Groups are made with friends: add some first");
  sheet("New group", (close) => {
    const title = h("input.no-i18n", { maxlength: 60, placeholder: "Group name", "aria-label": "Group name" });
    const picked = new Set(preset);
    const go = h("button.btn.block", { type: "button" }, "Create group");
    const items = friends.map((f) => {
      const cb = h("input", { type: "checkbox", checked: picked.has(f.id), "aria-label": f.name });
      cb.addEventListener("change", () => { cb.checked ? picked.add(f.id) : picked.delete(f.id); go.textContent = picked.size ? `Create group (${picked.size + 1})` : "Create group"; });
      return h("label.c-pick", cb, avatar(f, "xs"), personName(f));
    });
    go.addEventListener("click", async () => {
      if (!title.value.trim()) return toast("Name the group");
      if (!picked.size) return toast("Pick at least one friend");
      go.disabled = true;
      try { const c = await post("/chats/group", { title: title.value, users: [...picked] }); close(); location.hash = chatHref(c.id); } catch (e) { fail(e); go.disabled = false; }
    });
    return h("div.stack", title, h("div.c-picks", items), go);
  });
}

// ── a conversation ──
// A friend's chat (or a group) looks and works like the partner chat: the same header
// (calls, search, info), the same composer (emoji, stickers & GIFs, 📎 with photos &
// videos, camera, documents, video notes, doodles, view once, location, polls, events,
// checklists, effects, dictation), voice notes you can pause and review, replies (swipe
// or long-press), reactions, editing and unsending. Couple-only things (nudges, sharing
// your screen with your partner, Send later, pins and disappearing messages) stay in the
// partner chat.
const LABEL = { photo: "📷 Photo", video: "🎥 Video", voice: "🎤 Voice message", file: "📄 Document", poll: "📊 Poll", location: "📍 Location", gif: "GIF", sticker: "Sticker", event: "📅 Event", checklist: "📝 List", post: "↗ Post" };
const DEFAULT_QUICK = ["❤️", "😂", "😮", "😢", "🙏", "👍"];
const quickReacts = () => { const q = store.me?.profile?.quick_reactions; return Array.isArray(q) && q.length === 6 ? q : DEFAULT_QUICK; };
const summary = (m) => (m.kind === "text" ? plain(m.body || "") : `${LABEL[m.kind] || ""}${m.body && m.kind !== "sticker" ? " " + plain(m.body) : ""}`.trim());

export async function conversation(view, chatId, setTitle, { fit, hook } = {}) {
  let data;
  try { data = await sapi(`/chats/${chatId}`); } catch (e) { view.append(empty({ icon: "alert", title: "This chat isn't available", text: e.message, action: { label: "All chats", onclick: () => (location.hash = CHATS) } })); return () => {}; }
  let chat = data.chat, msgs = data.messages, more = data.more;
  let replyTo = null, editing = null, effect = null, term = "", flash = null, typingT = 0;
  const uploads = new Map(), seen = new Set(msgs.map((m) => m.id));
  const me = store.me.id;
  const byId = () => Object.fromEntries(chat.members.map((m) => [m.id, m]));
  const nameOf = (uid) => (uid === me ? "You" : byId()[uid]?.name || "Someone");
  const other = () => chat.members.find((m) => m.id !== me);
  setTitle?.(chat.title);

  const header = h("div.chat-head");
  const status = h("small.chat-status.no-i18n");
  const scroller = h("div.msgs", { role: "log", "aria-live": "polite" });
  const toBottom = h("button.to-bottom.hidden", { type: "button", "aria-label": "Jump to latest", onclick: () => { scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" }); } }, "⌄");
  const replyBar = h("div.reply-bar.hidden");
  const effectChip = h("button.effect-chip.hidden", { type: "button", onclick: () => { effect = null; paintEffect(); } });
  const composer = h("div.composer");
  const xpBox = h("div.xp-dock.hidden");
  const bottomBox = h("div.f-bottom");   // the composer, or a request / blocked notice
  view.append(header, h("div.msgs-wrap", scroller, toBottom), replyBar, effectChip, bottomBox, xpBox);

  // ── header: the same buttons as your partner's chat ──
  // calls are between friends only (the server refuses the rest)
  const canCall = () => chat.kind === "dm" && chat.state === "active" && !chat.blocked && !!chat.friend && !!other();
  const call = (video) => { const o = other(); if (o) startCall(video, { peer: { id: o.id, name: o.name, avatar: o.avatar || null }, chat: chatId }); };
  const subtitle = () => (chat.kind === "group" ? chat.members.filter((m) => m.state === "active").map((m) => m.name.split(" ")[0]).join(", ") : presenceText(chat.presence) || `@${other()?.username || ""}`);
  function drawHead() {
    header.replaceChildren(
      h("button.icon-btn.chat-back", { type: "button", "aria-label": "All chats", onclick: () => (location.hash = CHATS) }, "‹"),
      h("button.chat-who", { type: "button", onclick: settings }, chatAvatar(chat), h("div.grow", h("b.no-i18n", chat.title), status)),
      h("button.icon-btn", { type: "button", "aria-label": "Search messages", title: "Search", onclick: openFind }, plainIcon("search")),
      canCall() ? h("button.icon-btn", { type: "button", "aria-label": "Voice call", title: "Voice call", onclick: () => call(false) }, plainIcon("phone")) : null,
      canCall() ? h("button.icon-btn", { type: "button", "aria-label": "Video call", title: "Video call", onclick: () => call(true) }, plainIcon("video", "🎥")) : null,
      h("button.icon-btn", { type: "button", "aria-label": "Chat info", title: "Chat info", onclick: settings }, plainIcon("more", "⋮")));
    paintStatus();
  }
  let typingName = "";
  function paintStatus() {
    status.textContent = typingName ? (chat.kind === "group" ? `${typingName} is typing…` : "typing…") : subtitle();
    status.classList.toggle("live", !!typingName);
  }

  // ── search: the partner chat's search bar, over this chat ──
  const toMsg = (m) => ({ ...m, user_id: m.user, created_at: m.at });
  function openFind() {
    openSearch({ header, nameOf, themLabel: chat.kind === "group" ? "From others" : "From them",
      setTerm: (t) => { if (t !== term) { term = t; draw(true); } },
      jump: (id, opts) => jump(id, opts),
      find: async (qs) => (await sapi(`/chats/${chatId}/search?${new URLSearchParams(qs)}`)).map(toMsg),
      findDate: async (ts) => {
        for (let i = 0; i < 40 && more && (msgs[0]?.at || 0) > ts; i++) await loadOlder();
        return (msgs.find((m) => m.at >= ts) || msgs[msgs.length - 1])?.id || null;
      } });
  }
  async function jump(id, { top = false } = {}) {
    for (let i = 0; i < 40 && more && !msgs.some((m) => m.id === id); i++) await loadOlder();
    flash = { id, until: Date.now() + 2200 };
    draw(true);
    const el = scroller.querySelector(`[data-id="${id}"]`);
    el?.scrollIntoView({ block: top ? "start" : "center" });
  }

  // ── messages ──
  const atBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  const bottom = () => { scroller.scrollTop = scroller.scrollHeight; };
  const act = (m, body) => post(`/messages/${m.id}/act`, body).then(upsert);
  function draw(keepPlace = false) {
    const prevH = scroller.scrollHeight, prevTop = scroller.scrollTop, stick = atBottom();
    const out = [];
    if (more) out.push(h("div.center", button("Earlier messages", loadOlder, { icon: "clock" })));
    else if (msgs.length) out.push(h("div.msg.system", "🔒 This is the start of your chat"));
    else out.push(h("div.empty", catArt("peek"), chat.kind === "group" ? "Say hi to the group!" : `Say hi to ${chat.title}!`));
    let day = null, section = null;
    for (let i = 0; i < msgs.length; i++) {
      const m = msgs[i];
      const d = dayKey(new Date(m.at * 1000));
      if (d !== day) { section = h("section.day", h("div.day-sep", h("span", dateLabel(d)))); out.push(section); day = d; }
      const album = m.meta?.album && ["photo", "video"].includes(m.kind) && !m.meta.once && !m.deleted ? m.meta.album : null;
      if (album) {
        const group = [m];
        while (msgs[i + 1]?.meta?.album === album && msgs[i + 1].user === m.user && !msgs[i + 1].deleted) group.push(msgs[++i]);
        section.append(group.length > 1 ? albumBubble(group, msgs[i - group.length]) : bubble(m, msgs[i - 1]));
      } else section.append(m.kind === "system" ? h("div.msg.system.no-i18n", m.body) : bubble(m, msgs[i - 1]));
    }
    const tail = section || out;
    const add = (el) => (tail === out ? out.push(el) : tail.append(el));
    for (const u of uploads.values()) add(h("div.msg.me.pending", h("span", `${u.icon} ${u.name}`), h("div.meta", h("span.spinner"), h("span", "Sending…"))));
    const seenBy = seenLine();
    if (seenBy) add(seenBy);
    scroller.replaceChildren(...out);
    if (term) markTerm(scroller, term);
    if (keepPlace) scroller.scrollTop = scroller.scrollHeight - prevH + prevTop;
    else if (stick || !prevH) bottom();
    paintToBottom();
  }
  function seenLine() {
    const mine = [...msgs].reverse().find((m) => m.user === me && !m.deleted && m.kind !== "system");
    if (!mine || msgs[msgs.length - 1]?.id !== mine.id) return null;
    const readers = chat.members.filter((m) => m.id !== me && m.last_read >= mine.id);
    if (!readers.length) return null;
    return h("div.c-seen.muted", chat.kind === "dm" ? "Seen" : `Seen by ${readers.map((r) => r.name?.split(" ")[0] || "").join(", ")}`);
  }
  const paintToBottom = () => toBottom.classList.toggle("hidden", scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 300);
  scroller.addEventListener("scroll", paintToBottom, { passive: true });

  const ticks = (m) => {
    if (m.user !== me || ["system", "call"].includes(m.kind) || m.deleted) return null;
    const read = chat.members.some((x) => x.id !== me && x.last_read >= m.id);
    return read ? h("span.ticks.read", { title: "Read" }, "✓✓") : h("span.ticks", { title: "Sent" }, "✓");
  };
  function metaLine(m) {
    const meta = m.meta || {};
    return h("div.meta",
      meta.effect ? h("button.fx-replay", { type: "button", title: "Replay effect", "aria-label": "Replay effect", onclick: (e) => { e.stopPropagation(); playEffect(meta.effect); } }, EFFECTS.find((x) => x.id === meta.effect)?.icon || "✨") : null,
      m.edited ? h("span", "Edited") : null,
      h("time", { datetime: new Date(m.at * 1000).toISOString() }, timeOf(m.at)), ticks(m));
  }
  function reactsLine(m) {
    const reacts = Object.entries(m.reactions || {}).filter(([, us]) => us.length);
    if (!reacts.length) return null;
    const n = reacts.reduce((a, [, us]) => a + us.length, 0);
    return h("button.reacts", { type: "button", onclick: (e) => { e.stopPropagation(); whoReacted(m); } }, reacts.map(([e]) => e).join(""), n > 1 ? h("small", n) : null);
  }
  function whoReacted(m) {
    sheet("Reactions", (close) => h("ul.list", Object.entries(m.reactions || {}).flatMap(([e, us]) => us.map((uid) =>
      h("li", h("span", { style: { fontSize: "1.6rem" } }, e), h("div.grow.no-i18n", nameOf(uid)), uid === me ? h("button.btn.small.ghost", { type: "button", onclick: () => { close(); react(m, e); } }, "Remove") : null)))));
  }

  function content(m) {
    const meta = m.meta || {}, url = typeof meta.url === "string" && meta.url.startsWith("/social/media/") ? meta.url : null;
    const ratio = meta.w && meta.h ? `${meta.w} / ${meta.h}` : null;
    if (m.deleted) return h("span.deleted", m.user === me ? "🚫 You unsent a message" : "🚫 This message was unsent");
    switch (m.kind) {
      case "photo":
      case "video": {
        if (meta.once) return onceBlock(m, url);
        if (!url) return h("span", LABEL[m.kind]);
        if (m.kind === "video" && meta.round) return roundVideo(url, meta);
        const media = m.kind === "photo"
          ? h("img.media", { src: url, loading: "lazy", alt: m.body || "Photo", style: ratio ? { aspectRatio: ratio } : {}, onclick: (e) => { e.stopPropagation(); viewPhoto(url, m.body); } })
          : h("div.video-wrap", { onclick: (e) => { e.stopPropagation(); viewPhoto(url, m.body, null, { video: true }); } },
            h("video.media", { src: `${url}#t=0.1`, preload: "metadata", muted: true, playsinline: true, style: ratio ? { aspectRatio: ratio } : {} }), h("span.play", "▶"));
        return [media, meta.hd ? h("small.hd-tag", "HD") : null, meta.doodle ? h("small.hd-tag", "🎨") : null, m.body ? h("div.caption.no-i18n", rich(m.body)) : null];
      }
      case "gif":
        return url ? h("div.gif-wrap", { onclick: (e) => { e.stopPropagation(); viewPhoto(url, meta.title || "GIF"); } },
          h("img.media", { src: url, loading: "lazy", alt: meta.title || "GIF", style: ratio ? { aspectRatio: ratio } : {} }), h("small.gif-tag", "GIF")) : h("span", "GIF");
      case "sticker":
        return h("div.sticker-wrap", url ? h("img.sticker-img", { src: url, alt: m.body || "Sticker", loading: "lazy", width: 140, height: 140 }) : renderSticker(m, 140));
      case "voice":
        if (meta.once) return onceBlock(m, url);
        return url ? voicePlayer({ id: m.id, meta: { duration: meta.duration, peaks: meta.peaks } }, { mine: m.user === me, getSrc: async () => url }) : h("span", LABEL.voice);
      case "file":
        return h("a.file-card.no-i18n", { href: url, download: meta.name || "file", target: "_blank", rel: "noopener" },
          h("span.fi", fileIcon(meta.type, meta.name || "")), h("div.grow", h("b", meta.name || "Document"), h("small", `${fileSize(meta.size || 0)} · ${(meta.name || "").split(".").pop().toUpperCase()}`)), h("span.dl", "⬇"));
      case "poll": return pollBlock(m, nameOf, act);
      case "event": return eventBlock(m, nameOf, act);
      case "checklist": return checklistBlock(m, nameOf, act);
      case "location": {
        const { lat, lng } = meta;
        return h("a.loc-card.no-i18n", { href: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`, target: "_blank", rel: "noopener" },
          h("span.fi", plainIcon("pin", "📍")), h("div.grow", h("b", m.body || "Location"), h("small", `${(+lat).toFixed(5)}, ${(+lng).toFixed(5)}`)));
      }
      case "call": return callLine(m, "span.call-line.no-i18n");
      case "post": return sharedPost(meta.post);
      default: {
        const n = emojiCount(m.body);
        return n && n <= 3 ? h(`span.big-emoji.e${n}`, { class: n === 1 ? bigEmojiAnim(m.body.trim()) : "" }, m.body) : h("div.text.no-i18n", rich(m.body));
      }
    }
  }
  function roundVideo(url, meta) {
    const v = h("video", { src: `${url}#t=0.1`, preload: "metadata", playsinline: true });
    const ring = h("button.vnote", { type: "button", "aria-label": "Play video note", onclick: (e) => {
      e.stopPropagation();
      if (v.paused) { document.querySelectorAll(".vnote video").forEach((o) => o !== v && o.pause()); v.muted = false; v.play().catch(() => {}); ring.classList.add("playing"); }
      else { v.pause(); ring.classList.remove("playing"); }
    } }, v, h("span.play", "▶"), meta.duration ? h("small.dur", clock(meta.duration)) : null);
    v.addEventListener("ended", () => { ring.classList.remove("playing"); v.currentTime = 0; });
    v.addEventListener("timeupdate", () => ring.style.setProperty("--p", `${v.duration ? (100 * v.currentTime) / v.duration : 0}%`));
    return ring;
  }
  // View once: each of them can open it one time; you can't open what you sent.
  function onceBlock(m, url) {
    const label = { photo: "Photo", video: "Video", voice: "Voice message" }[m.kind];
    const opened = m.meta.opened_by || [];
    if (m.user === me) return h("span.once.sent", "①", ` ${label} · ${opened.length ? "Opened" : "View once"}`);
    if (opened.includes(me) || !url) return h("span.once.done", "①", ` ${label} · Opened`);
    return h("button.once", { type: "button", onclick: async (e) => {
      e.stopPropagation();
      try {
        const r = await fetch(backend(url), { credentials: CREDENTIALS, cache: "no-store" });
        if (!r.ok) throw new Error(r.status === 410 ? "Already opened" : "Couldn't open it");
        const obj = URL.createObjectURL(await r.blob());
        if (m.kind === "voice") {
          sheet("Voice message · view once", () => h("div.stack", voicePlayer({ id: m.id, meta: { duration: m.meta.duration, peaks: m.meta.peaks } }, { mine: true, getSrc: async () => obj }),
            h("small.muted", "This can be played once. It disappears when you close this.")), { onClose: () => URL.revokeObjectURL(obj) });
        } else viewPhoto(obj, "View once", null, { video: m.kind === "video", noSave: true });
      } catch (err) { fail(err); }
    } }, "①", ` ${label} · Tap to view once`);
  }
  function sharedPost(id) {
    const box = h("a.c-spost", { href: `${BASE}/post/${id}` }, h("small.muted", "Loading post…"));
    sapi(`/posts/${id}`).then(({ post: p }) => {
      const img = p.files?.find((f) => f.type?.startsWith("image/"));
      box.replaceChildren(h("div.c-who.small", avatar(p.author, "xs"), h("b", personName(p.author))), p.text ? h("div.c-spost-t.no-i18n", p.text.slice(0, 160)) : null, img ? h("img", { src: img.url, alt: "" }) : null);
    }).catch(() => box.replaceChildren(h("small.muted", "This post isn't available")));
    return box;
  }

  function bubble(m, prev) {
    const mine = m.user === me, meta = m.meta || {};
    const first = !prev || prev.user !== m.user || prev.kind === "system" || m.at - prev.at > 300;
    const media = ["photo", "video", "gif"].includes(m.kind) && !meta.once && !meta.round && !m.deleted;
    const cls = ["msg", mine ? "me" : "them", `k-${m.kind}`];
    if (media) cls.push("media-msg");
    if (!m.deleted && (["sticker"].includes(m.kind) || meta.round || (m.kind === "text" && emojiCount(m.body) && emojiCount(m.body) <= 3))) cls.push("bare");
    if (Object.keys(m.reactions || {}).length) cls.push("has-react");
    if (flash?.id === m.id && Date.now() < flash.until) cls.push("flash");
    if (seen.size && !seen.has(m.id)) cls.push("new");
    seen.add(m.id);
    const el = h("div." + cls.join("."), { "data-id": m.id, tabindex: 0 },
      !mine && chat.kind === "group" && first ? h("small.msg-who.no-i18n", nameOf(m.user)) : null,
      meta.reply_to && !m.deleted ? h("button.reply.no-i18n", { type: "button", onclick: (e) => { e.stopPropagation(); jump(meta.reply_to.id); } },
        h("b", nameOf(meta.reply_to.user)), h("span", plain(meta.reply_to.body || "") || LABEL[meta.reply_to.kind] || "")) : null,
      content(m), metaLine(m), reactsLine(m),
      !m.deleted && m.kind !== "system" ? h("button.msg-menu", { type: "button", "aria-label": "Message options", onclick: (e) => { e.stopPropagation(); actions(m); } }, "⌄") : null);
    if (!m.deleted) wire(el, m);
    return el;
  }
  // Several photos/videos sent together show as one album grid.
  function albumBubble(group) {
    const firstM = group[0], last = group[group.length - 1], mine = firstM.user === me;
    const items = group.map((m) => ({ src: m.meta.url, caption: m.body, video: m.kind === "video", id: m.id }));
    const extra = group.length - 4;
    const grid = h("div.album" + (group.length === 2 ? ".two" : group.length === 3 ? ".three" : ""), group.slice(0, 4).map((m, i) =>
      h("button.album-tile", { type: "button", "data-id": m.id, "aria-label": `Open ${i + 1} of ${group.length}`, onclick: (e) => { e.stopPropagation(); viewGallery(items, i); } },
        m.kind === "video" ? h("video", { src: `${m.meta.url}#t=0.1`, preload: "metadata", muted: true, playsinline: true }) : h("img", { src: m.meta.url, alt: m.body || "Photo", loading: "lazy" }),
        m.kind === "video" ? h("span.play", "▶") : null, i === 3 && extra > 0 ? h("span.more", `+${extra}`) : null)));
    group.forEach((m) => seen.add(m.id));
    const cap = group.find((m) => m.body)?.body;
    const el = h("div.msg.media-msg.album-msg." + (mine ? "me" : "them"), { "data-id": firstM.id, tabindex: 0 },
      !mine && chat.kind === "group" ? h("small.msg-who.no-i18n", nameOf(firstM.user)) : null,
      grid, cap ? h("div.caption.no-i18n", rich(cap)) : null, metaLine(last), reactsLine(firstM),
      h("button.msg-menu", { type: "button", "aria-label": "Album options", onclick: (e) => { e.stopPropagation(); actions(firstM, group); } }, "⌄"));
    group.slice(1).forEach((m) => el.append(h("span.hidden", { "data-id": m.id })));
    wire(el, firstM, group);
    return el;
  }
  // Long-press or right-click for options, double-tap to react, swipe right to reply.
  function wire(el, m, group = null) {
    let t, x0 = null, dx = 0;
    el.addEventListener("contextmenu", (e) => { e.preventDefault(); actions(m, group); });
    el.addEventListener("dblclick", () => react(m, quickReacts()[0]));
    el.addEventListener("keydown", (e) => { if (e.target === el && (e.key === "Enter" || e.key === "ContextMenu")) actions(m, group); });
    el.addEventListener("touchstart", (e) => { if (e.target.closest("button, a, video, input, .voice")) return; x0 = e.touches[0].clientX; dx = 0; t = setTimeout(() => { x0 = null; actions(m, group); }, 480); }, { passive: true });
    el.addEventListener("touchmove", (e) => {
      clearTimeout(t);
      if (x0 == null) return;
      dx = Math.max(0, Math.min(90, e.touches[0].clientX - x0));
      el.style.transform = `translateX(${dx}px)`; el.classList.toggle("swiping", dx > 60);
    }, { passive: true });
    el.addEventListener("touchend", () => { clearTimeout(t); if (dx > 60 && canWrite()) setReply(m); el.style.transform = ""; el.classList.remove("swiping"); x0 = null; dx = 0; });
  }

  // ── actions on a message: the partner chat's sheet ──
  function actions(m, group = null) {
    if (m.deleted || m.kind === "system") return;
    navigator.vibrate?.(15);
    const mine = m.user === me, meta = m.meta || {};
    const canEdit = mine && m.kind === "text" && Date.now() / 1000 - m.at < 15 * 60;
    const myReact = Object.entries(m.reactions || {}).find(([, us]) => us.includes(me))?.[0];
    sheet(null, (close) => {
      const item = (label, fn, cls = "") => h("button.act" + cls, { type: "button", onclick: async () => { close(); try { await fn(); } catch (e) { fail(e); } } }, label);
      const picker = h("div.hidden");
      return h("div.msg-actions",
        h("div.msg-peek.no-i18n", h("small", `${nameOf(m.user)} · ${new Date(m.at * 1000).toLocaleString()}`), h("span", summary(m).slice(0, 140))),
        canWrite() ? h("div.quick-reacts", quickReacts().map((r) => h("button", { type: "button", "aria-label": `React ${r}`, class: myReact === r ? "on" : "", onclick: () => { useEmoji(r); react(m, r); close(); } }, r)),
          h("button", { type: "button", "aria-label": "More reactions", onclick: () => { picker.classList.toggle("hidden"); if (!picker.firstChild) picker.append(emojiPicker((e) => { react(m, e); close(); })); } }, "＋")) : null,
        picker,
        h("div.act-grid",
          canWrite() ? item("↩️ Reply", () => setReply(m)) : null,
          m.body && !["sticker", "call"].includes(m.kind) ? item("📋 Copy", async () => { await navigator.clipboard?.writeText(m.body); toast("Copied"); }) : null,
          canEdit ? item("✏️ Edit", () => setEdit(m)) : null,
          meta.effect ? item(`${EFFECTS.find((x) => x.id === meta.effect)?.icon || "✨"} Replay effect`, () => playEffect(meta.effect)) : null,
          m.kind === "event" ? item("🗓️ Add to calendar", () => downloadIcs(m)) : null,
          !mine ? item("⚠️ Report", () => report("message", m.id, "this message")) : null),
        mine ? item(group ? "🗑️ Unsend album for everyone" : "🗑️ Unsend for everyone", async () => {
          if (!(await confirmBox(group ? "Unsend these for everyone?" : "Unsend this message for everyone?", { ok: "Unsend", danger: true }))) return;
          for (const g of group || [m]) upsert(await del(`/messages/${g.id}`));
        }, ".danger") : null);
    });
  }
  async function react(m, e) { try { upsert(await post(`/messages/${m.id}/react`, { emoji: e })); } catch (err) { fail(err); } }
  function upsert(m) { const i = msgs.findIndex((x) => x.id === m.id); if (i >= 0) msgs[i] = m; else { msgs.push(m); msgs.sort((a, b) => a.id - b.id); } draw(true); }
  async function loadOlder() {
    try { const r = await sapi(`/chats/${chatId}?before=${msgs[0]?.id || 0}`); r.messages.forEach((m) => seen.add(m.id)); msgs = [...r.messages, ...msgs]; more = r.more; draw(true); } catch (e) { fail(e); }
  }

  // ── reply / edit ──
  let barRelease = null;   // Back cancels a reply or an edit instead of leaving the chat
  function barLayer(on) {
    if (on && !barRelease) barRelease = backLayer(() => { barRelease = null; const wasEdit = !!editing; setReply(null); if (wasEdit) { input.value = ""; paintComposer(); } });
    else if (!on && barRelease) { const r = barRelease; barRelease = null; r(); }
  }
  function setReply(m) {
    barLayer(!!m);
    replyTo = m; editing = null;
    replyBar.classList.toggle("hidden", !m);
    if (m) {
      replyBar.replaceChildren(h("div.grow.no-i18n", h("b", nameOf(m.user)), h("span", summary(m).slice(0, 90))),
        h("button.icon-btn", { type: "button", "aria-label": "Cancel reply", onclick: () => setReply(null) }, "✕"));
      input.focus();
    }
  }
  function setEdit(m) {
    barLayer(!!m);
    editing = m; replyTo = null;
    replyBar.classList.toggle("hidden", !m);
    if (m) {
      replyBar.replaceChildren(h("div.grow", h("b", "✏️ Editing"), h("span.no-i18n", m.body.slice(0, 90))),
        h("button.icon-btn", { type: "button", "aria-label": "Cancel edit", onclick: () => { setEdit(null); input.value = ""; paintComposer(); } }, "✕"));
      input.value = m.body; input.focus(); paintComposer();
    }
  }

  // ── writing ──
  const canWrite = () => chat.state === "active" && !chat.blocked;
  const input = h("textarea.no-i18n", { rows: 1, maxlength: 4000, placeholder: "Message", enterkeyhint: "send", "aria-label": "Message" });
  const sendBtn = svgBtn("button.send-btn", "Send", "Send (hold for effects)", SEND_SVG);
  const micBtn = svgBtn("button.mic-btn", "Record voice message", "Voice message", MIC_SVG);
  const camBtn = h("button.icon-btn.cam-btn", { type: "button", "aria-label": "Camera", onclick: () => pick("image/*", { capture: "environment" }) }, plainIcon("camera"));
  const emojiBtn = h("button.icon-btn", { type: "button", "aria-label": "Emoji, GIFs and stickers", onclick: () => toggleXp() }, plainIcon("moods", "😊"));
  const attachBtn = h("button.icon-btn", { type: "button", "aria-label": "Attach", onclick: attachMenu }, plainIcon("attach"));
  const fileIn = h("input.hidden", { type: "file", multiple: true });
  composer.append(emojiBtn, input, attachBtn, camBtn, sendBtn, micBtn, fileIn);
  const autoGrow = () => {
    input.style.height = "auto";
    const full = input.scrollHeight + (input.offsetHeight - input.clientHeight);
    input.style.height = Math.min(140, full) + "px";
    input.style.overflowY = full > 140 ? "auto" : "hidden";
  };
  function paintComposer() {
    const has = !!input.value.trim();
    sendBtn.classList.toggle("hidden", !has && !editing);
    micBtn.classList.toggle("hidden", has || !!editing);
    camBtn.classList.toggle("hidden", has || !!editing);
    autoGrow();
  }
  function paintEffect() {
    effectChip.classList.toggle("hidden", !effect);
    const fx = EFFECTS.find((x) => x.id === effect);
    if (fx) effectChip.replaceChildren(`${fx.icon} Sending with ${fx.label}`, h("span", " ✕"));
  }
  // Every outgoing message goes through here (the reply and the chosen effect attached).
  // `top`: what the server takes beside the meta (a voice note's length and waveform, a document's name).
  async function sendMsg({ kind = "text", body = "", meta = {}, file = null, lib = "", top = {} }) {
    const out = { ...top, kind, body, meta: effect && EFFECT_KINDS.includes(kind) ? { ...meta, effect } : meta, reply_to: replyTo?.id ?? null };
    if (file) out.file = { id: file };
    if (lib) out.lib = lib;
    effect = null; paintEffect(); setReply(null);
    play("send");
    try {
      const m = await post(`/chats/${chatId}/messages`, out);
      upsert(m); bottom();
      if (m.meta?.effect) playEffect(m.meta.effect);
    } catch (e) { fail(e); }
  }
  async function sendText() {
    const t = input.value.trim();
    if (!t) return;
    sendBtn.disabled = true;
    try {
      if (editing) { upsert(await sapi(`/messages/${editing.id}`, { method: "PATCH", body: { body: t } })); setEdit(null); input.value = ""; }
      else { input.value = ""; paintComposer(); await sendMsg({ kind: "text", body: t }); }
    } catch (e) { fail(e); } finally { sendBtn.disabled = false; paintComposer(); }
  }
  // The panel's GIFs and stickers come from your own collection: send a copy of the file.
  const fromPanel = (m) => {
    const { file, ...meta } = m.meta || {};
    return sendMsg(file ? { kind: m.kind, body: m.body || "", meta, lib: file } : { kind: m.kind, body: m.body || "", meta });
  };
  input.addEventListener("input", () => {
    paintComposer();
    if (input.value && Date.now() - typingT > 2500 && chat.state === "active") { typingT = Date.now(); post(`/chats/${chatId}/typing`).catch(() => {}); }
  });
  input.addEventListener("keydown", (e) => {
    const enterSends = store.me?.profile?.enter_send ?? !matchMedia("(pointer: coarse)").matches;
    if (e.key === "Enter" && !e.shiftKey && enterSends) { e.preventDefault(); sendText(); }
    if (e.key === "Escape") { setReply(null); setEdit(null); toggleXp(false); }
    if (e.key === "ArrowUp" && !input.value) { const last = [...msgs].reverse().find((m) => m.user === me && m.kind === "text" && !m.deleted && Date.now() / 1000 - m.at < 900); if (last) { e.preventDefault(); setEdit(last); } }
  });
  // Reading the latest when you tapped the box: stay there as the keyboard opens (it resizes the view: hook.resized).
  let stick = false;
  if (hook) hook.resized = () => { if (stick || atBottom()) bottom(); };
  input.addEventListener("focus", () => { toggleXp(false); stick = atBottom(); fit?.(); if (stick) bottom(); });
  input.addEventListener("blur", () => { stick = false; });
  input.addEventListener("paste", (e) => { const files = [...(e.clipboardData?.files || [])]; if (files.length) { e.preventDefault(); sendFiles(files); } });
  sendBtn.addEventListener("click", sendText);
  const sendOptions = () => effectsSheet({ onPick: (id) => { effect = id; paintEffect(); if (input.value.trim()) sendText(); } });
  let holdT;
  sendBtn.addEventListener("contextmenu", (e) => { e.preventDefault(); sendOptions(); });
  sendBtn.addEventListener("touchstart", () => { holdT = setTimeout(sendOptions, 550); }, { passive: true });
  sendBtn.addEventListener("touchend", () => clearTimeout(holdT));
  micBtn.addEventListener("click", () => recordVoice(composer, {
    maxSecs: 5 * 60,
    onSend: (blob, duration, peaks) => uploadAndSend(voiceFile(blob), { kind: "voice", top: { duration, peaks } }),
  }));

  // ── attachments ──
  fileIn.addEventListener("change", () => { const f = [...fileIn.files]; fileIn.value = ""; fileIn.removeAttribute("capture"); if (f.length) sendFiles(f, fileIn.dataset.once === "1"); fileIn.dataset.once = ""; });
  const pick = (accept, { once = false, capture = null } = {}) => { fileIn.accept = accept; fileIn.dataset.once = once ? "1" : ""; if (capture) fileIn.setAttribute("capture", capture); fileIn.click(); };
  function sendFiles(files, once = false) {
    const visual = files.filter((f) => /^(image|video)\//.test(f.type));
    if (visual.length) {
      mediaSendSheet(visual, { once, hd: !!store.me?.profile?.hd_photos }, (list, { caption, once: vo, hd }) => {
        const album = list.length > 1 && !vo ? Math.random().toString(36).slice(2, 14) : "";
        list.forEach((f, i) => uploadAndSend(f, { caption: i === 0 ? caption : "", meta: { ...(vo ? { once: true } : {}), ...(album ? { album } : {}), ...(hd ? { hd: true } : {}), ...(f.edited ? { doodle: true } : {}) }, hd }));
      });
    }
    for (const f of files.filter((x) => !/^(image|video)\//.test(x.type))) uploadAndSend(f, { kind: "file" });
  }
  // Upload a file to the chat, then send it (photos are shrunk unless sent in HD).
  async function uploadAndSend(file, { kind: forced, caption = "", meta = {}, top = {}, hd = false } = {}) {
    const isImg = file.type.startsWith("image/"), isVid = file.type.startsWith("video/");
    const kind = forced || (isImg ? (file.type === "image/gif" ? "gif" : "photo") : isVid ? "video" : "file");
    const key = Math.random().toString(36).slice(2);
    uploads.set(key, { name: file.name || LABEL[kind] || kind, icon: { photo: "📷", video: "🎥", voice: "🎤", file: "📄", gif: "🖼️" }[kind] || "📎" });
    draw();
    try {
      let blob = file;
      const extra = { ...meta };
      if (kind === "photo" && file.type !== "image/gif") { blob = await compressImage(file, hd ? 4096 : 1600, hd ? 0.92 : 0.85); Object.assign(extra, await imageSize(blob)); }
      if (kind === "gif") Object.assign(extra, await imageSize(blob));
      if (kind === "video") {
        const vm = await videoMeta(file).catch(() => ({}));
        if (vm.w && vm.h) Object.assign(extra, { w: Math.round(vm.w), h: Math.round(vm.h) });
        const dur = meta.duration || vm.duration;
        if (dur) extra.duration = Math.round(dur * 10) / 10;
      }
      const typed = blob instanceof File ? blob : new File([blob], (file.name || kind).replace(/\.\w+$/, "") + "." + ((blob.type.split("/")[1] || "bin").split(";")[0]), { type: blob.type });
      const up = await upload(typed, "chat", { keep: kind === "photo" });
      uploads.delete(key);
      await sendMsg({ kind, body: caption, meta: extra, file: up.id, top: kind === "file" ? { name: file.name || "file", size: file.size } : top });
    } catch (e) { uploads.delete(key); fail(e); draw(); }
  }
  function attachMenu() {
    const o = other();
    attachSheet([
      [["photos", "🖼️"], "Photos & videos", () => pick("image/*,video/*")],
      [["camera", "📷"], "Camera", () => pick("image/*", { capture: "environment" })],
      [["doc", "📄"], "Document", () => pick(".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,audio/*")],
      [["videonote", "⭕"], "Video note", () => recordVideoNote((file, duration) => uploadAndSend(file, { kind: "video", meta: { round: true, duration } }))],
      [["draw", "🎨"], "Doodle", async () => { const b = await openEditor({ title: "Doodle" }); if (b) uploadAndSend(new File([b], "doodle.png", { type: b.type }), { meta: { doodle: true } }); }],
      [["sticker", "🧸"], "Stickers & GIFs", () => toggleXp(true)],
      [["once", "①"], "View once", () => pick("image/*,video/*", { once: true })],
      [["pin", "📍"], "Location", () => shareLocation(sendMsg)],
      [["poll", "📊"], "Poll", () => pollSheet(sendMsg)],
      [["calendar", "📅"], "Event", () => eventSheet(sendMsg)],
      [["lists", "📝"], "Checklist", () => checklistSheet(sendMsg)],
      [["sparkle", "✨"], "Effects", sendOptions],
      // Watching together happens in Rooms (one room per friend, or the Rooms list for a group)
      [["watch", "🎬"], "Watch together", async () => { if (chat.kind === "dm" && o) { const { openFriendRoom } = await import("../rooms.js"); openFriendRoom(o.id); } else location.hash = "#/rooms"; }],
      canDictate ? [["mic", "🗣️"], "Dictate", () => dictate(input, paintComposer)] : null,
    ]);
  }
  // drag & drop
  view.addEventListener("dragover", (e) => { if (canWrite() && e.dataTransfer?.types.includes("Files")) { e.preventDefault(); view.classList.add("dropping"); } });
  view.addEventListener("dragleave", (e) => { if (e.target === view) view.classList.remove("dropping"); });
  view.addEventListener("drop", (e) => { if (!canWrite()) return; e.preventDefault(); view.classList.remove("dropping"); const f = [...(e.dataTransfer?.files || [])]; if (f.length) sendFiles(f); });

  // ── emoji / GIF / sticker panel (the partner chat's) ──
  let xpRelease = null;   // Back closes the panel instead of leaving the chat
  function toggleXp(force) {
    const open = force ?? xpBox.classList.contains("hidden");
    xpBox.classList.toggle("hidden", !open);
    if (open && !xpRelease) xpRelease = backLayer(() => { xpRelease = null; xpBox.classList.add("hidden"); });
    else if (!open && xpRelease) { const r = xpRelease; xpRelease = null; r(); }
    if (open && !xpBox.firstChild) xpBox.append(expressionPanel({
      onEmoji: (e) => { const s = input.selectionStart ?? input.value.length; input.value = input.value.slice(0, s) + e + input.value.slice(input.selectionEnd ?? s); input.selectionStart = input.selectionEnd = s + e.length; input.dispatchEvent(new Event("input")); },
      send: fromPanel,
    }));
    if (open) input.blur();
  }

  function drawComposer() {
    const o = other();
    if (chat.blocked) { toggleXp(false); return bottomBox.replaceChildren(banner({ icon: "lock", text: "You can't message each other." })); }
    if (chat.state === "request") {
      toggleXp(false);
      return bottomBox.replaceChildren(h("div.c-reqbar",
        h("p.no-i18n", `${chat.title} wants to message you. They won't know you've seen this unless you accept.`),
        h("div.row", button("Accept", async () => { try { chat = (await post(`/chats/${chatId}`, { action: "accept" })).chat; drawHead(); drawComposer(); refreshUnread(); } catch (e) { fail(e); } }, { kind: "", icon: "check" }),
          button("Delete", async () => { await post(`/chats/${chatId}`, { action: "delete" }).catch(fail); location.hash = CHATS; }, { icon: "delete" }),
          o ? button("Block", () => blockPerson(o, () => (location.hash = CHATS)), { icon: "lock" }) : null)));
    }
    if (!composer.isConnected && !bottomBox.querySelector(".recording")) bottomBox.replaceChildren(composer);
    paintComposer();
  }

  // ── chat settings ──
  function settings() {
    const items = [{ icon: "bell", label: chat.muted ? "Unmute" : "Mute", sub: chat.muted ? "" : "No notifications from this chat", onclick: async () => { chat = (await post(`/chats/${chatId}`, { action: "mute", on: !chat.muted }).catch(fail))?.chat || chat; } }];
    if (chat.kind === "dm") {
      const other = chat.members.find((m) => m.id !== me);
      if (other) items.push({ icon: "user", label: "View profile", onclick: () => (openPerson(other)) });
      items.push({ icon: "delete", label: "Delete chat", sub: "Only for you; it comes back if they message again", onclick: async () => { if (await confirmBox("Delete this chat for you?", { ok: "Delete", danger: true })) { await post(`/chats/${chatId}`, { action: "delete" }).catch(fail); location.hash = CHATS; } } });
      if (other) items.push({ icon: "lock", label: `Block ${other.name}`, onclick: () => blockPerson(other, () => (location.hash = CHATS)) });
    } else {
      items.push({ icon: "users", label: "Members", sub: `${chat.members.filter((m) => m.state === "active").length} people`, onclick: members });
      if (chat.role === "admin") {
        items.push({ icon: "edit", label: "Rename group", onclick: rename });
        items.push({ icon: "photos", label: "Group photo", onclick: groupPhoto });
      }
      items.push({ icon: "back", label: "Leave group", onclick: async () => { if (await confirmBox(`Leave “${chat.title}”?`, { ok: "Leave", danger: true })) { await post(`/chats/${chatId}`, { action: "leave" }).catch(fail); location.hash = CHATS; } } });
    }
    choose(chat.title, items);
  }
  function rename() {
    sheet("Rename group", (close) => {
      const t = h("input.no-i18n", { maxlength: 60, value: chat.title });
      return h("div.stack", t, h("button.btn.block", { type: "button", onclick: async () => { try { chat = (await post(`/chats/${chatId}`, { action: "rename", title: t.value })).chat; drawHead(); setTitle?.(chat.title); close(); } catch (e) { fail(e); } } }, "Save"));
    });
  }
  async function groupPhoto() {
    const f = await pickFile("image/*");
    if (!f) return;
    try { const up = await upload(f, "avatar"); chat = (await post(`/chats/${chatId}`, { action: "photo", photo: up.id })).chat; drawHead(); } catch (e) { fail(e); }
  }
  function members() {
    sheet("Members", (close) => {
      const admin = chat.role === "admin";
      const rows = chat.members.filter((m) => m.state === "active").map((m) => row({ lead: avatar(m), title: personName(m), sub: m.role === "admin" ? "Group admin" : `@${m.username}`,
        trailing: admin && m.id !== me ? h("button.icon-btn", { type: "button", "aria-label": `Options for ${m.name}`, onclick: () => choose(m.name, [
          { icon: "star", label: m.role === "admin" ? "Remove as admin" : "Make admin", onclick: async () => { chat = (await post(`/chats/${chatId}`, { action: "admin", user: m.id, on: m.role !== "admin" }).catch(fail))?.chat || chat; close(); } },
          { icon: "delete", label: "Remove from group", onclick: async () => { if (await confirmBox(`Remove ${m.name}?`)) { chat = (await post(`/chats/${chatId}`, { action: "remove", user: m.id }).catch(fail))?.chat || chat; close(); } } },
        ]) }, glyph("more")) : null, onclick: () => { close(); openPerson(m); } }));
      return h("div.stack", list(rows), admin ? button("Add friends", async () => {
        const friends = (await sapi("/friends")).friends.filter((f) => !chat.members.some((m) => m.id === f.id && m.state === "active"));
        if (!friends.length) return toast("All your friends are here");
        close();
        sheet("Add to group", (close2) => {
          const picked = new Set();
          return h("div.stack", h("div.c-picks", friends.map((f) => { const cb = h("input", { type: "checkbox" }); cb.addEventListener("change", () => (cb.checked ? picked.add(f.id) : picked.delete(f.id))); return h("label.c-pick", cb, avatar(f, "xs"), personName(f)); })),
            h("button.btn.block", { type: "button", onclick: async () => { if (!picked.size) return; try { chat = (await post(`/chats/${chatId}`, { action: "add", users: [...picked] })).chat; close2(); } catch (e) { fail(e); } } }, "Add"));
        });
      }, { icon: "add", block: true }) : null);
    });
  }


  // ── live ──
  const markRead = () => {
    const last = msgs[msgs.length - 1]?.id || 0;
    if (!last || document.hidden) return;
    post(`/chats/${chatId}/read?last=${last}`).then((r) => r?.unread && setUnread(r.unread)).catch(() => {});
  };
  // Effects play for messages arriving now (the sender's own, or words like "happy birthday").
  const effectOf = (m) => (store.me?.profile?.chat_effects === false ? null : m.meta?.effect || (m.kind === "text" ? effectFor(m.body || "") : null));
  let typingTimer = 0;
  const off = bus.on("ws:social", async (m) => {
    if (m.chat !== chatId) return;
    if (m.what === "message") {
      const fresh = !msgs.some((x) => x.id === m.message.id);
      if (fresh) { msgs.push(m.message); msgs.sort((a, b) => a.id - b.id); }
      typingName = ""; paintStatus(); draw(); markRead();
      const fx = fresh && m.message.user !== me && effectOf(m.message);
      if (fx) playEffect(fx);
    }
    else if (m.what === "update") upsert(m.message);
    else if (m.what === "read") { const mm = chat.members.find((x) => x.id === m.user); if (mm) mm.last_read = m.last_read; draw(true); }
    else if (m.what === "typing") { typingName = m.name || "Someone"; paintStatus(); clearTimeout(typingTimer); typingTimer = setTimeout(() => { typingName = ""; paintStatus(); }, 4000); }
    else if (m.what === "chat") { try { const r = await sapi(`/chats/${chatId}`); chat = r.chat; drawHead(); drawComposer(); draw(true); } catch {} }
    else if (m.what === "removed") { toast("You were removed from this group"); location.hash = CHATS; }
  });
  const onVis = () => { if (!document.hidden) markRead(); };
  document.addEventListener("visibilitychange", onVis);

  drawHead(); drawComposer(); draw(); markRead();
  // a friend's online / last seen, kept fresh while the chat is open
  const presTimer = chat.kind === "dm" && chat.friend ? setInterval(async () => {
    const o = other();
    if (!o || document.hidden) return;
    try { const r = await sapi(`/presence?ids=${o.id}`); chat.presence = r[o.id] || null; paintStatus(); } catch {}
  }, 30000) : 0;
  return () => { clearInterval(presTimer); off(); document.removeEventListener("visibilitychange", onVis); clearTimeout(typingTimer); barLayer(false); toggleXp(false); };
}
