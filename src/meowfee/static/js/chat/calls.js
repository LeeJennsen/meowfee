// chat/calls — voice and video calls (WebRTC, signalled over the Meowfee socket).
import { plainIcon } from "../ui/primitives/icons.js";
import { h, $, clear, store, bus, toast, fail } from "../core.js";
import { mediaConstraints, useSpeaker } from "../app/devices.js";
import { avatarFill } from "../app/layout.js";
import { callTone, soundPrefs, setSound, setInCall } from "../fx/sound.js";
import { post, sendLive as send } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";

// ── calls ──────────────────────────────────────────────────────────────────
const ICE = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
let call = null; // {pc, local, video, ui, state, pending:[], started, facing}

// Calls are with your partner, or with a friend ({ peer: { id, name, avatar } }). Signals
// to a friend carry their id; the server only passes them on between friends.
const peerName = () => call?.peer?.name || store.partner?.display_name || "your partner";
function sig(m, to) {
  const id = to ?? call?.peer?.id;
  send(id ? { t: "rtc", ...m, to: id } : { t: "rtc", ...m });
}

export function initCalls() {
  bus.on("ws:rtc", onSignal);
}

// Your chosen ringtone (incoming) or ringback (while it rings for them), with vibration.
function ringtone(which = "in") {
  const stop = callTone(which);
  const vib = which === "in" ? setInterval(() => navigator.vibrate?.([300, 200, 300]), 1800) : 0;
  if (which === "in") navigator.vibrate?.([300, 200, 300]);
  return () => { stop(); clearInterval(vib); navigator.vibrate?.(0); };
}

// Your partner's voice goes through a volume control, so a quiet call can be boosted
// past 100%. (Chrome only lets Web Audio hear a call that's also attached to a
// media element, so the element stays attached but muted.)
let boostCtx = null;
function boostVoice(stream) {
  if (!call || !stream.getAudioTracks().length) return;
  try {
    boostCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    boostCtx.resume?.();
    call.boostSrc?.disconnect();
    const src = boostCtx.createMediaStreamSource(stream), gain = boostCtx.createGain();
    gain.gain.value = soundPrefs().call_vol ?? 1.5;
    src.connect(gain).connect(boostCtx.destination);
    const sink = JSON.parse(devicePrefs.getItem("meowfee.devices") || "{}").speaker;
    if (sink && boostCtx.setSinkId) boostCtx.setSinkId(sink).catch(() => {});
    call.boostSrc = src; call.boost = gain;
    call.ui.remote.muted = true;   // heard through the boost instead
  } catch { call.ui.remote.muted = false; }
}
function setCallVolume(v) {
  setSound({ call_vol: v });
  if (call?.boost) call.boost.gain.setTargetAtTime(v, boostCtx.currentTime, 0.05);
  else if (call?.ui.remote) call.ui.remote.volume = Math.min(1, v);
}

function callUI({ incoming, video, compact = false, peer = null }) {
  const remote = h("video.remote", { autoplay: true, playsinline: true });
  const local = h("video.local" + (video ? "" : ".hidden"), { autoplay: true, playsinline: true, muted: true });
  const status = h("div.call-status", incoming ? (compact ? "wants to talk while you watch…" : `Incoming ${video ? "video" : "voice"} call…`) : "Calling…");
  const timer = h("small");
  const who = peer ? { display_name: peer.name, profile: { avatar: peer.avatar } } : store.partner;
  const avatar = h("div.avatar.lg.pulse", avatarFill(who));
  const info = h("div.info", avatar, h("div.who", h("h2", who?.display_name), status, timer));
  const controls = h("div.controls");
  const ui = h("div.call" + (compact ? ".compact" : ""), remote, local, info, controls);
  document.body.append(ui);
  return { ui, remote, local, status, timer, controls, info };
}

export const canShareScreen = () => !!navigator.mediaDevices?.getDisplayMedia;
const NO_SHARE = "This browser can't share its screen. Phone browsers (Safari on iPhone, Chrome on Android) don't let websites capture the screen yet, so share from a computer.";
// The emoji each call icon stands for in the "Classic emoji" icon style.
const EMOJI = { mic: "🎙️", micoff: "🔇", camera: "📷", video: "🎥", phone: "📞", hangup: "✕", headphones: "🎧" };
// A line icon that follows the icon style (key), or plain text when there is no key.
const glyph = (key, text) => (key ? plainIcon(key, EMOJI[key]) : text);
const label = (b, title) => { b.title = title; b.setAttribute("aria-label", title); };
function btn(key, title, cls, fn, text) {
  return h("button" + (cls ? "." + cls : ""), { onclick: fn, title, "aria-label": title }, glyph(key, text));
}

async function getMedia(video, facing = "user") {
  return navigator.mediaDevices.getUserMedia(mediaConstraints(video, facing));   // your chosen camera/mic
}

function newPeer() {
  const pc = new RTCPeerConnection({ iceServers: ICE });
  pc.onicecandidate = (e) => { if (e.candidate) sig({ type: "ice", candidate: e.candidate }); };
  pc.ontrack = (e) => {
    if (!call) return;
    call.remoteStream ||= new MediaStream();
    if (!call.remoteStream.getTracks().includes(e.track)) call.remoteStream.addTrack(e.track);
    e.track.addEventListener("ended", () => call?.remoteStream?.removeTrack(e.track));
    if (call.ui.remote.srcObject !== call.remoteStream) { call.ui.remote.srcObject = call.remoteStream; useSpeaker(call.ui.remote); }
    if (e.track.kind === "audio") boostVoice(call.remoteStream);
  };
  pc.onconnectionstatechange = () => {
    if (!call) return;
    if (pc.connectionState === "connected") connected();
    if (["failed", "closed"].includes(pc.connectionState)) endCall("Call ended", true);
  };
  return pc;
}

/** startCall(false) voice, startCall(true) video, startCall("screen") voice + your screen.
 * { compact: true }: a small floating panel (Watch together), Discord-style. */
async function startCall(video, opts = {}) {
  if (call) return;
  if (!navigator.mediaDevices?.getUserMedia) return toast("Calls need HTTPS and a modern browser");
  let screen = null;
  if (video === "screen") {   // ask for the screen first: browsers only allow it right after a tap
    if (!canShareScreen()) return toast(NO_SHARE);
    try { screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: true }); } catch { return; }
    video = true;
  }
  setInCall(true);
  const peer = opts.peer || null;
  const ui = callUI({ incoming: false, video, compact: !!opts.compact, peer });
  call = { video, ui, pending: [], facing: "user", outgoing: true, compact: !!opts.compact, peer, chat: opts.chat || null };
  ui.controls.append(btn("hangup", "Cancel call", "end", () => { sig({ type: "hangup" }); endCall("Cancelled"); }));
  try {
    if (screen) {
      const mic = await navigator.mediaDevices.getUserMedia(mediaConstraints(false));
      call.local = new MediaStream([...mic.getAudioTracks(), ...screen.getVideoTracks()]);
      call.screen = { track: screen.getVideoTracks()[0], replaced: null, stream: screen };
      call.screen.track.addEventListener("ended", () => stopShare());
      ui.ui.classList.add("sharing");
    } else call.local = await getMedia(video);
    ui.local.srcObject = call.local;
    call.pc = newPeer();
    call.local.getTracks().forEach((t) => call.pc.addTrack(t, call.local));
    const offer = await call.pc.createOffer();
    await call.pc.setLocalDescription(offer);
    sig({ type: "offer", sdp: offer, video, compact: !!call.compact });
    call.stopRing = ringtone("out");
    call.timeout = setTimeout(() => {
      if (call && !call.started) { sig({ type: "hangup" }); logCall(`📞 Missed ${video ? "video" : "voice"} call`, { missed: true, video }); endCall("No answer"); }
    }, 45000);
  } catch (e) { endCall("Couldn't start the call"); fail(e); }
}

async function onSignal(m) {
  const peer = m.friend && m.peer ? { id: m.peer.id, name: m.peer.name, avatar: null } : null;
  if (m.type === "offer") {
    if (call) { send(peer ? { t: "rtc", type: "busy", to: peer.id } : { t: "rtc", type: "busy" }); return; }
    setInCall(true);
    const ui = callUI({ incoming: true, video: m.video, compact: !!m.compact, peer });
    const stopRing = ringtone(m.compact ? "out" : "in");   // voice in Watch together rings softly
    call = { video: m.video, ui, pending: [], facing: "user", stopRing, offer: m.sdp, compact: !!m.compact, peer };
    ui.controls.append(
      btn("hangup", "Decline", "end", () => { stopRing(); sig({ type: "decline" }); endCall("Declined"); }),
      btn(m.video ? "video" : m.compact ? "headphones" : "phone", "Answer", "accept", () => acceptCall()));
    call.timeout = setTimeout(() => { if (call && !call.started) endCall("Missed call"); }, 45000);
  } else if (!call || (call.peer?.id ?? null) !== (m.friend ? m.from : null)) {
    return;   // nothing ringing, or signals from someone else than who we're talking to
  } else if (m.type === "answer") {
    await call.pc.setRemoteDescription(m.sdp);
    for (const c of call.pending.splice(0)) call.pc.addIceCandidate(c).catch(() => {});
    call.ui.status.textContent = "Connecting…";
  } else if (m.type === "ice") {
    if (call.pc?.remoteDescription) call.pc.addIceCandidate(m.candidate).catch(() => {});
    else call.pending.push(m.candidate);
  } else if (m.type === "hangup") endCall("Call ended");
  else if (m.type === "decline") { logCall(`📞 ${peerName()} declined the call`, { missed: true, video: !!call?.video }); endCall("Declined"); }
  else if (m.type === "busy") endCall(`${peerName()} is on another call`);
  else if (m.type === "unavailable") { const who = peerName(); endCall("Unavailable"); toast(`${who} can't take calls from you right now`); }
  else if (m.type === "video") { call.theirCam = !!m.on; call.ui.ui.classList.toggle("has-video", !!m.on); if (!call.compact) call.ui.info.classList.toggle("hidden", !!m.on); }
  else if (m.type === "screen") { call.ui.ui.classList.toggle("their-screen", !!m.on); call.ui.ui.classList.toggle("has-video", !!m.on || !!call.theirCam); call.ui.info.classList.toggle("hidden", !!m.on || call.video); if (m.on) toast(`🖥️ ${peerName()} is sharing their screen`); }
  else if (m.type === "renegotiate") {   // they added their screen to a voice call
    await call.pc.setRemoteDescription(m.sdp);
    const answer = await call.pc.createAnswer(); await call.pc.setLocalDescription(answer);
    sig({ type: "renegotiate-answer", sdp: answer });
  } else if (m.type === "renegotiate-answer") await call.pc.setRemoteDescription(m.sdp);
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
    sig({ type: "answer", sdp: answer });
    inCallControls();
  } catch (e) { sig({ type: "hangup" }); endCall("Couldn't connect"); fail(e); }
}

function connected() {
  if (call.started) return;
  call.started = Date.now();
  call.stopRing?.(); call.stopRing = null;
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
  if (!call.ui.ui.querySelector(".call-vol")) {
    const v = soundPrefs().call_vol ?? 1.5;
    const pct = h("small", `${Math.round(v * 100)}%`);
    const r = h("input", { type: "range", min: 0, max: 3, step: 0.1, value: v, "aria-label": "Call volume" });
    r.addEventListener("input", () => { setCallVolume(Number(r.value)); pct.textContent = `${Math.round(r.value * 100)}%`; });
    call.ui.info.after(h("div.call-vol", h("span", "🔈"), r, h("span", "🔊"), pct));
  }
  const mute = btn("mic", "Mute", "mic-toggle", () => {
    const t = call.local.getAudioTracks()[0]; t.enabled = !t.enabled;
    mute.classList.toggle("off", !t.enabled); mute.replaceChildren(glyph(t.enabled ? "mic" : "micoff"));
    label(mute, t.enabled ? "Mute" : "Unmute");
  });
  c.append(mute);
  if (call.video) {
    const cam = btn("camera", "Camera off", "", () => {
      const t = call.local.getVideoTracks()[0]; t.enabled = !t.enabled;
      cam.classList.toggle("off", !t.enabled); label(cam, t.enabled ? "Camera off" : "Camera on");
      sig({ type: "video", on: t.enabled });
    });
    const flip = btn(null, "Switch camera", "", async () => {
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
    }, "🔄");
    c.append(cam, flip);
  }
  // Deafen: you hear nothing and your mic goes quiet too (like Discord)
  const deaf = btn("headphones", "Deafen", "", () => {
    call.deaf = !call.deaf;
    const t = call.local.getAudioTracks()[0];
    if (call.deaf) { call.micBefore = t?.enabled; if (t) t.enabled = false; } else if (t) t.enabled = call.micBefore !== false;
    if (call.boost) call.boost.gain.value = call.deaf ? 0 : (soundPrefs().call_vol ?? 1.5); else call.ui.remote.muted = call.deaf;
    deaf.classList.toggle("off", call.deaf); label(deaf, call.deaf ? "Undeafen" : "Deafen");
    c.querySelector(".mic-toggle")?.classList.toggle("off", !(t?.enabled));
  });
  c.append(deaf);
  if (!call.video) {   // a voice call can switch the camera on any time
    const cam = btn("camera", "Camera on", "off", () => (call.camOn ? cameraOff(cam) : cameraOn(cam)));
    c.append(cam);
  }
  // Screen sharing where the browser can; on phones, a dimmed button that says why (as in Rooms).
  if (canShareScreen()) c.append(btn("screen", "Share your screen", "share-btn", () => (call.screen?.on ? stopShare() : shareScreen())));
  else {
    const no = btn("screen", "Share your screen (not available here)", "share-btn.off", () => toast(NO_SHARE));
    no.setAttribute("aria-disabled", "true");
    c.append(no);
  }
  const size = btn(null, "Bigger / smaller", "", () => { call.compact = !call.compact; call.ui.ui.classList.toggle("compact", call.compact); size.textContent = call.compact ? "⤢" : "⤡"; }, call.compact ? "⤢" : "⤡");
  c.append(size);
  c.append(btn("hangup", "Hang up", "end", () => { sig({ type: "hangup" }); endCall("Call ended"); }));
  if (call.screen) { call.screen.on = true; sig({ type: "screen", on: true }); markShare(true); }
}

// ── camera on/off during a voice call ──────────────────────────────────────
async function renegotiate() {
  const offer = await call.pc.createOffer(); await call.pc.setLocalDescription(offer);
  sig({ type: "renegotiate", sdp: offer });
}
async function cameraOn(button) {
  if (call.screen?.on) return toast("Stop sharing your screen first");
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia(mediaConstraints(true, call.facing)); } catch (e) { return fail(e); }
  const track = stream.getVideoTracks()[0];
  const sender = call.pc.getSenders().find((x) => x.track?.kind === "video") || call.videoSender || call.screenSender;
  if (sender) { await sender.replaceTrack(track); call.videoSender = sender; }
  else { call.videoSender = call.pc.addTrack(track, call.local); await renegotiate(); }
  call.local.addTrack(track); call.camTrack = track; call.camOn = true;
  call.ui.local.srcObject = call.local; call.ui.local.classList.remove("hidden");
  call.ui.ui.classList.add("my-video");
  sig({ type: "video", on: true });
  button.classList.remove("off"); label(button, "Camera off");
}
async function cameraOff(button) {
  call.camTrack?.stop(); call.local.removeTrack(call.camTrack); call.camTrack = null; call.camOn = false;
  try { await call.videoSender?.replaceTrack(null); } catch {}
  call.ui.local.classList.add("hidden"); call.ui.ui.classList.remove("my-video");
  sig({ type: "video", on: false });
  button.classList.add("off"); label(button, "Camera on");
}

// ── screen sharing ─────────────────────────────────────────────────────────
function markShare(on) {
  call?.ui.controls.querySelector(".share-btn")?.classList.toggle("on", on);
  call?.ui.ui.classList.toggle("sharing", on);
}
async function shareScreen() {
  let stream;
  try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false }); } catch { return; }
  const track = stream.getVideoTracks()[0];
  const sender = call.pc.getSenders().find((x) => x.track?.kind === "video") || call.screenSender;
  call.screen = { track, stream, on: true, replaced: null };
  if (sender) {   // a video call (or a screen shared before): swap the picture
    call.screen.replaced = sender.track && sender.track !== track ? sender.track : null;
    await sender.replaceTrack(track);
    call.screenSender = sender;
  } else {        // a voice call: add a video track and renegotiate
    call.screenSender = call.pc.addTrack(track, stream);
    const offer = await call.pc.createOffer(); await call.pc.setLocalDescription(offer);
    sig({ type: "renegotiate", sdp: offer });
  }
  call.ui.local.srcObject = stream;
  track.addEventListener("ended", () => stopShare());
  sig({ type: "screen", on: true });
  markShare(true);
  toast("🖥️ Sharing your screen");
}
async function stopShare() {
  if (!call?.screen?.on) return;
  const { track, replaced } = call.screen;
  call.screen.on = false;
  track.stop();
  try { await call.screenSender?.replaceTrack(replaced || null); } catch {}
  call.ui.local.srcObject = call.local;
  sig({ type: "screen", on: false });
  markShare(false);
}

function logCall(text, meta = {}) {
  if (call?.peer) return;   // a friend: the server writes the line in your chat from the call itself
  post("/api/messages", { kind: "call", body: text, meta }).catch(() => {});
}

function endCall(reason, failed = false) {
  if (!call) return;
  const c = call;
  setInCall(false);
  c.stopRing?.();
  clearTimeout(c.timeout); clearInterval(c.tick);
  if (c.started && c.outgoing) {
    const s = Math.floor((Date.now() - c.started) / 1000);
    logCall(`${c.video ? "🎥 Video" : "📞 Voice"} call · ${Math.floor(s / 60)}m ${s % 60}s`, { video: !!c.video, seconds: s });
  }
  call = null;
  try { c.boostSrc?.disconnect(); c.boost?.disconnect(); } catch {}
  c.local?.getTracks().forEach((t) => t.stop());
  c.screen?.track?.stop(); c.screen?.stream?.getTracks().forEach((t) => t.stop());
  try { c.pc?.close(); } catch {}
  c.ui.status.textContent = failed ? "Connection lost" : reason;
  clear(c.ui.controls);
  setTimeout(() => c.ui.ui.remove(), 900);
}

// Exposed so other screens can start calls.
export { startCall };
