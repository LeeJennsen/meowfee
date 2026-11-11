// Chat + voice/video calls (WebRTC, signalled over the voi socket).
import {
  h,
  $,
  clear,
  api,
  post,
  patch,
  store,
  bus,
  send,
  toast,
  fail,
  sheet,
  timeOf,
  dateLabel,
  tsDay,
  ago,
  burst,
} from "./core.js";
import { currentRoute, updateBadge } from "./app.js";
import { NUDGES } from "./data.js";

const REACTIONS = ["❤️", "😂", "😮", "😢", "👍", "🔥"];
const STICKERS = ["🥰", "😘", "🤗", "😴", "🥺", "😂", "🙈", "🎉", "💕", "🌹", "🍕", "☕", "🐻", "🐱", "👀", "💯"];

export const chatRoutes = { chat: { title: () => store.partner?.display_name || "Chat", render: renderChat } };

// ── unread badge ───────────────────────────────────────────────────────────
export async function unreadInit() {
  try {
    const msgs = await api("/api/messages?limit=100");
    store.unread = msgs.filter((m) => m.user_id !== store.me.id && !m.read_at && m.kind !== "system").length;
    bus.emit("unread");
  } catch {}
  bus.on("ws:msg", ({ msg }) => {
    if (msg.user_id !== store.me.id && currentRoute() !== "chat" && msg.kind !== "system") { store.unread++; bus.emit("unread"); }
  });
}

// ── image helpers ──────────────────────────────────────────────────────────
export async function compressImage(file, max = 1600, quality = 0.85) {
  if (file.type === "image/gif") return file;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob((b) => res(b || file), "image/jpeg", quality));
}
export async function uploadPhoto(file, { caption = "", album = "", toChat = false, priv = false } = {}) {
  const blob = await compressImage(file);
  const qs = new URLSearchParams({ caption, album, to_chat: toChat ? 1 : 0, private: priv ? 1 : 0 });
  return api(`/api/photos?${qs}`, { method: "POST", raw: blob, type: blob.type || "image/jpeg" });
}
export function viewPhoto(src, caption, extra) {
  const v = h("div.viewer", { onclick: (e) => { if (e.target === v || e.target.tagName === "IMG") v.remove(); } },
    h("img", { src, alt: caption || "" }),
    h("div.bar", h("div.grow", caption || ""), extra || null, h("a.btn.small.ghost", { href: src, download: "" }, "Save"), h("button.btn.small", { onclick: () => v.remove() }, "Close")));
  document.body.append(v);
}

// ── chat view ──────────────────────────────────────────────────────────────
async function renderChat(view) {
  store.unread = 0; updateBadge();
  const msgsBox = h("div.msgs");
  const typing = h("div.typing");
  const input = h("textarea", { rows: 1, placeholder: "Message…", enterkeyhint: "send" });
  let replyTo = null;
  const replyBar = h("div.reply-bar.hidden");
  let messages = [], oldestId = 0, loadingOld = false, done = false, readUpto = 0;

  const fileIn = h("input", { type: "file", accept: "image/*", class: "hidden", multiple: true });
  fileIn.addEventListener("change", async () => {
    for (const f of fileIn.files) {
      try { toast("Sending photo…"); await uploadPhoto(f, { toChat: true }); } catch (e) { fail(e); }
    }
    fileIn.value = "";
  });

  const sendText = async () => {
    const body = input.value.trim();
    if (!body) return;
    input.value = ""; autoGrow();
    try {
      await post("/api/messages", { kind: "text", body, ...(replyTo ? { reply_to: { id: replyTo.id, body: (replyTo.body || "📷").slice(0, 80) } } : {}) });
      setReply(null);
    } catch (e) { input.value = body; fail(e); }
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !matchMedia("(pointer: coarse)").matches) { e.preventDefault(); sendText(); }
  });
  let lastTyping = 0;
  const autoGrow = () => { input.style.height = "auto"; input.style.height = Math.min(120, input.scrollHeight) + "px"; };
  input.addEventListener("input", () => {
    autoGrow();
    if (Date.now() - lastTyping > 2500) { lastTyping = Date.now(); send({ t: "typing" }); }
  });

  function setReply(m) {
    replyTo = m;
    clear(replyBar);
    replyBar.classList.toggle("hidden", !m);
    if (m) { replyBar.append(h("div.grow", h("small", "Replying to "), (m.body || "📷 Photo").slice(0, 60)), h("button.icon-btn", { onclick: () => setReply(null) }, "✕")); input.focus(); }
  }

  const bubble = (m) => {
    const mine = m.user_id === store.me.id;
    if (m.kind === "system") return h("div.msg.system", m.body);
    const cls = ["msg", mine ? "me" : "them"];
    if (m.kind === "nudge") cls.push("nudge");
    if (m.kind === "sticker") cls.push("nudge");
    if (m.kind === "unsent") cls.push("unsent");
    const reacts = Object.values(m.meta?.reactions || {});
    if (reacts.length) cls.push("has-react");
    let content;
    if (m.kind === "photo") {
      const src = `/media/${m.meta.file}`;
      content = [h("img", { src, loading: "lazy", onclick: (e) => { e.stopPropagation(); viewPhoto(src, m.body); } }), m.body || null];
    } else if (m.kind === "location") {
      const { lat, lng } = m.meta || {};
      content = h("a", { href: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`, target: "_blank", rel: "noopener", style: { color: "inherit" } }, "📍 ", m.body || "My location");
    } else if (m.kind === "call") content = m.body;
    else if (m.kind === "unsent") content = "Message unsent";
    else if (m.kind === "nudge") { const [e, ...rest] = (m.body || "").split(" "); content = [e, h("small", rest.join(" "))]; }
    else content = m.body;
    const el = h("div." + cls.join("."), { "data-id": m.id },
      m.meta?.reply_to ? h("div.reply", m.meta.reply_to.body) : null,
      content,
      h("div.time", timeOf(m.created_at), m.meta?.edited ? " · edited" : ""),
      reacts.length ? h("span.reacts", reacts.join("")) : null);
    if (m.kind !== "unsent") {
      let timer;
      el.addEventListener("contextmenu", (e) => { e.preventDefault(); actions(m); });
      el.addEventListener("touchstart", () => { timer = setTimeout(() => actions(m), 450); }, { passive: true });
      el.addEventListener("touchend", () => clearTimeout(timer));
      el.addEventListener("touchmove", () => clearTimeout(timer), { passive: true });
      el.addEventListener("dblclick", () => react(m, "❤️"));
    }
    return el;
  };

  const react = async (m, emoji) => { try { await patch(`/api/messages/${m.id}`, { react: emoji }); } catch (e) { fail(e); } };
  function actions(m) {
    const mine = m.user_id === store.me.id;
    navigator.vibrate?.(20);
    sheet(null, (close) => h("div.stack",
      h("div.row", { style: { justifyContent: "space-around", fontSize: "1.8rem" } }, REACTIONS.map((r) => h("button.icon-btn", { style: { fontSize: "1.5rem", width: "48px", height: "48px" }, onclick: () => { react(m, r); close(); } }, r))),
      h("button.btn.ghost.block", { onclick: () => { setReply(m); close(); } }, "↩️ Reply"),
      m.body ? h("button.btn.ghost.block", { onclick: () => { navigator.clipboard?.writeText(m.body); toast("Copied"); close(); } }, "📋 Copy") : null,
      mine && m.kind === "text" ? h("button.btn.ghost.block", { onclick: () => { close(); editMsg(m); } }, "✏️ Edit") : null,
      mine ? h("button.btn.line.block", { onclick: async () => { close(); try { await patch(`/api/messages/${m.id}`, { unsend: true }); } catch (e) { fail(e); } } }, "🗑️ Unsend") : null,
    ));
  }
  function editMsg(m) {
    sheet("Edit message", (close) => {
      const t = h("textarea", {}); t.value = m.body;
      return h("div.stack", t, h("button.btn.block", { onclick: async () => { try { await patch(`/api/messages/${m.id}`, { body: t.value }); close(); } catch (e) { fail(e); } } }, "Save"));
    });
  }

  function draw(keepScroll = false) {
    const prevH = msgsBox.scrollHeight, prevTop = msgsBox.scrollTop;
    const atBottom = msgsBox.scrollHeight - msgsBox.scrollTop - msgsBox.clientHeight < 80;
    clear(msgsBox);
    if (!messages.length) msgsBox.append(h("div.empty", h("span.big", "💌"), `Say hi to ${store.partner.display_name}!`));
    let lastDay = null;
    for (const m of messages) {
      const d = tsDay(m.created_at);
      if (d !== lastDay) { msgsBox.append(h("div.day-sep", dateLabel(d))); lastDay = d; }
      msgsBox.append(bubble(m));
    }
    const lastMine = [...messages].reverse().find((m) => m.user_id === store.me.id);
    if (lastMine && lastMine.read_at && messages[messages.length - 1] === lastMine) msgsBox.append(h("small.muted", { style: { alignSelf: "flex-end", fontSize: ".7rem" } }, `Seen ${ago(lastMine.read_at)}`));
    if (keepScroll) msgsBox.scrollTop = msgsBox.scrollHeight - prevH + prevTop;
    else if (atBottom || !prevH) msgsBox.scrollTop = msgsBox.scrollHeight;
  }
  function markRead() {
    const last = [...messages].reverse().find((m) => m.user_id !== store.me.id);
    if (last && last.id > readUpto && document.visibilityState === "visible") { readUpto = last.id; post("/api/messages/read", { upto: last.id }).catch(() => {}); }
  }

  async function loadOlder() {
    if (loadingOld || done) return;
    loadingOld = true;
    try {
      const older = await api(`/api/messages?limit=50${oldestId ? `&before=${oldestId}` : ""}`);
      if (older.length < 50) done = true;
      if (older.length) { oldestId = older[0].id; messages = [...older, ...messages]; draw(!!oldestId && messages.length > older.length); }
      else draw();
    } finally { loadingOld = false; }
  }
  msgsBox.addEventListener("scroll", () => { if (msgsBox.scrollTop < 60) loadOlder(); });

  const quick = h("div.chips.hidden", { style: { padding: "6px 12px" } },
    STICKERS.map((s) => h("button.chip", { onclick: () => post("/api/messages", { kind: "sticker", body: s }).catch(fail) }, s)),
    NUDGES.map(([e, l]) => h("button.chip", { onclick: () => post("/api/messages", { kind: "nudge", body: `${e} ${l}` }).catch(fail) }, `${e} ${l}`)));

  view.append(h("div.chat",
    h("div.row", { style: { padding: "8px 12px", borderBottom: "1.5px dashed var(--rule)" } },
      h("div.grow", h("small", { id: "chat-presence" }, presenceText())),
      h("button.icon-btn", { title: "Search", onclick: searchSheet }, "🔍"),
      h("button.icon-btn", { title: "Voice call", onclick: () => startCall(false) }, "📞"),
      h("button.icon-btn", { title: "Video call", onclick: () => startCall(true) }, "🎥")),
    msgsBox, typing, replyBar, quick,
    h("div.composer",
      h("button.icon-btn", { title: "Photo", onclick: () => fileIn.click() }, "📷"),
      h("button.icon-btn", { title: "Stickers", onclick: () => quick.classList.toggle("hidden") }, "😊"),
      h("button.icon-btn", { title: "Send location", onclick: shareLocation }, "📍"),
      input,
      h("button.icon-btn", { style: { background: "var(--accent)", color: "var(--accent-ink)" }, onclick: sendText }, "➤")),
    fileIn));

  await loadOlder();
  markRead();

  let typingTimer;
  const offs = [
    bus.on("ws:msg", ({ msg }) => { messages.push(msg); draw(); markRead(); typing.textContent = ""; }),
    bus.on("ws:msg_update", ({ msg }) => { const i = messages.findIndex((x) => x.id === msg.id); if (i >= 0) { messages[i] = msg; draw(true); } }),
    bus.on("ws:read", ({ upto }) => { for (const m of messages) if (m.user_id === store.me.id && m.id <= upto && !m.read_at) m.read_at = Date.now() / 1000; draw(true); }),
    bus.on("ws:typing", () => { typing.textContent = `${store.partner.display_name} is typing…`; clearTimeout(typingTimer); typingTimer = setTimeout(() => (typing.textContent = ""), 4000); }),
    bus.on("live", () => { const p = $("#chat-presence"); if (p) p.textContent = presenceText(); }),
  ];
  const onVis = () => markRead();
  document.addEventListener("visibilitychange", onVis);
  return () => { offs.forEach((o) => o()); document.removeEventListener("visibilitychange", onVis); };
}

function presenceText() {
  const l = store.live.partner || {};
  if (l.paused_until > Date.now() / 1000) return "⏸ Sharing paused";
  const act = l.activity ? ` · ${l.activity.emoji || ""} ${l.activity.text || ""}` : "";
  if (l.online) return `🟢 Online${act}`;
  return l.last_seen ? `Last seen ${ago(l.last_seen)}${act}` : act.slice(3) || "";
}

function shareLocation() {
  if (!navigator.geolocation) return toast("Location isn't available here");
  toast("Getting your location…");
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const { latitude: lat, longitude: lng } = pos.coords;
    try { await post("/api/messages", { kind: "location", body: "📍 Here I am", meta: { lat, lng } }); } catch (e) { fail(e); }
  }, () => toast("Couldn't get your location"), { enableHighAccuracy: true, timeout: 15000 });
}

function searchSheet() {
  sheet("Search messages", () => {
    const q = h("input", { type: "search", placeholder: "Search…" });
    const out = h("ul.list");
    let t;
    q.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        clear(out);
        if (q.value.trim().length < 2) return;
        const res = await api(`/api/messages?limit=100&q=${encodeURIComponent(q.value.trim())}`);
        if (!res.length) out.append(h("li.muted", "Nothing found"));
        for (const m of res.reverse()) out.append(h("li", h("div.grow", h("small", `${m.user_id === store.me.id ? "You" : store.partner.display_name} · ${new Date(m.created_at * 1000).toLocaleString()}`), h("br"), m.body)));
      }, 250);
    });
    return h("div", q, out);
  });
}

// ── calls ──────────────────────────────────────────────────────────────────
const ICE = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
let call = null; // {pc, local, video, ui, state, pending:[], started, facing}

export function initCalls() {
  bus.on("ws:rtc", onSignal);
}

function ringtone() {
  let ctx, stop = false;
  try { ctx = new AudioContext(); } catch { return () => {}; }
  const beep = () => {
    if (stop) return;
    for (const [f, t] of [[880, 0], [660, 0.18]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; g.gain.value = 0.08;
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.15);
    }
    navigator.vibrate?.([300, 200, 300]);
    setTimeout(beep, 1800);
  };
  beep();
  return () => { stop = true; ctx.close().catch(() => {}); };
}

function callUI({ incoming, video }) {
  const remote = h("video.remote", { autoplay: true, playsinline: true });
  const local = h("video.local", { autoplay: true, playsinline: true, muted: true });
  const status = h("div", incoming ? `Incoming ${video ? "video" : "voice"} call…` : "Calling…");
  const timer = h("small");
  const avatar = h("div.avatar.lg.pulse", store.partner?.profile?.emoji || (store.partner?.display_name || "?")[0]);
  const info = h("div.info", avatar, h("h2", { style: { marginTop: "12px" } }, store.partner?.display_name), status, timer);
  const controls = h("div.controls");
  const ui = h("div.call", remote, video ? local : null, info, controls);
  document.body.append(ui);
  return { ui, remote, local, status, timer, controls, info };
}

function btn(label, cls, fn) { return h("button" + (cls ? "." + cls : ""), { onclick: fn, title: label }, label); }

async function getMedia(video, facing = "user") {
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video ? { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } } : false });
}

function newPeer() {
  const pc = new RTCPeerConnection({ iceServers: ICE });
  pc.onicecandidate = (e) => { if (e.candidate) send({ t: "rtc", type: "ice", candidate: e.candidate }); };
  pc.ontrack = (e) => { if (call) { call.ui.remote.srcObject = e.streams[0]; } };
  pc.onconnectionstatechange = () => {
    if (!call) return;
    if (pc.connectionState === "connected") connected();
    if (["failed", "closed"].includes(pc.connectionState)) endCall("Call ended", true);
  };
  return pc;
}

async function startCall(video) {
  if (call) return;
  if (!navigator.mediaDevices?.getUserMedia) return toast("Calls need HTTPS and a modern browser");
  const ui = callUI({ incoming: false, video });
  call = { video, ui, pending: [], facing: "user", outgoing: true };
  ui.controls.append(btn("✕", "end", () => { send({ t: "rtc", type: "hangup" }); endCall("Cancelled"); }));
  try {
    call.local = await getMedia(video);
    ui.local.srcObject = call.local;
    call.pc = newPeer();
    call.local.getTracks().forEach((t) => call.pc.addTrack(t, call.local));
    const offer = await call.pc.createOffer();
    await call.pc.setLocalDescription(offer);
    send({ t: "rtc", type: "offer", sdp: offer, video });
    call.timeout = setTimeout(() => {
      if (call && !call.started) { send({ t: "rtc", type: "hangup" }); logCall(`📞 Missed ${video ? "video" : "voice"} call`); endCall("No answer"); }
    }, 45000);
  } catch (e) { endCall("Couldn't start the call"); fail(e); }
}

async function onSignal(m) {
  if (m.type === "offer") {
    if (call) { send({ t: "rtc", type: "busy" }); return; }
    const ui = callUI({ incoming: true, video: m.video });
    const stopRing = ringtone();
    call = { video: m.video, ui, pending: [], facing: "user", stopRing, offer: m.sdp };
    ui.controls.append(
      btn("✕", "end", () => { stopRing(); send({ t: "rtc", type: "decline" }); endCall("Declined"); }),
      btn(m.video ? "🎥" : "📞", "accept", () => acceptCall()));
    call.timeout = setTimeout(() => { if (call && !call.started) endCall("Missed call"); }, 45000);
  } else if (!call) {
    return;
  } else if (m.type === "answer") {
    await call.pc.setRemoteDescription(m.sdp);
    for (const c of call.pending.splice(0)) call.pc.addIceCandidate(c).catch(() => {});
    call.ui.status.textContent = "Connecting…";
  } else if (m.type === "ice") {
    if (call.pc?.remoteDescription) call.pc.addIceCandidate(m.candidate).catch(() => {});
    else call.pending.push(m.candidate);
  } else if (m.type === "hangup") endCall("Call ended");
  else if (m.type === "decline") { logCall(`📞 ${store.partner.display_name} declined the call`); endCall("Declined"); }
  else if (m.type === "busy") endCall(`${store.partner.display_name} is on another call`);
  else if (m.type === "video") { if (call.ui.remote) call.ui.info.classList.toggle("hidden", !!m.on); }
}

async function acceptCall() {
  call.stopRing?.();
  clear(call.ui.controls);
  call.ui.status.textContent = "Connecting…";
  try {
    call.local = await getMedia(call.video);
    call.ui.local.srcObject = call.local;
    call.pc = newPeer();
    call.local.getTracks().forEach((t) => call.pc.addTrack(t, call.local));
    await call.pc.setRemoteDescription(call.offer);
    for (const c of call.pending.splice(0)) call.pc.addIceCandidate(c).catch(() => {});
    const answer = await call.pc.createAnswer();
    await call.pc.setLocalDescription(answer);
    send({ t: "rtc", type: "answer", sdp: answer });
    inCallControls();
  } catch (e) { send({ t: "rtc", type: "hangup" }); endCall("Couldn't connect"); fail(e); }
}

function connected() {
  if (call.started) return;
  call.started = Date.now();
  clearTimeout(call.timeout);
  call.ui.info.querySelector(".avatar")?.classList.remove("pulse");
  call.ui.status.textContent = "Connected";
  if (call.video) call.ui.info.classList.add("hidden");
  if (call.outgoing) inCallControls();
  call.tick = setInterval(() => {
    const s = Math.floor((Date.now() - call.started) / 1000);
    call.ui.timer.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }, 1000);
}

function inCallControls() {
  const c = call.ui.controls;
  clear(c);
  const mute = btn("🎙️", "", () => {
    const t = call.local.getAudioTracks()[0]; t.enabled = !t.enabled;
    mute.classList.toggle("off", !t.enabled); mute.textContent = t.enabled ? "🎙️" : "🔇";
  });
  c.append(mute);
  if (call.video) {
    const cam = btn("📷", "", () => {
      const t = call.local.getVideoTracks()[0]; t.enabled = !t.enabled;
      cam.classList.toggle("off", !t.enabled);
      send({ t: "rtc", type: "video", on: t.enabled });
    });
    const flip = btn("🔄", "", async () => {
      try {
        call.facing = call.facing === "user" ? "environment" : "user";
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: call.facing } });
        const nt = s.getVideoTracks()[0];
        const sender = call.pc.getSenders().find((x) => x.track?.kind === "video");
        await sender.replaceTrack(nt);
        call.local.getVideoTracks().forEach((t) => { t.stop(); call.local.removeTrack(t); });
        call.local.addTrack(nt);
        call.ui.local.style.transform = call.facing === "user" ? "scaleX(-1)" : "none";
      } catch (e) { fail(e); }
    });
    c.append(cam, flip);
  }
  c.append(btn("✕", "end", () => { send({ t: "rtc", type: "hangup" }); endCall("Call ended"); }));
}

function logCall(text) { post("/api/messages", { kind: "call", body: text }).catch(() => {}); }

function endCall(reason, failed = false) {
  if (!call) return;
  const c = call; call = null;
  c.stopRing?.();
  clearTimeout(c.timeout); clearInterval(c.tick);
  if (c.started && c.outgoing) {
    const s = Math.floor((Date.now() - c.started) / 1000);
    logCall(`${c.video ? "🎥 Video" : "📞 Voice"} call · ${Math.floor(s / 60)}m ${s % 60}s`);
  }
  c.local?.getTracks().forEach((t) => t.stop());
  try { c.pc?.close(); } catch {}
  c.ui.status.textContent = failed ? "Connection lost" : reason;
  clear(c.ui.controls);
  setTimeout(() => c.ui.ui.remove(), 900);
}

// Exposed so other screens can start calls.
export { startCall, burst };
