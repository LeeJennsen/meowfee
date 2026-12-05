// rooms — watch and listen together with friends or your partner, like voice/video channels:
//   #/rooms        your rooms, your friends' rooms, make one, join with a code
//   #/rooms/<id>   inside a room: everyone watches and listens in sync (YouTube, Spotify,
//                  SoundCloud, video and audio links), search without leaving the room, a
//                  queue, voice & camera, chat, reactions and screen sharing
// public: friends see it and walk in · private: friends see it, need the code ·
// invisible: hidden, code only · partner: only your partner. Server side: services/rooms.py
// (rooms) and services/mediasearch.py (search). The players are in players.js.
import { h, store, bus, toast, fail, sheet, confirmBox, ago } from "./core.js";
import { empty, button, segmented } from "./ui/kit.js";
import { parseLink, makePlayer, ytChip } from "./players.js";
import { avatar } from "./community/shared.js";
import { plainIcon } from "./ui/primitives/icons.js";
import { mediaPlaying } from "./fx/sound.js";
import { api, del, patch, post, sendLive as send } from "./application/remote.js";
import { devicePrefs } from "./application/prefs.js";

const VIS = {
  public: ["globe", "🌐", "Public", "Your friends see it and can join"],
  private: ["lock", "🔒", "Private", "Your friends see it, but need the code"],
  invisible: ["ghost", "👻", "Invisible", "Hidden: only people with the code can join"],
  partner: ["heart", "💞", "Partner only", "Only your partner sees it. Friends never do"],
};
const visOptions = () => Object.entries(VIS).filter(([k]) => k !== "partner" || store.partner);
const visBadge = (v) => { const [ic, e, l] = VIS[v] || VIS.public; return h("span.wr-badge", plainIcon(ic, e), l); };
const EMOJI = ["📺", "🍿", "🎬", "🎵", "🎮", "🎤", "📚", "💃", "😂", "🌙", "☕", "🐱"];
const REACTS = ["❤️", "😂", "😮", "😢", "🔥", "👏", "🍿"];
const ICE = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
const SOURCES = { youtube: ["YouTube", "film"], spotify: ["Spotify", "music"], soundcloud: ["SoundCloud", "music"], link: ["Paste a link", "link"] };
const KIND_NAME = { youtube: "YouTube", spotify: "Spotify", soundcloud: "SoundCloud", video: "Video", audio: "Audio" };
const BAD_LINK = "That link isn't YouTube, Spotify, SoundCloud or a video/audio file";
// Screen capture is a browser feature: computers have it; phone browsers (iOS Safari,
// Android Chrome) don't offer it to websites yet. Checked, never guessed from the device.
const canShareScreen = () => !!navigator.mediaDevices?.getDisplayMedia;
const NO_SHARE = "This browser can't share its screen. Phone browsers (Safari on iPhone, Chrome on Android) don't let websites capture the screen yet, so share from a computer. You can still watch someone else's share here.";
const shortUrl = (u) => (u || "").replace(/^https?:\/\/(www\.)?/, "").slice(0, 70);
const clock = (s) => { if (!s) return ""; s = Math.round(s); const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, "0"); return hh ? `${hh}:${String(mm).padStart(2, "0")}:${ss}` : `${mm}:${ss}`; };

// a friend started a watch-together room with you, or your partner opened "Our room"
bus.on("ws:room", (m) => {
  if (m.type !== "invite" || !m.room || location.hash === `#/rooms/${m.room}`) return;
  const text = m.partner ? `💞 ${m.name || "Your partner"} is in your room` : `🍿 ${m.name || "A friend"} invited you to watch together`;
  toast(text, { big: true, action: { label: "Join", fn: () => { location.hash = `#/rooms/${m.room}`; } } });
});

/** Open (making it the first time) your room with your partner. */
export async function openPartnerRoom() {
  try { const r = await post("/api/rooms/partner"); location.hash = `#/rooms/${r.id}`; } catch (e) { fail(e); }
}
/** Start a private watch-together room with a friend and invite them. */
export async function openFriendRoom(friendId) {
  try { const r = await post(`/api/rooms/friend/${friendId}`); location.hash = `#/rooms/${r.id}`; } catch (e) { fail(e); }
}

export const roomsRoutes = { rooms: { title: (p) => (p?.[0] ? "Room" : "Rooms"), render: (view, p) => (p?.[0] ? roomScreen(view, Number(p[0])) : listScreen(view)) } };

async function share(r) {
  const text = `Join my Meowfee room “${r.name}” with the code ${r.code}`;
  try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(r.code); toast("Code copied"); } } catch {}
}

async function joinWithCode(code) {
  if ((code || "").trim().length < 4) return toast("Type the room's code");
  try { const r = await post("/api/rooms/join", { code }); location.hash = `#/rooms/${r.id}`; } catch (e) { fail(e); }
}
function codeSheet(title) {
  sheet(title, (close) => {
    const input = h("input.no-i18n.wr-code-in", { placeholder: "CODE", maxlength: 8, autocapitalize: "characters", autocomplete: "off", "aria-label": "Room code", enterkeyhint: "go" });
    const go = async () => { await joinWithCode(input.value); close(); };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    setTimeout(() => input.focus(), 50);
    return h("div.stack", h("p.muted", "Ask whoever made the room for its code."), input, h("button.btn.block", { type: "button", onclick: go }, "Join"));
  });
}

// ── the list ────────────────────────────────────────────────────────────────
async function listScreen(view) {
  const box = h("div.wr-sections", h("div.chat-loading", h("span.spinner"), "Loading rooms…"));
  const code = h("input.no-i18n.wr-code-in", { id: "wr-code", placeholder: "CODE", maxlength: 8, autocapitalize: "characters", autocomplete: "off", enterkeyhint: "go" });
  view.append(h("div.wrooms-page",
    h("section.wr-intro",
      h("div.wr-intro-text", h("b", "Watch and listen together"), h("small.muted", "YouTube, Spotify, SoundCloud and videos in sync, with voice, camera, chat and screen sharing. Empty rooms close by themselves after a while.")),
      h("div.wr-intro-actions",
        button("New room", () => createSheet(), { icon: "add", kind: "" }),
        store.partner ? h("button.btn.small.ghost", { type: "button", onclick: openPartnerRoom }, plainIcon("heart", "💞"), `Our room with ${store.partner.display_name}`) : null),
      h("form.wr-join", { onsubmit: (e) => { e.preventDefault(); joinWithCode(code.value); } },
        h("label.wr-join-l", { for: "wr-code" }, "Have a code?"), code, h("button.btn.small.ghost", { type: "submit" }, "Join"))),
    box));
  const draw = async () => {
    let r;
    try { r = await api("/api/rooms"); } catch (e) { box.replaceChildren(empty({ icon: "alert", title: "Couldn't load rooms", text: e.message, action: { label: "Try again", onclick: draw } })); return; }
    box.replaceChildren(
      r.mine.length ? h("section", h("h3.wr-h", "Your rooms", h("small", String(r.mine.length))), h("div.wr-grid", r.mine.map(roomCard))) : null,
      h("section", h("h3.wr-h", "Friends' rooms", r.friends.length ? h("small", String(r.friends.length)) : null),
        r.friends.length ? h("div.wr-grid", r.friends.map(roomCard))
          : h("p.muted.wr-none", "No rooms from friends right now. Public and private rooms your friends make show up here.")),
      !r.mine.length ? empty({ icon: "rooms", title: "Make your first room", text: "Name it, choose who can come in, and share the code.", action: { label: "New room", onclick: () => createSheet() } }) : null);
  };
  await draw();
  const t = setInterval(() => { if (box.isConnected) draw(); else clearInterval(t); }, 30000);
  return () => clearInterval(t);
}

function roomCard(r) {
  const open = async () => {
    if (r.joined) { location.hash = `#/rooms/${r.id}`; return; }
    if (r.visibility === "private") return codeSheet(`“${r.name}” is private`);
    try { await post("/api/rooms/join", { room: r.id }); location.hash = `#/rooms/${r.id}`; } catch (e) { fail(e); }
  };
  const cta = r.joined ? "Open" : r.visibility === "private" ? "Join with code" : "Join";
  return h("button.wr-card" + (r.here ? ".live" : ""), { type: "button", onclick: open },
    h("div.wr-card-top",
      h("span.wr-emoji", r.emoji),
      h("div.grow", h("b.no-i18n", r.name), h("small.muted.no-i18n", r.mine ? "Your room" : `by ${r.owner_name || "a friend"}`)),
      r.here ? h("span.wr-live", h("i"), `${r.here} here`) : null),
    r.playing ? h("div.wr-card-now.no-i18n", plainIcon("music", "🎵"), h("span", shortUrl(r.playing))) : null,
    h("div.wr-card-foot",
      visBadge(r.visibility),
      h("small.muted", `${r.members} member${r.members === 1 ? "" : "s"}`),
      r.sharing ? h("small.muted", plainIcon("screen", "🖥️"), "sharing") : null,
      h("span.wr-cta" + (r.joined ? ".soft" : ""), cta)));
}

function createSheet() {
  sheet("New room", (close) => {
    const name = h("input.no-i18n", { maxlength: 60, placeholder: "Room name, e.g. Friday movie night", "aria-label": "Room name" });
    let vis = "public", emoji = "📺";
    const visBox = h("div.wr-vis");
    const paintVis = () => visBox.replaceChildren(...visOptions().map(([k, [ic, e, l, d]]) => h("button.wr-vis-opt" + (k === vis ? ".on" : ""), { type: "button", "aria-pressed": String(k === vis), onclick: () => { vis = k; paintVis(); } }, h("span.wr-vis-i", plainIcon(ic, e)), h("div", h("b", l), h("small.muted", d)))));
    const emojis = h("div.chips", EMOJI.map((e) => { const b = h("button.chip" + (e === emoji ? ".on" : ""), { type: "button", "aria-label": `Icon ${e}`, onclick: () => { emoji = e; emojis.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c === b)); } }, e); return b; }));
    paintVis();
    setTimeout(() => name.focus(), 50);
    return h("div.stack", name, emojis, h("b", "Who can come in"), visBox,
      h("button.btn.block", { type: "button", onclick: async () => {
        if (!name.value.trim()) return toast("Name the room");
        try { const r = await post("/api/rooms", { name: name.value.trim(), visibility: vis, emoji }); close(); location.hash = `#/rooms/${r.id}`; } catch (e) { fail(e); }
      } }, "Make room"));
  });
}

// ── inside a room ───────────────────────────────────────────────────────────
async function roomScreen(view, id) {
  let room;
  try { room = await api(`/api/rooms/${id}`); } catch (e) {
    view.append(empty({ icon: "rooms", title: "Can't open this room", text: e.message, action: { label: "All rooms", onclick: () => { location.hash = "#/rooms"; } } }));
    return;
  }
  document.querySelector(".appbar .title").textContent = room.name;
  const me = store.me.id;
  const R = { player: null, src: null, title: "", quiet: 0, people: room.people, sharing: room.state.sharing || null, stream: null, pcs: new Map(), call: { on: false, local: null, pcs: new Map(), tiles: new Map(), muted: false, camOff: false, members: new Set(room.state.call || []) }, remote: null, chat: room.state.chat || [], queue: room.state.queue || [], unread: 0, gone: false };
  const tell = (m) => send({ t: "room", room: id, ...m });
  const quiet = (ms = 1200) => (R.quiet = Date.now() + ms);
  const sources = [...(room.search || []), "link"];

  // ── layout: header · hero player · control bar · call strip · search / queue · chat ──
  const head = h("header.wr-head");
  const stage = h("div.watch-stage.wr-stage");
  const now = h("div.wr-now", { "aria-live": "polite" });
  const controls = h("div.wr-controls", { role: "toolbar", "aria-label": "Room controls" });
  const callTiles = h("div.wr-tiles", { "aria-label": "Voice and camera" });
  const findBox = h("section.wr-panel.wr-find", { "aria-label": "Find something to play" });
  const queueBox = h("section.wr-panel.wr-queue", { "aria-label": "Up next" });
  const chatList = h("div.wr-chat-list", { role: "log", "aria-live": "polite" });
  const chatIn = h("input.no-i18n", { placeholder: "Say something…", maxlength: 500, enterkeyhint: "send", "aria-label": "Message" });
  const reacts = h("div.wr-reacts", REACTS.map((e) => h("button", { type: "button", "aria-label": `React ${e}`, onclick: () => { tell({ type: "react", emoji: e }); float(e); } }, e)));
  const chatToggle = h("button.wr-side-toggle", { type: "button", "aria-expanded": "false", onclick: () => setChatOpen(!side.classList.contains("open")) });
  const side = h("aside.wr-side",
    chatToggle,
    h("div.wr-side-body", reacts, chatList,
      h("form.wr-chat-form", { onsubmit: (e) => { e.preventDefault(); const t = chatIn.value.trim(); if (!t) return; tell({ type: "chat", text: t }); chatIn.value = ""; } }, chatIn, h("button.btn.small", { type: "submit" }, "Send"))));
  const float = (e) => { const f = h("span.watch-float", { style: { left: `${10 + Math.random() * 80}%` } }, e); stage.append(f); setTimeout(() => f.remove(), 2600); };
  view.append(h("div.wroom",
    head,
    h("div.wr-main",
      h("div.wr-left", h("section.wr-hero", stage, now), controls, callTiles, findBox, queueBox),
      side)));

  // ── header: name, who's here, visibility, code, Leave ──
  function paintHead() {
    const here = R.people.filter((p) => p.here);
    const faces = (here.length ? here : R.people).slice(0, 5);
    head.replaceChildren(
      h("span.wr-emoji.big", room.emoji),
      h("div.wr-title",
        h("b.no-i18n", room.name),
        h("div.wr-sub", visBadge(room.visibility), h("small.muted", here.length ? `${here.length} here · ${R.people.length} in the room` : `${R.people.length} in the room`))),
      h("button.wr-faces", { type: "button", "aria-label": "People in the room", onclick: peopleSheet },
        faces.map((p) => avatar(p, "sm")), R.people.length > faces.length ? h("span.wr-more", `+${R.people.length - faces.length}`) : null),
      h("div.wr-head-actions",
        room.code && room.visibility !== "partner" ? h("button.wr-code", { type: "button", title: "Share the code", "aria-label": `Room code ${room.code}. Share it`, onclick: () => share(room) }, h("small", "Code"), h("b.no-i18n", room.code)) : null,
        h("button.btn.small.line.wr-leave", { type: "button", onclick: leaveRoom }, plainIcon("leave", "🚪"), "Leave"),
        h("button.icon-btn.wr-more-btn", { type: "button", "aria-label": "Room settings", onclick: () => settingsSheet(room) }, plainIcon("more", "⋯"))));
  }
  async function leaveRoom() {
    if (room.visibility !== "partner") {
      const others = R.people.filter((p) => p.id !== me).length;
      const text = !room.mine ? "Leave this room? You can come back if it's public or you have the code."
        : others ? "Leave your room? Someone else in it becomes its owner." : "Leave your room? Nobody else is in it, so it closes.";
      if (!(await confirmBox(text, { ok: "Leave" }))) return;
    }
    R.gone = true;   // from here on, nothing from the room matters to this page
    try { await post(`/api/rooms/${id}/leave`); location.hash = "#/rooms"; } catch (e) { R.gone = false; fail(e); }
  }
  function peopleSheet() {
    sheet(`In the room (${R.people.length})`, () => h("div.wr-people", R.people.map((p) => h("div.wr-person" + (p.here ? ".here" : ""), avatar(p, "sm"),
      h("span.no-i18n", p.id === me ? `${p.name} (you)` : p.name),
      p.owner ? h("small.wr-tag", "Owner") : null, R.sharing === p.id ? h("small", plainIcon("screen", "🖥️")) : null, R.call.members.has(p.id) ? h("small", plainIcon("mic", "🎙️")) : null,
      !p.here ? h("small.muted", "away") : null,
      room.mine && p.id !== me && room.visibility !== "partner" ? h("button.icon-btn.wr-kick", { type: "button", "aria-label": `Remove ${p.name}`, onclick: async () => { if (await confirmBox(`Remove ${p.name} from the room?`)) { await post(`/api/rooms/${id}/kick/${p.id}`).catch(fail); refreshPeople(); } } }, plainIcon("close", "✕")) : null))));
  }
  const refreshPeople = async () => {
    try {
      const d = await api(`/api/rooms/${id}`, { quiet: true });
      const wasMine = room.mine;
      Object.assign(room, { mine: d.mine, owner: d.owner, name: d.name, visibility: d.visibility, code: d.code ?? room.code });
      R.people = d.people; R.sharing = d.state.sharing || null; R.call.members = new Set(d.state.call || []);
      if (!wasMine && room.mine && room.visibility !== "partner") toast("You're the room's owner now 👑");
      paintHead(); paintCall();
    } catch {}
  };

  // ── chat (a panel beside the player on wide screens, folded below it on phones) ──
  const CHAT_KEY = "meowfee.rooms.chat";
  function setChatOpen(open) {
    side.classList.toggle("open", open);
    chatToggle.setAttribute("aria-expanded", String(open));
    try { devicePrefs.setItem(CHAT_KEY, open ? "1" : "0"); } catch {}
    if (open) { R.unread = 0; chatList.scrollTop = chatList.scrollHeight; }
    paintChatToggle();
  }
  const paintChatToggle = () => chatToggle.replaceChildren(plainIcon("chat", "💬"), h("b", "Chat & reactions"),
    R.unread && !side.classList.contains("open") ? h("span.badge", String(R.unread)) : null, h("span.wr-chev", "▾"));
  const paintChat = () => {
    const near = chatList.scrollHeight - chatList.scrollTop - chatList.clientHeight < 60;
    chatList.replaceChildren(...(R.chat.length ? R.chat.map((c) => h("div.wr-msg" + (c.from === me ? ".me" : ""), h("b.no-i18n", c.from === me ? "You" : c.name), " ", h("span.no-i18n", c.text), h("small.muted", ` ${ago(c.at)}`))) : [h("small.muted", "No messages yet. Say hi 👋")]));
    if (near) chatList.scrollTop = chatList.scrollHeight;
  };
  let chatOpen = true;
  try { chatOpen = devicePrefs.getItem(CHAT_KEY) !== "0"; } catch {}
  setChatOpen(chatOpen);

  // ── the queue ──
  const saveQueue = () => { tell({ type: "queue", items: R.queue }); paintQueue(); paintControls(); };
  const paintQueue = () => {
    queueBox.hidden = !R.queue.length;
    queueBox.replaceChildren(h("h4.wr-panel-h", plainIcon("list", "📋"), `Up next (${R.queue.length})`),
      h("ol.wr-qlist", R.queue.map((q, i) => h("li.wr-q",
        h("span.wr-q-n", String(i + 1)),
        h("div.grow", h("b.no-i18n", q.title || shortUrl(q.url)), q.by ? h("small.muted.no-i18n", `added by ${q.by}`) : null),
        h("button.btn.small.ghost", { type: "button", onclick: () => { const [x] = R.queue.splice(i, 1); saveQueue(); playLink(x.url, x.title); } }, "Play"),
        h("button.icon-btn.wr-x", { type: "button", "aria-label": "Remove from the queue", onclick: () => { R.queue.splice(i, 1); saveQueue(); } }, plainIcon("close", "✕"))))));
  };
  const playNext = () => { const x = R.queue.shift(); if (!x) return; saveQueue(); playLink(x.url, x.title); };

  // ── finding something to play: search (asked by the server) or paste a link ──
  const F = { tab: sources[0], q: "", items: [], seq: 0, open: false, busy: false, error: "" };
  const findIn = h("input.no-i18n", { type: "search", autocomplete: "off", enterkeyhint: "search", "aria-label": "Search" });
  const results = h("div.wr-results", { "aria-live": "polite" });
  let findTimer = null;
  findIn.addEventListener("input", () => { clearTimeout(findTimer); if (F.tab !== "link" && findIn.value.trim().length >= 3) findTimer = setTimeout(runSearch, 650); });
  async function runSearch() {
    clearTimeout(findTimer);
    const q = findIn.value.trim();
    if (F.tab === "link") { if (q) playLink(q); return; }
    if (q.length < 2) return toast("Type at least two letters");
    const mine = ++F.seq;
    F.q = q; F.busy = true; F.error = ""; paintResults();
    try {
      const r = await api(`/api/rooms/search?source=${F.tab}&q=${encodeURIComponent(q)}`);
      if (mine !== F.seq) return;
      F.items = r.items || [];
    } catch (e) { if (mine !== F.seq) return; F.items = []; F.error = e.message; }
    F.busy = false; paintResults();
  }
  function paintResults() {
    if (F.tab === "link") {
      results.replaceChildren(h("p.muted.wr-hint", "Paste a YouTube, YouTube Music, Spotify or SoundCloud link, or a link to a video or audio file. It plays for everyone here."));
      return;
    }
    if (F.busy) { results.replaceChildren(h("div.chat-loading", h("span.spinner"), "Searching…")); return; }
    if (F.error) { results.replaceChildren(h("p.muted.wr-hint", F.error)); return; }
    if (!F.q) { results.replaceChildren(h("p.muted.wr-hint", F.tab === "spotify" ? "Spotify plays full songs if you're signed in to Spotify in this browser, otherwise 30-second previews." : `Search ${SOURCES[F.tab][0]} without leaving the room. Tap a result to play it for everyone.`)); return; }
    if (!F.items.length) { results.replaceChildren(h("p.muted.wr-hint", "Nothing found. Try other words.")); return; }
    results.replaceChildren(h("ul.wr-hits", F.items.map((x) => h("li.wr-hit",
      h("button.wr-hit-main", { type: "button", onclick: () => playLink(x.url, x.title), "aria-label": `Play ${x.title}` },
        h("span.wr-thumb", x.thumb ? h("img", { src: x.thumb, alt: "", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" }) : plainIcon(SOURCES[x.source]?.[1] || "music", "🎵"),
          x.duration ? h("small.wr-dur", clock(x.duration)) : null),
        h("span.wr-hit-text", h("b.no-i18n", x.title), h("small.muted.no-i18n", x.by || KIND_NAME[x.source] || ""))),
      h("button.icon-btn.wr-addq", { type: "button", "aria-label": `Add ${x.title} to the queue`, title: "Add to the queue", onclick: () => queueLink(x.url, x.title) }, plainIcon("add", "➕"))))));
  }
  function paintFind() {
    findBox.hidden = !F.open;
    if (!F.open) return;
    findIn.placeholder = F.tab === "link" ? "Paste a link" : `Search ${SOURCES[F.tab][0]}`;
    findIn.type = F.tab === "link" ? "url" : "search";
    findIn.inputMode = F.tab === "link" ? "url" : "search";
    findBox.replaceChildren(
      h("div.wr-panel-top", h("h4.wr-panel-h", plainIcon("search", "🔎"), "Find something to play"),
        h("button.icon-btn.wr-x", { type: "button", "aria-label": "Close search", onclick: () => toggleFind(false) }, plainIcon("close", "✕"))),
      sources.length > 1 ? segmented(sources.map((k) => [k, SOURCES[k][0], SOURCES[k][1]]), F.tab, (v) => { F.tab = v; F.q = ""; F.items = []; F.error = ""; paintFind(); findIn.focus(); }, { label: "Where to search", small: true, cls: "wr-tabs" }) : null,
      h("form.wr-find-form", { onsubmit: (e) => { e.preventDefault(); runSearch(); } }, findIn,
        h("button.btn.small", { type: "submit" }, F.tab === "link" ? "Play" : "Search"),
        F.tab === "link" ? h("button.btn.small.ghost", { type: "button", onclick: () => queueLink(findIn.value) }, "+ Queue") : null),
      results);
    paintResults();
  }
  function toggleFind(open = !F.open) {
    F.open = open; paintFind(); paintControls();
    if (open) setTimeout(() => { findIn.focus({ preventScroll: true }); findBox.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, 30);
  }

  // ── the control bar ──
  const shareBtn = h("button.chip.wr-ctl", { type: "button" });
  const paintShareBtn = () => {
    if (!canShareScreen()) {   // say why, instead of a missing button
      shareBtn.classList.add("off"); shareBtn.setAttribute("aria-disabled", "true"); shareBtn.title = NO_SHARE;
      shareBtn.replaceChildren(plainIcon("screen", "🖥️"), h("span", "Share screen"));
      return;
    }
    shareBtn.classList.toggle("on", !!R.stream);
    shareBtn.replaceChildren(plainIcon("screen", "🖥️"), h("span", R.stream ? "Stop sharing" : "Share screen"));
  };
  shareBtn.addEventListener("click", () => (!canShareScreen() ? sheet("Screen sharing", () => h("div.stack", h("p", NO_SHARE))) : R.stream ? stopShare() : startShare()));
  const callBox = h("div.wr-ctl-group.wr-call", { role: "group", "aria-label": "Voice and camera" });
  function paintControls() {
    controls.replaceChildren(
      h("div.wr-ctl-group", { role: "group", "aria-label": "What's playing" },
        h("button.chip.wr-ctl" + (F.open ? ".on" : ""), { type: "button", "aria-expanded": String(F.open), onclick: () => toggleFind() }, plainIcon("search", "🔎"), h("span", "Search & add")),
        R.queue.length ? h("button.chip.wr-ctl", { type: "button", onclick: playNext, title: `Play next: ${R.queue[0].title || shortUrl(R.queue[0].url)}` }, plainIcon("chevron", "⏭"), h("span", `Next (${R.queue.length})`)) : null,
        h("button.chip.wr-ctl", { type: "button", title: "Bring everyone back in sync", onclick: () => { tell({ type: "hello" }); toast("Syncing…"); } }, plainIcon("refresh", "🔄"), h("span", "Sync"))),
      callBox,
      h("div.wr-ctl-group", shareBtn));
    paintShareBtn();
  }

  // ── the shared player ──
  function load(src, announce = true, title = "") {
    R.player?.destroy(); mediaPlaying("watch", false);
    R.src = src; R.title = title || ""; R.player = makePlayer(src);
    R.player.onUser(() => { mediaPlaying("watch", R.player.playing(), R.player); if (Date.now() >= R.quiet) tell({ type: "state", playing: R.player.playing(), pos: R.player.time(), sent: Date.now() }); });
    if (announce) tell({ type: "load", src: { url: src.url, title: R.title } });
    paintStage();
  }
  function applyState(m) {
    const p = R.player; if (!p) return;
    const lag = Math.max(0, Math.min(8, (Date.now() - (m.sent || Date.now())) / 1000));
    const target = (m.pos || 0) + (m.playing ? lag : 0);
    quiet();
    if (Math.abs(p.time() - target) > 1.5) p.seek(target);
    if (m.playing && !p.playing()) p.play();
    if (!m.playing && p.playing()) p.pause();
  }
  function playLink(raw, title = "") {
    const src = parseLink(raw);
    if (!src) return toast(BAD_LINK);
    if (findIn.value.trim() === (raw || "").trim()) findIn.value = "";
    load(src, true, title);
    if (matchMedia("(max-width: 979px)").matches) stage.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  function queueLink(raw, title = "") {
    const src = parseLink(raw);
    if (!src) return toast(BAD_LINK);
    if (!R.player && !R.stream && !R.remote) return playLink(raw, title);   // nothing on: play it now
    R.queue.push({ url: src.url, title, by: store.me.display_name });
    if (F.tab === "link") findIn.value = "";
    saveQueue(); toast("Added to the queue");
  }
  function paintNow() {
    if (R.remote || R.stream) { now.replaceChildren(); now.hidden = true; return; }
    now.hidden = !R.src;
    if (!R.src) return;
    const t = R.title || R.player?.title?.() || shortUrl(R.src.url);
    now.replaceChildren(h("span.wr-now-kind", KIND_NAME[R.src.kind] || "Playing"), h("b.no-i18n", t),
      R.src.kind === "youtube" ? ytChip(() => { const s = R.src, ti = R.title; R.player?.destroy(); R.player = null; load(s, false, ti); }) : null);
  }
  function paintStage() {
    paintNow();
    if (R.remote) { if (R.remote.parentElement !== stage) stage.replaceChildren(R.remote, h("span.wr-sharing-tag", `🖥️ ${R.people.find((p) => p.id === R.sharing)?.name || "Someone"} is sharing`)); return; }
    if (R.stream) { const v = h("video.watch-frame", { autoplay: true, muted: true, playsinline: true }); v.srcObject = R.stream; stage.replaceChildren(v, h("span.wr-sharing-tag", "🖥️ You're sharing your screen")); return; }
    if (R.player) { if (R.player.el.parentElement !== stage) stage.replaceChildren(R.player.el); return; }
    stage.replaceChildren(h("div.watch-empty.wr-empty", h("div.big", room.emoji), h("b", "Nothing playing yet"),
      h("small.muted", "Search or paste a link: it plays for everyone here, in sync."),
      h("button.btn.small", { type: "button", onclick: () => toggleFind(true) }, plainIcon("search", "🔎"), "Find something")));
  }

  // ── screen sharing (each viewer gets a direct WebRTC connection from the sharer) ──
  const pcFor = (uid, sharer) => {
    let pc = R.pcs.get(uid);
    if (pc) return pc;
    pc = new RTCPeerConnection({ iceServers: ICE });
    pc.onicecandidate = (e) => { if (e.candidate) tell({ type: "sig", to: uid, kind: "ice", ice: e.candidate.toJSON() }); };
    if (sharer) R.stream.getTracks().forEach((t) => pc.addTrack(t, R.stream));
    else pc.ontrack = (e) => {
      const v = R.remote || h("video.watch-frame", { autoplay: true, playsinline: true, controls: true });
      v.srcObject = e.streams[0]; R.remote = v; R.player?.pause(); paintStage();
      v.play().catch(() => { v.muted = true; v.play().catch(() => {}); toast("Tap the video to hear the sound"); });
    };
    pc.onconnectionstatechange = () => { if (["failed", "closed"].includes(pc.connectionState)) { pc.close(); R.pcs.delete(uid); } };
    R.pcs.set(uid, pc);
    return pc;
  };
  const stopViewing = () => { for (const pc of R.pcs.values()) pc.close(); R.pcs.clear(); R.remote = null; paintStage(); };
  async function startShare() {
    if (!canShareScreen()) return toast(NO_SHARE);
    try { R.stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true }); } catch { return; }
    stopViewing();
    R.stream.getVideoTracks()[0].addEventListener("ended", stopShare);
    R.sharing = me; tell({ type: "share", on: true }); paintStage(); paintShareBtn();
  }
  function stopShare() {
    R.stream?.getTracks().forEach((t) => t.stop()); R.stream = null;
    for (const pc of R.pcs.values()) pc.close(); R.pcs.clear();
    if (R.sharing === me) { R.sharing = null; tell({ type: "share", on: false }); }
    paintStage(); paintShareBtn();
  }
  async function onSig(m) {
    try {
      if (m.kind === "want" && R.stream) {
        const pc = pcFor(m.from, true);
        await pc.setLocalDescription(await pc.createOffer());
        tell({ type: "sig", to: m.from, kind: "offer", sdp: pc.localDescription.toJSON() });
      } else if (m.kind === "offer") {
        const pc = pcFor(m.from, false);
        await pc.setRemoteDescription(m.sdp);
        await pc.setLocalDescription(await pc.createAnswer());
        tell({ type: "sig", to: m.from, kind: "answer", sdp: pc.localDescription.toJSON() });
      } else if (m.kind === "answer") await R.pcs.get(m.from)?.setRemoteDescription(m.sdp);
      else if (m.kind === "ice") await R.pcs.get(m.from)?.addIceCandidate(m.ice);
    } catch (e) { console.warn("screen share", e); }
  }
  const askToView = (uid) => { if (uid && uid !== me) tell({ type: "sig", to: uid, kind: "want" }); };

  // ── voice & camera (a small mesh: everyone in the call connects to everyone else in it) ──
  const C = R.call;
  const tileFor = (uid) => {
    let t = C.tiles.get(uid);
    if (t) return t;
    const v = h("video.wr-tile-video", { autoplay: true, playsinline: true });
    t = { v, el: h("div.wr-tile", v, h("small.no-i18n", uid === me ? "You" : R.people.find((p) => p.id === uid)?.name || "Someone")) };
    C.tiles.set(uid, t); callTiles.append(t.el);
    return t;
  };
  const dropPeer = (uid) => { C.pcs.get(uid)?.close(); C.pcs.delete(uid); C.tiles.get(uid)?.el.remove(); C.tiles.delete(uid); };
  const callPc = (uid) => {
    let pc = C.pcs.get(uid);
    if (pc) return pc;
    pc = new RTCPeerConnection({ iceServers: ICE });
    pc.onicecandidate = (e) => { if (e.candidate) tell({ type: "sig", chan: "call", to: uid, kind: "ice", ice: e.candidate.toJSON() }); };
    C.local?.getTracks().forEach((t) => pc.addTrack(t, C.local));
    pc.ontrack = (e) => { const t = tileFor(uid); t.v.srcObject = e.streams[0]; t.v.play().catch(() => {}); };
    pc.onconnectionstatechange = () => { if (["failed", "closed"].includes(pc.connectionState)) dropPeer(uid); };
    C.pcs.set(uid, pc);
    return pc;
  };
  async function offerTo(uid) {
    try { const pc = callPc(uid); await pc.setLocalDescription(await pc.createOffer()); tell({ type: "sig", chan: "call", to: uid, kind: "offer", sdp: pc.localDescription.toJSON() }); } catch (e) { console.warn("call", e); }
  }
  async function onCallSig(m) {
    try {
      if (!C.on) return;
      if (m.kind === "offer") {
        // we never renegotiate, so an offer always means a fresh connection (they rejoined, e.g.
        // to turn the camera on): drop the old one. If both offered at once, the lower id wins.
        const old = C.pcs.get(m.from);
        if (old && old.signalingState === "have-local-offer" && me < m.from) return;
        if (old) dropPeer(m.from);
        const pc = callPc(m.from);
        await pc.setRemoteDescription(m.sdp);
        await pc.setLocalDescription(await pc.createAnswer());
        tell({ type: "sig", chan: "call", to: m.from, kind: "answer", sdp: pc.localDescription.toJSON() });
      } else if (m.kind === "answer") await C.pcs.get(m.from)?.setRemoteDescription(m.sdp);
      else if (m.kind === "ice") await C.pcs.get(m.from)?.addIceCandidate(m.ice);
    } catch (e) { console.warn("call", e); }
  }
  async function joinCall(withCamera) {
    if (!navigator.mediaDevices?.getUserMedia) return toast("Voice and camera need a browser with microphone access (and https)");
    const wasOn = C.on, muted = C.on && C.muted;  // switching the camera on keeps you muted if you were
    if (C.on) leaveCall(false);
    try { C.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: withCamera ? { facingMode: "user", width: 640 } : false }); }
    catch { if (wasOn) tell({ type: "call", on: false }); return toast(withCamera ? "Couldn't use the camera or microphone" : "Couldn't use the microphone"); }
    C.on = true; C.muted = muted; C.camOff = false; C.members.add(me);
    C.local.getAudioTracks().forEach((t) => (t.enabled = !muted));
    if (C.local.getVideoTracks().length) { const t = tileFor(me); t.v.srcObject = C.local; t.v.muted = true; t.v.play().catch(() => {}); t.el.classList.add("me"); }
    tell({ type: "call", on: true }); paintCall(); paintHead();
  }
  function leaveCall(announce = true) {
    C.local?.getTracks().forEach((t) => t.stop()); C.local = null;
    for (const uid of [...C.pcs.keys(), ...C.tiles.keys()]) dropPeer(uid);
    callTiles.replaceChildren();
    if (C.on && announce) tell({ type: "call", on: false });
    C.on = false; C.members.delete(me); paintCall(); paintHead();
  }
  const hasCam = () => !!C.local?.getVideoTracks().length;
  function paintCall() {
    const others = [...C.members].filter((i) => i !== me).length;
    if (!C.on) {
      callBox.replaceChildren(
        h("button.chip.wr-ctl", { type: "button", onclick: () => joinCall(false) }, plainIcon("mic", "🎙️"), h("span", others ? `Join voice (${others})` : "Voice")),
        h("button.chip.wr-ctl", { type: "button", onclick: () => joinCall(true) }, plainIcon("camera", "📹"), h("span", "Camera")));
      return;
    }
    callBox.replaceChildren(
      h("button.chip.wr-ctl" + (C.muted ? ".on" : ""), { type: "button", "aria-pressed": String(C.muted), onclick: () => { C.muted = !C.muted; C.local?.getAudioTracks().forEach((t) => (t.enabled = !C.muted)); paintCall(); } }, plainIcon(C.muted ? "micoff" : "mic", C.muted ? "🔇" : "🎙️"), h("span", C.muted ? "Unmute" : "Mute")),
      hasCam() ? h("button.chip.wr-ctl" + (C.camOff ? ".on" : ""), { type: "button", "aria-pressed": String(C.camOff), onclick: () => { C.camOff = !C.camOff; C.local.getVideoTracks().forEach((t) => (t.enabled = !C.camOff)); paintCall(); } }, plainIcon("camera", "📷"), h("span", C.camOff ? "Camera on" : "Camera off"))
        : h("button.chip.wr-ctl", { type: "button", onclick: () => joinCall(true) }, plainIcon("camera", "📹"), h("span", "Camera")),
      h("button.chip.wr-ctl.wr-hang", { type: "button", onclick: () => leaveCall() }, plainIcon("hangup", "📞"), h("span", "Leave call")));
  }

  // ── messages ──
  const offs = [bus.on("ws:room", (m) => {
    if (m.room !== id || R.gone) return;
    if (m.type === "closed") { toast("The room was closed"); location.hash = "#/rooms"; return; }
    if (m.type === "kicked") { toast("You were removed from the room"); location.hash = "#/rooms"; return; }
    if (m.type === "members") { refreshPeople(); return; }
    if (m.type === "hello") {
      refreshPeople();
      if (R.player) tell({ type: "here", src: { url: R.src.url, title: R.title }, playing: R.player.playing(), pos: R.player.time(), sent: Date.now() });
      if (R.stream) { R.pcs.get(m.from)?.close(); R.pcs.delete(m.from); }
      return;
    }
    if (m.type === "bye") { C.members.delete(m.from); dropPeer(m.from); refreshPeople(); R.pcs.get(m.from)?.close(); R.pcs.delete(m.from); return; }
    if (m.type === "call") { if (m.on) { C.members.add(m.from); dropPeer(m.from); if (C.on) offerTo(m.from); } else { C.members.delete(m.from); dropPeer(m.from); } paintHead(); paintCall(); return; }
    if (m.type === "here") { const src = parseLink(m.src?.url); if (src && (!R.src || R.src.url !== src.url)) { load(src, false, m.src?.title); setTimeout(() => applyState(m), 1500); } else applyState(m); return; }
    if (m.type === "load") { const src = parseLink(m.src?.url); if (src) { load(src, false, m.src?.title); toast(`${m.name} started ${m.src?.title ? `“${m.src.title}”` : "something"} 🎬`); } return; }
    if ((m.type === "state" || m.type === "tick") && R.player) { if (m.type === "tick" && Math.abs(R.player.time() - (m.pos + (Date.now() - m.sent) / 1000)) < 2) return; applyState(m); return; }
    if (m.type === "react") { float(m.emoji); return; }
    if (m.type === "chat") { R.chat = [...R.chat, m].slice(-60); if (!side.classList.contains("open") && m.from !== me) { R.unread++; paintChatToggle(); } paintChat(); return; }
    if (m.type === "queue") { R.queue = (m.items || []).filter((x) => parseLink(x.url)); paintQueue(); paintControls(); return; }
    if (m.type === "share") { R.sharing = m.on ? m.from : null; paintHead(); if (m.on) askToView(m.from); else stopViewing(); return; }
    if (m.type === "sig") { if (m.chan === "call") onCallSig(m); else onSig(m); }
  }), bus.on("ws:open", () => tell({ type: "hello" }))];

  // start: what's already playing, then say hello (members answer with where they are)
  const st = room.state || {};
  const start = parseLink(st.src?.url);
  if (start) { load(start, false, st.src?.title); setTimeout(() => applyState({ playing: st.playing, pos: st.pos, sent: st.sent }), 1500); } else paintStage();
  paintHead(); paintChat(); paintQueue(); paintCall(); paintControls(); paintFind();
  if (!start) { F.open = true; paintFind(); paintControls(); }   // nothing on yet: start with search open
  tell({ type: "hello" });
  if (R.sharing && R.sharing !== me) askToView(R.sharing);
  const ping = setInterval(() => tell({ type: "ping" }), 25000);
  const drift = setInterval(() => {
    if (R.player?.playing() && Date.now() >= R.quiet) tell({ type: "tick", playing: true, pos: R.player.time(), sent: Date.now() });
    if (R.player && !R.title && R.player.title?.()) paintNow();   // the player told us its title
  }, 8000);
  return () => {
    offs.forEach((o) => o()); clearInterval(ping); clearInterval(drift); clearTimeout(findTimer);
    if (R.stream) stopShare(); stopViewing(); leaveCall(false);
    R.player?.destroy(); mediaPlaying("watch", false);
    tell({ type: "bye" });
  };
}

function settingsSheet(room) {
  sheet(room.name, (close) => {
    const leave = h("p.muted", h("small", "To leave, tap Leave at the top of the room."));
    if (!room.mine) return h("div.stack",
      room.code && room.visibility !== "partner" ? button("Share the code", () => share(room), { icon: "share", kind: "", block: true }) : null,
      leave);
    const name = h("input.no-i18n", { value: room.name, maxlength: 60, "aria-label": "Room name" });
    let vis = room.visibility;
    const seg = () => segmented(visOptions().map(([k, [, e, l]]) => [k, `${e} ${l}`]), vis, (v) => { vis = v; segBox.replaceChildren(seg()); }, { label: "Who can come in", small: true });
    const segBox = h("div", seg());
    return h("div.stack", h("label.field", h("span", "Name"), name), h("b", "Who can come in"), segBox,
      h("button.btn", { type: "button", onclick: async () => { try { await patch(`/api/rooms/${room.id}`, { name: name.value.trim(), visibility: vis }); close(); toast("Saved"); location.reload(); } catch (e) { fail(e); } } }, "Save"),
      button("Share the code", () => share(room), { icon: "share" }),
      button("Make a new code (the old one stops working)", async () => { try { const r = await patch(`/api/rooms/${room.id}`, { new_code: true }); room.code = r.code; toast(`New code: ${r.code}`); close(); } catch (e) { fail(e); } }),
      h("button.btn.line", { type: "button", onclick: async () => { if (await confirmBox("Delete this room for everyone?", { danger: true, ok: "Delete" })) { try { await del(`/api/rooms/${room.id}`); close(); location.hash = "#/rooms"; } catch (e) { fail(e); } } } }, "Delete room"),
      leave);
  });
}
