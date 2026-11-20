// watch — watch videos and listen to music together, in sync.
// Paste a YouTube / YouTube Music, Spotify or a direct video/audio link; it loads
// for both of you, and play, pause and seeking follow whoever touched it last.
// YouTube is driven through its embed's postMessage API (no extra scripts);
// Spotify through its official iFrame API. Messages travel over the Meowfee socket.
import { h, store, bus, send, toast, sheet } from "./core.js";
import { currentRoute } from "./app.js";
import { burstAt } from "./fx/particles.js";
import { mediaPlaying } from "./fx/sound.js";
import { startCall } from "./chat/calls.js";
import { single } from "./app/solo.js";

const RECENT_KEY = "meowfee.watch.recent";
const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); } catch { return []; } };
function remember(src) {
  const list = [src, ...recent().filter((x) => x.url !== src.url)].slice(0, 12);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch {}
}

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
  if (/^https:\/\/\S+\.(mp4|webm|ogg|mp3|m4a|wav)(\?\S*)?$/i.test(url)) return { kind: /\.(mp3|m4a|wav)/i.test(url) ? "audio" : "video", url };
  return null;
}

// ── players: a common little interface over each kind ───────────────────────
// p = { el, play(), pause(), seek(s), time(), playing(), duration(), destroy(), onUser(cb) }
// "Use my YouTube account": the player loads from youtube.com, so if you're signed in to
// YouTube in this browser it plays as you (Premium without ads, your history and likes).
// Otherwise the privacy-friendly youtube-nocookie.com player is used.
const YT_KEY = "meowfee.yt.account";
export const ytAccount = () => { try { return localStorage.getItem(YT_KEY) === "1"; } catch { return false; } };
export const setYtAccount = (on) => { try { localStorage.setItem(YT_KEY, on ? "1" : "0"); } catch {} };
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
export const makePlayer = (src) => (src.kind === "youtube" ? youtubePlayer(src) : src.kind === "spotify" ? spotifyPlayer(src) : filePlayer(src));

// ── shared session (one per couple, lives while Meowfee is open) ────────────────
const S = { src: null, player: null, quietUntil: 0, partnerHere: false, lastSent: 0 };
const wsend = (m) => { if (!single()) send({ t: "watch", ...m }); };   // on your own it just plays here
const quiet = (ms = 1200) => (S.quietUntil = Date.now() + ms);   // don't echo changes we were told to make

function broadcastState() {
  if (!S.player || Date.now() < S.quietUntil) return;
  wsend({ type: "state", playing: S.player.playing(), pos: S.player.time(), sent: Date.now() });
}
function applyState(m) {
  const p = S.player; if (!p) return;
  const lag = Math.max(0, Math.min(5, (Date.now() - (m.sent || Date.now())) / 1000));
  const target = m.pos + (m.playing ? lag : 0);
  quiet();
  if (Math.abs(p.time() - target) > 1.2) p.seek(target);
  if (m.playing && !p.playing()) p.play();
  if (!m.playing && p.playing()) p.pause();
}
function load(src, { tell = true, view = null } = {}) {
  S.player?.destroy(); mediaPlaying("watch", false);
  S.src = src; S.player = makePlayer(src);
  S.player.onUser(() => { mediaPlaying("watch", S.player.playing(), S.player); broadcastState(); });
  remember(src);
  if (tell) wsend({ type: "load", src, by: store.me.id });
  bus.emit("watch:changed");
  return S.player;
}

// Drift check: while playing, the one who acted last nudges the other every few seconds.
setInterval(() => {
  if (!S.player || !S.partnerHere || !S.player.playing() || Date.now() < S.quietUntil) return;
  wsend({ type: "tick", playing: true, pos: S.player.time(), sent: Date.now() });
}, 6000);

bus.on("ws:watch", (m) => {
  if (m.type === "hello") { S.partnerHere = true; wsend({ type: "here", src: S.src, playing: S.player?.playing() || false, pos: S.player?.time() || 0, sent: Date.now() }); bus.emit("watch:changed"); return; }
  if (m.type === "here") { S.partnerHere = true; m.src = m.src ? parseLink(m.src.url) : null; if (m.src && (!S.src || S.src.url !== m.src.url)) { load(m.src, { tell: false }); setTimeout(() => applyState(m), 1500); } bus.emit("watch:changed"); return; }
  if (m.type === "bye") { S.partnerHere = false; bus.emit("watch:changed"); return; }
  if (m.type === "react") { bus.emit("watch:react", m.emoji); return; }
  if (m.type === "load") {
    m.src = parseLink(m.src?.url);   // re-check whatever the other phone sent
    if (!m.src) return;
    if (currentRoute() !== "play/watch") {
      sheet(`${store.partner?.display_name || "Your partner"} started ${m.src.kind === "spotify" || m.src.kind === "audio" ? "listening" : "watching"} 🎬`, (close) => h("div.grid2",
        h("button.btn.ghost", { onclick: close }, "Not now"),
        h("button.btn", { onclick: () => { close(); S.pendingSrc = m.src; location.hash = "#/play/watch"; } }, "Join")));
      S.pendingSrc = m.src;
      return;
    }
    load(m.src, { tell: false });
    return;
  }
  if ((m.type === "state" || m.type === "tick") && S.player) {
    if (m.type === "tick" && Math.abs(S.player.time() - (m.pos + (Date.now() - m.sent) / 1000)) < 2) return;
    applyState(m);
  }
});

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

// ── the screen ──────────────────────────────────────────────────────────────
export function watchTogether(view) {
  const stage = h("div.watch-stage");
  const status = h("div.watch-status");
  const input = h("input", { type: "url", placeholder: "Paste a YouTube, Spotify or video link", inputmode: "url", autocomplete: "off" });
  const reacts = h("div.watch-reacts", ["❤️", "😂", "😮", "😢", "🔥", "👏", "🍿"].map((e) => h("button", { onclick: (ev) => { wsend({ type: "react", emoji: e }); float(e); const r = ev.currentTarget.getBoundingClientRect(); burstAt?.(r.left + r.width / 2, r.top, { kind: "heart", n: 6 }); } }, e)));
  const float = (e) => { const f = h("span.watch-float", { style: { left: `${10 + Math.random() * 80}%` } }, e); stage.append(f); setTimeout(() => f.remove(), 2600); };
  const go = () => {
    const src = parseLink(input.value);
    if (!src) return toast("That link isn't YouTube, Spotify or a video/audio file");
    load(src); input.value = ""; draw();
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  function draw() {
    if (single()) status.hidden = true;
    else status.replaceChildren(
      h("span.dot" + (S.partnerHere ? ".on" : "")),
      S.partnerHere ? `${store.partner?.display_name || "Your partner"} is here, in sync` : `Waiting for ${store.partner?.display_name || "your partner"} to open Watch together`);
    if (S.player) {
      if (S.player.el.parentElement !== stage) stage.replaceChildren(S.player.el);
    } else {
      stage.replaceChildren(h("div.watch-empty", h("div.big", "🎬"), h("b", "Watch & listen together"), h("small.muted", single() ? "Paste a link below to play it here." : "Paste a link below. It plays for both of you, in sync.")));
    }
    list.replaceChildren(...recent().map((r) => h("li", { onclick: () => { load(r); draw(); }, style: { cursor: "pointer" } },
      h("span", r.kind === "youtube" ? "▶️" : r.kind === "spotify" ? "🎧" : "🎞️"), h("div.grow", h("small", r.url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60))))));
  }
  const list = h("ul.list");
  view.append(
    status, stage, single() ? null : reacts,
    // talk while you watch: a small voice panel with mic, deafen, camera, screen and volume
    single() ? null : h("div.watch-voice",
      h("button.btn.small", { onclick: () => startCall(false, { compact: true }) }, "🎙️ Join voice"),
      h("button.btn.small.ghost", { onclick: () => startCall(true, { compact: true }) }, "📹 Join with camera"),
      h("small.muted", { style: { alignSelf: "center" } }, "Mute, deafen, camera and screen share are in the voice panel.")),
    h("div.watch-bar", input, h("button.btn", { onclick: go }, single() ? "Play" : "Play for both")),
    h("div.chips", { style: { marginTop: "8px" } },
      h("a.chip", { href: "https://www.youtube.com/results?search_query=", target: "_blank", rel: "noopener" }, "🔎 Find on YouTube"),
      h("a.chip", { href: "https://music.youtube.com/", target: "_blank", rel: "noopener" }, "🎵 YouTube Music"),
      h("a.chip", { href: "https://open.spotify.com/search", target: "_blank", rel: "noopener" }, "🎧 Find on Spotify"),
      ytChip(() => { if (S.src?.kind === "youtube") { const src = S.src; S.player?.destroy(); S.player = null; load(src, { tell: false }); draw(); } }),
      h("a.chip", { href: "#/rooms" }, "📺 Rooms with friends"),
      single() ? null : h("button.chip", { onclick: () => { S.partnerHere = false; wsend({ type: "hello" }); toast("Syncing…"); } }, "🔄 Sync now")),
    h("p.muted", h("small", "Copy a link from YouTube or Spotify (Share → Copy link) and paste it here. Spotify plays full songs when you're signed in to Spotify in this browser, otherwise 30-second previews.")),
    h("h3", "Recent"), list);
  if (S.pendingSrc) { load(S.pendingSrc, { tell: false }); S.pendingSrc = null; }
  draw();
  wsend({ type: "hello" });
  const offs = [bus.on("watch:changed", draw), bus.on("watch:react", float)];
  return () => { offs.forEach((o) => o()); wsend({ type: "bye" }); if (S.player?.el?.isConnected) S.player.el.remove(); mediaPlaying("watch", false); };
}
