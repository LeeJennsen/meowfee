// app/mediadock — a little player for chat media (videos, voice notes, audio files,
// YouTube / Spotify / SoundCloud links): play/pause, loop, and "keep playing" so it carries on
// after you leave the chat, until it ends. Background music fades while it plays.
import { h, toast } from "../core.js";
import { parseLink, makePlayer } from "../players.js";
import { mediaPlaying } from "../fx/sound.js";
import { devicePrefs } from "../application/prefs.js";

const KEY = "meowfee.media";
const prefs = () => { try { return { keep: false, loop: false, ...(JSON.parse(devicePrefs.getItem(KEY)) || {}) }; } catch { return { keep: false, loop: false }; } };
export const mediaPrefs = prefs;
export function setMediaPrefs(p) { try { devicePrefs.setItem(KEY, JSON.stringify({ ...prefs(), ...p })); } catch {} }

let dock = null, cur = null;   // cur: { el?, player?, title, kind, pinned, home? }

function ensureDock() {
  if (dock) return dock;
  dock = h("div.media-dock.hidden", { role: "region", "aria-label": "Now playing" });
  document.body.append(dock);
  return dock;
}
const isPlaying = () => (cur?.el ? !cur.el.paused : cur?.player?.playing());
function paint() {
  const d = ensureDock();
  if (!cur) { d.classList.add("hidden"); d.replaceChildren(); return; }
  d.classList.remove("hidden");
  const loop = cur.el ? cur.el.loop : !!cur.loop;
  const stage = cur.pinned && (cur.kind === "video" || cur.player) ? h("div.md-stage") : null;
  if (stage) stage.append(cur.player ? cur.player.el : cur.el);
  d.replaceChildren(
    stage,
    h("div.md-bar",
      h("button.md-btn", { "aria-label": isPlaying() ? "Pause" : "Play", onclick: toggle }, isPlaying() ? "⏸" : "▶"),
      h("div.md-title", h("b", cur.title || "Playing"), h("small", cur.pinned ? "Keeps playing when you leave chat" : "From chat")),
      h("button.md-btn" + (loop ? ".on" : ""), { "aria-label": "Loop", title: "Loop", onclick: () => setLoop(!loop) }, "🔁"),
      h("button.md-btn" + (cur.pinned ? ".on" : ""), { "aria-label": "Keep playing in the background", title: "Keep playing when I leave chat", onclick: () => pin(!cur.pinned) }, "📌"),
      h("button.md-btn", { "aria-label": "Stop", title: "Stop", onclick: stop }, "✕")));
}
function toggle() {
  if (cur?.el) cur.el.paused ? cur.el.play().catch(() => {}) : cur.el.pause();
  else if (cur?.player) cur.player.playing() ? cur.player.pause() : cur.player.play();
  setTimeout(paint, 150);
}
function setLoop(on) {
  if (!cur) return;
  if (cur.el) cur.el.loop = on; else cur.loop = on;
  toast(on ? "🔁 Looping" : "Loop off");
  paint();
}
function pin(on) {
  if (!cur) return;
  cur.pinned = on;
  if (on && cur.el && cur.el.isConnected && cur.kind !== "audio") cur.home = { parent: cur.el.parentNode, next: cur.el.nextSibling };
  if (on) toast("📌 It'll keep playing after you leave the chat, until it ends");
  paint();
}
function stop() {
  if (cur?.el) { cur.el.pause(); if (cur.home?.parent?.isConnected) cur.home.parent.insertBefore(cur.el, cur.home.next); }
  if (cur?.player) { cur.player.pause(); cur.player.destroy(); mediaPlaying("dock", false); }
  cur = null; paint();
}

/** Start tracking a chat media element that just began playing. */
export function track(el) {
  if (cur?.el === el) return paint();
  if (cur?.player) stop();
  const kind = el.tagName === "VIDEO" ? "video" : "audio";
  cur = { el, kind, title: el.dataset.title || (kind === "video" ? "Video from chat" : "Audio from chat"), pinned: prefs().keep };
  if (prefs().loop) el.loop = true;
  el.addEventListener("ended", () => { if (cur?.el === el && !el.loop) { cur = null; paint(); } }, { once: true });
  el.addEventListener("pause", () => cur?.el === el && paint());
  el.addEventListener("play", () => cur?.el === el && paint());
  paint();
}

/** Play a YouTube / Spotify / audio link from chat in the dock. */
export function playLink(url, title = "") {
  const src = parseLink(url);
  if (!src) return false;
  if (cur) stop();
  const player = makePlayer(src);
  cur = { player, kind: src.kind, title: title || (src.kind === "spotify" ? "Spotify" : src.kind === "youtube" ? "YouTube" : src.kind === "soundcloud" ? "SoundCloud" : "Media"), pinned: true, loop: prefs().loop };
  player.onUser(() => {
    mediaPlaying("dock", player.playing(), player);
    // YouTube says "ended" as state 0: loop by starting again
    if (cur?.player === player && cur.loop && !player.playing() && player.duration() && player.time() >= player.duration() - 1) { player.seek(0); player.play(); }
    paint();
  });
  paint();
  setTimeout(() => player.play(), 1200);
  return true;
}

// Chat media that starts playing goes to the dock (voice notes play from Audio
// objects outside the page, so they're marked with data-chat when created).
export function initMediaDock() {
  document.addEventListener("play", (e) => {
    const el = e.target;
    if (!(el instanceof HTMLMediaElement) || el.muted) return;
    if (el.closest?.(".chat, .media-dock") || el.dataset.chat) track(el);
  }, true);
  // Leaving chat: pinned media carries on in the dock; the rest stops.
  addEventListener("hashchange", () => {
    if (!cur?.el) return;
    if (cur.pinned) { if (cur.kind !== "audio" && !dock.contains(cur.el)) paint(); }
    else if (!location.hash.startsWith("#/chat")) { cur.el.pause(); cur = null; paint(); }
  }, true);
}
export function trackChatAudio(audio, title) { audio.dataset.chat = "1"; if (title) audio.dataset.title = title; }
