// life/devices — Bluetooth & peripherals: heart-rate monitors and fitness bands (live BPM, log
// to Exercise), battery level and services of any Bluetooth LE device (Web Bluetooth), and a
// remote shutter: the camera takes a photo or records a video (saved privately to Photos) when a
// camera remote, watch media button, volume/keyboard key or gamepad button is pressed, when you
// say "cheese", or when your partner/friend presses their button (you allow each photo or video).
import { h, api, bus, store, toast, fail, confirmBox, addItem, dayKey } from "../core.js";
import { card, button, segmented, banner } from "../ui/kit.js";
import { uploadPhoto } from "../chat/media.js";
import { toolPath } from "../app/sections.js";

const hasBT = () => !!navigator.bluetooth;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const SpeechRec = () => window.SpeechRecognition || window.webkitSpeechRecognition;

/** BPM from a Heart Rate Measurement value (GATT 0x2A37): flags bit 0 = 16-bit value. */
export function parseHeartRate(dv) {
  const flags = dv.getUint8(0);
  return flags & 1 ? dv.getUint16(1, true) : dv.getUint8(1);
}
// keys a Bluetooth camera remote, a watch, a keyboard or a presenter may send
export const SHUTTER_KEYS = new Set(["AudioVolumeUp", "AudioVolumeDown", "VolumeUp", "VolumeDown", "MediaPlayPause", "MediaPlay", "MediaTrackNext",
  "MediaTrackPrevious", "Enter", " ", "Spacebar", "PageDown", "PageUp", "Camera", "k"]);
export const SAYS_CHEESE = /\b(cheese|snap|shoot|take (a )?(photo|picture))\b/i;

// ── heart rate ──
const hr = { dev: null, char: null, bpm: null, samples: [], started: 0 };
async function connectHeartRate(redraw) {
  try {
    const dev = await navigator.bluetooth.requestDevice({ filters: [{ services: ["heart_rate"] }], optionalServices: ["battery_service"] });
    const server = await dev.gatt.connect();
    const char = await (await server.getPrimaryService("heart_rate")).getCharacteristic("heart_rate_measurement");
    Object.assign(hr, { dev, char, bpm: null, samples: [], started: Date.now() });
    char.addEventListener("characteristicvaluechanged", (e) => {
      hr.bpm = parseHeartRate(e.target.value);
      if (hr.bpm > 20 && hr.bpm < 250) hr.samples.push(hr.bpm);
      document.querySelectorAll(".dev-bpm").forEach((el) => (el.textContent = String(hr.bpm)));
    });
    await char.startNotifications();
    dev.addEventListener("gattserverdisconnected", () => { toast("Heart-rate monitor disconnected"); hr.dev = null; redraw(); });
    try { hr.battery = (await (await (await server.getPrimaryService("battery_service")).getCharacteristic("battery_level")).readValue()).getUint8(0); } catch {}
    redraw();
  } catch (e) { if (e.name !== "NotFoundError") fail(e); }
}
async function stopHeartRate(log, redraw) {
  const s = hr.samples, mins = (Date.now() - hr.started) / 60000;
  try { await hr.char?.stopNotifications(); } catch {}
  try { hr.dev?.gatt.disconnect(); } catch {}
  hr.dev = null;
  if (log && s.length > 5 && mins >= 1) {
    const avg = Math.round(s.reduce((a, b) => a + b, 0) / s.length), max = Math.max(...s);
    await addItem("exercise", { type: "Heart-rate session", cat: "other", hr: avg, hr_max: max, minutes: Math.round(mins), day: dayKey(), note: `Average ${avg} bpm, max ${max} bpm (Bluetooth monitor)` }).catch(fail);
    toast("Logged to Exercise");
  }
  redraw();
}

// ── any device: battery and services ──
const NAMES = { battery_service: "Battery", heart_rate: "Heart rate", device_information: "Device info", cycling_speed_and_cadence: "Cycling speed & cadence",
  running_speed_and_cadence: "Running speed & cadence", fitness_machine: "Fitness machine", weight_scale: "Weight scale", health_thermometer: "Thermometer", generic_access: "Generic access" };
async function inspectDevice(out) {
  try {
    const dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: Object.keys(NAMES) });
    out.replaceChildren(h("p", `Connecting to ${dev.name || "device"}…`));
    const server = await dev.gatt.connect();
    const rows = [h("b", dev.name || "Unnamed device")];
    try { rows.push(h("p", `🔋 Battery ${(await (await (await server.getPrimaryService("battery_service")).getCharacteristic("battery_level")).readValue()).getUint8(0)}%`)); } catch {}
    try {
      const info = await server.getPrimaryService("device_information"), dec = new TextDecoder();
      for (const [c, label] of [["manufacturer_name_string", "Maker"], ["model_number_string", "Model"], ["firmware_revision_string", "Firmware"]]) {
        try { rows.push(h("p", `${label}: ${dec.decode(await (await info.getCharacteristic(c)).readValue())}`)); } catch {}
      }
    } catch {}
    try { const svcs = await server.getPrimaryServices(); rows.push(h("small.muted", `Services: ${svcs.map((s) => NAMES[Object.keys(NAMES).find((k) => BluetoothUUID.getService(k) === s.uuid)] || s.uuid.slice(4, 8)).join(", ")}`)); } catch {}
    out.replaceChildren(...rows, button("Disconnect", () => { dev.gatt.disconnect(); out.replaceChildren(); }, { icon: "close" }));
  } catch (e) { if (e.name !== "NotFoundError") fail(e); }
}

// ── remote shutter ──
const cam = { stream: null, video: null, stage: null, facing: "environment", mode: "photo", countdown: 0, burst: 1, busy: false,
  voice: null, pad: 0, padDown: false, onKey: null, overlay: null, remote: null, rec: null, recAt: 0, recTick: 0, recStop: 0 };
const MAX_REC_MS = 3 * 60 * 1000;   // a recording stops by itself after 3 minutes
let pending = null;   // a request that arrived while the camera was closed: answered once it opens
function camOpen() { return !!cam.stream; }
async function startCamera(stage) {
  await stopCamera();
  cam.stage = stage;
  const video = { facingMode: cam.facing, width: { ideal: 1920 } };
  try {
    cam.stream = await navigator.mediaDevices.getUserMedia({ video, audio: cam.mode === "video" })
      .catch((e) => (cam.mode === "video" && e.name !== "NotAllowedError" ? navigator.mediaDevices.getUserMedia({ video, audio: false }) : Promise.reject(e)));
  } catch (e) { stage.replaceChildren(); return fail(new Error(e.name === "NotAllowedError" ? "Allow the camera (and the microphone, for video) to use the remote shutter" : "Couldn't open the camera")); }
  if (!stage.isConnected) { stopCamera(); return; }   // you left while it was opening
  cam.video = h("video.dev-cam", { autoplay: true, playsinline: true, muted: true });
  cam.video.srcObject = cam.stream;
  cam.overlay = h("div.dev-count", { hidden: true });
  stage.replaceChildren(cam.video, cam.overlay);
  cam.onKey = (e) => { if (SHUTTER_KEYS.has(e.key) && !e.repeat && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) { e.preventDefault(); shoot(); } };
  document.addEventListener("keydown", cam.onKey);
  const poll = () => {   // gamepads (and controllers paired over Bluetooth): any button
    if (!cam.stream) return;
    if (!stage.isConnected) { stopCamera(); return; }
    const down = [...(navigator.getGamepads?.() || [])].some((g) => g?.buttons.some((b) => b.pressed));
    if (down && !cam.padDown) shoot();
    cam.padDown = down;
    cam.pad = requestAnimationFrame(poll);
  };
  cam.pad = requestAnimationFrame(poll);
  if (pending) { const m = pending; pending = null; answer(m); }
}
async function stopCamera() {
  if (cam.rec) await stopRecording();   // a recording in progress is saved, not lost
  cam.stream?.getTracks().forEach((t) => t.stop());
  cam.stream = null;
  if (cam.onKey) document.removeEventListener("keydown", cam.onKey);
  cam.onKey = null;
  cancelAnimationFrame(cam.pad);
  stopVoice();
}
function startVoice(btn) {
  const R = SpeechRec();
  if (!R) return toast("Voice trigger isn't supported in this browser");
  const rec = new R();
  rec.continuous = true; rec.interimResults = true; rec.lang = navigator.language || "en-US";
  let last = 0;
  rec.onresult = (e) => {
    const t = [...e.results].slice(e.resultIndex).map((r) => r[0].transcript).join(" ");
    if (SAYS_CHEESE.test(t) && Date.now() - last > 2500) { last = Date.now(); shoot(); }
  };
  rec.onend = () => { if (cam.voice === rec && cam.stream) try { rec.start(); } catch {} };   // keep listening
  rec.onerror = (e) => { if (e.error === "not-allowed") { toast("Allow the microphone for the voice trigger"); stopVoice(); btn?.classList.remove("on"); } };
  cam.voice = rec;
  try { rec.start(); toast(cam.mode === "video" ? "Say “cheese” to start or stop recording" : "Say “cheese” to take a photo"); } catch { btn?.classList.remove("on"); }
}
function stopVoice() { const r = cam.voice; cam.voice = null; try { r?.stop(); } catch {} }

async function capture() {
  const v = cam.video;
  if (!v?.videoWidth) return;
  const c = document.createElement("canvas");
  c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext("2d").drawImage(v, 0, 0);
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.92));
  if (!blob) return;
  v.classList.add("flash"); setTimeout(() => v.classList.remove("flash"), 150);
  const file = new File([blob], `shutter-${Date.now()}.jpg`, { type: "image/jpeg" });
  await uploadPhoto(file, { caption: "Remote shutter", album: "Camera", priv: true });
}

// ── video ──
const recType = () => ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || "";
const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
function startRecording() {
  if (!window.MediaRecorder) return toast("This browser can't record video");
  const type = recType(), chunks = [];
  const rec = new MediaRecorder(cam.stream, type ? { mimeType: type } : undefined);
  rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
  rec.done = new Promise((ok) => { rec.onstop = () => ok(new Blob(chunks, { type: (rec.mimeType || type || "video/webm").split(";")[0] })); });
  rec.start(1000);
  cam.rec = rec; cam.recAt = Date.now();
  cam.overlay.hidden = false; cam.overlay.classList.add("rec");
  const tick = () => { cam.overlay.textContent = `● ${clock(Date.now() - cam.recAt)}`; };
  tick(); cam.recTick = setInterval(tick, 500);
  cam.recStop = setTimeout(() => stopRecording(), MAX_REC_MS);
  bus.emit("shutter:rec", true);
}
async function stopRecording() {
  const rec = cam.rec;
  if (!rec) return;
  cam.rec = null;
  clearInterval(cam.recTick); clearTimeout(cam.recStop);
  if (cam.overlay) { cam.overlay.hidden = true; cam.overlay.classList.remove("rec"); }
  bus.emit("shutter:rec", false);
  try { rec.state !== "inactive" && rec.stop(); } catch {}
  const blob = await rec.done;
  if (!blob.size) return toast("Nothing was recorded");
  const ext = blob.type.includes("mp4") ? "mp4" : "webm";
  toast("Saving the video…");
  try { await uploadPhoto(new File([blob], `shutter-${Date.now()}.${ext}`, { type: blob.type }), { caption: "Remote shutter", album: "Camera", priv: true }); toast("Video saved to Photos"); }
  catch (e) { fail(e); }
}

async function countdown() {
  for (let n = cam.countdown; n > 0; n--) { cam.overlay.hidden = false; cam.overlay.textContent = String(n); await new Promise((r) => setTimeout(r, 1000)); }
  cam.overlay.hidden = true;
}
/** The shutter: a photo (or a burst), or start / stop a video. */
async function shoot() {
  if (!camOpen() || cam.busy) return;
  if (cam.mode === "video" && cam.rec) return stopRecording();
  cam.busy = true;
  try {
    await countdown();
    if (!camOpen()) return;
    if (cam.mode === "video") { startRecording(); return; }
    for (let i = 0; i < cam.burst; i++) { await capture(); if (i < cam.burst - 1) await new Promise((r) => setTimeout(r, 350)); }
    toast(cam.burst > 1 ? `${cam.burst} photos saved to Photos` : "Saved to Photos");
  } catch (e) { fail(e); } finally { cam.busy = false; if (cam.overlay && !cam.rec) cam.overlay.hidden = true; }
}

// ── someone asks to use your camera: you allow each photo or video ──
async function answer(m) {
  const what = m.mode === "video" ? "record one video" : "take one photo";
  const ok = await confirmBox(`${m.name || "Someone"} wants to ${what} with your camera. Allow it?`, { ok: m.mode === "video" ? "Allow one video" : "Allow one photo" });
  if (ok && m.mode !== cam.mode) { cam.mode = m.mode === "video" ? "video" : "photo"; bus.emit("shutter:mode"); if (cam.stage) await startCamera(cam.stage); }
  api("/api/devices/shutter/consent", { method: "POST", body: { controller: m.from, allow: ok } }).catch(fail);
}
bus.on("ws:shutter", async (m) => {
  if (m.what === "ask") {
    if (camOpen()) return answer(m);
    // The camera isn't open: offer to open it, then ask.
    const go = await confirmBox(`${m.name || "Someone"} wants to ${m.mode === "video" ? "record a video" : "take a photo"} with your camera. Open the camera to answer?`, { ok: "Open camera" });
    if (!go) return api("/api/devices/shutter/consent", { method: "POST", body: { controller: m.from, allow: false } }).catch(() => {});
    pending = m; openTab = "shutter";
    if (location.hash.split("?")[0] === toolPath("devices") && redrawDevices) redrawDevices();
    else location.hash = toolPath("devices");
  } else if (m.what === "fire") shoot();
  else if (m.what === "ready" && cam.remote) cam.remote(m.from, m.mode);
  else if (m.what === "declined") toast("They didn't allow it this time");
});
let openTab = null, redrawDevices = null;

async function people() {
  const out = store.partner ? [{ id: store.partner.id, name: store.partner.display_name }] : [];
  try { for (const f of (await api("/api/social/friends")).friends || []) if (!out.some((x) => x.id === f.id)) out.push({ id: f.id, name: f.name }); } catch {}
  return out;
}

export async function devices(params, state, redraw) {
  redrawDevices = redraw;
  if (openTab) { state.tab = openTab; openTab = null; }
  const tab = state.tab || "bluetooth";
  const tabs = segmented([["bluetooth", "Bluetooth"], ["shutter", "Remote shutter"], ["remote", "Be the remote"]], tab, (k) => { state.tab = k; if (k !== "shutter") stopCamera(); redraw(); }, { label: "Devices" });
  const btNote = hasBT() ? null : banner({ icon: "alert", tone: "warn", text: isIOS()
    ? "iPhone and iPad (Safari, and every browser on iOS) don't support Web Bluetooth, so Meowfee can't connect Bluetooth devices there. Use Chrome or Edge on Android, Windows, macOS or ChromeOS. The remote shutter still works with keys, voice and your partner's phone."
    : "This browser doesn't support Web Bluetooth. Use Chrome or Edge (Android, Windows, macOS, ChromeOS), on https." });

  if (tab === "bluetooth") {
    const out = h("div");
    return h("div.dev-page", tabs, btNote,
      card({ title: "Heart-rate monitor or fitness band", icon: "heart" },
        hr.dev ? h("div.dev-hr", h("b.dev-bpm", hr.bpm == null ? "—" : String(hr.bpm)), h("span", "bpm"),
          h("small.muted", `${hr.dev.name || "Monitor"}${hr.battery != null ? ` · 🔋 ${hr.battery}%` : ""}`)) : h("p.muted", "Chest straps and bands that share heart rate over Bluetooth (most do in “broadcast” or “workout” mode)."),
        hr.dev ? h("div.row", button("Stop & log to Exercise", () => stopHeartRate(true, redraw), { icon: "check", kind: "" }), button("Disconnect", () => stopHeartRate(false, redraw), { icon: "close" }))
          : hasBT() ? button("Connect", () => connectHeartRate(redraw), { icon: "add", kind: "" }) : null),
      card({ title: "Any Bluetooth device", icon: "search" }, h("p.muted", "See a device's battery level, maker, model and what it supports."), hasBT() ? button("Choose a device", () => inspectDevice(out), { icon: "search" }) : null, out),
      h("p.muted", h("small", "Bluetooth keyboards, mice, headphones and game controllers pair in your phone's Bluetooth settings; then they work in Meowfee (try them with the remote shutter).")));
  }

  if (tab === "shutter") {
    const stage = h("div.dev-stage", h("p.muted", "Opening the camera…"));
    queueMicrotask(() => startCamera(stage));
    const voiceBtn = h("button.chip" + (cam.voice ? ".on" : ""), { type: "button", onclick: (e) => { if (cam.voice) { stopVoice(); e.currentTarget.classList.remove("on"); } else { e.currentTarget.classList.add("on"); startVoice(e.currentTarget); } } }, "🗣️ Say “cheese”");
    const shutterBtn = h("button.btn.dev-shoot", { type: "button", onclick: () => shoot() });
    const paintShutter = () => { shutterBtn.textContent = cam.mode === "video" ? (cam.rec ? "⏹ Stop recording" : "⏺ Start recording") : "📸 Take photo"; shutterBtn.classList.toggle("rec", !!cam.rec); };
    paintShutter();
    const offs = [bus.on("shutter:rec", paintShutter), bus.on("shutter:mode", () => redraw())];
    const unhook = setInterval(() => { if (!stage.isConnected) { offs.forEach((f) => f?.()); clearInterval(unhook); } }, 2000);
    const photoOnly = cam.mode === "photo" ? segmented([["1", "1 photo"], ["3", "Burst 3"], ["5", "Burst 5"]], String(cam.burst), (k) => { cam.burst = Number(k); }, { label: "Burst", small: true }) : null;
    return h("div.dev-page", tabs,
      segmented([["photo", "📷 Photo"], ["video", "🎥 Video"]], cam.mode, async (k) => { if (cam.rec) await stopRecording(); cam.mode = k; redraw(); }, { label: "Photo or video" }),
      stage,
      h("div.row.wrap", shutterBtn,
        button("Flip", async () => { if (cam.rec) await stopRecording(); cam.facing = cam.facing === "user" ? "environment" : "user"; startCamera(stage); }, { icon: "refresh" }),
        SpeechRec() ? voiceBtn : null),
      segmented([["0", "No timer"], ["3", "3 s"], ["5", "5 s"], ["10", "10 s"]], String(cam.countdown), (k) => { cam.countdown = Number(k); }, { label: "Countdown", small: true }),
      photoOnly,
      card({ title: "Triggers", icon: "info" }, h("ul.dev-list",
        h("li", cam.mode === "video" ? "Each press starts or stops recording (up to 3 minutes)." : "Each press takes a photo (or a burst)."),
        h("li", "Bluetooth camera remotes and watch media buttons: most send volume-up or play/pause, which works when the browser passes the key on (Chrome on Android and desktop usually do; some phones keep volume keys for themselves)."),
        h("li", "Keyboard or presenter: Enter, Space, Page Up/Down or K."),
        h("li", "Game controllers: any button (Gamepad API)."),
        h("li", SpeechRec() ? "Voice: tap “Say cheese”, then say cheese, snap or shoot." : "Voice trigger isn't supported in this browser."),
        h("li", "Your partner or a friend: they open “Be the remote” and ask; you allow each photo or video here. If your camera is closed, Meowfee offers to open it."),
        h("li.muted", "Bluetooth HID remotes can't be read directly by web pages (browsers block it for safety); pair them in Bluetooth settings and they act as keys."))),
      h("p.muted", h("small", "Photos and videos are saved privately to Photos → Camera.")));
  }

  // be the remote for someone else's camera
  const list = await people();
  let mode = state.remoteMode || "photo";
  const status = h("p.muted", "Pick who it's for. They allow each photo or video on their phone (Meowfee offers to open their camera).");
  const fireBox = h("div");
  cam.remote = (from, m = "photo") => {
    const who = list.find((p) => p.id === from)?.name || "They";
    const press = async (btn, label) => {
      btn.disabled = true;
      try { const r = await api("/api/devices/shutter/fire", { method: "POST", body: { owner: from } }); return r; }
      catch (err) { fail(err); fireBox.replaceChildren(); status.textContent = "Ask again to try once more."; return null; }
      finally { btn.disabled = false; btn.textContent = label; }
    };
    if (m === "video") {
      status.textContent = `${who} allowed one video. Start within a minute.`;
      const b = h("button.btn.block.dev-fire", { type: "button" }, "⏺ Start recording");
      b.onclick = async () => {
        const r = await press(b, "⏹ Stop recording");
        if (!r) return;
        if (r.more) { status.textContent = `Recording on ${who}'s camera…`; b.onclick = async () => { if (await press(b, "")) { toast("Stopped. The video is saved on their phone."); fireBox.replaceChildren(); status.textContent = "Ask again for another video."; } }; }
      };
      fireBox.replaceChildren(b);
    } else {
      status.textContent = `${who} allowed one photo (for a minute).`;
      const b = h("button.btn.block.dev-fire", { type: "button" }, "📸 Take the photo");
      b.onclick = async () => { if (await press(b, "📸 Take the photo")) { toast("📸 Snap!"); fireBox.replaceChildren(); status.textContent = "Ask again for another photo."; } };
      fireBox.replaceChildren(b);
    }
  };
  return h("div.dev-page", tabs,
    card({ title: "Be the remote", icon: "camera" },
      segmented([["photo", "📷 Photo"], ["video", "🎥 Video"]], mode, (k) => { mode = state.remoteMode = k; redraw(); }, { label: "Photo or video" }),
      status,
      list.length ? h("div.chips", list.map((p) => h("button.chip", { type: "button", onclick: async () => {
        try { await api("/api/devices/shutter/ask", { method: "POST", body: { owner: p.id, mode } }); fireBox.replaceChildren(); status.textContent = `Asked ${p.name}. Waiting for them to allow it…`; } catch (e) { fail(e); }
      } }, `${mode === "video" ? "🎥" : "📷"} ${p.name}`))) : h("p", "Link with your partner or add friends to use this."),
      fireBox));
}
