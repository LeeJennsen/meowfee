// app/devices — which camera, microphone and speaker calls use (per device).
import { h, toast, fail } from "../core.js";
import { devicePrefs as prefStore } from "../application/prefs.js";

const KEY = "meowfee.devices";
export function devicePrefs() { try { return JSON.parse(prefStore.getItem(KEY)) || {}; } catch { return {}; } }
function save(p) { try { prefStore.setItem(KEY, JSON.stringify(p)); } catch {} }
export const canPickSpeaker = typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;

/** getUserMedia constraints with your chosen devices ("ideal": falls back if one is unplugged). */
export function mediaConstraints(video, facing = "user") {
  const p = devicePrefs();
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(p.mic ? { deviceId: { ideal: p.mic } } : {}) };
  const cam = p.camera ? { deviceId: { ideal: p.camera } } : { facingMode: facing };
  return { audio, video: video ? { ...cam, width: { ideal: 1280 }, height: { ideal: 720 } } : false };
}
/** Play call audio on the chosen speaker, where the browser allows it. */
export async function useSpeaker(el) {
  const id = devicePrefs().speaker;
  if (id && canPickSpeaker) { try { await el.setSinkId(id); } catch {} }
}

// Settings card
export function devicesCard() {
  const box = h("div.stack");
  async function fill(ask) {
    if (!navigator.mediaDevices?.enumerateDevices) { box.replaceChildren(h("small.muted", "This browser can't list devices.")); return; }
    if (ask) {  // device names only show after camera/mic permission
      try { const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: true }).catch(() => navigator.mediaDevices.getUserMedia({ audio: true })); s.getTracks().forEach((t) => t.stop()); }
      catch (e) { fail(e); }
    }
    const all = await navigator.mediaDevices.enumerateDevices();
    const p = devicePrefs(), named = all.some((d) => d.label);
    const pick = (kind, key, label) => {
      const list = all.filter((d) => d.kind === kind);
      const sel = h("select", { "aria-label": label },
        h("option", { value: "" }, "Default"),
        list.map((d, i) => h("option", { value: d.deviceId, selected: p[key] === d.deviceId }, d.label || `${label} ${i + 1}`)));
      sel.addEventListener("change", () => { save({ ...devicePrefs(), [key]: sel.value || undefined }); toast(`${label} saved`); });
      return h("label.field", h("span", label), sel);
    };
    box.replaceChildren(
      pick("videoinput", "camera", "Camera"),
      pick("audioinput", "mic", "Microphone"),
      canPickSpeaker ? pick("audiooutput", "speaker", "Speaker") : h("small.muted", "This browser picks the speaker itself (phones do); use your phone's audio menu during a call."),
      h("div.row.wrap",
        named ? null : h("button.btn.small", { onclick: () => fill(true) }, "Show device names"),
        h("button.btn.small.ghost", { onclick: testSpeaker }, "🔊 Test speaker")));
  }
  fill(false);
  return h("div.card", h("h3", "🎧 Calls: camera, microphone, speaker"), h("p.muted", h("small", "Saved on this device. If one is unplugged, calls use the default.")), box);
}

async function testSpeaker() {
  try {
    const ctx = new AudioContext(), dest = ctx.createMediaStreamDestination(), o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 660; g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.9);
    o.connect(g).connect(dest); o.start(); o.stop(ctx.currentTime + 1);
    const a = new Audio(); a.srcObject = dest.stream; await useSpeaker(a); await a.play();
    setTimeout(() => ctx.close(), 1200);
  } catch (e) { fail(e); }
}
