// life/library — Entertainment: free and legal things to read, watch and listen to.
//   Books        56,000+ public-domain books (Project Gutenberg), read right here
//   Audiobooks   LibriVox recordings of classic books
//   Films        public-domain films, silent films, comedies, sci-fi, cartoons, classic TV
//   Music        Creative Commons netlabel albums and live concerts (Internet Archive)
//   Radio        internet radio stations from your country or anywhere
// Everything comes through the server (services/library.py). Audio plays in a small
// player at the bottom that keeps going while you use the rest of the app.
import { h, toast, fail, sheet, store } from "../core.js";
import { toolPage, sectionKey, empty, button, segmented } from "../ui/kit.js";
import { api } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";

const SECTIONS = [
  { key: "books", label: "Books", icon: "book", cat: "fun" },
  { key: "audiobooks", label: "Audiobooks", icon: "headphones", cat: "fun" },
  { key: "films", label: "Films", icon: "film", cat: "fun" },
  { key: "music", label: "Music", icon: "music", cat: "fun" },
  { key: "radio", label: "Radio", icon: "radio", cat: "fun" },
];
const SHELVES = {
  films: [["films", "Feature films"], ["silent", "Silent"], ["comedy", "Comedy"], ["scifi", "Sci-fi & horror"], ["cartoons", "Cartoons"], ["tv", "Classic TV"]],
  music: [["music", "Netlabel albums"], ["live", "Live concerts"]],
};
const NOTE = {
  books: "Classic books whose copyright has ended, from Project Gutenberg. Free to read forever.",
  audiobooks: "Classic books read aloud by LibriVox volunteers. Public domain.",
  films: "Films and shows in the public domain, from the Internet Archive.",
  music: "Albums released under Creative Commons, and live concerts from bands that allow sharing.",
  radio: "Live internet radio.",
};
const RADIO_COUNTRIES = [["MY", "Malaysia"], ["SG", "Singapore"], ["ID", "Indonesia"], ["TH", "Thailand"], ["PH", "Philippines"], ["JP", "Japan"], ["KR", "Korea"], ["CN", "China"], ["IN", "India"], ["GB", "UK"], ["US", "USA"], ["AU", "Australia"], ["FR", "France"]];
const READ = "meowfee.reading";
const reading = () => { try { return JSON.parse(devicePrefs.getItem(READ)) || {}; } catch { return {}; } };
const setReading = (v) => { try { devicePrefs.setItem(READ, JSON.stringify(v)); } catch {} };
const mins = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : `${Math.max(1, Math.round(s / 60))} min`);

export async function library(params, state, draw) {
  const key = sectionKey(params, SECTIONS);
  const body = key === "radio" ? radioPage(state, draw) : shelfPage(key, state, draw);
  return toolPage({ tool: "library", sections: SECTIONS, current: key, cls: "life-tool library" }, body);
}

// ── browsing a shelf ────────────────────────────────────────────────────────
function shelfPage(key, state, draw) {
  const st = (state[key] ||= { shelf: SHELVES[key]?.[0][0] || key, q: "", sort: "popular" });
  const grid = h("div.lib-grid");
  const more = h("div.center");
  const q = h("input", { type: "search", placeholder: { books: "Title or author: Austen, Sherlock…", audiobooks: "Title or author", films: "Title, actor or genre", music: "Artist, album or genre" }[key], value: st.q, "aria-label": "Search", enterkeyhint: "search" });
  let page = 1, seq = 0;
  const load = async (reset = true) => {
    const my = ++seq;
    if (reset) { page = 1; grid.replaceChildren(h("div.chat-loading", h("span.spinner"), "Loading…")); }
    more.replaceChildren();
    try {
      const r = await api(`/api/library/search?shelf=${st.shelf}&q=${encodeURIComponent(st.q)}&sort=${st.sort}&page=${page}`);
      if (my !== seq) return;
      if (reset) grid.replaceChildren();
      if (!r.items.length && reset) grid.replaceChildren(h("p.muted", "Nothing found. Try other words."));
      grid.append(...r.items.map((x) => tile(x, key)));
      if (page * 36 < r.total) more.replaceChildren(button(`More (${(r.total - page * 36).toLocaleString()} left)`, () => { page++; load(false); }, { kind: "" }));
    } catch (e) { if (my === seq) grid.replaceChildren(empty({ icon: "alert", title: "Couldn't load", text: e.message, action: { label: "Try again", onclick: () => load() } })); }
  };
  let t = 0;
  q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { st.q = q.value.trim(); load(); }, 450); });
  load();
  const cont = key === "books" ? continueReading() : null;
  return h("div.stack",
    h("p.muted", NOTE[key]),
    cont,
    SHELVES[key] ? h("div.fact-topics", SHELVES[key].map(([v, l]) => h("button.chip" + (st.shelf === v ? ".on" : ""), { type: "button", onclick: () => { st.shelf = v; draw(); } }, l))) : null,
    h("div.lib-tools", q, segmented([["popular", "Popular"], ["new", "New"], ["title", "A–Z"]], st.sort, (v) => { st.sort = v; draw(); }, { label: "Sort", small: true })),
    grid, more);
}

function tile(x, key) {
  const img = h("img", { src: x.thumb, alt: "", loading: "lazy", decoding: "async" });
  img.addEventListener("error", () => img.replaceWith(h("span.lib-noimg", { books: "📖", audiobooks: "🎧", films: "🎬", music: "🎵" }[key] || "✨")), { once: true });
  return h("button.lib-tile", { type: "button", onclick: () => openItem(x.id, key) },
    h("span.lib-cover" + (key === "films" ? ".wide" : ""), img),
    h("b.no-i18n", x.title), h("small.muted.no-i18n", [x.creator, x.year].filter(Boolean).join(" · ")));
}

async function openItem(id, key) {
  let it;
  try { toast("Opening…", { ms: 900 }); it = await api(`/api/library/item/${encodeURIComponent(id)}`); } catch (e) { return fail(e); }
  if (it.kind === "texts") return bookSheet(it);
  if (it.kind === "movies") return filmSheet(it);
  return albumSheet(it, key);
}

// ── books ───────────────────────────────────────────────────────────────────
function continueReading() {
  const r = Object.entries(reading()).sort((a, b) => b[1].at - a[1].at).slice(0, 6);
  if (!r.length) return null;
  return h("div.lib-continue", h("b", "Continue reading"), h("div.lib-row", r.map(([id, b]) => h("button.lib-cont", { type: "button", onclick: () => openReader({ id, title: b.title, creator: b.creator }) },
    h("span.lib-cover", h("img", { src: `https://archive.org/services/img/${encodeURIComponent(id)}`, alt: "", loading: "lazy" })),
    h("small.no-i18n", b.title), h("i.lib-prog", h("i", { style: { width: `${Math.round((b.p || 0) * 100)}%` } }))))));
}
function bookSheet(it) {
  sheet(null, (close) => h("div.stack.lib-detail",
    h("div.lib-head", h("span.lib-cover", h("img", { src: it.thumb, alt: "" })), h("div", h("h2.no-i18n", it.title), h("p.muted.no-i18n", [it.creator, it.year].filter(Boolean).join(" · ")))),
    it.description ? h("p.lib-desc.no-i18n", it.description) : null,
    it.text ? h("button.btn.block", { type: "button", onclick: () => { close(); openReader(it); } }, reading()[it.id] ? "Continue reading" : "Read now")
      : h("p.muted", "This one has no text version to read in the app."),
    h("a.btn.ghost.block", { href: it.page, target: "_blank", rel: "noopener" }, "Other formats (EPUB, Kindle, PDF)")));
}

const FONT = "meowfee.reader.font";
async function openReader(it) {
  const el = h("div.reader", { role: "dialog", "aria-label": it.title });
  const page = h("div.reader-page", h("div.chat-loading", h("span.spinner"), "Opening the book…"));
  const bar = h("i");
  let size = Number(devicePrefs.getItem(FONT)) || 19;
  const setSize = (n) => { size = Math.max(14, Math.min(30, n)); page.style.fontSize = `${size}px`; try { devicePrefs.setItem(FONT, String(size)); } catch {} };
  const close = () => { save(); el.remove(); document.body.classList.remove("reading"); removeEventListener("keydown", key); };
  const save = () => {
    const max = page.scrollHeight - page.clientHeight;
    if (max <= 0) return;
    const r = reading(); r[it.id] = { title: it.title, creator: it.creator, p: page.scrollTop / max, at: Date.now() }; setReading(r);
  };
  const key = (e) => { if (e.key === "Escape") close(); if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") { e.preventDefault(); page.scrollBy({ top: page.clientHeight * 0.92, behavior: "smooth" }); } if (e.key === "ArrowLeft" || e.key === "PageUp") page.scrollBy({ top: -page.clientHeight * 0.92, behavior: "smooth" }); };
  el.append(
    h("div.reader-top", h("button.icon-btn", { type: "button", "aria-label": "Close book", onclick: close }, "✕"), h("b.grow.no-i18n", it.title),
      h("button.icon-btn", { type: "button", "aria-label": "Smaller text", onclick: () => setSize(size - 1) }, "A−"), h("button.icon-btn", { type: "button", "aria-label": "Bigger text", onclick: () => setSize(size + 1) }, "A+"),
      h("button.icon-btn", { type: "button", "aria-label": "Light or dark page", onclick: () => el.classList.toggle("dark") }, "◐")),
    page, h("div.reader-prog", bar));
  document.body.append(el); document.body.classList.add("reading");
  addEventListener("keydown", key);
  setSize(size);
  try {
    const b = await api(`/api/library/text/${encodeURIComponent(it.id)}`);
    const paras = b.text.split(/\n\s*\n/);
    page.replaceChildren(h("h1.no-i18n", b.title), b.creator ? h("p.reader-by.no-i18n", b.creator) : null,
      ...paras.map((p) => h(/^(CHAPTER|Chapter|BOOK|PART|ACT)\b|^[IVXLC]+\.\s/.test(p.trim()) && p.length < 80 ? "h2.no-i18n" : "p.no-i18n", p.replace(/\s*\n\s*/g, " ").trim())));
    const saved = reading()[it.id];
    requestAnimationFrame(() => { if (saved?.p) page.scrollTop = saved.p * (page.scrollHeight - page.clientHeight); });
    let t = 0;
    page.addEventListener("scroll", () => {
      const max = page.scrollHeight - page.clientHeight;
      bar.style.width = `${max > 0 ? (page.scrollTop / max) * 100 : 0}%`;
      clearTimeout(t); t = setTimeout(save, 600);
    }, { passive: true });
  } catch (e) { page.replaceChildren(empty({ icon: "book", title: "Couldn't open the book", text: e.message })); }
}

// ── films ───────────────────────────────────────────────────────────────────
function filmSheet(it) {
  sheet(null, () => {
    const tracks = it.tracks || [];
    const video = h("video.lib-video", { controls: true, playsinline: true, preload: "metadata", poster: it.thumb });
    const pick = (t) => { video.src = t.url; video.play().catch(() => {}); };
    if (tracks[0]) video.src = tracks[0].url;
    return h("div.stack.lib-detail",
      tracks.length ? video : h("p.muted", "No playable video for this one."),
      h("h2.no-i18n", it.title), h("p.muted.no-i18n", [it.creator, it.year, tracks[0]?.length ? mins(tracks[0].length) : null].filter(Boolean).join(" · ")),
      tracks.length > 1 ? h("div.lib-tracks", tracks.map((t, i) => h("button.lib-track", { type: "button", onclick: () => pick(t) }, h("span.muted", String(i + 1)), h("span.grow.no-i18n", t.title), t.length ? h("small.muted", mins(t.length)) : null))) : null,
      it.description ? h("p.lib-desc.no-i18n", it.description) : null,
      h("a.btn.ghost.block", { href: it.page, target: "_blank", rel: "noopener" }, "More about it on the Internet Archive"));
  });
}

// ── audio: albums, audiobooks, radio, in a player that stays ────────────────
function albumSheet(it, key) {
  sheet(null, (close) => h("div.stack.lib-detail",
    h("div.lib-head", h("span.lib-cover", h("img", { src: it.thumb, alt: "" })), h("div", h("h2.no-i18n", it.title), h("p.muted.no-i18n", [it.creator, it.year].filter(Boolean).join(" · ")),
      it.tracks?.length ? h("small.muted", `${it.tracks.length} ${key === "audiobooks" ? "chapters" : "tracks"}${it.tracks.some((t) => t.length) ? ` · ${mins(it.tracks.reduce((s, t) => s + (t.length || 0), 0))}` : ""}`) : null)),
    it.tracks?.length ? [
      h("button.btn.block", { type: "button", onclick: () => { playQueue(it, 0); close(); } }, "▶ Play"),
      h("div.lib-tracks", it.tracks.map((t, i) => h("button.lib-track", { type: "button", onclick: () => { playQueue(it, i); close(); } }, h("span.muted", String(i + 1)), h("span.grow.no-i18n", t.title), t.length ? h("small.muted", mins(t.length)) : null))),
    ] : h("p.muted", "No playable audio for this one."),
    it.description ? h("p.lib-desc.no-i18n", it.description) : null,
    it.license ? h("a.muted", { href: it.license, target: "_blank", rel: "noopener" }, h("small", "Licence")) : null));
}

let player = null;
function ensurePlayer() {
  if (player?.el.isConnected) return player;
  const audio = new Audio(); audio.preload = "auto";
  const title = h("b.no-i18n"), sub = h("small.muted.no-i18n"), pos = h("small.muted");
  const playBtn = h("button.vm-play", { type: "button", "aria-label": "Play or pause" }, "▶");
  const prev = h("button.icon-btn", { type: "button", "aria-label": "Previous" }, "⏮"), next = h("button.icon-btn", { type: "button", "aria-label": "Next" }, "⏭");
  const seek = h("input.lp-seek", { type: "range", min: 0, max: 1000, value: 0, "aria-label": "Position" });
  const x = h("button.icon-btn", { type: "button", "aria-label": "Close player" }, "✕");
  const el = h("div.lib-player", h("div.lp-row", playBtn, h("div.grow.lp-text", title, sub), prev, next, x), h("div.lp-row", seek, pos));
  const p = { el, audio, queue: null, i: 0, live: false };
  const fmt = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "");
  playBtn.addEventListener("click", () => (audio.paused ? audio.play().catch(fail) : audio.pause()));
  audio.addEventListener("play", () => { playBtn.textContent = "❚❚"; });
  audio.addEventListener("pause", () => { playBtn.textContent = "▶"; });
  audio.addEventListener("timeupdate", () => { if (!p.live && audio.duration) { seek.value = String((audio.currentTime / audio.duration) * 1000); pos.textContent = `${fmt(audio.currentTime)} / ${fmt(audio.duration)}`; } });
  audio.addEventListener("ended", () => { if (p.queue && p.i + 1 < p.queue.tracks.length) load(p.i + 1); });
  // something else started playing (a film, a video, YouTube…): close this player
  audio.addEventListener("km-superseded", () => x.click());
  // A station that errors or stays silent: try its second address once, then give up and grey it out.
  let watchdog = 0;
  const stationFailed = () => {
    clearTimeout(watchdog);
    const t = p.queue?.tracks[p.i];
    if (t?.alt && !t.triedAlt) { t.triedAlt = true; audio.src = t.alt; audio.play().catch(() => {}); watchdog = setTimeout(stationFailed, 15000); return; }
    audio.pause(); pos.textContent = "Not playing"; playBtn.textContent = "▶";
    toast("This station isn't playing right now. Try another.");
    p.onDead?.(t);
  };
  audio.addEventListener("playing", () => { clearTimeout(watchdog); if (p.live) pos.textContent = "● Live"; });
  audio.addEventListener("error", () => (p.live ? stationFailed() : toast("Couldn't play this track")));
  seek.addEventListener("input", () => { if (audio.duration) audio.currentTime = (Number(seek.value) / 1000) * audio.duration; });
  prev.addEventListener("click", () => p.queue && p.i > 0 && load(p.i - 1));
  next.addEventListener("click", () => p.queue && p.i + 1 < p.queue.tracks.length && load(p.i + 1));
  x.addEventListener("click", () => { clearTimeout(watchdog); audio.pause(); audio.removeAttribute("src"); el.remove(); player = null; document.body.classList.remove("has-lib-player"); });
  const load = (i) => {
    p.i = i; const t = p.queue.tracks[i];
    clearTimeout(watchdog);
    audio.src = t.url; audio.play().catch(() => {});
    if (p.live) { pos.textContent = "Connecting…"; watchdog = setTimeout(stationFailed, 15000); }
    title.textContent = t.title; sub.textContent = p.queue.title + (p.queue.creator ? ` · ${p.queue.creator}` : "");
    prev.disabled = i === 0; next.disabled = i + 1 >= p.queue.tracks.length;
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: p.queue.creator || "", album: p.queue.title, artwork: p.queue.thumb ? [{ src: p.queue.thumb }] : [] });
      navigator.mediaSession.setActionHandler("nexttrack", () => next.click());
      navigator.mediaSession.setActionHandler("previoustrack", () => prev.click());
    }
  };
  p.load = load;
  p.paint = (live) => { p.live = live; seek.classList.toggle("hidden", live); prev.classList.toggle("hidden", live); next.classList.toggle("hidden", live); pos.textContent = live ? "● Live" : ""; };
  document.body.append(el); document.body.classList.add("has-lib-player");
  player = p;
  return p;
}
function playQueue(it, i) {
  const p = ensurePlayer();
  p.queue = it; p.paint(false); p.load(i);
}
const deadStations = new Set();   // this visit: stations that didn't play are greyed out
function playStation(s, btn) {
  const p = ensurePlayer();
  p.queue = { title: s.name, creator: s.tags, tracks: [{ title: s.name, url: s.url, alt: s.alt, id: s.id }] };
  p.onDead = (t) => { if (t?.id) deadStations.add(t.id); btn?.classList.add("dead"); btn?.setAttribute("title", "Not playing right now"); };
  p.paint(true); p.load(0);
}

function radioPage(state, draw) {
  const st = (state.radio ||= { country: (store.me?.profile?.country || "MY").toUpperCase(), q: "" });
  const box = h("div.stack", h("div.chat-loading", h("span.spinner"), "Tuning in…"));
  const q = h("input", { type: "search", placeholder: "Station name", value: st.q, "aria-label": "Search stations" });
  const load = async () => {
    try {
      const r = await api(`/api/library/radio?${st.q ? `q=${encodeURIComponent(st.q)}` : `country=${st.country}`}`);
      box.replaceChildren(r.items.length ? h("div.lib-tracks", r.items.map((s) => h("button.lib-track.radio" + (deadStations.has(s.id) ? ".dead" : ""), { type: "button", onclick: (e) => playStation(s, e.currentTarget) },
        h("span.lib-radio-ic", "📻"), h("span.grow", h("b.no-i18n", s.name), s.tags ? h("small.muted.no-i18n", ` ${s.tags}`) : null), h("small.muted", s.country)))) : h("p.muted", "No stations found."));
    } catch (e) { box.replaceChildren(empty({ icon: "radio", title: "Couldn't load stations", text: e.message, action: { label: "Try again", onclick: load } })); }
  };
  let t = 0;
  q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { st.q = q.value.trim(); load(); }, 450); });
  load();
  return h("div.stack", h("p.muted", NOTE.radio),
    h("div.fact-topics", RADIO_COUNTRIES.map(([c, n]) => h("button.chip" + (st.country === c && !st.q ? ".on" : ""), { type: "button", onclick: () => { st.country = c; st.q = ""; draw(); } }, n))),
    q, box, h("small.muted", "Stations from the community Radio Browser directory."));
}
