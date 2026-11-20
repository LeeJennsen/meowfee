// chat — the conversation. WhatsApp/Messenger/Telegram-grade: ticks, replies,
// reactions, voice notes (pause + review), photos/albums/videos/documents,
// GIFs, stickers (packs, text, your own), effects, polls, events, checklists,
// view once, pins, stars, reminders, disappearing messages, link previews,
// formatting, drafts, quick replies, multi-select, offline outbox and send later.
import { h, clear, api, post, patch, store, bus, send, toast, fail, sheet, confirmBox, timeOf, dateLabel, tsDay, ago, initial, backLayer } from "../core.js";
import { currentRoute, updateBadge, rerender } from "../app.js";
import { inbox } from "./inbox.js";
import { pinChat, wide, backToChats } from "./pane.js";
import { catArt } from "../ui/brand.js";
import { NUDGES } from "../data.js";
import { rich, emojiCount, firstUrl, fileSize, clock, fileIcon, plain } from "./format.js";
import { uploadChatFile, compressImage, imageSize, videoMeta, viewPhoto, viewGallery } from "./media.js";
import { startRecording, voicePlayer, waveform } from "./voice.js";
import { useEmoji, emojiPicker } from "./emoji.js";
import { queue, pending, onOutbox, retry, discard, confirm, newId } from "./outbox.js";
import { chatInfo, WALLPAPERS } from "./info.js";
import { startCall } from "./calls.js";
import { plainIcon } from "../app/icons.js";
import { avatarFill } from "../app/layout.js";
import { tapProfile } from "../app/profile.js";
import { playLink } from "../app/mediadock.js";
import { parseLink } from "../watch.js";
import { openPartnerRoom } from "../rooms.js";
// the first YouTube / Spotify link in a message, if any
const playable = (body) => (String(body || "").match(/https?:\/\/\S+/g) || []).find((u) => parseLink(u)) || null;
import { openSearch, markTerm } from "./search.js";
import { expressionPanel, renderSticker, saveToLibrary } from "./panel.js";
import { EFFECTS, playEffect, effectFor, bigEmojiAnim } from "./effects.js";
import { openEditor } from "./editor.js";
import { eventSheet, eventBlock, checklistSheet, checklistBlock, remindSheet, recordVideoNote, quickReplies } from "./extras.js";
import { play, setInCall } from "../fx/sound.js";
import { single } from "../app/solo.js";
import { T, notesMode, threadQs, inThread } from "./thread.js";

const DEFAULT_QUICK = ["❤️", "😂", "😮", "😢", "🙏", "👍"];
const DRAFT = "meowfee.chat.draft";
const LABEL = { photo: "📷 Photo", video: "🎥 Video", voice: "🎤 Voice message", file: "📄 Document", poll: "📊 Poll", location: "📍 Location", gif: "GIF", sticker: "Sticker", event: "📅 Event", checklist: "📝 List" };
const mineMsg = (m) => m.user_id === store.me?.id;
const nameOf = (uid) => (uid === store.me?.id ? "You" : store.partner?.display_name || "Partner");
const prefs = () => store.me?.profile || {};
const quickReacts = () => (Array.isArray(prefs().quick_reactions) && prefs().quick_reactions.length === 6 ? prefs().quick_reactions : DEFAULT_QUICK);
const summary = (m) => (m.kind === "text" || m.kind === "poll" || m.kind === "event" || m.kind === "checklist" ? (m.kind !== "text" ? LABEL[m.kind] + ": " : "") + plain(m.body || "") : m.body && m.kind !== "sticker" ? `${LABEL[m.kind] || ""} ${plain(m.body)}` : LABEL[m.kind] || plain(m.body || ""));

// Chat is a list of every conversation (your partner, your own Notes, friends and
// groups); tap one to open it. On a computer the list stays on the left.
//   #/chat           the list (on a computer: the list and your partner's chat)
//   #/chat/partner   your partner
//   #/chat/notes     notes to yourself (only you see them)
//   #/chat/f/<id>    a chat with a friend (or a group of friends)
// Friends themselves (requests, adding people) have their own place: #/friends.
const tabKey = (p = []) => String(p[0] || "").split("?")[0];
function chatTitle(p) {
  const k = tabKey(p);
  if (k === "f") return "Chat";
  if (k === "notes" || (k === "partner" && single())) return "Notes";
  if (k === "partner") return store.partner?.display_name || "Notes";
  return "Chats";
}
export const chatRoutes = { chat: { title: chatTitle, render: chatScreen } };

async function chatScreen(view, params = []) {
  let k = tabKey(params);
  if (k === "friends") { location.replace("#/friends"); return; }   // old links
  const split = wide();
  if (!k && !split) { store.chatTab = "list"; return listScreen(view); }
  if (!k || (k === "partner" && single())) k = store.partner && !single() ? "partner" : "notes";
  const current = k === "f" ? Number(params[1]) : k;
  // On a computer: the list on the left of the open chat.
  const side = split ? inbox({ current, side: true }) : null;
  if (side) view.append(side.el);
  // Turning the phone or resizing the window across the breakpoint: lay it out again.
  const mq = matchMedia("(min-width: 900px)");
  const relayout = () => { if (currentRoute() === "chat") rerender(); };
  mq.addEventListener("change", relayout);
  let stop;
  if (k === "f") {
    T.notes = false; store.chatTab = "friend";
    const { friendChat } = await import("./friends.js");
    stop = await friendChat(view, current, split);
  } else {
    T.notes = k === "notes" && !single();
    store.chatTab = notesMode() ? "notes" : "partner";
    stop = await renderChat(view, split);
  }
  return () => { mq.removeEventListener("change", relayout); side?.stop(); stop?.(); };
}

function listScreen(view) {
  const box = inbox();
  view.append(h("div.inbox-page", box.el));
  const mq = matchMedia("(min-width: 900px)");
  const relayout = () => { if (currentRoute() === "chat") rerender(); };
  mq.addEventListener("change", relayout);
  return () => { mq.removeEventListener("change", relayout); box.stop(); };
}

// ── unread badge, delivery receipts and reminders (whatever screen you're on) ──
let deliverTimer = null, deliverUpto = 0;
function ackDelivered(id) {
  deliverUpto = Math.max(deliverUpto, id);
  clearTimeout(deliverTimer);
  deliverTimer = setTimeout(() => post("/api/messages/delivered", { upto: deliverUpto }).catch(() => {}), 400);
}
export async function unreadInit() {
  try { store.unread = (await api("/api/chat/unread")).unread; bus.emit("unread"); } catch {}
  try { const last = await api("/api/messages?limit=1"); if (last[0] && !mineMsg(last[0])) ackDelivered(last[0].id); } catch {}
  bus.on("ws:msg", ({ msg }) => {
    if (mineMsg(msg)) { confirm(msg); return; }
    ackDelivered(msg.id);
    if ((currentRoute() !== "chat" || store.chatTab !== "partner") && msg.kind !== "system" && !msg.meta?.note) { store.unread++; bus.emit("unread"); }
  });
  bus.on("ws:reminder", ({ body, message_id }) => {
    navigator.vibrate?.([30, 60, 30]);
    toast(`⏰ ${body}`, { ms: 12000, action: message_id ? { label: "Show", fn: () => { store.chatJump = message_id; if (currentRoute() === "chat" && (store.chatTab === "partner" || store.chatTab === "notes")) bus.emit("chat:jump", message_id); else location.hash = "#/chat/partner"; } } : undefined });
  });
}

// ── the chat screen ────────────────────────────────────────────────────────
async function renderChat(view, split = false) {
  if (!T.notes) { store.unread = 0; updateBadge(); }
  const S = {
    list: [], byId: new Map(), oldest: 0, newest: 0, doneOld: false, history: false, loading: false,
    reply: null, editing: null, preview: null, previewUrl: null, settings: { disappear: 0, wallpaper: "", theme: "", dim: 0 },
    unreadFrom: null, newBelow: 0, uploads: new Map(), partnerTyping: null, seen: new Set(), drawn: false,
    term: "", flash: null, quiet: 0, selecting: null, pinIndex: 0, effect: null,
  };
  const msgs = h("div.msgs", { role: "log", "aria-live": "polite" }, h("div.chat-loading", h("span.spinner"), "Loading messages…"));
  const pinBar = h("div.pin-bar.hidden");
  const status = h("small.chat-status");
  const toBottom = h("button.to-bottom.hidden", { "aria-label": "Jump to latest", onclick: () => latest() }, "⌄", h("span.badge.hidden"));
  const replyBar = h("div.reply-bar.hidden");
  const previewBar = h("div.link-preview-bar.hidden");
  const suggest = h("div.qr-suggest.hidden", { role: "listbox" });
  const input = h("textarea", { rows: 1, placeholder: notesMode() ? "Write a note" : "Message", enterkeyhint: "send", "aria-label": "Message" });
  const svgBtn = (cls, label, title, svg) => { const b = h(cls, { "aria-label": label, title }); b.innerHTML = svg; return b; };
  // Drawn icons in the theme's colours (emoji differ by phone: a big blue mic on some)
  const SEND_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z"/></svg>';
  const sendBtn = svgBtn("button.send-btn", "Send", "Send (hold for more options)", SEND_SVG);
  // The send button while recording / reviewing a voice note: the same drawn arrow (a text
  // arrow is invisible in these buttons, which hide text so only the drawing shows).
  const voiceSendBtn = (onclick) => { const b = svgBtn("button.send-btn.voice-send", "Send voice message", "Send voice message", SEND_SVG); b.addEventListener("click", onclick); return b; };
  const micBtn = svgBtn("button.mic-btn", "Record voice message", "Voice message", '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg>');
  const xpBox = h("div.xp-dock.hidden");
  const fileIn = h("input", { type: "file", multiple: true, class: "hidden" });
  const composer = h("div.composer");
  const effectChip = h("button.effect-chip.hidden", { onclick: () => { S.effect = null; paintEffect(); } });

  // ── data ──
  const add = (m) => {
    if (S.byId.has(m.id)) { S.list[S.list.findIndex((x) => x.id === m.id)] = m; }
    else { S.list.push(m); S.list.sort((a, b) => a.id - b.id); }
    S.byId.set(m.id, m);
    S.oldest = S.list[0]?.id || 0; S.newest = S.list[S.list.length - 1]?.id || 0;
  };
  const remove = (id) => { S.list = S.list.filter((x) => x.id !== id); S.byId.delete(id); };

  async function loadOlder() {
    if (S.loading || S.doneOld) return;
    S.loading = true;
    try {
      const older = await api(`/api/messages?limit=50${S.oldest ? `&before=${S.oldest}` : ""}${threadQs()}`);
      if (older.length < 50) S.doneOld = true;
      const before = msgs.scrollHeight, top = msgs.scrollTop;
      older.forEach(add);
      draw(true);
      if (S.oldest && older.length) msgs.scrollTop = msgs.scrollHeight - before + top;
    } finally { S.loading = false; }
  }
  async function loadNewer() {
    if (S.loading || !S.history) return;
    S.loading = true;
    try {
      const newer = await api(`/api/messages?after=${S.newest}&limit=50${threadQs()}`);
      newer.forEach(add);
      if (newer.length < 50) S.history = false;
      draw(true);
    } finally { S.loading = false; }
  }
  async function latest() {
    if (S.history) { S.list = []; S.byId.clear(); S.oldest = S.newest = 0; S.doneOld = false; S.history = false; await loadOlder(); }
    S.newBelow = 0; msgs.scrollTo({ top: msgs.scrollHeight, behavior: "smooth" }); paintToBottom();
  }
  // Jump to a message (reply quote, pin, search, reminder). Loading older or
  // newer pages is paused while we scroll there, so the list can't redraw
  // under us, and the highlight survives redraws.
  async function jump(id, { top = false } = {}) {
    S.quiet = Date.now() + 1200;
    if (!S.byId.has(id)) {
      try {
        const around = await api(`/api/messages/around/${id}${threadQs("?")}`);
        S.list = []; S.byId.clear(); around.forEach(add); S.history = true; S.doneOld = false;
      } catch (e) { return fail(e); }
    }
    S.flash = { id, until: Date.now() + 2200 };
    draw(true);
    const el = msgs.querySelector(`[data-id="${id}"]`);
    if (!el) return;
    S.quiet = Date.now() + 900;
    el.scrollIntoView({ block: top ? "start" : "center", behavior: "auto" });
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
    paintToBottom();
  }

  // ── rendering ──
  const ticks = (m) => {
    if (notesMode() || !mineMsg(m) || ["system", "call"].includes(m.kind)) return null;
    if (m.read_at) return h("span.ticks.read", { title: `Read ${ago(m.read_at)}` }, "✓✓");
    if (m.delivered_at) return h("span.ticks", { title: "Delivered" }, "✓✓");
    return h("span.ticks", { title: "Sent" }, "✓");
  };

  function content(m) {
    const meta = m.meta || {}, src = meta.file ? `/media/${meta.file}` : null;
    const ratio = meta.w && meta.h ? `${meta.w} / ${meta.h}` : null;
    switch (m.kind) {
      case "unsent": return h("span.deleted", "🚫 This message was deleted");
      case "photo":
      case "video": {
        if (meta.once) return onceBlock(m);
        if (m.kind === "video" && meta.round) return roundVideo(m, src);
        const media = m.kind === "photo"
          ? h("img.media", { src, loading: "lazy", alt: m.body || "Photo", style: ratio ? { aspectRatio: ratio } : {}, onclick: (e) => { e.stopPropagation(); viewPhoto(src, m.body); } })
          : h("div.video-wrap", { onclick: (e) => { e.stopPropagation(); viewPhoto(src, m.body, null, { video: true }); } },
            h("video.media", { src: `${src}#t=0.1`, preload: "metadata", muted: true, playsinline: true, style: ratio ? { aspectRatio: ratio } : {} }),
            h("span.play", "▶"), meta.duration ? h("small.dur", clock(meta.duration)) : null);
        return [media, meta.hd ? h("small.hd-tag", "HD") : null, meta.doodle ? h("small.hd-tag", "🎨") : null, m.body ? h("div.caption", rich(m.body)) : null];
      }
      case "gif":
        return h("div.gif-wrap", { onclick: (e) => { e.stopPropagation(); viewPhoto(src, meta.title || "GIF"); } },
          h("img.media", { src, loading: "lazy", alt: meta.title || "GIF", style: ratio ? { aspectRatio: ratio } : {} }), h("small.gif-tag", "GIF"));
      case "sticker": {
        const el = renderSticker(m, 140);
        return h("div.sticker-wrap", el);
      }
      case "voice":
        if (meta.once) return onceBlock(m);
        return [voicePlayer(m, { mine: mineMsg(m), getSrc: async () => src, onEnded: () => playNextVoice(m.id),
          onPlayed: () => !meta.played && patch(`/api/messages/${m.id}`, { played: true }).catch(() => {}) }),
        mineMsg(m) && meta.played ? h("small.played", "🎧 Listened") : null];
      case "file":
        return h("a.file-card", { href: src, download: meta.name || "", target: "_blank", rel: "noopener" },
          h("span.fi", fileIcon(meta.mime, meta.name)), h("div.grow", h("b", meta.name || "Document"), h("small", `${fileSize(meta.size)} · ${(meta.name || "").split(".").pop().toUpperCase()}`)), h("span.dl", "⬇"));
      case "poll": return pollBlock(m);
      case "event": return eventBlock(m, nameOf);
      case "checklist": return checklistBlock(m, nameOf);
      case "location": {
        const { lat, lng } = meta;
        return h("a.loc-card", { href: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`, target: "_blank", rel: "noopener" },
          h("span.fi", "📍"), h("div.grow", h("b", m.body || "Location"), h("small", `${(+lat).toFixed(5)}, ${(+lng).toFixed(5)}`)));
      }
      case "call": return h("span.call-line" + (meta.missed ? ".missed" : ""), m.body);
      case "nudge": { const [e, ...rest] = (m.body || "").split(" "); return [h("span.big-emoji", e), h("small", rest.join(" "))]; }
      default: {
        const n = emojiCount(m.body);
        return [n && n <= 3 ? h(`span.big-emoji.e${n}`, { class: n === 1 ? bigEmojiAnim(m.body.trim()) : "" }, m.body) : h("div.text", rich(m.body)),
          meta.preview ? h("a.preview-card", { href: meta.preview.url, target: "_blank", rel: "noopener noreferrer nofollow" },
            h("small", meta.preview.site || ""), h("b", meta.preview.title), meta.preview.description ? h("span", meta.preview.description) : null) : null,
          // YouTube / Spotify links: play right here (keeps playing in the dock, can loop)
          playable(m.body) ? h("button.btn.small.ghost.play-link", { onclick: (e) => { e.stopPropagation(); playLink(playable(m.body), meta.preview?.title || ""); } }, "▶ Play") : null];
      }
    }
  }

  function roundVideo(m, src) {
    const v = h("video", { src: `${src}#t=0.1`, preload: "metadata", playsinline: true, loop: false });
    const ring = h("button.vnote", { "aria-label": "Play video note", onclick: (e) => {
      e.stopPropagation();
      if (v.paused) { document.querySelectorAll(".vnote video").forEach((o) => o !== v && o.pause()); v.muted = false; v.play().catch(() => {}); ring.classList.add("playing"); }
      else { v.pause(); ring.classList.remove("playing"); }
    } }, v, h("span.play", "▶"), m.meta.duration ? h("small.dur", clock(m.meta.duration)) : null);
    v.addEventListener("ended", () => { ring.classList.remove("playing"); v.currentTime = 0; });
    v.addEventListener("timeupdate", () => ring.style.setProperty("--p", `${v.duration ? (100 * v.currentTime) / v.duration : 0}%`));
    return ring;
  }

  function playNextVoice(id) {
    const next = S.list.find((x) => x.id > id && x.kind === "voice" && !x.meta?.once);
    if (!next || mineMsg(next)) return;
    msgs.querySelector(`[data-id="${next.id}"] .voice`)?.play?.();
  }

  function onceBlock(m) {
    const meta = m.meta, label = { photo: "Photo", video: "Video", voice: "Voice message" }[m.kind];
    if (mineMsg(m)) return h("span.once.sent", "①", ` ${label} · ${meta.opened ? "Opened" : "View once"}`);
    if (meta.opened) return h("span.once.done", "①", ` ${label} · Opened`);
    return h("button.once", { onclick: async (e) => {
      e.stopPropagation();
      try {
        const r = await fetch(`/media/${meta.file}`, { credentials: "same-origin" });
        if (!r.ok) throw new Error(r.status === 410 ? "Already opened" : "Couldn't open it");
        const url = URL.createObjectURL(await r.blob());
        if (m.kind === "voice") {
          sheet("Voice message · view once", () => h("div.stack", voicePlayer({ ...m, meta: { ...meta, once: false } }, { mine: true, getSrc: async () => url }),
            h("small.muted", "This can be played once. It disappears when you close this.")), { onClose: () => URL.revokeObjectURL(url) });
        } else viewPhoto(url, "View once", null, { video: m.kind === "video", noSave: true });
      } catch (err) { fail(err); }
    } }, "①", ` ${label} · Tap to view once`);
  }

  function pollBlock(m) {
    const meta = m.meta, votes = meta.votes || {}, voters = Object.keys(votes).length;
    const mineVotes = new Set(votes[String(store.me.id)] || []);
    const count = (i) => Object.values(votes).filter((v) => v.includes(i)).length;
    const vote = (i) => {
      let next;
      if (meta.multi) { next = new Set(mineVotes); next.has(i) ? next.delete(i) : next.add(i); next = [...next]; }
      else next = mineVotes.has(i) ? [] : [i];
      patch(`/api/messages/${m.id}`, { vote: next }).catch(fail);
    };
    return h("div.poll",
      h("b.poll-q", "📊 ", m.body), h("small.muted", meta.multi ? "Choose one or more" : "Choose one"),
      meta.options.map((o, i) => {
        const n = count(i), pctv = voters ? (100 * n) / voters : 0;
        const who = Object.entries(votes).filter(([, v]) => v.includes(i)).map(([uid]) => nameOf(Number(uid)));
        return h("button.poll-opt" + (mineVotes.has(i) ? ".on" : ""), { onclick: (e) => { e.stopPropagation(); vote(i); }, title: who.join(", ") },
          h("span.check", mineVotes.has(i) ? "✔" : ""), h("span.grow", o), h("small", n || ""),
          h("i.bar", { style: { width: `${pctv}%` } }));
      }),
      h("small.muted", `${voters} vote${voters === 1 ? "" : "s"}`));
  }

  function metaLine(m) {
    const meta = m.meta || {};
    return h("div.meta",
      meta.effect ? h("button.fx-replay", { title: "Replay effect", "aria-label": "Replay effect", onclick: (e) => { e.stopPropagation(); playEffect(meta.effect); } }, EFFECTS.find((x) => x.id === meta.effect)?.icon || "✨") : null,
      m.starred ? h("span", { title: "Starred" }, "★") : null,
      m.expires_at && !meta.kept ? h("span", { title: `Disappears ${new Date(m.expires_at * 1000).toLocaleString()}` }, "⏱") : null,
      meta.kept ? h("span", { title: "Kept in chat" }, "🔖") : null,
      meta.note && store.partner ? h("span", { title: "A note from before you linked: only you can see it" }, "🔒") : null,
      meta.edited ? h("span", "Edited") : null,
      h("time", { datetime: new Date(m.created_at * 1000).toISOString() }, timeOf(m.created_at)), ticks(m));
  }
  function reactsLine(m) {
    const reacts = Object.entries(m.meta?.reactions || {});
    return reacts.length ? h("button.reacts", { onclick: (e) => { e.stopPropagation(); whoReacted(m); } },
      [...new Set(reacts.map(([, r]) => r))].join(""), reacts.length > 1 ? h("small", reacts.length) : null) : null;
  }

  function wire(el, m) {
    if (m.kind === "unsent") return;
    let t, x0 = null, dx = 0;
    el.addEventListener("click", (e) => { if (S.selecting) { e.preventDefault(); e.stopPropagation(); toggleSelect(m.id); } }, true);
    el.addEventListener("contextmenu", (e) => { e.preventDefault(); if (!S.selecting) actions(m); });
    el.addEventListener("dblclick", () => !S.selecting && react(m, quickReacts()[0]));
    el.addEventListener("keydown", (e) => { if (e.target === el && (e.key === "Enter" || e.key === "ContextMenu")) actions(m); });
    el.addEventListener("touchstart", (e) => { if (S.selecting) return; x0 = e.touches[0].clientX; dx = 0; t = setTimeout(() => { x0 = null; actions(m); }, 480); }, { passive: true });
    el.addEventListener("touchmove", (e) => {
      clearTimeout(t);
      if (x0 == null) return;
      dx = Math.max(0, Math.min(90, e.touches[0].clientX - x0));
      el.style.transform = `translateX(${dx}px)`; el.classList.toggle("swiping", dx > 60);
    }, { passive: true });
    el.addEventListener("touchend", () => { clearTimeout(t); if (dx > 60) setReply(m); el.style.transform = ""; el.classList.remove("swiping"); x0 = null; dx = 0; });
  }

  function bubble(m) {
    if (m.kind === "system") return h("div.msg.system", { "data-id": m.id }, m.body);
    const mine = mineMsg(m), meta = m.meta || {};
    const media = (["photo", "video", "gif"].includes(m.kind) && !meta.once && !meta.round);
    const cls = ["msg", mine ? "me" : "them", `k-${m.kind}`];
    if (media) cls.push("media-msg");
    if (["sticker", "nudge"].includes(m.kind) || meta.round || (m.kind === "text" && emojiCount(m.body) && emojiCount(m.body) <= 3)) cls.push("bare");
    if (S.selecting?.has(m.id)) cls.push("selected");
    if (S.flash?.id === m.id && Date.now() < S.flash.until) cls.push("flash");
    const el = h("div." + cls.join("."), { "data-id": m.id, tabindex: 0 },
      meta.forwarded ? h("small.fwd", "↪ Forwarded") : null,
      meta.scheduled ? h("small.fwd", "🕓 Scheduled") : null,
      meta.reply_to ? h("button.reply", { onclick: (e) => { e.stopPropagation(); jump(meta.reply_to.id); } },
        h("b", nameOf(meta.reply_to.user_id)), h("span", plain(meta.reply_to.body) || LABEL[meta.reply_to.kind] || "")) : null,
      content(m), metaLine(m), reactsLine(m),
      m.kind !== "unsent" ? h("button.msg-menu", { "aria-label": "Message options", onclick: (e) => { e.stopPropagation(); actions(m); } }, "⌄") : null);
    wire(el, m);
    if (S.term) markTerm(el, S.term);
    return el;
  }

  // Several photos/videos sent together show as one album grid.
  function albumBubble(group) {
    const first = group[0], last = group[group.length - 1], mine = mineMsg(first);
    const items = group.map((m) => ({ src: `/media/${m.meta.file}`, caption: m.body, video: m.kind === "video", id: m.id }));
    const shown = group.slice(0, 4), extra = group.length - 4;
    const grid = h("div.album" + (group.length === 2 ? ".two" : group.length === 3 ? ".three" : ""), shown.map((m, i) => {
      const tile = h("button.album-tile", { "data-id": m.id, "aria-label": `Open ${i + 1} of ${group.length}`, onclick: (e) => {
        if (S.selecting) return;
        e.stopPropagation(); viewGallery(items, i, (it) => h("button.btn.small.ghost", { onclick: () => { document.querySelector(".viewer")?.remove(); actions(S.byId.get(it.id)); } }, "⋯"));
      } },
        m.kind === "video" ? h("video", { src: `/media/${m.meta.file}#t=0.1`, preload: "metadata", muted: true, playsinline: true }) : h("img", { src: `/media/${m.meta.file}`, alt: m.body || "Photo", loading: "lazy" }),
        m.kind === "video" ? h("span.play", "▶") : null,
        i === 3 && extra > 0 ? h("span.more", `+${extra}`) : null,
        Object.keys(m.meta.reactions || {}).length ? h("span.tile-react", Object.values(m.meta.reactions).join("")) : null);
      tile.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); if (!S.selecting) actions(m); });
      return tile;
    }));
    const cap = group.find((m) => m.body)?.body;
    const el = h("div.msg.media-msg.album-msg." + (mine ? "me" : "them") + (group.some((m) => S.selecting?.has(m.id)) ? ".selected" : ""),
      { "data-id": first.id, tabindex: 0 }, first.meta.reply_to ? h("button.reply", { onclick: (e) => { e.stopPropagation(); jump(first.meta.reply_to.id); } }, h("b", nameOf(first.meta.reply_to.user_id)), h("span", plain(first.meta.reply_to.body) || "")) : null,
      grid, cap ? h("div.caption", rich(cap)) : null, metaLine(last),
      h("button.msg-menu", { "aria-label": "Album options", onclick: (e) => { e.stopPropagation(); actions(first, group); } }, "⌄"));
    group.slice(1).forEach((m) => el.append(h("span.hidden", { "data-id": m.id })));
    wire(el, first);
    el.addEventListener("click", (e) => { if (S.selecting) { e.stopPropagation(); group.forEach((m) => toggleSelect(m.id, true)); } }, true);
    return el;
  }

  function pendingBubble(p) {
    const label = p.kind === "text" ? h("div.text", rich(p.body)) : p.kind === "sticker" ? renderSticker(p, 96) : h("span", { photo: "📷 Photo", video: "🎥 Video", voice: "🎤 Voice message", file: "📄 Document", poll: "📊 " + p.body, gif: "GIF", event: "📅 " + p.body, checklist: "📝 " + p.body }[p.kind] || p.body);
    return h("div.msg.me.pending" + (p.status === "failed" ? ".failed" : ""), label,
      h("div.meta", h("span", p.status === "failed" ? `⚠️ ${p.error || "Not sent"}` : p.status === "waiting" ? "🕓 Waiting for connection" : "🕓")),
      p.status !== "sending" ? h("div.row", h("button.btn.small.ghost", { onclick: () => retry(p.client_id) }, "Retry"), h("button.btn.small.ghost", { onclick: () => discard(p.client_id) }, "Delete")) : null);
  }
  function uploadBubble(u) {
    return h("div.msg.me.pending", h("span", `${u.icon} ${u.name}`), h("div.progress", h("i", { style: { width: `${Math.round(u.progress * 100)}%` } })),
      h("div.meta", h("span", `Uploading ${Math.round(u.progress * 100)}%`)));
  }

  // Each day is its own section, so its sticky date label stops at the end
  // of that day instead of piling on top of the next one.
  function draw(keep = false) {
    const atBottom = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 90;
    const prevH = msgs.scrollHeight, prevTop = msgs.scrollTop;
    const frag = document.createDocumentFragment();
    if (!S.list.length && !pending().filter(inThread).length) {
      frag.append(notesMode() ? h("div.empty.notes-empty", catArt("sleep"), h("b", "Your private notes"),
        h("small.muted", { style: { display: "block", marginTop: "6px" } }, "Jot down ideas, links, photos, voice notes and lists. Set a reminder with 📎 → Send later. Only you can see them."))
        : h("div.empty", catArt("peek"), `Say hi to ${store.partner?.display_name || "your partner"}!`,
          h("small.muted", { style: { display: "block", marginTop: "6px" } }, "Messages stay on your own server.")));
    }
    if (S.doneOld && S.list.length) frag.append(h("div.msg.system", notesMode() ? "🔒 Your private notes start here" : "🔒 This is the start of your chat"));
    let day = null, section = null;
    const fresh = [];
    for (let i = 0; i < S.list.length; i++) {
      const m = S.list[i];
      const d = tsDay(m.created_at);
      if (d !== day) { section = h("section.day", { "data-day": d }, h("div.day-sep", h("span", dateLabel(d)))); frag.append(section); day = d; }
      if (m.id === S.unreadFrom) section.append(h("div.unread-sep", h("span", "Unread messages")));
      let el, ids = [m.id];
      const album = m.meta?.album && ["photo", "video"].includes(m.kind) && !m.meta.once ? m.meta.album : null;
      if (album) {
        const group = [m];
        while (S.list[i + 1]?.meta?.album === album && S.list[i + 1].user_id === m.user_id && ["photo", "video"].includes(S.list[i + 1].kind)) group.push(S.list[++i]);
        el = group.length > 1 ? albumBubble(group) : bubble(m);
        ids = group.map((g) => g.id);
      } else el = bubble(m);
      if (S.drawn && ids.some((id) => !S.seen.has(id))) { el.classList.add("new"); fresh.push(...ids.map((id) => S.byId.get(id))); } // only new arrivals animate
      ids.forEach((id) => S.seen.add(id));
      section.append(el);
    }
    S.drawn = true;
    if (!S.history) {
      const tail = section || frag;
      for (const p of pending().filter(inThread)) tail.append(pendingBubble(p));
      for (const u of S.uploads.values()) tail.append(uploadBubble(u));
      if (S.partnerTyping) tail.append(h("div.msg.them.typing-bubble", h("span.dots", h("i"), h("i"), h("i"))));
    }
    clear(msgs).append(frag);
    if (keep) msgs.scrollTop = msgs.scrollHeight - prevH + prevTop;
    else if (atBottom || !prevH) msgs.scrollTop = msgs.scrollHeight;
    drawPin();
    runEffects(fresh);
  }

  // Effects play for messages arriving now (not when scrolling history).
  function runEffects(fresh) {
    if (prefs().chat_effects === false) return;
    for (const m of fresh) {
      if (!m || m.created_at < Date.now() / 1000 - 60) continue;
      const fx = m.meta?.effect || (m.kind === "text" ? effectFor(m.body || "") : null);
      if (fx) { playEffect(fx); break; }
    }
  }

  function drawPin() {
    const now = Date.now() / 1000;
    const pins = S.list.filter((m) => m.meta?.pin && m.meta.pin.until > now).sort((a, b) => (b.meta.pin.at || 0) - (a.meta.pin.at || 0) || b.id - a.id);
    pinBar.classList.toggle("hidden", !pins.length);
    if (!pins.length) return;
    S.pinIndex %= pins.length;
    const pinned = pins[S.pinIndex];
    pinBar.replaceChildren(
      pins.length > 1 ? h("div.pin-dots", pins.map((_, i) => h("i", { class: i === S.pinIndex ? "on" : "" }))) : null,
      h("button.grow", { onclick: () => { jump(pinned.id); S.pinIndex = (S.pinIndex + 1) % pins.length; drawPin(); } },
        h("small", pins.length > 1 ? `📌 Pinned ${S.pinIndex + 1} of ${pins.length}` : "📌 Pinned"), h("span", summary(pinned).slice(0, 90))),
      h("button.icon-btn", { "aria-label": "Unpin", onclick: () => patch(`/api/messages/${pinned.id}`, { pin: "" }).catch(fail) }, "✕"));
  }
  function paintToBottom() {
    const away = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight > 300 || S.history;
    toBottom.classList.toggle("hidden", !away);
    const b = toBottom.querySelector(".badge");
    b.textContent = S.newBelow; b.classList.toggle("hidden", !S.newBelow);
    if (!away) S.newBelow = 0;
  }
  msgs.addEventListener("scroll", () => {
    paintToBottom();
    if (Date.now() < S.quiet) return; // jumping: don't load pages mid-scroll
    if (msgs.scrollTop < 80) loadOlder();
    if (S.history && msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 80) loadNewer();
  });

  // ── presence line ──
  function paintStatus() {
    const l = store.live.partner || {};
    if (notesMode()) { status.textContent = "Only you can see these"; return; }
    if (S.partnerTyping) status.textContent = S.partnerTyping === "recording" ? "recording audio…" : "typing…";
    else if (l.paused_until > Date.now() / 1000) status.textContent = "⏸ Sharing paused";
    else if (l.online) status.textContent = "online";
    else status.textContent = l.last_seen ? `last seen ${ago(l.last_seen)}` : "";
    status.classList.toggle("live", !!S.partnerTyping);
  }

  // ── reading ──
  let readUpto = 0;
  function markRead() {
    const last = [...S.list].reverse().find((m) => !mineMsg(m));
    if (last && last.id > readUpto && document.visibilityState === "visible" && !S.history) {
      readUpto = last.id; post("/api/messages/read", { upto: last.id }).catch(() => {});
    }
  }

  // ── actions on a message ──
  const react = (m, emoji) => patch(`/api/messages/${m.id}`, { react: emoji }).catch(fail);
  function whoReacted(m) {
    sheet("Reactions", () => h("ul.list", Object.entries(m.meta.reactions || {}).map(([uid, r]) =>
      h("li", h("span", { style: { fontSize: "1.6rem" } }, r), h("div.grow", nameOf(Number(uid))), Number(uid) === store.me.id ? h("button.btn.small.ghost", { onclick: () => react(m, r) }, "Remove") : null))));
  }
  function actions(m, group = null) {
    if (S.selecting) return;
    navigator.vibrate?.(15);
    const mine = mineMsg(m), meta = m.meta || {}, now = Date.now() / 1000;
    const canEdit = mine && m.kind === "text" && now - m.created_at < 15 * 60;
    const canUnsend = mine && now - m.created_at < 48 * 3600;
    const pinned = meta.pin && meta.pin.until > now;
    const savable = meta.file && !meta.once && (["sticker", "gif"].includes(m.kind) || (m.kind === "photo" && /^image\//.test(meta.mime || "image/")));
    sheet(null, (close) => {
      const act = (label, fn, cls = "") => h("button.act" + cls, { onclick: async () => { close(); try { await fn(); } catch (e) { fail(e); } } }, label);
      const picker = h("div.hidden");
      return h("div.msg-actions",
        h("div.msg-peek", h("small", `${nameOf(m.user_id)} · ${new Date(m.created_at * 1000).toLocaleString()}`), h("span", summary(m).slice(0, 140))),
        h("div.quick-reacts", quickReacts().map((r) => h("button", { "aria-label": `React ${r}`, class: meta.reactions?.[store.me.id] === r ? "on" : "", onclick: () => { useEmoji(r); react(m, r); close(); } }, r)),
          h("button", { "aria-label": "More reactions", onclick: () => { picker.classList.toggle("hidden"); if (!picker.firstChild) picker.append(emojiPicker((e) => { react(m, e); close(); })); } }, "＋")),
        picker,
        h("div.act-grid",
          act("↩️ Reply", () => setReply(m)),
          m.body && !["unsent", "sticker"].includes(m.kind) ? act("📋 Copy", () => { navigator.clipboard?.writeText(m.body); toast("Copied"); }) : null,
          act(m.starred ? "☆ Unstar" : "⭐ Star", () => patch(`/api/messages/${m.id}`, { star: !m.starred })),
          pinned ? act("📌 Unpin", () => patch(`/api/messages/${m.id}`, { pin: "" }))
            : act("📌 Pin…", () => sheet("Pin for", (c2) => h("div.stack", h("small.muted", "Up to 3 messages can be pinned; a 4th replaces the oldest."), [["24h", "24 hours"], ["7d", "7 days"], ["30d", "30 days"]].map(([k, l]) =>
              h("button.btn.ghost.block", { onclick: () => { c2(); patch(`/api/messages/${m.id}`, { pin: k }).then(() => toast("Pinned")).catch(fail); } }, l))))),
          act("⏰ Remind me", () => remindSheet(m)),
          act("☑️ Select", () => startSelect(group ? group.map((g) => g.id) : [m.id])),
          canEdit ? act("✏️ Edit", () => setEdit(m)) : null,
          savable ? act(m.kind === "gif" ? "⭐ Save GIF" : "⭐ Save as sticker", () => saveToLibrary(meta.file, m.kind === "gif" ? "gif" : "sticker")) : null,
          meta.effect ? act(`${EFFECTS.find((x) => x.id === meta.effect)?.icon || "✨"} Replay effect`, () => playEffect(meta.effect)) : null,
          m.expires_at || meta.kept ? act(meta.kept ? "🔖 Unkeep" : "🔖 Keep in chat", () => patch(`/api/messages/${m.id}`, { keep: !meta.kept })) : null,
          m.body && m.kind === "text" ? act("↪ Save to Memos", () => post("/api/items/memo", { text: m.body, title: `From chat, ${new Date(m.created_at * 1000).toLocaleDateString()}` }).then(() => toast("Saved to Memos"))) : null,
          mine ? act("ℹ️ Info", () => msgInfo(m)) : null),
        act(group ? `🗑️ Delete album for me` : "🗑️ Delete for me", async () => {
          if (!(await confirmBox(group ? `Delete these ${group.length} items for you?` : "Delete this message for you?", { ok: "Delete for me", danger: true }))) return;
          for (const g of group || [m]) { await patch(`/api/messages/${g.id}`, { hide: true }); remove(g.id); }
          draw(true);
        }, ".danger"),
        canUnsend ? act(group ? "🗑️ Delete album for everyone" : "🗑️ Delete for everyone", async () => {
          if (await confirmBox(group ? "Delete this album for everyone?" : "Delete this message for everyone?", { ok: "Delete for everyone", danger: true }))
            for (const g of group || [m]) await patch(`/api/messages/${g.id}`, { unsend: true });
        }, ".danger") : null);
    });
  }
  async function msgInfo(m) {
    try {
      const i = await api(`/api/messages/${m.id}/info`);
      const row = (l, t) => h("li", h("div.grow", l), h("small", t ? new Date(t * 1000).toLocaleString() : "—"));
      sheet("Message info", () => h("div", h("ul.list", row("✓ Sent", i.sent), row("✓✓ Delivered", i.delivered), row("✓✓ Read", i.read),
        m.kind === "voice" ? row("🎧 Played", i.played) : null, i.edited ? row("✏️ Edited", i.edited) : null, i.expires ? row("⏱ Disappears", i.expires) : null),
        i.receipts_hidden ? h("small.muted", "Read receipts are turned off in this chat, so read times aren't shown.") : null));
    } catch (e) { fail(e); }
  }

  // ── multi-select ──
  const selBar = h("div.select-bar");
  function startSelect(ids) { S.selecting = new Set(ids); wrap.classList.add("selecting"); header.classList.add("hidden"); header.after(selBar); paintSelect(); draw(true); }
  function stopSelect() { S.selecting = null; wrap.classList.remove("selecting"); selBar.remove(); header.classList.remove("hidden"); draw(true); }
  function toggleSelect(id, force) {
    if (!S.selecting) return;
    const on = force ?? !S.selecting.has(id);
    on ? S.selecting.add(id) : S.selecting.delete(id);
    if (!S.selecting.size) return stopSelect();
    paintSelect(); draw(true);
  }
  function paintSelect() {
    const chosen = [...S.selecting].map((id) => S.byId.get(id)).filter(Boolean).sort((a, b) => a.id - b.id);
    const each = async (fn, done) => { for (const m of chosen) await fn(m).catch(fail); if (done) toast(done); stopSelect(); };
    selBar.replaceChildren(
      h("button.icon-btn", { "aria-label": "Cancel selection", onclick: stopSelect }, "✕"), h("b.grow", `${chosen.length} selected`),
      h("button.icon-btn", { "aria-label": "Star", title: "Star", onclick: () => each((m) => patch(`/api/messages/${m.id}`, { star: true }), "Starred") }, "⭐"),
      h("button.icon-btn", { "aria-label": "Copy", title: "Copy", onclick: () => { navigator.clipboard?.writeText(chosen.filter((m) => m.body).map((m) => `[${timeOf(m.created_at)}] ${nameOf(m.user_id)}: ${m.body}`).join("\n")); toast("Copied"); stopSelect(); } }, "📋"),
      h("button.icon-btn", { "aria-label": "Save to Memos", title: "Save to Memos", onclick: () => { post("/api/items/memo", { title: "From chat", text: chosen.filter((m) => m.body).map((m) => `${nameOf(m.user_id)}: ${m.body}`).join("\n") }).then(() => toast("Saved to Memos")).catch(fail); stopSelect(); } }, "📝"),
      h("button.icon-btn", { "aria-label": "Delete for me", title: "Delete for me", onclick: async () => {
        if (!(await confirmBox(`Delete ${chosen.length} message${chosen.length > 1 ? "s" : ""} for you?`, { ok: "Delete for me", danger: true }))) return;
        await each(async (m) => { await patch(`/api/messages/${m.id}`, { hide: true }); remove(m.id); }, "Deleted");
      } }, "🗑️"));
  }

  // ── reply / edit ──
  // Back cancels a reply/edit being written instead of leaving the chat.
  let barRelease = null;
  function barLayer(on) {
    if (on && !barRelease) barRelease = backLayer(() => { barRelease = null; const wasEdit = !!S.editing; setReply(null); if (wasEdit) { input.value = ""; paintComposer(); } });
    else if (!on && barRelease) { const r = barRelease; barRelease = null; r(); }
  }
  function setReply(m) {
    barLayer(!!m);
    S.reply = m; S.editing = null;
    replyBar.classList.toggle("hidden", !m);
    if (m) replyBar.replaceChildren(h("div.grow", h("b", nameOf(m.user_id)), h("span", summary(m).slice(0, 90))),
      h("button.icon-btn", { "aria-label": "Cancel reply", onclick: () => setReply(null) }, "✕"));
    if (m) input.focus();
  }
  function setEdit(m) {
    barLayer(!!m);
    S.editing = m; S.reply = null;
    replyBar.classList.toggle("hidden", !m);
    if (m) {
      replyBar.replaceChildren(h("div.grow", h("b", "✏️ Editing"), h("span", m.body.slice(0, 90))), h("button.icon-btn", { "aria-label": "Cancel edit", onclick: () => { setEdit(null); input.value = ""; paintComposer(); } }, "✕"));
      input.value = m.body; input.focus(); paintComposer();
    }
  }

  // ── composer ──
  // Grow with the text up to 140 px; the border counts too, or a 2 px scrollbar shows all the time.
  const autoGrow = () => {
    input.style.height = "auto";
    const full = input.scrollHeight + (input.offsetHeight - input.clientHeight);
    input.style.height = Math.min(140, full) + "px";
    input.style.overflowY = full > 140 ? "auto" : "hidden";
  };
  function paintComposer() {
    const has = !!input.value.trim();
    sendBtn.classList.toggle("hidden", !has);
    micBtn.classList.toggle("hidden", has);
    autoGrow(); paintSuggest();
  }
  function paintEffect() {
    effectChip.classList.toggle("hidden", !S.effect);
    const fx = EFFECTS.find((x) => x.id === S.effect);
    if (fx) effectChip.replaceChildren(`${fx.icon} Sending with ${fx.label}`, h("span", " ✕"));
  }
  // Quick replies: "/" shows your saved replies; "/gm " expands.
  function paintSuggest() {
    const v = input.value;
    const m = v.match(/^\/(\S*)$/);
    if (!m) { suggest.classList.add("hidden"); return; }
    const hits = quickReplies().filter(([k, t]) => k.startsWith(m[1].toLowerCase()) || t.toLowerCase().includes(m[1].toLowerCase())).slice(0, 6);
    suggest.classList.toggle("hidden", !hits.length);
    suggest.replaceChildren(...hits.map(([k, t]) => h("button", { role: "option", onclick: () => { input.value = t; input.focus(); paintComposer(); } }, h("b", `/${k}`), h("span", t))));
  }
  input.value = (() => { try { return localStorage.getItem(DRAFT) || ""; } catch { return ""; } })();
  let lastTyping = 0, previewTimer = null;
  input.addEventListener("input", () => {
    const qr = input.value.match(/^\/(\S+) $/);
    if (qr) { const hit = quickReplies().find(([k]) => k === qr[1].toLowerCase()); if (hit) input.value = hit[1]; }
    paintComposer();
    try { localStorage.setItem(DRAFT, input.value); } catch {}
    if (!notesMode() && Date.now() - lastTyping > 2500 && input.value) { lastTyping = Date.now(); send({ t: "typing", what: "text" }); }
    clearTimeout(previewTimer);
    previewTimer = setTimeout(loadPreview, 700);
  });
  input.addEventListener("keydown", (e) => {
    const enterSends = prefs().enter_send ?? !matchMedia("(pointer: coarse)").matches;
    if (e.key === "Enter" && !e.shiftKey && enterSends) {
      if (!suggest.classList.contains("hidden") && suggest.firstChild) { e.preventDefault(); suggest.firstChild.click(); return; }
      e.preventDefault(); sendText();
    }
    if (e.key === "Escape") { setReply(null); setEdit(null); xpBox.classList.add("hidden"); }
    if (e.key === "ArrowUp" && !input.value) { const last = [...S.list].reverse().find((m) => mineMsg(m) && m.kind === "text" && Date.now() / 1000 - m.created_at < 900); if (last) { e.preventDefault(); setEdit(last); } }
  });
  input.addEventListener("focus", () => xpBox.classList.add("hidden"));
  input.addEventListener("paste", (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.length) { e.preventDefault(); sendFiles(files); }
  });

  async function loadPreview() {
    const url = firstUrl(input.value);
    if (url === S.previewUrl) return;
    S.previewUrl = url; S.preview = null; previewBar.classList.add("hidden");
    if (!url) return;
    try {
      const { preview } = await api(`/api/chat/preview?url=${encodeURIComponent(url)}`);
      if (S.previewUrl !== url || !preview) return;
      S.preview = preview;
      previewBar.replaceChildren(h("div.grow", h("small", preview.site), h("b", preview.title), preview.description ? h("span", preview.description.slice(0, 120)) : null),
        h("button.icon-btn", { "aria-label": "Remove preview", onclick: () => { S.preview = null; previewBar.classList.add("hidden"); } }, "✕"));
      previewBar.classList.remove("hidden");
    } catch {}
  }

  const replyRef = () => (S.reply ? { reply_to: { id: S.reply.id } } : {});
  // Every outgoing message goes through here (reply + chosen effect attached).
  async function sendMsg({ kind, body = "", meta = {} }) {
    const fx = S.effect;
    const payload = { kind, body, meta: fx && ["text", "sticker", "gif", "photo", "nudge"].includes(kind) ? { ...meta, effect: fx } : meta, ...replyRef() };
    S.effect = null; paintEffect(); setReply(null);
    play("send");
    const item = queue(payload);
    draw(); msgs.scrollTop = msgs.scrollHeight;
    await item; draw();
  }
  async function sendText() {
    const body = input.value.trim();
    if (!body) return;
    if (S.editing) {
      const m = S.editing;
      try { await patch(`/api/messages/${m.id}`, { body }); input.value = ""; setEdit(null); } catch (e) { fail(e); }
    } else {
      const meta = S.preview && body.includes(S.preview.url) ? { preview: S.preview } : {};
      input.value = "";
      S.preview = null; S.previewUrl = null; previewBar.classList.add("hidden");
      sendMsg({ kind: "text", body, meta });
    }
    try { localStorage.removeItem(DRAFT); } catch {}
    paintComposer(); draw(); msgs.scrollTop = msgs.scrollHeight;
  }
  sendBtn.addEventListener("click", sendText);
  let holdT;
  sendBtn.addEventListener("contextmenu", (e) => { e.preventDefault(); sendOptions(); });
  sendBtn.addEventListener("touchstart", () => { holdT = setTimeout(sendOptions, 550); }, { passive: true });
  sendBtn.addEventListener("touchend", () => clearTimeout(holdT));

  function sendOptions() {
    navigator.vibrate?.(15);
    sheet("Send options", (close) => h("div.stack",
      h("button.btn.ghost.block", { onclick: () => { close(); scheduleSheet(); } }, "🕓 Send later"),
      h("h3", "✨ Send with effect"),
      h("div.fx-grid", EFFECTS.map((fx) => h("button.fx-pick", { onclick: () => { close(); S.effect = fx.id; paintEffect(); playEffect(fx.id); if (input.value.trim()) sendText(); } }, h("span", fx.icon), h("small", fx.label)))),
      h("small.muted", "Effects play full-screen for both of you. Words like “happy birthday” or “love you” trigger them too (turn that off in chat info).")));
  }

  function scheduleSheet() {
    const body = input.value.trim();
    sheet("Send later", (close) => {
      const t = h("textarea", { rows: 3 }); t.value = body;
      const d = new Date(Date.now() + 3600e3); d.setMinutes(0, 0, 0);
      const when = h("input", { type: "datetime-local", value: new Date(d - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16) });
      return h("div.stack", t, h("label.field", h("span", "Send on"), when),
        h("small.muted", "It's sent from the server at that time, even if your phone is off."),
        h("button.btn.block", { onclick: async () => {
          try {
            await post("/api/chat/scheduled", { body: t.value, send_at: new Date(when.value).getTime() / 1000, note: notesMode() });
            if (t.value.trim() === body) { input.value = ""; paintComposer(); try { localStorage.removeItem(DRAFT); } catch {} }
            toast(`Scheduled for ${new Date(when.value).toLocaleString()}`); close();
          } catch (e) { fail(e); }
        } }, "Schedule"));
    });
  }

  // ── attachments ──
  fileIn.addEventListener("change", () => { const f = [...fileIn.files]; fileIn.value = ""; fileIn.removeAttribute("capture"); if (f.length) sendFiles(f, fileIn.dataset.once === "1"); fileIn.dataset.once = ""; });
  const pick = (accept, { once = false, capture = null } = {}) => { fileIn.accept = accept; fileIn.dataset.once = once ? "1" : ""; if (capture) fileIn.setAttribute("capture", capture); fileIn.click(); };

  function sendFiles(files, once = false) {
    const visual = files.filter((f) => /^(image|video)\//.test(f.type));
    const docs = files.filter((f) => !/^(image|video)\//.test(f.type));
    if (visual.length) {
      sheet(`Send ${visual.length} ${visual.length > 1 ? "items" : visual[0].type.startsWith("video") ? "video" : "photo"}`, (close) => {
        const cap = h("input", { placeholder: "Add a caption…", maxlength: 1000 });
        const onceBox = h("input", { type: "checkbox", checked: once });
        const hdBox = h("input", { type: "checkbox", checked: !!prefs().hd_photos });
        const list = [...visual];
        const thumbs = h("div.send-thumbs");
        const paintThumbs = () => thumbs.replaceChildren(...list.slice(0, 12).map((f, i) => f.type.startsWith("video") ? h("div.vthumb", "🎥", h("small", f.name))
          : h("div.thumb-edit", h("img", { src: URL.createObjectURL(f), alt: "" }),
            f.type !== "image/gif" ? h("button.icon-btn", { "aria-label": "Draw on this photo", title: "Draw / add text", onclick: async () => {
              const out = await openEditor({ image: f, title: "Edit photo" });
              if (out) { list[i] = new File([out], (f.name || "photo").replace(/\.\w+$/, "") + (out.type === "image/png" ? ".png" : ".jpg"), { type: out.type }); list[i].edited = true; paintThumbs(); }
            } }, "🎨") : null)));
        paintThumbs();
        return h("div.stack", thumbs, cap,
          h("label.row", onceBox, h("span", "① View once (they can open it one time)")),
          h("label.row", hdBox, h("span", "HD quality (bigger file)")),
          list.length > 1 ? h("small.muted", "Sent together as an album.") : null,
          h("button.btn.block", { onclick: () => {
            close();
            const album = list.length > 1 && !onceBox.checked ? newId().slice(0, 16) : "";
            list.forEach((f, i) => uploadAndSend(f, { caption: i === 0 ? cap.value.trim() : "", once: onceBox.checked, hd: hdBox.checked, extra: { ...(album ? { album } : {}), ...(f.edited ? { doodle: true } : {}) } }));
          } }, "Send"));
      });
    }
    for (const f of docs) uploadAndSend(f, {});
  }

  async function uploadAndSend(file, { caption = "", once = false, hd = false, kind: forced, extra = {} } = {}) {
    const isImg = file.type.startsWith("image/"), isVid = file.type.startsWith("video/");
    const kind = forced || (isImg ? (file.type === "image/gif" ? "gif" : "photo") : isVid ? "video" : "file");
    const key = newId();
    S.uploads.set(key, { name: file.name || kind, progress: 0, icon: { photo: "📷", video: "🎥", voice: "🎤", file: "📄", gif: "🖼️" }[kind] });
    draw();
    try {
      let blob = file, meta = { ...extra };
      if (kind === "photo") { blob = await compressImage(file, hd ? 4096 : 1600, hd ? 0.92 : 0.85); Object.assign(meta, await imageSize(blob)); if (hd) meta.hd = true; }
      if (kind === "gif") Object.assign(meta, await imageSize(blob));
      if (kind === "video") Object.assign(meta, await videoMeta(file));
      if (meta.duration) meta.duration = Math.round(meta.duration * 10) / 10;
      const up = await uploadChatFile(blob, file.name || `${kind}.${(blob.type.split("/")[1] || "bin").split(";")[0]}`, (p) => { S.uploads.get(key).progress = p; draw(); });
      S.uploads.delete(key);
      await sendMsg({ kind, body: caption, meta: { ...meta, file: up.file, once } });
    } catch (e) { S.uploads.delete(key); fail(e); }
    draw();
  }

  function attachMenu() {
    sheet(null, (close) => {
      // icons follow the icon style in Settings (drawn, or the classic emoji)
      const item = ([key, emoji], label, fn) => h("button.attach-item", { onclick: () => { close(); fn(); } }, h("span", plainIcon(key, emoji)), label);
      return h("div.attach-grid",
        item(["photos", "🖼️"], "Photos & videos", () => pick("image/*,video/*")),
        item(["camera", "📷"], "Camera", () => pick("image/*", { capture: "environment" })),
        item(["doc", "📄"], "Document", () => pick(".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,audio/*")),
        item(["videonote", "⭕"], "Video note", () => recordVideoNote((file, duration) => uploadAndSend(file, { kind: "video", extra: { round: true, duration } }))),
        item(["draw", "🎨"], "Doodle", async () => { const b = await openEditor({ title: "Doodle" }); if (b) uploadAndSend(new File([b], "doodle.png", { type: b.type }), { extra: { doodle: true } }); }),
        item(["sticker", "🧸"], "Stickers & GIFs", () => toggleXp(true)),
        item(["once", "①"], "View once", () => pick("image/*,video/*", { once: true })),
        item(["pin", "📍"], "Location", shareLocation),
        notesMode() ? null : item(["poll", "📊"], "Poll", pollSheet),
        item(["calendar", "📅"], "Event", () => eventSheet(sendMsg)),
        item(["lists", "📝"], "Checklist", () => checklistSheet(sendMsg)),
        item(["clock", "🕓"], "Send later", scheduleSheet),
        item(["sparkle", "✨"], "Effects", sendOptions),
        notesMode() ? null : item(["envelope", "💌"], "Nudges", nudgeSheet),
        notesMode() ? null : item(["screen", "🖥️"], "Share my screen", () => startCall("screen")),
        item(["watch", "🎬"], notesMode() ? "Watch & listen" : "Watch together", () => (notesMode() ? (location.hash = "#/play/watch") : openPartnerRoom())),
        dictation ? item(["mic", "🗣️"], "Dictate", dictate) : null);
    });
  }
  function nudgeSheet() {
    sheet("Nudges", (close) => h("div.chips", NUDGES.map(([e, l]) => h("button.chip", { onclick: () => { close(); sendMsg({ kind: "nudge", body: `${e} ${l}` }); } }, `${e} ${l}`))));
  }
  function pollSheet() {
    sheet("Create poll", (close) => {
      const q = h("input", { placeholder: "Ask a question", maxlength: 300 });
      const opts = h("div.stack");
      const addOpt = (v = "") => { if (opts.children.length >= 12) return; const i = h("input", { placeholder: `Option ${opts.children.length + 1}`, maxlength: 100, value: v }); i.addEventListener("input", () => { if (i === opts.lastChild && i.value) addOpt(); }); opts.append(i); };
      addOpt(); addOpt();
      const multi = h("input", { type: "checkbox" });
      return h("div.stack", h("label.field", h("span", "Question"), q), h("span", "Options"), opts, h("label.row", multi, h("span", "Allow multiple answers")),
        h("button.btn.block", { onclick: async () => {
          const options = [...opts.querySelectorAll("input")].map((i) => i.value.trim()).filter(Boolean);
          if (!q.value.trim() || options.length < 2) return toast("Add a question and at least two options");
          close(); await sendMsg({ kind: "poll", body: q.value.trim(), meta: { options, multi: multi.checked } });
        } }, "Send poll"));
    });
  }
  function shareLocation() {
    if (!navigator.geolocation) return toast("Location isn't available here");
    toast("Getting your location…");
    navigator.geolocation.getCurrentPosition((pos) => sendMsg({ kind: "location", body: "📍 Current location", meta: { lat: pos.coords.latitude, lng: pos.coords.longitude } }),
      () => toast("Couldn't get your location"), { enableHighAccuracy: true, timeout: 15000 });
  }

  // ── dictation (speech to text, where the browser supports it) ──
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const dictation = !!Speech;
  function dictate() {
    const r = new Speech();
    r.lang = navigator.language || "en-US"; r.interimResults = true; r.continuous = false;
    const base = input.value ? input.value.replace(/\s*$/, " ") : "";
    toast("🗣️ Listening… speak now");
    r.onresult = (e) => { input.value = base + [...e.results].map((x) => x[0].transcript).join(""); paintComposer(); };
    r.onerror = (e) => toast(e.error === "not-allowed" ? "Allow the microphone to dictate" : "Didn't catch that");
    r.onend = () => input.focus();
    r.start();
  }

  // drag & drop
  view.addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); view.classList.add("dropping"); } });
  view.addEventListener("dragleave", (e) => { if (e.target === view) view.classList.remove("dropping"); });
  view.addEventListener("drop", (e) => { e.preventDefault(); view.classList.remove("dropping"); const f = [...(e.dataTransfer?.files || [])]; if (f.length) sendFiles(f); });

  // ── voice notes: record, pause/resume, review, send ──
  micBtn.addEventListener("click", async () => {
    let rec;
    const time = h("b.rec-time", "0:00"), live = h("div.rec-wave");
    let typingT = 0;
    setInCall(true);   // music and sounds off while recording, so they aren't in the note
    try {
      rec = await startRecording((secs, levels) => {
        time.textContent = clock(secs);
        live.replaceChildren(waveform(levels.slice(-40).map((v) => Math.max(6, v)), 1));
        if (!notesMode() && Date.now() - typingT > 2500) { typingT = Date.now(); send({ t: "typing", what: "recording" }); }
        if (secs > 15 * 60) done(true);
      });
    } catch (e) { setInCall(false); return fail(e.name === "NotAllowedError" ? new Error("Allow the microphone to record voice messages") : e); }
    const pauseBtn = h("button.icon-btn", { "aria-label": "Pause recording", onclick: () => {
      if (rec.paused) { rec.resume(); pauseBtn.textContent = "⏸"; pauseBtn.setAttribute("aria-label", "Pause recording"); dot.classList.remove("paused"); }
      else { rec.pause(); pauseBtn.textContent = "⏺"; pauseBtn.setAttribute("aria-label", "Resume recording"); dot.classList.add("paused"); }
    } }, "⏸");
    const dot = h("span.rec-dot");
    const bar = h("div.recording", h("button.icon-btn", { "aria-label": "Delete recording", onclick: () => done(false) }, "🗑"), dot, time, live, pauseBtn,
      h("button.icon-btn", { "aria-label": "Stop and review", title: "Review before sending", onclick: () => review() }, "⏹"),
      voiceSendBtn(() => done(true)));
    composer.replaceWith(bar);
    async function review() {
      const { blob, duration, peaks } = await rec.stop();
      setInCall(false);
      if (duration < 0.7) { bar.replaceWith(composer); return toast("Hold on a little longer to record"); }
      const url = URL.createObjectURL(blob);
      const player = voicePlayer({ id: 0, meta: { duration, peaks } }, { mine: true, getSrc: async () => url });
      const box = h("div.recording.review", h("button.icon-btn", { "aria-label": "Delete recording", onclick: () => { URL.revokeObjectURL(url); box.replaceWith(composer); } }, "🗑"), player,
        voiceSendBtn(() => { box.replaceWith(composer); sendVoice(blob, duration, peaks); }));
      bar.replaceWith(box);
    }
    async function done(sendIt) {
      bar.replaceWith(composer);
      if (!sendIt) { rec.cancel(); setInCall(false); return; }
      const { blob, duration, peaks } = await rec.stop();
      setInCall(false);
      if (duration < 0.7) return toast("Hold on a little longer to record");
      sendVoice(blob, duration, peaks);
    }
  });
  function sendVoice(blob, duration, peaks) {
    const ext = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
    uploadAndSend(new File([blob], `voice.${ext}`, { type: blob.type }), { kind: "voice", extra: { duration, peaks } });
  }

  // ── emoji / GIF / sticker panel ──
  let xpRelease = null;   // Back closes the panel instead of leaving the chat
  function toggleXp(force) {
    const open = force ?? xpBox.classList.contains("hidden");
    xpBox.classList.toggle("hidden", !open);
    if (open && !xpRelease) xpRelease = backLayer(() => { xpRelease = null; xpBox.classList.add("hidden"); });
    else if (!open && xpRelease) { const r = xpRelease; xpRelease = null; r(); }
    if (open && !xpBox.firstChild) xpBox.append(expressionPanel({
      onEmoji: (e) => { const s = input.selectionStart ?? input.value.length; input.value = input.value.slice(0, s) + e + input.value.slice(input.selectionEnd ?? s); input.selectionStart = input.selectionEnd = s + e.length; input.dispatchEvent(new Event("input")); },
      send: (m) => sendMsg(m),
    }));
    if (open) input.blur();
  }
  const emojiBtn = h("button.icon-btn", { "aria-label": "Emoji, GIFs and stickers", onclick: () => toggleXp() }, plainIcon("moods", "😊"));

  // ── layout ──
  const p = notesMode() ? null : store.partner;
  composer.append(emojiBtn, input, h("button.icon-btn", { "aria-label": "Attach", onclick: attachMenu }, plainIcon("attach")),
    h("button.icon-btn.cam", { "aria-label": "Camera", onclick: () => pick("image/*", { capture: "environment" }) }, plainIcon("camera")), sendBtn, micBtn);
  const header = h("div.chat-head",
    split ? null : backToChats(),
    h("button.chat-who", { onclick: () => chatInfo(ctx) }, p ? tapProfile(h("span.avatar.sm.you", avatarFill(p)), "partner") : h("span.avatar.sm.notes-av", "🔖"), h("div.grow", h("b", p ? p.display_name : "Notes to self"), status)),
    h("button.icon-btn", { "aria-label": "Search messages", onclick: () => openSearch({ header, jump, nameOf, setTerm }) }, plainIcon("search")),
    p ? h("button.icon-btn", { "aria-label": "Voice call", onclick: () => startCall(false) }, plainIcon("phone")) : null,
    p ? h("button.icon-btn", { "aria-label": "Video call", onclick: () => startCall(true) }, plainIcon("video")) : null,
    h("button.icon-btn", { "aria-label": "Chat info", onclick: () => chatInfo(ctx) }, plainIcon("more", "⋮")));
  const wrap = h("div.chat", header, pinBar, h("div.msgs-wrap", msgs, toBottom), replyBar, previewBar, suggest, effectChip, composer, xpBox, fileIn);
  view.append(wrap);
  // Fill exactly the space between the top bar and the bottom of what you can see:
  // above the keyboard when it's open (phones that don't resize the page for it).
  const keepBottom = () => { const near = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 120; if (near) msgs.scrollTop = msgs.scrollHeight; };
  const pin = pinChat({ split, onResize: keepBottom });
  input.addEventListener("focus", () => setTimeout(() => { pin.fit(); keepBottom(); }, 300));
  const unfit = pin.stop;
  const ctx = { jump, settings: () => S.settings, reload: async () => { S.list = []; S.byId.clear(); S.doneOld = false; await loadOlder(); }, applyPrefs };
  function setTerm(t) { if (t === S.term) return; S.term = t; draw(true); }

  function applyWallpaper() {
    const s = S.settings, img = s.wallpaper?.startsWith("img:") ? s.wallpaper.slice(4) : null;
    wrap.className = ["chat", img ? "wp-photo" : WALLPAPERS.find((w) => w[0] === s.wallpaper)?.[2] || "", s.theme ? `theme-${s.theme}` : "", `fs-${prefs().chat_font || "m"}`, S.selecting ? "selecting" : ""].filter(Boolean).join(" ");
    wrap.style.setProperty("--wp-img", img ? `url(/media/${img})` : "none");
    wrap.style.setProperty("--wp-dim", String((s.dim || 0) / 100));
  }
  function applyPrefs() { applyWallpaper(); draw(true); }

  // ── start ──
  paintComposer();
  try { S.settings = await api("/api/chat/settings"); } catch {}
  applyWallpaper();
  let unreadN = 0;
  if (!notesMode()) try { unreadN = (await api("/api/chat/unread")).unread; } catch {}
  await loadOlder();
  if (unreadN) { const theirs = S.list.filter((m) => !mineMsg(m) && m.kind !== "system"); S.unreadFrom = theirs[Math.max(0, theirs.length - unreadN)]?.id || null; draw(); }
  markRead(); paintStatus();
  if (store.chatJump) { const id = store.chatJump; store.chatJump = null; jump(id); }
  else if (S.unreadFrom) setTimeout(() => msgs.querySelector(".unread-sep")?.scrollIntoView({ block: "start" }), 50);

  let typingTimer;
  const offs = [
    bus.on("ws:msg", ({ msg }) => {
      if (!inThread(msg)) return;   // the other tab's message (a note, or one from your partner)
      if (S.history) { if (!mineMsg(msg)) S.newBelow++; paintToBottom(); return; }
      const away = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight > 300;
      add(msg); if (mineMsg(msg)) confirm(msg);
      if (!mineMsg(msg)) { S.partnerTyping = null; paintStatus(); if (away) S.newBelow++; }
      draw(); markRead(); paintToBottom();
    }),
    bus.on("ws:msg_update", ({ msg }) => { if (S.byId.has(msg.id)) { add(msg); draw(true); } }),
    bus.on("ws:msg_hide", ({ id }) => { remove(id); draw(true); }),
    bus.on("ws:msg_gone", ({ ids }) => { ids.forEach(remove); draw(true); }),
    bus.on("ws:delivered", ({ upto, at }) => { let ch = false; for (const m of S.list) if (mineMsg(m) && m.id <= upto && !m.delivered_at) { m.delivered_at = at; ch = true; } if (ch) draw(true); }),
    bus.on("ws:read", ({ upto, at }) => { let ch = false; for (const m of S.list) if (mineMsg(m) && m.id <= upto && !m.read_at) { m.read_at = at; m.delivered_at ||= at; ch = true; } if (ch) draw(true); }),
    bus.on("ws:typing", ({ what }) => { if (notesMode()) return; S.partnerTyping = what === "recording" ? "recording" : "typing"; paintStatus(); draw(true); clearTimeout(typingTimer); typingTimer = setTimeout(() => { S.partnerTyping = null; paintStatus(); draw(true); }, 4000); }),
    bus.on("ws:chat_settings", ({ settings }) => { S.settings = settings; applyWallpaper(); }),
    bus.on("outbox:sent", (msg) => { if (!S.history && inThread(msg)) { add(msg); draw(); } }),
    bus.on("chat:jump", (id) => { store.chatJump = null; jump(id); }),
    bus.on("chat:prefs", applyPrefs),
    bus.on("live", paintStatus),
    onOutbox(() => draw()),
  ];
  const onVis = () => markRead();
  document.addEventListener("visibilitychange", onVis);
  const tick = setInterval(paintStatus, 30000);
  return () => { offs.forEach((o) => o()); document.removeEventListener("visibilitychange", onVis); clearInterval(tick); unfit(); };
}
