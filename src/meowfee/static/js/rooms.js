// rooms — Watch Together rooms with friends, like voice/video channels:
//   #/rooms        your rooms, your friends' rooms, make one, join with a code
//   #/rooms/<id>   inside a room: everyone watches and listens in sync (YouTube, Spotify,
//                  video and audio links), a queue, chat, reactions, and screen sharing
// public: friends see it and walk in · private: friends see it, need the code ·
// invisible: hidden, code only. Server side: services/rooms.py.
import { h, api, post, patch, del, store, bus, send, toast, fail, sheet, confirmBox, ago } from "./core.js";
import { empty, button, segmented } from "./ui/kit.js";
import { parseLink, makePlayer, ytChip } from "./watch.js";
import { avatar } from "./community/shared.js";
import { mediaPlaying } from "./fx/sound.js";

const VIS = {
  public: ["🌐", "Public", "Your friends see it and can join"],
  private: ["🔒", "Private", "Your friends see it, but need the code"],
  invisible: ["👻", "Invisible", "Hidden: only people with the code can join"],
  partner: ["💞", "Partner only", "Only your partner sees it. Friends never do"],
};
const visOptions = () => Object.entries(VIS).filter(([k]) => k !== "partner" || store.partner);
const EMOJI = ["📺", "🍿", "🎬", "🎵", "🎮", "🎤", "📚", "💃", "😂", "🌙", "☕", "🐱"];
const ICE = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];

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

// ── the list ────────────────────────────────────────────────────────────────
async function listScreen(view) {
  const box = h("div.stack", h("div.chat-loading", h("span.spinner"), "Loading rooms…"));
  const code = h("input.no-i18n.wr-code-in", { placeholder: "CODE", maxlength: 8, autocapitalize: "characters", autocomplete: "off", "aria-label": "Room code" });
  const joinCode = async () => {
    if (code.value.trim().length < 4) return toast("Type the room's code");
    try { const r = await post("/api/rooms/join", { code: code.value }); location.hash = `#/rooms/${r.id}`; } catch (e) { fail(e); }
  };
  code.addEventListener("keydown", (e) => { if (e.key === "Enter") joinCode(); });
  view.append(h("div.wrooms-page",
    h("p.muted", "Watch videos, listen to music, talk and share your screen with friends or your partner, all in sync. Rooms close by themselves when nobody has been in them for a while."),
    h("div.wrooms-top", button("Make a room", () => createSheet(), { icon: "add", kind: "" }),
      store.partner ? h("button.btn.ghost", { type: "button", onclick: openPartnerRoom }, `💞 Room with ${store.partner.display_name}`) : null,
      h("div.wr-join", code, h("button.btn.ghost", { type: "button", onclick: joinCode }, "Join"))),
    box));
  const draw = async () => {
    let r;
    try { r = await api("/api/rooms"); } catch (e) { box.replaceChildren(empty({ icon: "alert", title: "Couldn't load rooms", text: e.message, action: { label: "Try again", onclick: draw } })); return; }
    box.replaceChildren(
      r.mine.length ? h("section", h("h3", "Your rooms"), h("div.wr-grid", r.mine.map(roomCard))) : null,
      h("section", h("h3", "Friends' rooms"), r.friends.length ? h("div.wr-grid", r.friends.map(roomCard))
        : h("p.muted", "No rooms from friends right now. Public and private rooms your friends make show up here.")),
      !r.mine.length ? empty({ icon: "rooms", title: "Make your first room", text: "Name it, choose who can come in, and share the code.", action: { label: "Make a room", onclick: () => createSheet() } }) : null);
  };
  await draw();
  const t = setInterval(() => { if (box.isConnected) draw(); else clearInterval(t); }, 30000);
  return () => clearInterval(t);
}

function roomCard(r) {
  const [vi, vl] = VIS[r.visibility] || VIS.public;
  const open = async () => {
    if (r.joined) { location.hash = `#/rooms/${r.id}`; return; }
    if (r.visibility === "private") {
      const c = prompt(`“${r.name}” is private. Type its code:`);
      if (!c) return;
      try { const x = await post("/api/rooms/join", { code: c }); location.hash = `#/rooms/${x.id}`; } catch (e) { fail(e); }
      return;
    }
    try { await post("/api/rooms/join", { room: r.id }); location.hash = `#/rooms/${r.id}`; } catch (e) { fail(e); }
  };
  return h("button.wr-card" + (r.here ? ".live" : ""), { type: "button", onclick: open },
    h("div.wr-card-top", h("span.wr-emoji", r.emoji), h("div.grow", h("b.no-i18n", r.name), h("small.muted.no-i18n", r.mine ? "Your room" : `by ${r.owner_name || "a friend"}`)),
      r.here ? h("span.wr-live", "● LIVE") : null),
    h("small.wr-meta", `${vi} ${vl} · ${r.here ? `${r.here} here now` : `${r.members} member${r.members === 1 ? "" : "s"}`}${r.sharing ? " · 🖥️ sharing" : ""}`),
    r.playing ? h("small.wr-playing.no-i18n", `▶ ${r.playing.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60)}`) : null,
    r.joined ? null : h("span.wr-cta", r.visibility === "private" ? "🔒 Join with code" : "Join"));
}

function createSheet() {
  sheet("Make a room", (close) => {
    const name = h("input.no-i18n", { maxlength: 60, placeholder: "Room name, e.g. Friday movie night" });
    let vis = "public", emoji = "📺";
    const visBox = h("div.wr-vis");
    const paintVis = () => visBox.replaceChildren(...visOptions().map(([k, [e, l, d]]) => h("button.wr-vis-opt" + (k === vis ? ".on" : ""), { type: "button", onclick: () => { vis = k; paintVis(); } }, h("span", e), h("div", h("b", l), h("small.muted", d)))));
    const emojis = h("div.chips", EMOJI.map((e) => { const b = h("button.chip" + (e === emoji ? ".on" : ""), { type: "button", onclick: () => { emoji = e; emojis.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c === b)); } }, e); return b; }));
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
  document.querySelector(".topbar .title").textContent = room.name;
  const me = store.me.id;
  const R = { player: null, src: null, quiet: 0, people: room.people, sharing: room.state.sharing || null, stream: null, pcs: new Map(), call: { on: false, local: null, pcs: new Map(), tiles: new Map(), muted: false, camOff: false, members: new Set(room.state.call || []) }, remote: null, chat: room.state.chat || [], queue: room.state.queue || [] };
  const tell = (m) => send({ t: "room", room: id, ...m });
  const quiet = (ms = 1200) => (R.quiet = Date.now() + ms);

  // layout
  const stage = h("div.watch-stage.wr-stage");
  const who = h("div.wr-people");
  const chatList = h("div.wr-chat-list", { role: "log", "aria-live": "polite" });
  const chatIn = h("input.no-i18n", { placeholder: "Say something…", maxlength: 500, enterkeyhint: "send", "aria-label": "Message" });
  const linkIn = h("input", { type: "url", placeholder: "Paste a YouTube, Spotify or video link", inputmode: "url", autocomplete: "off" });
  const queueBox = h("div.wr-queue");
  const shareBtn = h("button.btn.small.ghost", { type: "button" }, "🖥️ Share screen");
  const callBox = h("div.chips.wr-callbar");
  const callTiles = h("div.wr-tiles");
  const reacts = h("div.watch-reacts", ["❤️", "😂", "😮", "😢", "🔥", "👏", "🍿"].map((e) => h("button", { type: "button", onclick: () => { tell({ type: "react", emoji: e }); float(e); } }, e)));
  const float = (e) => { const f = h("span.watch-float", { style: { left: `${10 + Math.random() * 80}%` } }, e); stage.append(f); setTimeout(() => f.remove(), 2600); };
  const [vi, vl] = VIS[room.visibility] || VIS.public;
  const head = h("div.wr-head",
    h("span.wr-emoji.big", room.emoji), h("div.grow", h("b.no-i18n", room.name), h("small.muted", `${vi} ${vl}`)),
    room.code ? h("button.wr-code", { type: "button", title: "Share the code", onclick: () => share(room) }, h("small", "Code"), h("b.no-i18n", room.code)) : null,
    h("button.icon-btn", { type: "button", "aria-label": "Room settings", onclick: () => settingsSheet(room) }, "⋯"));
  view.append(h("div.wroom",
    head,
    h("div.wr-main",
      h("div.wr-left", stage, reacts,
        h("div.watch-bar", linkIn, h("button.btn", { type: "button", onclick: () => playLink(linkIn.value) }, "Play"), h("button.btn.ghost", { type: "button", onclick: () => queueLink(linkIn.value) }, "+ Queue")),
        h("div.chips.wr-tools", shareBtn, ytChip(() => { if (R.src?.kind === "youtube") { const s = R.src; R.player?.destroy(); R.player = null; load(s, false); paintStage(); } }),
          h("a.chip", { href: "https://www.youtube.com/", target: "_blank", rel: "noopener" }, "🔎 YouTube"),
          h("a.chip", { href: "https://open.spotify.com/search", target: "_blank", rel: "noopener" }, "🎧 Spotify"),
          h("button.chip", { type: "button", onclick: () => { tell({ type: "hello" }); toast("Syncing…"); } }, "🔄 Sync")),
        callBox, callTiles, queueBox),
      h("div.wr-right", h("h4", "In the room"), who, h("h4", "Chat"), chatList,
        h("form.wr-chat-form", { onsubmit: (e) => { e.preventDefault(); const t = chatIn.value.trim(); if (!t) return; tell({ type: "chat", text: t }); chatIn.value = ""; } }, chatIn, h("button.btn.small", { type: "submit" }, "Send"))))));

  // ── people & chat ──
  const paintPeople = () => who.replaceChildren(...R.people.map((p) => h("div.wr-person" + (p.here ? ".here" : ""), avatar(p, "sm"),
    h("span.no-i18n", p.id === me ? `${p.name} (you)` : p.name), p.owner ? h("small", "👑") : null, R.sharing === p.id ? h("small", "🖥️") : null, R.call.members.has(p.id) ? h("small", "🎙️") : null,
    room.mine && p.id !== me ? h("button.icon-btn.wr-kick", { type: "button", "aria-label": `Remove ${p.name}`, onclick: async () => { if (await confirmBox(`Remove ${p.name} from the room?`)) { await post(`/api/rooms/${id}/kick/${p.id}`).catch(fail); refreshPeople(); } } }, "✕") : null)));
  const refreshPeople = async () => { try { const d = await api(`/api/rooms/${id}`, { quiet: true }); R.people = d.people; R.sharing = d.state.sharing || null; R.call.members = new Set(d.state.call || []); paintPeople(); paintCall(); } catch {} };
  const paintChat = () => {
    const near = chatList.scrollHeight - chatList.scrollTop - chatList.clientHeight < 60;
    chatList.replaceChildren(...(R.chat.length ? R.chat.map((c) => h("div.wr-msg" + (c.from === me ? ".me" : ""), h("b.no-i18n", c.from === me ? "You" : c.name), " ", h("span.no-i18n", c.text), h("small.muted", ` ${ago(c.at)}`))) : [h("small.muted", "No messages yet. Say hi 👋")]));
    if (near) chatList.scrollTop = chatList.scrollHeight;
  };
  const paintQueue = () => queueBox.replaceChildren(...(R.queue.length ? [h("h4", `Up next (${R.queue.length})`), ...R.queue.map((q, i) => h("div.wr-q", h("span.grow.no-i18n", q.title || q.url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 70)), h("small.muted.no-i18n", q.by || ""),
    h("button.btn.small", { type: "button", onclick: () => { const [x] = R.queue.splice(i, 1); tell({ type: "queue", items: R.queue }); paintQueue(); playLink(x.url); } }, "Play"),
    h("button.icon-btn", { type: "button", "aria-label": "Remove from queue", onclick: () => { R.queue.splice(i, 1); tell({ type: "queue", items: R.queue }); paintQueue(); } }, "✕")))] : []));

  // ── the shared player ──
  function load(src, announce = true) {
    R.player?.destroy(); mediaPlaying("watch", false);
    R.src = src; R.player = makePlayer(src);
    R.player.onUser(() => { mediaPlaying("watch", R.player.playing(), R.player); if (Date.now() >= R.quiet) tell({ type: "state", playing: R.player.playing(), pos: R.player.time(), sent: Date.now() }); });
    if (announce) tell({ type: "load", src: { url: src.url, title: "" } });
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
  function playLink(raw) {
    const src = parseLink(raw);
    if (!src) return toast("That link isn't YouTube, Spotify or a video/audio file");
    linkIn.value = ""; load(src);
  }
  function queueLink(raw) {
    const src = parseLink(raw);
    if (!src) return toast("That link isn't YouTube, Spotify or a video/audio file");
    R.queue.push({ url: src.url, title: "", by: store.me.display_name }); linkIn.value = "";
    tell({ type: "queue", items: R.queue }); paintQueue(); toast("Added to the queue");
  }
  function paintStage() {
    if (R.remote) { if (R.remote.parentElement !== stage) stage.replaceChildren(R.remote, h("span.wr-sharing-tag", `🖥️ ${R.people.find((p) => p.id === R.sharing)?.name || "Someone"} is sharing`)); return; }
    if (R.stream) { const v = h("video.watch-frame", { autoplay: true, muted: true, playsinline: true }); v.srcObject = R.stream; stage.replaceChildren(v, h("span.wr-sharing-tag", "🖥️ You're sharing your screen")); return; }
    if (R.player) { if (R.player.el.parentElement !== stage) stage.replaceChildren(R.player.el); return; }
    stage.replaceChildren(h("div.watch-empty", h("div.big", room.emoji), h("b", "Nothing playing yet"), h("small.muted", "Paste a link below, or share your screen. Everyone here sees it, in sync.")));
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
    if (!navigator.mediaDevices?.getDisplayMedia) return toast("Screen sharing works from a computer browser (Chrome, Edge, Firefox or Safari)");
    try { R.stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true }); } catch { return; }
    stopViewing();
    R.stream.getVideoTracks()[0].addEventListener("ended", stopShare);
    R.sharing = me; tell({ type: "share", on: true }); paintStage(); paintPeople();
    shareBtn.textContent = "⏹ Stop sharing";
  }
  function stopShare() {
    R.stream?.getTracks().forEach((t) => t.stop()); R.stream = null;
    for (const pc of R.pcs.values()) pc.close(); R.pcs.clear();
    if (R.sharing === me) { R.sharing = null; tell({ type: "share", on: false }); }
    shareBtn.textContent = "🖥️ Share screen"; paintStage(); paintPeople();
  }
  shareBtn.addEventListener("click", () => (R.stream ? stopShare() : startShare()));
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
    t = { v, el: h("div.wr-tile", v, h("small.no-i18n", R.people.find((p) => p.id === uid)?.name || "Someone")) };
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
    tell({ type: "call", on: true }); paintCall(); paintPeople();
  }
  function leaveCall(announce = true) {
    C.local?.getTracks().forEach((t) => t.stop()); C.local = null;
    for (const uid of [...C.pcs.keys(), ...C.tiles.keys()]) dropPeer(uid);
    callTiles.replaceChildren();
    if (C.on && announce) tell({ type: "call", on: false });
    C.on = false; C.members.delete(me); paintCall(); paintPeople();
  }
  const hasCam = () => !!C.local?.getVideoTracks().length;
  function paintCall() {
    const others = [...C.members].filter((i) => i !== me).length;
    if (!C.on) { callBox.replaceChildren(h("button.chip", { type: "button", onclick: () => joinCall(false) }, others ? `🎙️ Join voice (${others})` : "🎙️ Voice chat"), h("button.chip", { type: "button", onclick: () => joinCall(true) }, "📹 Camera")); return; }
    callBox.replaceChildren(
      h("button.chip" + (C.muted ? ".on" : ""), { type: "button", onclick: () => { C.muted = !C.muted; C.local?.getAudioTracks().forEach((t) => (t.enabled = !C.muted)); paintCall(); } }, C.muted ? "🔇 Unmute" : "🎙️ Mute"),
      hasCam() ? h("button.chip" + (C.camOff ? ".on" : ""), { type: "button", onclick: () => { C.camOff = !C.camOff; C.local.getVideoTracks().forEach((t) => (t.enabled = !C.camOff)); paintCall(); } }, C.camOff ? "📷 Camera on" : "📷 Camera off")
        : h("button.chip", { type: "button", onclick: () => joinCall(true) }, "📹 Turn camera on"),
      h("button.chip", { type: "button", onclick: () => leaveCall() }, "📞 Leave call"));
  }
  paintCall();

  // ── messages ──
  const offs = [bus.on("ws:room", (m) => {
    if (m.room !== id) return;
    if (m.type === "closed") { toast("The room was closed"); location.hash = "#/rooms"; return; }
    if (m.type === "kicked") { toast("You were removed from the room"); location.hash = "#/rooms"; return; }
    if (m.type === "members") { refreshPeople(); return; }
    if (m.type === "hello") {
      refreshPeople();
      if (R.player) tell({ type: "here", src: { url: R.src.url }, playing: R.player.playing(), pos: R.player.time(), sent: Date.now() });
      if (R.stream) { R.pcs.get(m.from)?.close(); R.pcs.delete(m.from); }
      return;
    }
    if (m.type === "bye") { C.members.delete(m.from); dropPeer(m.from); refreshPeople(); R.pcs.get(m.from)?.close(); R.pcs.delete(m.from); return; }
    if (m.type === "call") { if (m.on) { C.members.add(m.from); dropPeer(m.from); if (C.on) offerTo(m.from); } else { C.members.delete(m.from); dropPeer(m.from); } paintPeople(); paintCall(); return; }
    if (m.type === "here") { const src = parseLink(m.src?.url); if (src && (!R.src || R.src.url !== src.url)) { load(src, false); setTimeout(() => applyState(m), 1500); } else applyState(m); return; }
    if (m.type === "load") { const src = parseLink(m.src?.url); if (src) { load(src, false); toast(`${m.name} started something 🎬`); } return; }
    if ((m.type === "state" || m.type === "tick") && R.player) { if (m.type === "tick" && Math.abs(R.player.time() - (m.pos + (Date.now() - m.sent) / 1000)) < 2) return; applyState(m); return; }
    if (m.type === "react") { float(m.emoji); return; }
    if (m.type === "chat") { R.chat = [...R.chat, m].slice(-60); paintChat(); return; }
    if (m.type === "queue") { R.queue = (m.items || []).filter((x) => parseLink(x.url)); paintQueue(); return; }
    if (m.type === "share") { R.sharing = m.on ? m.from : null; paintPeople(); if (m.on) askToView(m.from); else stopViewing(); return; }
    if (m.type === "sig") { if (m.chan === "call") onCallSig(m); else onSig(m); }
  }), bus.on("ws:open", () => tell({ type: "hello" }))];

  // start: what's already playing, then say hello (members answer with where they are)
  const st = room.state || {};
  const start = parseLink(st.src?.url);
  if (start) { load(start, false); setTimeout(() => applyState({ playing: st.playing, pos: st.pos, sent: st.sent }), 1500); } else paintStage();
  paintPeople(); paintChat(); paintQueue();
  tell({ type: "hello" });
  if (R.sharing && R.sharing !== me) askToView(R.sharing);
  const ping = setInterval(() => tell({ type: "ping" }), 25000);
  const drift = setInterval(() => { if (R.player?.playing() && Date.now() >= R.quiet) tell({ type: "tick", playing: true, pos: R.player.time(), sent: Date.now() }); }, 8000);
  return () => {
    offs.forEach((o) => o()); clearInterval(ping); clearInterval(drift);
    if (R.stream) stopShare(); stopViewing(); leaveCall(false);
    R.player?.destroy(); mediaPlaying("watch", false);
    tell({ type: "bye" });
  };
}

function settingsSheet(room) {
  sheet(room.name, (close) => {
    if (!room.mine) return h("div.stack",
      room.code ? button("Share the code", () => share(room), { icon: "share", kind: "", block: true }) : null,
      h("button.btn.line.block", { type: "button", onclick: async () => { if (await confirmBox("Leave this room?")) { try { await post(`/api/rooms/${room.id}/leave`); close(); location.hash = "#/rooms"; } catch (e) { fail(e); } } } }, "Leave room"));
    const name = h("input.no-i18n", { value: room.name, maxlength: 60, "aria-label": "Room name" });
    let vis = room.visibility;
    const seg = () => segmented(visOptions().map(([k, [e, l]]) => [k, `${e} ${l}`]), vis, (v) => { vis = v; segBox.replaceChildren(seg()); }, { label: "Who can come in", small: true });
    const segBox = h("div", seg());
    return h("div.stack", h("label.field", h("span", "Name"), name), h("b", "Who can come in"), segBox,
      h("button.btn", { type: "button", onclick: async () => { try { await patch(`/api/rooms/${room.id}`, { name: name.value.trim(), visibility: vis }); close(); toast("Saved"); location.reload(); } catch (e) { fail(e); } } }, "Save"),
      button("Share the code", () => share(room), { icon: "share" }),
      button("Make a new code (the old one stops working)", async () => { try { const r = await patch(`/api/rooms/${room.id}`, { new_code: true }); room.code = r.code; toast(`New code: ${r.code}`); close(); } catch (e) { fail(e); } }),
      h("button.btn.line", { type: "button", onclick: async () => { if (await confirmBox("Delete this room for everyone?", { danger: true, ok: "Delete" })) { try { await del(`/api/rooms/${room.id}`); close(); location.hash = "#/rooms"; } catch (e) { fail(e); } } } }, "Delete room"));
  });
}
