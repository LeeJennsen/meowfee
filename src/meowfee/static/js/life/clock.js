// life/clock — the rest of a real clock app, next to Alarms: World clock, Stopwatch
// (with laps) and Timers (several at once, with presets). The stopwatch and timers
// keep running when you leave the page or close the app: their state is kept on this
// device, and a timer that finishes while Meowfee is open rings wherever you are.
import { h, toast, sheet } from "../core.js";
import { card, list as klist, row, empty, button, kicon } from "../ui/kit.js";
import { anyRingTone as ringTone } from "../fx/sound.js";
import { devicePrefs } from "../application/prefs.js";

const load = (k, d) => { try { return JSON.parse(devicePrefs.getItem(k)) ?? d; } catch { return d; } };
const keep = (k, v) => { try { devicePrefs.setItem(k, JSON.stringify(v)); } catch {} };
const pad = (n, w = 2) => String(Math.floor(n)).padStart(w, "0");
/** Repeats fn while el is on screen (stops by itself when you leave the page). */
function live(el, fn, ms = 1000) {
  fn();
  const t = setInterval(() => { if (!el.isConnected) return clearInterval(t); fn(); }, ms);
}

// ── World clock ─────────────────────────────────────────────────────────────
const ZKEY = "meowfee.clock.zones";
const DEFAULT_ZONES = ["Asia/Kuala_Lumpur", "Asia/Singapore", "Asia/Jakarta", "Europe/London", "America/New_York", "Asia/Tokyo"];
const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
const cityOf = (z) => z.split("/").pop().replace(/_/g, " ");
const allZones = () => { try { return Intl.supportedValuesOf("timeZone"); } catch { return DEFAULT_ZONES; } };
function offsetMin(z, d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: z, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - d.getTime()) / 60000);
}
function diffText(z) {
  const m = offsetMin(z) - offsetMin(here);
  if (!m) return "Same time as you";
  const hh = Math.abs(m) / 60;
  return `${Number.isInteger(hh) ? hh : hh.toFixed(1)} h ${m > 0 ? "ahead" : "behind"}`;
}
function dayWord(z) {
  const fmt = (tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const a = fmt(z), b = fmt(here);
  return a === b ? "Today" : a > b ? "Tomorrow" : "Yesterday";
}
function analog(z) {
  const svg = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18.5" class="wc-face"/><line class="wc-h" x1="20" y1="20" x2="20" y2="10"/><line class="wc-m" x1="20" y1="20" x2="20" y2="6"/><circle cx="20" cy="20" r="1.6" class="wc-dot"/></svg>';
  const el = h("span.wc-analog"); el.innerHTML = svg;
  const paint = () => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: z, hourCycle: "h23", hour: "numeric", minute: "numeric" }).formatToParts(new Date()).map((x) => [x.type, Number(x.value)]));
    el.querySelector(".wc-h").setAttribute("transform", `rotate(${(p.hour % 12) * 30 + p.minute / 2} 20 20)`);
    el.querySelector(".wc-m").setAttribute("transform", `rotate(${p.minute * 6} 20 20)`);
    const night = p.hour < 6 || p.hour >= 19;
    el.classList.toggle("night", night);
  };
  return [el, paint];
}

export function worldClock(redraw) {
  const zones = load(ZKEY, DEFAULT_ZONES).filter((z) => z !== here);
  const big = h("div.wc-big"), bigDate = h("small.muted");
  const rows = zones.map((z) => {
    const [face, paintFace] = analog(z);
    const time = h("b.wc-time");
    const sub = h("small");
    const paint = () => { time.textContent = new Date().toLocaleTimeString([], { timeZone: z, hour: "2-digit", minute: "2-digit" }); sub.textContent = `${dayWord(z)} · ${diffText(z)}`; paintFace(); };
    return [row({ lead: face, title: h("span.no-i18n", cityOf(z)), sub, value: time,
      trailing: h("button.icon-btn", { type: "button", "aria-label": `Remove ${cityOf(z)}`, onclick: () => { keep(ZKEY, load(ZKEY, DEFAULT_ZONES).filter((x) => x !== z)); redraw(); } }, "✕") }), paint];
  });
  const box = h("div.stack",
    card({ cls: "wc-here center" }, h("small.muted.no-i18n", `${cityOf(here)} · your time`), big, bigDate),
    zones.length ? card({ title: "World clock", icon: "globe" }, klist(rows.map((r) => r[0]))) : empty({ icon: "globe", title: "No cities yet", text: "Add the places your family and friends live." }),
    button("Add a city", () => addCity(redraw), { icon: "add", kind: "" }));
  live(box, () => {
    const d = new Date();
    big.textContent = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    bigDate.textContent = d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    rows.forEach((r) => r[1]());
  });
  return box;
}

function addCity(redraw) {
  sheet("Add a city", (close) => {
    const q = h("input", { type: "search", placeholder: "City or country, e.g. Paris", "aria-label": "Search cities", autocomplete: "off" });
    const out = h("div");
    const zones = allZones();
    const draw = () => {
      const t = q.value.trim().toLowerCase().replace(/\s+/g, "_");
      const hits = (t ? zones.filter((z) => z.toLowerCase().includes(t)) : zones.slice(0, 0)).slice(0, 40);
      out.replaceChildren(t ? (hits.length ? klist(hits.map((z) => row({ title: h("span.no-i18n", cityOf(z)), sub: h("span.no-i18n", `${z.split("/")[0].replace(/_/g, " ")} · ${diffText(z)}`), chevron: true,
        onclick: () => { const cur = load(ZKEY, DEFAULT_ZONES); if (!cur.includes(z)) keep(ZKEY, [...cur, z]); close(); toast(`${cityOf(z)} added`); redraw(); } })))
        : h("p.muted", "No city found. Try the nearest big city in the same time zone.")) : h("p.muted", "Time zones are named after a big city: type one near the place you want."));
    };
    q.addEventListener("input", draw); draw();
    setTimeout(() => q.focus(), 50);
    return h("div.stack", q, out);
  });
}

// ── Stopwatch ───────────────────────────────────────────────────────────────
const SKEY = "meowfee.clock.stopwatch";
const swState = () => load(SKEY, { start: 0, acc: 0, laps: [] });   // start: when it was last started (0 = paused)
const swNow = (s) => s.acc + (s.start ? Date.now() - s.start : 0);
const swText = (ms) => `${ms >= 3600000 ? pad(ms / 3600000) + ":" : ""}${pad((ms / 60000) % 60)}:${pad((ms / 1000) % 60)}.${pad((ms / 10) % 100)}`;

export function stopwatch() {
  const face = h("div.sw-face");
  const lapsBox = h("div");
  const btns = h("div.sw-btns");
  const box = h("div.stack", card({ cls: "sw-card center" }, face, btns), lapsBox);
  const paint = () => {
    const s = swState();
    btns.replaceChildren(
      s.start ? h("button.btn.ghost.sw-b", { type: "button", onclick: lap }, "Lap") : h("button.btn.ghost.sw-b", { type: "button", onclick: reset, disabled: !s.acc }, "Reset"),
      s.start ? h("button.btn.sw-b.stop", { type: "button", onclick: pause }, "Pause") : h("button.btn.sw-b", { type: "button", onclick: start }, s.acc ? "Resume" : "Start"));
    if (!s.laps.length) { lapsBox.replaceChildren(); return; }
    const splits = s.laps.map((t, i) => t - (s.laps[i - 1] || 0));
    const best = Math.min(...splits), worst = Math.max(...splits);
    lapsBox.replaceChildren(card({ title: `Laps (${s.laps.length})`, icon: "clock" }, klist(s.laps.map((t, i) => [t, i]).reverse().map(([t, i]) =>
      row({ cls: splits.length > 2 && splits[i] === best ? "sw-best" : splits.length > 2 && splits[i] === worst ? "sw-worst" : "", title: `Lap ${i + 1}`, sub: swText(t), value: swText(splits[i]) })))));
  };
  const tick = () => { face.textContent = swText(swNow(swState())); };
  const start = () => { const s = swState(); keep(SKEY, { ...s, start: Date.now() }); paint(); };
  const pause = () => { const s = swState(); keep(SKEY, { ...s, acc: swNow(s), start: 0 }); paint(); tick(); };
  const lap = () => { const s = swState(); keep(SKEY, { ...s, laps: [...s.laps, swNow(s)].slice(-200) }); paint(); };
  const reset = () => { keep(SKEY, { start: 0, acc: 0, laps: [] }); paint(); tick(); };
  paint(); live(box, tick, 33);
  return box;
}

// ── Timers ──────────────────────────────────────────────────────────────────
const TKEY = "meowfee.clock.timers";
const PRESETS = [1, 3, 5, 10, 15, 20, 30, 45, 60];
// timer: { id, label, dur (ms), end (ms epoch, while running), left (ms, while paused), done }
const timers = () => load(TKEY, []);
const saveTimers = (t) => { keep(TKEY, t); dispatchEvent(new Event("meowfee:timers")); };
const leftOf = (t) => (t.end ? Math.max(0, t.end - Date.now()) : t.left ?? t.dur);
const tText = (ms) => { const s = Math.ceil(ms / 1000); return `${s >= 3600 ? Math.floor(s / 3600) + ":" : ""}${pad((s / 60) % 60)}:${pad(s % 60)}`; };
const durName = (ms) => { const m = Math.round(ms / 60000); return ms < 60000 ? `${Math.round(ms / 1000)} s` : m >= 60 && m % 60 === 0 ? `${m / 60} h` : m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };

export function startTimer(ms, label = "") {
  const t = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), label, dur: ms, end: Date.now() + ms };
  saveTimers([...timers(), t]);
  return t;
}

export function timersPage(redraw) {
  const list = timers();
  const custom = { h: 0, m: 5, s: 0 };
  const field = (k, max, label) => {
    const inp = h("input.tm-in", { type: "number", min: 0, max, value: custom[k], inputmode: "numeric", "aria-label": label });
    inp.addEventListener("input", () => { custom[k] = Math.max(0, Math.min(max, Number(inp.value) || 0)); });
    return h("label.tm-field", inp, h("small", label));
  };
  const labelIn = h("input", { type: "text", maxlength: 40, placeholder: "Label (optional): pasta, laundry…", "aria-label": "Timer label" });
  const go = (ms) => { if (ms < 1000) return toast("Set a time first"); startTimer(ms, labelIn.value.trim()); labelIn.value = ""; redraw(); };
  const rows = list.map((t) => {
    const time = h("b.tm-left"), bar = h("i.tm-bar");
    const paint = () => { const l = leftOf(t); time.textContent = tText(l); bar.style.width = `${(1 - l / t.dur) * 100}%`; };
    const act = (fn) => () => { saveTimers(timers().map((x) => (x.id === t.id ? fn(x) : x)).filter(Boolean)); redraw(); };
    const el = card({ cls: "tm-card" + (t.end ? "" : " paused") },
      h("div.tm-top", h("div.grow", h("small.muted.no-i18n", t.label || durName(t.dur)), time),
        t.end ? button("Pause", act((x) => ({ ...x, left: leftOf(x), end: 0 })))
          : button("Resume", act((x) => ({ ...x, end: Date.now() + (x.left ?? x.dur), left: null })), { kind: "" }),
        h("button.icon-btn", { type: "button", "aria-label": "Restart", title: "Restart", onclick: act((x) => ({ ...x, end: Date.now() + x.dur, left: null, done: false })) }, "↺"),
        h("button.icon-btn", { type: "button", "aria-label": "Delete timer", title: "Delete", onclick: act(() => null) }, "✕")),
      h("div.tm-track", bar));
    return [el, paint];
  });
  const box = h("div.stack",
    rows.length ? h("div.stack", rows.map((r) => r[0])) : null,
    card({ title: "New timer", icon: "clock" },
      h("div.chips", PRESETS.map((m) => h("button.chip", { type: "button", onclick: () => go(m * 60000) }, m === 60 ? "1 h" : `${m} min`))),
      h("div.tm-custom", field("h", 23, "hours"), h("b", ":"), field("m", 59, "min"), h("b", ":"), field("s", 59, "sec")),
      labelIn,
      h("button.btn.block", { type: "button", onclick: () => go(((custom.h * 60 + custom.m) * 60 + custom.s) * 1000) }, "Start")),
    h("small.muted", "Timers keep running if you leave this page. One that ends while Meowfee is open rings wherever you are."));
  live(box, () => rows.forEach((r) => r[1]()), 250);
  return box;
}

// Rings a timer that has run out, on whatever screen you're on.
let ringing = null;
export function watchTimers() {
  const check = () => {
    if (ringing) return;
    const done = timers().find((t) => t.end && t.end <= Date.now() && !t.done);
    if (!done) return;
    saveTimers(timers().map((x) => (x.id === done.id ? { ...x, done: true, end: 0, left: 0 } : x)));
    const stop = ringTone("digital", { ramp: false });
    const vib = setInterval(() => navigator.vibrate?.([400, 200, 400]), 1500);
    if (document.visibilityState !== "visible" && "Notification" in window && Notification.permission === "granted")
      navigator.serviceWorker?.ready.then((r) => r.showNotification("Timer done", { body: done.label || durName(done.dur), tag: "timer", icon: "/static/icon.svg" })).catch(() => {});
    const end = () => { stop(); clearInterval(vib); navigator.vibrate?.(0); el.remove(); ringing = null; };
    const el = h("div.ring-screen", h("div.ring-glow"), h("div.ring-bell", kicon("clock")), h("div.ring-time", "00:00"), h("h2.no-i18n", done.label || "Time's up"),
      h("p.ring-note", `${durName(done.dur)} timer`),
      h("div.stack",
        h("button.btn.block", { onclick: () => { saveTimers(timers().filter((x) => x.id !== done.id)); end(); dispatchEvent(new Event("meowfee:timers")); } }, "Stop"),
        h("button.btn.ghost.block", { onclick: () => { saveTimers(timers().map((x) => (x.id === done.id ? { ...x, end: Date.now() + 60000, done: false } : x))); end(); toast("1 more minute"); } }, "+1 minute")));
    document.body.append(el);
    ringing = el;
  };
  setInterval(check, 500);
}
