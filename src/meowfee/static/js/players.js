// players — the media players Rooms and the chat media dock share: YouTube (its embed's
// postMessage API, no extra scripts), Spotify (its official iFrame API), SoundCloud (its
// Widget API) and direct video / audio files, all behind one small interface:
//   p = { el, play(), pause(), seek(s), time(), playing(), duration(), title(), destroy(), onUser(cb) }
// parseLink() works out what a pasted (or searched) link is; anything else is refused.
// Callers report playback with fx/sound.js mediaPlaying() so only one thing plays at a time.
import { h, toast } from "./core.js";
import { devicePrefs } from "./application/prefs.js";

/** Work out what a pasted link is. */
export function parseLink(raw) {
  const url = (raw || "").trim();
  let m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/|music\.youtube\.com\/watch\?(?:.*&)?v=)([\w-]{11})/);
  if (m) {
    const t = url.match(/[?&](?:t|start)=(\d+)/);
    return { kind: "youtube", id: m[1], url, start: t ? Number(t[1]) : 0 };
  }
  m = url.match(/open\.spotify\.com\/(?:intl-\w+\/)?(track|album|playlist|episode|show)\/([A-Za-z0-9]+)/);
  if (m) return { kind: "spotify", uri: `spotify:${m[1]}:${m[2]}`, type: m[1], url };
  m = url.match(/^https:\/\/(?:www\.|m\.)?soundcloud\.com\/([\w-]+\/(?:sets\/)?[\w-]+)\/?(?:[?#]\S*)?$/);
  if (m) return { kind: "soundcloud", url: `https://soundcloud.com/${m[1]}` };
  if (/^https:\/\/\S+\.(mp4|webm|ogg|mp3|m4a|wav)(\?\S*)?$/i.test(url)) return { kind: /\.(mp3|m4a|wav)/i.test(url) ? "audio" : "video", url };
  return null;
}

// ── players: a common little interface over each kind ───────────────────────
// p = { el, play(), pause(), seek(s), time(), playing(), duration(), destroy(), onUser(cb) }
// "Use my YouTube account": the player loads from youtube.com, so if you're signed in to
// YouTube in this browser it plays as you (Premium without ads, your history and likes).
// Otherwise the privacy-friendly youtube-nocookie.com player is used.
const YT_KEY = "meowfee.yt.account";
export const ytAccount = () => { try { return devicePrefs.getItem(YT_KEY) === "1"; } catch { return false; } };
export const setYtAccount = (on) => { try { devicePrefs.setItem(YT_KEY, on ? "1" : "0"); } catch {} };
export const YT_SIGNIN = "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F";
function youtubePlayer(src) {
  const origin = location.origin;
  const host = ytAccount() ? "https://www.youtube.com" : "https://www.youtube-nocookie.com";
  const iframe = h("iframe.watch-frame", {
    src: `${host}/embed/${src.id}?enablejsapi=1&playsinline=1&rel=0&modestbranding=1&start=${src.start || 0}&origin=${encodeURIComponent(origin)}`,
    allow: "autoplay; encrypted-media; picture-in-picture; fullscreen", allowfullscreen: true, title: "YouTube",
    referrerpolicy: "strict-origin-when-cross-origin",   // YouTube won't play embeds without knowing the site
  });
  let t = 0, at = performance.now(), state = -1, dur = 0, cb = () => {}, title = "";
  const cmd = (func, args = []) => iframe.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args, id: 1, channel: "widget" }), "*");
  const onMsg = (e) => {
    if (e.source !== iframe.contentWindow) return;
    let d; try { d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch { return; }
    const info = d?.info;
    if (d?.event === "onReady") cmd("addEventListener", ["onStateChange"]);
    if (info && typeof info === "object") {
      if (typeof info.currentTime === "number") { t = info.currentTime; at = performance.now(); }
      if (typeof info.duration === "number") dur = info.duration;
      if (info.videoData?.title) title = info.videoData.title;
      if (typeof info.playerState === "number" && info.playerState !== state) { state = info.playerState; cb("state"); }
    } else if (d?.event === "onStateChange" && typeof info === "number" && info !== state) { state = info; cb("state"); }
  };
  addEventListener("message", onMsg);
  iframe.addEventListener("load", () => { for (const d of [0, 500, 1500]) setTimeout(() => iframe.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), "*"), d); });
  return {
    el: iframe, play: () => cmd("playVideo"), pause: () => cmd("pauseVideo"), seek: (s) => cmd("seekTo", [s, true]),
    time: () => t + (state === 1 ? (performance.now() - at) / 1000 : 0), playing: () => state === 1 || state === 3, duration: () => dur, title: () => title,
    destroy: () => removeEventListener("message", onMsg), onUser: (f) => (cb = f),
  };
}

let spotifyApi = null;
function loadSpotify() {
  if (spotifyApi) return spotifyApi;
  spotifyApi = new Promise((ok, bad) => {
    window.onSpotifyIframeApiReady = (api) => ok(api);
    const s = document.createElement("script"); s.src = "https://open.spotify.com/embed/iframe-api/v1"; s.async = true;
    s.onerror = () => { spotifyApi = null; bad(new Error("Spotify didn't load")); };
    document.head.append(s);
  });
  return spotifyApi;
}
function spotifyPlayer(src) {
  const box = h("div.watch-spotify", h("div"));
  let ctrl = null, pos = 0, at = performance.now(), paused = true, dur = 0, cb = () => {};
  const tall = src.type !== "track" && src.type !== "episode";
  loadSpotify().then((api) => api.createController(box.firstChild, { uri: src.uri, width: "100%", height: tall ? 380 : 152 }, (c) => {
    ctrl = c;
    c.addListener("playback_update", (e) => {
      const d = e.data || {};
      const wasPaused = paused;
      pos = (d.position || 0) / 1000; at = performance.now(); dur = (d.duration || 0) / 1000; paused = !!d.isPaused;
      if (wasPaused !== paused) cb("state");
    });
  })).catch((e) => box.replaceChildren(h("p.muted", e.message)));
  return {
    el: box, play: () => ctrl?.resume(), pause: () => ctrl?.pause(), seek: (s) => ctrl?.seek(s),
    time: () => pos + (paused ? 0 : (performance.now() - at) / 1000), playing: () => !paused, duration: () => dur, title: () => "",
    destroy: () => { try { ctrl?.destroy(); } catch {} }, onUser: (f) => (cb = f),
  };
}
function filePlayer(src) {
  const el = h(src.kind === "audio" ? "audio.watch-audio" : "video.watch-frame", { src: src.url, controls: true, playsinline: true, preload: "metadata" });
  let cb = () => {};
  for (const ev of ["play", "pause", "seeked"]) el.addEventListener(ev, () => cb(ev === "seeked" ? "seek" : "state"));
  return {
    el, play: () => el.play().catch(() => toast("Tap play to start")), pause: () => el.pause(), seek: (s) => { el.currentTime = s; },
    time: () => el.currentTime, playing: () => !el.paused, duration: () => el.duration || 0, title: () => decodeURIComponent(src.url.split("/").pop().split("?")[0]),
    destroy: () => el.pause(), onUser: (f) => (cb = f),
  };
}

// SoundCloud: its official Widget API (w.soundcloud.com/player/api.js) drives the embed.
let scApi = null;
function loadSoundCloud() {
  if (window.SC?.Widget) return Promise.resolve(window.SC);
  if (scApi) return scApi;
  scApi = new Promise((ok, bad) => {
    const s = document.createElement("script"); s.src = "https://w.soundcloud.com/player/api.js"; s.async = true;
    s.onload = () => (window.SC?.Widget ? ok(window.SC) : bad(new Error("SoundCloud didn't load")));
    s.onerror = () => { scApi = null; bad(new Error("SoundCloud didn't load")); };
    document.head.append(s);
  });
  return scApi;
}
function soundcloudPlayer(src) {
  const iframe = h("iframe.watch-frame", {
    src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(src.url)}&auto_play=false&visual=true&show_comments=false&hide_related=true&show_teaser=false`,
    allow: "autoplay; encrypted-media", title: "SoundCloud", scrolling: "no",
  });
  const box = h("div.watch-sc", iframe);
  let w = null, pos = 0, at = performance.now(), paused = true, dur = 0, cb = () => {}, title = "";
  const set = (p) => { if (typeof p === "number") { pos = p / 1000; at = performance.now(); } };
  loadSoundCloud().then((SC) => {
    w = SC.Widget(iframe);
    const E = SC.Widget.Events;
    w.bind(E.READY, () => { w.getDuration((d) => { dur = (d || 0) / 1000; }); w.getCurrentSound((s) => { title = s?.title || ""; }); });
    w.bind(E.PLAY, (e) => { set(e?.currentPosition); if (paused) { paused = false; cb("state"); } });
    w.bind(E.PAUSE, (e) => { set(e?.currentPosition); if (!paused) { paused = true; cb("state"); } });
    w.bind(E.FINISH, () => { paused = true; cb("state"); });
    w.bind(E.PLAY_PROGRESS, (e) => set(e?.currentPosition));
    w.bind(E.SEEK, (e) => { set(e?.currentPosition); cb("seek"); });
  }).catch((e) => box.replaceChildren(h("p.muted", e.message)));
  return {
    el: box, play: () => w?.play(), pause: () => w?.pause(), seek: (s) => w?.seekTo(Math.max(0, s) * 1000),
    time: () => pos + (paused ? 0 : (performance.now() - at) / 1000), playing: () => !paused, duration: () => dur, title: () => title,
    destroy: () => { try { w?.pause(); } catch {} w = null; cb = () => {}; }, onUser: (f) => (cb = f),
  };
}
export const makePlayer = (src) => (src.kind === "youtube" ? youtubePlayer(src) : src.kind === "spotify" ? spotifyPlayer(src)
  : src.kind === "soundcloud" ? soundcloudPlayer(src) : filePlayer(src));

/** A chip to switch YouTube between your own account and the private player. */
export function ytChip(onChange) {
  const b = h("button.chip" + (ytAccount() ? ".on" : ""), { type: "button", title: "Play YouTube as your signed-in YouTube account (Premium, history) instead of the private player" });
  const paint = () => { b.textContent = ytAccount() ? "✓ My YouTube account" : "▶ Use my YouTube account"; b.classList.toggle("on", ytAccount()); };
  b.addEventListener("click", () => {
    setYtAccount(!ytAccount()); paint(); onChange?.();
    if (ytAccount()) toast("YouTube now plays as your account. Not signed in? Sign in to YouTube in this browser first.", { ms: 6000, action: { label: "Sign in", fn: () => open(YT_SIGNIN, "_blank", "noopener") } });
  });
  paint();
  return b;
}
