// chat/compose — the composer pieces shared by every chat (your partner, your notes and
// your friends): the 📎 grid, sending photos & videos (caption, view once, HD, doodle),
// voice notes (pause, review), "send with effect", your location and dictation.
import { h, toast, fail, sheet, lazy } from "../core.js";
import { plainIcon } from "../ui/primitives/icons.js";
import { startRecording, voicePlayer, waveform } from "./voice.js";
import { clock } from "./format.js";
// The photo editor (doodles, stickers, edit photo) loads the first time it's opened.
const openEditor = lazy(new URL("./editor.js", import.meta.url), "openEditor");
import { EFFECTS, playEffect } from "./effects.js";
import { setInCall } from "../fx/sound.js";

export const SEND_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z"/></svg>';
export const MIC_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg>';
/** A button showing one of the drawn icons above (they follow the theme's colours). */
export function svgBtn(cls, label, title, svg, onclick) {
  const b = h(cls, { type: "button", "aria-label": label, title });
  b.innerHTML = svg;
  if (onclick) b.addEventListener("click", onclick);
  return b;
}

/** The 📎 sheet: items are [[iconKey, emoji], label, fn] (null to leave one out). */
export function attachSheet(items) {
  sheet(null, (close) => h("div.attach-grid", items.filter(Boolean).map(([[key, emoji], label, fn]) =>
    // icons follow the icon style in Settings (drawn, or the classic emoji)
    h("button.attach-item", { type: "button", onclick: () => { close(); fn(); } }, h("span", plainIcon(key, emoji)), label))));
}

/** "Send with effect" (and Send later, where the chat has it). */
export function effectsSheet({ onPick, onLater = null, note = "Effects play full-screen for everyone in the chat." }) {
  navigator.vibrate?.(15);
  sheet("Send options", (close) => h("div.stack",
    onLater ? h("button.btn.ghost.block", { type: "button", onclick: () => { close(); onLater(); } }, "🕓 Send later") : null,
    h("h3", "✨ Send with effect"),
    h("div.fx-grid", EFFECTS.map((fx) => h("button.fx-pick", { type: "button", onclick: () => { close(); playEffect(fx.id); onPick(fx.id); } }, h("span", fx.icon), h("small", fx.label)))),
    h("small.muted", note)));
}

/** Your current location, sent as a 📍 message. */
export function shareLocation(send) {
  if (!navigator.geolocation) return toast("Location isn't available here");
  toast("Getting your location…");
  navigator.geolocation.getCurrentPosition((pos) => send({ kind: "location", body: "📍 Current location", meta: { lat: pos.coords.latitude, lng: pos.coords.longitude } }),
    () => toast("Couldn't get your location"), { enableHighAccuracy: true, timeout: 15000 });
}

// ── dictation (speech to text, where the browser supports it) ──
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canDictate = !!Speech;
export function dictate(input, onChange) {
  if (!Speech) return;
  const r = new Speech();
  r.lang = navigator.language || "en-US"; r.interimResults = true; r.continuous = false;
  const base = input.value ? input.value.replace(/\s*$/, " ") : "";
  toast("🗣️ Listening… speak now");
  r.onresult = (e) => { input.value = base + [...e.results].map((x) => x[0].transcript).join(""); onChange?.(); };
  r.onerror = (e) => toast(e.error === "not-allowed" ? "Allow the microphone to dictate" : "Didn't catch that");
  r.onend = () => input.focus();
  r.start();
}

/**
 * Photos and videos about to be sent: thumbnails (photos can be drawn on), a caption,
 * view once and HD. go(list, { caption, once, hd }) sends them; edited photos are
 * marked `file.edited`.
 */
export function mediaSendSheet(visual, { once = false, hd = false } = {}, go) {
  sheet(`Send ${visual.length} ${visual.length > 1 ? "items" : visual[0].type.startsWith("video") ? "video" : "photo"}`, (close) => {
    const cap = h("input", { placeholder: "Add a caption…", maxlength: 1000 });
    const onceBox = h("input", { type: "checkbox", checked: once });
    const hdBox = h("input", { type: "checkbox", checked: hd });
    const list = [...visual];
    const thumbs = h("div.send-thumbs");
    const paintThumbs = () => thumbs.replaceChildren(...list.slice(0, 12).map((f, i) => f.type.startsWith("video") ? h("div.vthumb", plainIcon("video", "🎥"), h("small", f.name))
      : h("div.thumb-edit", h("img", { src: URL.createObjectURL(f), alt: "" }),
        f.type !== "image/gif" ? h("button.icon-btn", { type: "button", "aria-label": "Draw on this photo", title: "Draw / add text", onclick: async () => {
          const out = await openEditor({ image: f, title: "Edit photo" });
          if (out) { list[i] = new File([out], (f.name || "photo").replace(/\.\w+$/, "") + (out.type === "image/png" ? ".png" : ".jpg"), { type: out.type }); list[i].edited = true; paintThumbs(); }
        } }, plainIcon("draw", "🎨")) : null)));
    paintThumbs();
    return h("div.stack", thumbs, cap,
      h("label.row", onceBox, h("span", "① View once (they can open it one time)")),
      h("label.row", hdBox, h("span", "HD quality (bigger file)")),
      list.length > 1 ? h("small.muted", "Sent together as an album.") : null,
      h("button.btn.block", { type: "button", onclick: () => { close(); go(list, { caption: cap.value.trim(), once: onceBox.checked, hd: hdBox.checked }); } }, "Send"));
  });
}

/**
 * Record a voice note in place of the composer: pause / resume, stop to review, delete or
 * send. onSend(blob, duration, peaks); onTick(secs) while recording (e.g. "recording…").
 */
export async function recordVoice(composer, { onSend, onTick, maxSecs = 15 * 60 }) {
  let rec;
  const time = h("b.rec-time", "0:00"), live = h("div.rec-wave");
  setInCall(true);   // music and sounds off while recording, so they aren't in the note
  try {
    rec = await startRecording((secs, levels) => {
      time.textContent = clock(secs);
      live.replaceChildren(waveform(levels.slice(-40).map((v) => Math.max(6, v)), 1));
      onTick?.(secs);
      if (secs > maxSecs) done(true);
    });
  } catch (e) { setInCall(false); return fail(e.name === "NotAllowedError" ? new Error("Allow the microphone to record voice messages") : e); }
  const dot = h("span.rec-dot");
  const pauseBtn = h("button.icon-btn", { type: "button", "aria-label": "Pause recording", onclick: () => {
    if (rec.paused) { rec.resume(); pauseBtn.textContent = "⏸"; pauseBtn.setAttribute("aria-label", "Pause recording"); dot.classList.remove("paused"); }
    else { rec.pause(); pauseBtn.textContent = "⏺"; pauseBtn.setAttribute("aria-label", "Resume recording"); dot.classList.add("paused"); }
  } }, "⏸");
  const sendBtn = (fn) => svgBtn("button.send-btn.voice-send", "Send voice message", "Send voice message", SEND_SVG, fn);
  const bar = h("div.recording", h("button.icon-btn", { type: "button", "aria-label": "Delete recording", onclick: () => done(false) }, "🗑"), dot, time, live, pauseBtn,
    h("button.icon-btn", { type: "button", "aria-label": "Stop and review", title: "Review before sending", onclick: () => review() }, "⏹"),
    sendBtn(() => done(true)));
  composer.replaceWith(bar);
  let finished = false;
  async function review() {
    if (finished) return;
    finished = true;
    const { blob, duration, peaks } = await rec.stop();
    setInCall(false);
    if (duration < 0.7) { bar.replaceWith(composer); return toast("Hold on a little longer to record"); }
    const url = URL.createObjectURL(blob);
    const player = voicePlayer({ id: 0, meta: { duration, peaks } }, { mine: true, getSrc: async () => url });
    const box = h("div.recording.review", h("button.icon-btn", { type: "button", "aria-label": "Delete recording", onclick: () => { URL.revokeObjectURL(url); box.replaceWith(composer); } }, "🗑"), player,
      sendBtn(() => { box.replaceWith(composer); onSend(blob, duration, peaks); }));
    bar.replaceWith(box);
  }
  async function done(sendIt) {
    if (finished) return;
    finished = true;
    bar.replaceWith(composer);
    if (!sendIt) { rec.cancel(); setInCall(false); return; }
    const { blob, duration, peaks } = await rec.stop();
    setInCall(false);
    if (duration < 0.7) return toast("Hold on a little longer to record");
    onSend(blob, duration, peaks);
  }
}
/** A recorded voice note as a file to upload. */
export const voiceFile = (blob) => new File([blob], `voice.${blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm"}`, { type: blob.type });
