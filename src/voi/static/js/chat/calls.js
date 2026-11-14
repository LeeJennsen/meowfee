// chat/calls — voice and video calls (WebRTC, signalled over the voi socket).
import { h, $, clear, post, store, bus, send, toast, fail } from "../core.js";
import { mediaConstraints, useSpeaker } from "../app/devices.js";
import { avatarFill } from "../app/layout.js";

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
  const avatar = h("div.avatar.lg.pulse", avatarFill(store.partner));
  const info = h("div.info", avatar, h("h2", { style: { marginTop: "12px" } }, store.partner?.display_name), status, timer);
  const controls = h("div.controls");
  const ui = h("div.call", remote, video ? local : null, info, controls);
  document.body.append(ui);
  return { ui, remote, local, status, timer, controls, info };
}

function btn(label, cls, fn) { return h("button" + (cls ? "." + cls : ""), { onclick: fn, title: label }, label); }

async function getMedia(video, facing = "user") {
  return navigator.mediaDevices.getUserMedia(mediaConstraints(video, facing));   // your chosen camera/mic
}

function newPeer() {
  const pc = new RTCPeerConnection({ iceServers: ICE });
  pc.onicecandidate = (e) => { if (e.candidate) send({ t: "rtc", type: "ice", candidate: e.candidate }); };
  pc.ontrack = (e) => { if (call) { call.ui.remote.srcObject = e.streams[0]; useSpeaker(call.ui.remote); } };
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
      if (call && !call.started) { send({ t: "rtc", type: "hangup" }); logCall(`📞 Missed ${video ? "video" : "voice"} call`, { missed: true, video }); endCall("No answer"); }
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
  else if (m.type === "decline") { logCall(`📞 ${(store.partner?.display_name ?? "your partner")} declined the call`, { missed: true, video: !!call?.video }); endCall("Declined"); }
  else if (m.type === "busy") endCall(`${(store.partner?.display_name ?? "your partner")} is on another call`);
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

function logCall(text, meta = {}) { post("/api/messages", { kind: "call", body: text, meta }).catch(() => {}); }

function endCall(reason, failed = false) {
  if (!call) return;
  const c = call; call = null;
  c.stopRing?.();
  clearTimeout(c.timeout); clearInterval(c.tick);
  if (c.started && c.outgoing) {
    const s = Math.floor((Date.now() - c.started) / 1000);
    logCall(`${c.video ? "🎥 Video" : "📞 Voice"} call · ${Math.floor(s / 60)}m ${s % 60}s`, { video: !!c.video, seconds: s });
  }
  c.local?.getTracks().forEach((t) => t.stop());
  try { c.pc?.close(); } catch {}
  c.ui.status.textContent = failed ? "Connection lost" : reason;
  clear(c.ui.controls);
  setTimeout(() => c.ui.ui.remove(), 900);
}

// Exposed so other screens can start calls.
export { startCall };
