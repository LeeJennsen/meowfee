// map/nav — directions on the Map: search or pick a destination (up to 5 stops), avoid
// tolls/highways/ferries, compare routes, search petrol/food/etc. along the route, then
// navigate (live position, big next-turn banner, lane arrows, re-routing, optional voice).
// Everything outside happens on the server (/api/nav/search, /route, /along: Nominatim,
// OSRM and Overpass, cached), so the phone never contacts those services.
//
//   const nav = createNav({ map, stage, getHere, getPartner, getPlaces });
//   nav.panel      the Directions card (hidden until nav.toggle())
//   nav.feed(coords)   call with every geolocation fix (GeolocationCoordinates)
//   nav.mapClick(latlng) / nav.pickAt(latlng)   map taps (used while "Pick on map" is on)
//   nav.navigating     true while navigate mode is on
//   nav.destroy()
import { h, clear, store, bus, toast, fail, sheet, lang, myId } from "../core.js";
import { card, list, row, segmented, disclosure, kicon, glyph, button } from "../ui/kit.js";
import { addItem, removeItem } from "../ui/items.js";
import { api } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";

// ── geometry (exported pure helpers) ─────────────────────────────────────────
const R = 6371000, rad = (x) => (x * Math.PI) / 180;
export function metres(a, b) {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
export function bearing(a, b) {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
/** Distance from the start of the line to each point of `geom` ([[lat, lng], …]), in metres. */
export function cumulative(geom) {
  const c = [0];
  for (let i = 1; i < geom.length; i++) c.push(c[i - 1] + metres({ lat: geom[i - 1][0], lng: geom[i - 1][1] }, { lat: geom[i][0], lng: geom[i][1] }));
  return c;
}
/** The closest point on the line to `p` ({lat, lng}): { dist, i, along } (metres off the line, segment, metres from the start). */
export function project(geom, cum, p, from = 0, to = geom.length - 2) {
  let best = { dist: Infinity, i: from, along: 0 };
  const kx = 111320 * Math.cos(rad(p.lat)), ky = 110540;
  for (let i = Math.max(0, from); i <= Math.min(to, geom.length - 2); i++) {
    const ax = (geom[i][1] - p.lng) * kx, ay = (geom[i][0] - p.lat) * ky;
    const bx = (geom[i + 1][1] - p.lng) * kx, by = (geom[i + 1][0] - p.lat) * ky;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < best.dist) best = { dist: d, i, along: cum[i] + t * (cum[i + 1] - cum[i]) };
  }
  return best;
}

// ── text ─────────────────────────────────────────────────────────────────────
export function fmtDist(m) {
  m = Math.max(0, m);
  const r = m < 100 ? Math.round(m / 5) * 5 : Math.round(m / 10) * 10;
  if (r < 1000) return `${r} m`;
  const km = m / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}
export function fmtDur(s) {
  const min = Math.max(1, Math.round(s / 60));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}
const clock = (sec) => new Date(Date.now() + sec * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const PROFILES = [["driving", "Drive", "car"], ["foot", "Walk", "walk"], ["cycling", "Bike", "bike"]];
const GMODE = { driving: "driving", foot: "walking", cycling: "bicycling" };
const APPLE = { driving: "&dirflg=d", foot: "&dirflg=w", cycling: "" };
const SPEECH = { en: "en-US", zh: "zh-CN", ms: "ms-MY" };
const reduceMotion = () => document.documentElement.dataset.motion === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
const accent = () => getComputedStyle(document.documentElement).getPropertyValue("--me").trim() || "#ff6c5f";

/** The icon for an OSRM maneuver. */
export function stepIcon(type, modifier) {
  if (type === "arrive") return "flag";
  if (type === "roundabout" || type === "rotary" || type === "roundabout turn" || type === "exit roundabout") return "roundabout";
  if (modifier === "uturn") return "uturn";
  if (modifier && modifier.includes("left")) return "turn-left";
  if (modifier && modifier.includes("right")) return "turn-right";
  if (type === "depart") return "navigate";
  return "straight";
}
const mainRoad = (r) => {
  const by = {};
  for (const s of r.steps) if (s.road) by[s.road] = (by[s.road] || 0) + s.distance;
  return Object.entries(by).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
};

// ── route extras (exported pure helpers) ─────────────────────────────────────
/** Up to `max` points evenly along a route ({geometry, cum}), first and last included: [[lat, lng], …]. */
export function sampleRoute(r, max = 16) {
  const total = r.cum[r.cum.length - 1] || 0;
  const n = Math.min(max, Math.max(2, Math.ceil(total / 5000) + 1));
  const out = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const target = (total * k) / (n - 1);
    while (j < r.cum.length - 1 && r.cum[j] < target) j++;
    out.push(r.geometry[j]);
  }
  return out;
}
/** The turn-lane arrows to draw: one entry per lane, [{ icons: ["turn-left", …], valid }]. */
export function laneIcons(lanes) {
  const of = (ind) => (/left/.test(ind) ? "turn-left" : /right/.test(ind) ? "turn-right" : ind === "uturn" ? "uturn" : "straight");
  return (lanes || []).map((l) => ({ icons: [...new Set((l.indications || []).filter((i) => i !== "none").map(of))].slice(0, 2), valid: !!l.valid }))
    .map((l) => (l.icons.length ? l : { ...l, icons: ["straight"] }));
}
const MAX_POINTS = 6;   // up to 5 stops, then the destination
const AVOID_KEY = "meowfee.navavoid";
const AVOIDS = [["toll", "Tolls", "coins"], ["motorway", "Highways", "road"], ["ferry", "Ferries", "ferry"]];
const CATS = [["petrol", "Petrol", "fuel"], ["food", "Restaurants", "food"], ["coffee", "Coffee", "cup"], ["toilets", "Toilets", "toilets"], ["atm", "ATM", "creditcard"], ["parking", "Parking", "parking"], ["ev", "EV charging", "ev"]];
const LABELS = { fastest: "Fastest", toll_free: "Toll-free", no_highways: "Avoids highways", alternative: "Alternative" };
const loadAvoid = () => { try { const v = JSON.parse(devicePrefs.getItem(AVOID_KEY)); return { toll: !!v?.toll, motorway: !!v?.motorway, ferry: !!v?.ferry }; } catch { return { toll: false, motorway: false, ferry: false }; } };
const hhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const nextAt = (t) => { const [H, M] = t.split(":").map(Number), d = new Date(); d.setHours(H, M, 0, 0); if (d.getTime() < Date.now() - 60000) d.setDate(d.getDate() + 1); return d.getTime(); };
const hasName = (p, re) => re.test(String(p.name || "").trim());
const HOME = /^(home|rumah|家|我家)$/i, WORK = /^(work|office|pejabat|公司|办公室|工作)$/i;
const findPlace = (places, re, emoji) => places.find((p) => hasName(p, re)) || places.find((p) => p.emoji === emoji);
const recentKey = () => `meowfee.navrecent.${myId() ?? "x"}`;
const loadRecents = () => { try { const v = JSON.parse(devicePrefs.getItem(recentKey())); return Array.isArray(v) ? v.slice(0, 6) : []; } catch { return []; } };
function pushRecent(d) {
  const list = [{ lat: d.lat, lng: d.lng, name: d.name, sub: d.sub || "" }, ...loadRecents().filter((x) => Math.abs(x.lat - d.lat) + Math.abs(x.lng - d.lng) > 0.0004)].slice(0, 6);
  try { devicePrefs.setItem(recentKey(), JSON.stringify(list)); } catch {}
}

export const TRAFFIC_COLORS = { slow: "#f59e0b", jam: "#e11d48", closed: "#7f1d1d" };
/** The speed limit (km/h) where point index `i` of a route lies, or null. */
export const limitAt = (r, i) => (r?.limits || []).find((l) => i >= l.from && i <= l.to)?.kmh ?? null;

// `lib` is Leaflet (window.L) or the Mapbox GL stand-in from map/gl.js.
export function createNav({ map, stage, getHere, getPartner, getPlaces, onMode = () => {}, lib = null }) {
  const L = lib || window.L;
  const st = {
    profile: "driving", points: [], routes: [], sel: 0, loading: false, error: "", picking: false, adding: false,
    avoid: loadAvoid(), when: { mode: "now", time: "" }, notes: [], along: null, places: [],
  };
  const lay = { routes: L.layerGroup().addTo(map), pts: L.layerGroup().addTo(map), along: L.layerGroup().addTo(map), me: null };
  const dest = () => st.points[st.points.length - 1] || null;
  let go = null;   // navigate-mode state, null while planning
  let searchToken = 0, routeToken = 0, timer = null, disposed = false;

  // ── the Directions card ────────────────────────────────────────────────────
  const input = h("input", { type: "search", class: "nav-q", placeholder: "Where to?", autocomplete: "off", enterkeyhint: "search", "aria-label": "Where to?",
    oninput: () => { clearTimeout(timer); timer = setTimeout(runSearch, 500); },
    onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); clearTimeout(timer); runSearch(); } } });
  const results = h("div.nav-results");
  const body = h("div.nav-body");
  const panel = h("div.nav-panel", { hidden: true });
  stage.append(panel);
  panel.append(card({ title: "Directions", icon: "route", action: h("button.icon-btn.nav-x", { type: "button", "aria-label": "Close", onclick: () => close() }, glyph("close")) },
    h("div.nav-search", input), results, body));

  const origin = () => {
    const me = getHere() || store.live.me?.location;
    return me ? { lat: me.lat, lng: me.lng } : null;
  };
  const toggle = () => (panel.hidden ? open() : close());
  // the panel floats over the map (bottom sheet on a phone, a card on the left on a desktop)
  function show(on) {
    panel.hidden = !on; stage.classList.toggle("nav-open", on);
    setTimeout(() => map.invalidateSize(), 50);
  }
  function open() {
    show(true); draw();
    getPlaces().then((p) => { st.places = p || []; if (!go && !panel.hidden) draw(); }).catch(() => {});
    stage.scrollIntoView({ block: "start", behavior: reduceMotion() ? "auto" : "smooth" }); input.focus({ preventScroll: true });
  }
  function close() {
    if (go) return;
    show(false); st.picking = false; setPicking(false); clearRoutes(); st.points = []; st.routes = []; st.adding = false;
  }

  async function runSearch() {
    const q = input.value.trim(), tok = ++searchToken;
    clear(results);
    if (q.length < 2) return;
    results.append(h("p.muted.nav-note", "Searching…"));
    const at = origin() || (() => { const c = map.getCenter(); return { lat: c.lat, lng: c.lng }; })();
    let res;
    try { res = await api(`/api/nav/search?q=${encodeURIComponent(q)}&lat=${at.lat.toFixed(4)}&lng=${at.lng.toFixed(4)}`); } catch (e) { if (tok === searchToken) { clear(results); fail(e); } return; }
    if (tok !== searchToken || disposed) return;
    clear(results);
    if (res.unavailable) { results.append(h("p.muted.nav-note", "Place search isn't reachable right now. Try again in a moment.")); return; }
    if (!res.places.length) { results.append(h("p.muted.nav-note", "No places found. Try another name, or pick on the map.")); return; }
    results.append(list(res.places.map((p) => row({ icon: "pin", title: p.name, sub: p.address, chevron: true, onclick: () => choose(p) }))));
  }

  function choose(p) {
    clear(results);
    const adding = st.adding && st.points.length;
    input.value = adding ? "" : p.name;
    setDest({ lat: p.lat, lng: p.lng, name: p.name, sub: p.address });
  }
  /** A place was chosen: it becomes the destination, or (after "Add stop") a stop before it. */
  function setDest(d) {
    if (st.adding && st.points.length) {
      st.adding = false;
      if (st.points.length >= MAX_POINTS) toast("That's the most stops (5)");
      else st.points.splice(st.points.length - 1, 0, d);
    } else st.points = [d];
    after();
    if (st.points.length === 1) map.panTo([d.lat, d.lng]);
  }
  function after() {
    st.routes = []; st.sel = 0; st.error = ""; st.along = null; lay.along.clearLayers();
    drawPoints();
    fetchRoutes();
  }
  function drawPoints() {
    lay.pts.clearLayers();
    st.points.forEach((p, i) => {
      const last = i === st.points.length - 1;
      const m = L.marker([p.lat, p.lng], { zIndexOffset: 900, icon: L.divIcon({ className: "", iconSize: [34, 34], iconAnchor: last ? [8, 30] : [17, 17],
        html: last ? `<div class="nav-flag"></div>` : `<div class="nav-stop-pin">${i + 1}</div>` }) }).addTo(lay.pts);
      if (last) m.getElement()?.firstChild?.append(glyph("flag"));
    });
  }
  const partnerDest = () => {
    const p = getPartner();
    if (!p?.loc) { toast("No location from them yet"); return; }
    input.value = ""; st.adding = false;
    clear(results);
    setDest({ lat: p.loc.lat, lng: p.loc.lng, name: p.name, sub: p.loc.at ? "Their location now" : "" });
  };
  async function placesSheet() {
    const places = await getPlaces();
    if (!places.length) { toast("No saved places yet. Use Save place first."); return; }
    sheet("My places", (done) => list(places.map((pl) => row({ emoji: String(pl.emoji || "⭐").slice(0, 8), title: pl.name, chevron: true,
      onclick: () => { done(); input.value = st.adding ? "" : pl.name; clear(results); setDest({ lat: pl.lat, lng: pl.lng, name: pl.name, sub: "" }); } }))));
  }
  function goPlace(kind) {
    const pl = kind === "home" ? findPlace(st.places, HOME, "🏠") : findPlace(st.places, WORK, "🏢");
    if (!pl) { toast(kind === "home" ? "No home saved yet. Pick a place, then tap Set as home." : "No work saved yet. Pick a place, then tap Set as work."); return; }
    input.value = st.adding ? "" : pl.name; clear(results);
    setDest({ lat: pl.lat, lng: pl.lng, name: pl.name, sub: "" });
  }
  async function saveAs(kind) {
    const d = dest();
    if (!d) return;
    const re = kind === "home" ? HOME : WORK, emoji = kind === "home" ? "🏠" : "🏢";
    try {
      for (const old of st.places.filter((p) => hasName(p, re))) await removeItem("place", old.id, { undo: false });
      await addItem("place", { name: kind === "home" ? "Home" : "Work", emoji, radius: 150, lat: d.lat, lng: d.lng });
      st.places = (await getPlaces()) || [];
      toast(kind === "home" ? "Saved as your home" : "Saved as your work");
      draw();
    } catch (e) { fail(e); }
  }
  function setPicking(on) {
    st.picking = on;
    stage.classList.toggle("nav-picking", on);
  }
  function mapClick(ll) {
    if (!st.picking) return false;
    setPicking(false);
    pickAt(ll);
    return true;
  }
  function pickAt(ll) {
    if (go) return;
    if (panel.hidden) show(true);
    input.value = "";
    clear(results);
    setDest({ lat: ll.lat, lng: ll.lng, name: "Dropped pin", sub: `${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}` });
  }

  /** Ask the server for routes through `pts` (default: the planned stops), from `from` (default: where you are). */
  async function fetchRoutes(from = null, quiet = false, pts = null) {
    const o = from || origin(), list = pts || st.points, d = list[list.length - 1];
    if (!d) return null;
    if (!o) { st.error = "Waiting for your location. Allow location access, then try again."; draw(); return null; }
    st.loading = !quiet; st.error = ""; if (!quiet) draw();
    const profile = st.profile, tok = ++routeToken, fix = (n) => n.toFixed(6);
    let url = `/api/nav/route?profile=${profile}&from_lat=${fix(o.lat)}&from_lng=${fix(o.lng)}&to_lat=${fix(d.lat)}&to_lng=${fix(d.lng)}`;
    if (list.length > 1) url += `&via=${encodeURIComponent(list.slice(0, -1).map((p) => `${fix(p.lat)},${fix(p.lng)}`).join(";"))}`;
    const avoid = profile === "driving" ? AVOIDS.map((a) => a[0]).filter((k) => st.avoid[k]) : [];
    if (avoid.length) url += `&avoid=${avoid.join(",")}`;
    let res;
    try { res = await api(url); }
    catch (e) { if (tok === routeToken) { st.loading = false; st.error = e.message || "Couldn't get directions"; if (!quiet) draw(); } return null; }
    if (disposed || tok !== routeToken) return null;
    st.loading = false;
    if (res.unavailable) { st.error = "The routing service isn't reachable right now. Try again in a moment."; if (!quiet) draw(); return null; }
    if (!res.routes.length) { st.error = "No route found for this way of travelling."; if (!quiet) draw(); return null; }
    st.notes = res.notes || [];
    st.routes = res.routes.map((r) => ({ ...r, cum: cumulative(r.geometry) }));
    const want = go?.route?.label;
    st.sel = Math.max(0, st.routes.findIndex((r) => r.label === want));
    drawRoutes(false);
    if (!quiet) draw();
    if (!go) { fitRoute(st.routes[st.sel]); pushRecent(dest()); }
    return st.routes[st.sel];
  }

  // ── routes on the map ──────────────────────────────────────────────────────
  function clearRoutes() { lay.routes.clearLayers(); lay.pts.clearLayers(); lay.along.clearLayers(); }
  function drawRoutes(fit) {
    lay.routes.clearLayers();
    st.routes.forEach((r, i) => {
      if (i === st.sel) return;
      const line = L.polyline(r.geometry, { color: "#7b8794", weight: 6, opacity: 0.75, lineCap: "round" }).addTo(lay.routes);
      line.on("click", () => select(i));
    });
    const r = st.routes[st.sel];
    if (!r) return;
    L.polyline(r.geometry, { color: "#fff", weight: 11, opacity: 0.95, lineCap: "round", lineJoin: "round", interactive: false }).addTo(lay.routes);
    L.polyline(r.geometry, { color: "#2f6df6", weight: 6, opacity: 1, lineCap: "round", lineJoin: "round", interactive: false }).addTo(lay.routes);
    // live traffic (TomTom): slow, jammed and closed stretches in orange, red and dark red
    for (const sg of r.segments || []) {
      const part = r.geometry.slice(sg.from, sg.to + 1);
      if (part.length > 1) L.polyline(part, { color: TRAFFIC_COLORS[sg.level] || TRAFFIC_COLORS.slow, weight: 6, opacity: 1, lineCap: "round", interactive: false }).addTo(lay.routes);
    }
    if (fit) fitRoute(r);
  }
  // leave room for the panel that covers the lower part of the map (or the left on a desktop)
  function fitRoute(r, animate = !reduceMotion()) {
    const wide = matchMedia("(min-width: 900px)").matches, ph = panel.hidden || wide ? 0 : Math.min(panel.offsetHeight, stage.clientHeight * 0.62);
    map.fitBounds(L.latLngBounds(r.geometry), { paddingTopLeft: [wide && !panel.hidden ? 400 : 40, 40], paddingBottomRight: [40, ph + 20], animate });
  }
  function select(i) { if (i === st.sel || !st.routes[i]) return; st.sel = i; st.along = null; lay.along.clearLayers(); drawRoutes(false); draw(); }

  // ── stops ──────────────────────────────────────────────────────────────────
  function move(i, by) {
    const j = i + by;
    if (j < 0 || j >= st.points.length) return;
    [st.points[i], st.points[j]] = [st.points[j], st.points[i]];
    after();
    draw();
  }
  function removeAt(i) {
    st.points.splice(i, 1);
    if (!st.points.length) { close(); return; }
    after();
    draw();
  }
  function addStop() {
    if (st.points.length >= MAX_POINTS) { toast("That's the most stops (5)"); return; }
    st.adding = true; input.value = ""; clear(results); draw();
    input.focus();
    toast("Search for a stop, or pick one on the map");
  }
  // one destination, already shown in the search box: only the way to add a stop
  function addStopRow() {
    return h("div.nav-stops", h("button.btn.small.line.nav-addstop" + (st.adding ? ".on" : ""), { type: "button", onclick: addStop }, glyph("add"), "Add stop"),
      st.adding ? h("p.nav-note", "Search for a stop, or pick one on the map") : null);
  }
  function stopsBlock() {
    const n = st.points.length, mini = (label, icon, fn, off) => h("button.icon-btn.nav-mini", { type: "button", "aria-label": label, title: label, disabled: off || null, onclick: fn }, glyph(icon));
    return h("div.nav-stops",
      list(st.points.map((p, i) => {
        const last = i === n - 1;
        return row({ lead: last ? kicon("flag") : h("span.nav-num", String(i + 1)), title: p.name, sub: last ? (n > 1 ? "Destination" : p.sub || null) : "Stop on the way", cls: "nav-stop",
          trailing: h("span.nav-stop-btns", n > 1 ? [mini("Move up", "arrow-up", () => move(i, -1), i === 0), mini("Move down", "arrow-down", () => move(i, 1), last)] : null, mini("Remove", "close", () => removeAt(i))) });
      })),
      n < MAX_POINTS ? h("button.btn.small.line.nav-addstop" + (st.adding ? ".on" : ""), { type: "button", onclick: addStop }, glyph("add"), "Add stop") : null,
      st.adding ? h("p.nav-note", "Search for a stop, or pick one on the map") : null);
  }

  // ── times ──────────────────────────────────────────────────────────────────
  function schedule(r) {
    const { mode, time } = st.when;
    if (mode === "leave" && time) { const s = nextAt(time); return { start: s, end: s + r.duration * 1000 }; }
    if (mode === "arrive" && time) { const e = nextAt(time); return { start: e - r.duration * 1000, end: e }; }
    const s = Date.now();
    return { start: s, end: s + r.duration * 1000 };
  }
  function whenBlock() {
    const modes = [["now", "Leave now"], ["leave", "Leave at"], ["arrive", "Arrive by"]];
    const seg = segmented(modes, st.when.mode, (v) => {
      st.when.mode = v;
      if (v !== "now" && !st.when.time) { const d = new Date(Date.now() + 3600000); st.when.time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }
      draw();
    }, { label: "When", small: true, cls: "nav-whenseg" });
    return h("div.nav-when", seg, st.when.mode === "now" ? null : h("input.nav-time", { type: "time", value: st.when.time, "aria-label": "Time", onchange: (e) => { st.when.time = e.target.value || st.when.time; draw(); } }));
  }

  // ── search along the route ─────────────────────────────────────────────────
  async function searchAlong(cat) {
    const r = st.routes[st.sel];
    if (!r) return;
    st.along = { cat, loading: true, places: [], error: "" };
    draw();
    const pts = sampleRoute(r, 16), total = r.cum[r.cum.length - 1];
    const q = pts.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(";");
    let res;
    try { res = await api(`/api/nav/along?category=${cat}&points=${encodeURIComponent(q)}&radius=${total > 150000 ? 1000 : 800}`); }
    catch (e) { if (st.along?.cat === cat) { st.along = { cat, loading: false, places: [], error: e.message || "Couldn't search" }; draw(); } return; }
    if (disposed || st.along?.cat !== cat) return;
    st.along = { cat, loading: false, places: res.unavailable ? [] : res.places, error: res.unavailable ? "The place search along the route isn't reachable right now. Try again in a moment." : "" };
    drawAlong();
    draw();
  }
  const catLabel = (cat) => CATS.find((c) => c[0] === cat)?.[1] || "";
  function drawAlong() {
    lay.along.clearLayers();
    const a = st.along;
    if (!a?.places.length) return;
    const icon = CATS.find((c) => c[0] === a.cat)[2];
    a.places.forEach((p) => {
      const m = L.marker([p.lat, p.lng], { zIndexOffset: 700, icon: L.divIcon({ className: "", iconSize: [30, 30], iconAnchor: [15, 15], html: `<div class="nav-poi"></div>` }) }).addTo(lay.along);
      m.getElement()?.firstChild?.append(glyph(icon));
      m.bindPopup(h("div.nav-pop", h("b", p.name || catLabel(a.cat)), p.hours ? h("small", p.hours) : null, h("button.btn.small", { type: "button", onclick: () => { map.closePopup(); addAlongStop(p); } }, glyph("add"), "Add as stop")));
    });
  }
  function addAlongStop(p) {
    if (st.points.length >= MAX_POINTS) { toast("That's the most stops (5)"); return; }
    const r = st.routes[st.sel], at = (q) => project(r.geometry, r.cum, q).along;
    const mine = at(p), idx = st.points.slice(0, -1).filter((q) => at(q) < mine).length;
    st.points.splice(idx, 0, { lat: p.lat, lng: p.lng, name: p.name || catLabel(st.along?.cat), sub: "" });
    toast("Stop added");
    after();
    draw();
  }
  function alongBlock() {
    const a = st.along;
    const chips = h("div.chips.nav-cats", CATS.map(([k, l, ic]) => h("button.chip" + (a?.cat === k ? ".on" : ""), { type: "button", onclick: () => searchAlong(k) }, glyph(ic), l)));
    const out = [h("p.nav-sub", "Along the route"), chips];
    if (a?.loading) out.push(h("p.muted.nav-note", "Searching along the route…"));
    else if (a?.error) out.push(h("p.nav-note.nav-err", a.error));
    else if (a) {
      if (!a.places.length) out.push(h("p.muted.nav-note", "Nothing found near this route."));
      else out.push(list(a.places.map((p) => row({ icon: CATS.find((c) => c[0] === a.cat)[2], title: p.name || catLabel(a.cat), sub: [h("span", fmtDist(p.off)), " ", h("span", "from the route")],
        onclick: () => { map.setView([p.lat, p.lng], Math.max(map.getZoom(), 15)); },
        trailing: h("button.btn.small.line", { type: "button", onclick: () => addAlongStop(p) }, glyph("add"), "Add as stop") })), { cls: "nav-pois" }), h("p.muted.nav-note", h("small", "Places from OpenStreetMap: they may be out of date.")));
    }
    return h("div.nav-along", out);
  }

  // ── panel content ──────────────────────────────────────────────────────────
  function tagsOf(r) {
    if (st.profile !== "driving") return [];
    const t = [], ro = r.roads;
    if (r.tolls === "yes") t.push(["warn", "Has tolls", "coins"]);
    else if (r.tolls === "likely") t.push(["warn", "Expressway, likely tolled", "coins"]);
    else t.push(["ok", r.classes_known ? "Toll-free" : "No expressways", "check"]);
    if (ro.highway_m > 1000) t.push(["", `Highway ${fmtDist(ro.highway_m)}`, "road"]);
    if (ro.ferry_m > 0) t.push(["", "Ferry", "ferry"]);
    return t;
  }
  function deltaOf(r, i) {
    if (!i) return null;
    const s = r.delta_s, mins = Math.abs(s) < 30 ? null : fmtDur(Math.abs(s));
    return h("span.nav-delta", mins ? [s > 0 ? "+" : "−", h("span", mins)] : h("span", "Same time"), r.label === "toll_free" && st.profile === "driving" ? [", ", h("span", "no tolls")] : null);
  }
  function routeCards() {
    return list(st.routes.map((r, i) => {
      const via = mainRoad(r), sc = schedule(r), tags = tagsOf(r);
      return row({ lead: kicon(PROFILES.find((x) => x[0] === st.profile)[2]), current: i === st.sel, cls: "nav-route", onclick: () => select(i),
        title: h("span.nav-big", fmtDur(r.duration)), badge: st.profile === "driving" && r.label ? h("span.nav-label", LABELS[r.label]) : null,
        sub: [fmtDist(r.distance), " · ", h("span", `Arrive ${hhmm(sc.end)}`), st.when.mode === "now" ? null : [" · ", h("span", `Leave ${hhmm(sc.start)}`)], via ? [" · ", h("span", `via ${via}`)] : null,
          deltaOf(r, i) ? [" · ", deltaOf(r, i)] : null,
          r.traffic_delay >= 60 ? [" · ", h("span.nav-traffic", `+${fmtDur(r.traffic_delay)} traffic`)] : r.segments ? [" · ", h("span.nav-traffic.ok", "Light traffic")] : null],
        extra: tags.length ? h("span.nav-tags", tags.map(([tone, text, ic]) => h("span.nav-tag" + (tone ? "." + tone : ""), glyph(ic), h("span", text)))) : null });
    }));
  }
  function roadNote(r) {
    if (st.profile !== "driving") return [];
    const ro = r.roads, kids = [];
    if (r.tolls === "yes") kids.push(h("p.nav-note", h("b", "Tolls on this route"), ro.toll_roads.length ? [": ", ro.toll_roads.join(", ")] : null));
    else if (r.tolls === "likely") kids.push(h("p.nav-note", h("b", "Expressways on this route (usually tolled)"), ro.expressways.length ? [": ", ro.expressways.join(", ")] : null));
    if (kids.length) kids.push(h("p.muted.nav-note", h("small", "Toll prices aren't shown: there is no free source for them.")));
    return kids;
  }
  function recentsBlock() {
    const rec = loadRecents();
    if (!rec.length) return null;
    return h("div.nav-recent", h("p.nav-sub", "Recent"), list(rec.map((d) => row({ icon: "clock", title: d.name, sub: d.sub || null, chevron: true,
      onclick: () => { input.value = st.adding ? "" : d.name; clear(results); setDest({ ...d }); } }))));
  }
  function draw() {
    clear(body);
    if (go) return;
    const p = getPartner();
    const picks = h("div.chips.nav-picks",
      h("button.chip", { type: "button", onclick: () => goPlace("home") }, glyph("home"), "Go home"),
      h("button.chip", { type: "button", onclick: () => goPlace("work") }, glyph("briefcase"), "Go to work"),
      p?.loc ? h("button.chip", { type: "button", onclick: partnerDest }, glyph("users"), `Go to ${p.name}`) : null,
      h("button.chip" + (st.picking ? ".on" : ""), { type: "button", onclick: () => { setPicking(!st.picking); draw(); if (st.picking) toast("Tap the map to choose a destination"); } }, glyph("pin"), "Pick on map"),
      h("button.chip", { type: "button", onclick: placesSheet }, glyph("star"), "My places"));
    if (!st.routes.length || st.adding) body.append(picks);
    if (st.picking) body.append(h("p.nav-note", "Tap the map to choose a destination"));
    if (!dest()) { const rec = recentsBlock(); if (rec) body.append(rec); return; }
    body.append(
      st.points.length === 1 && input.value ? addStopRow() : stopsBlock(),
      segmented(PROFILES.map(([v, l, ic]) => [v, l, ic]), st.profile, (v) => { st.profile = v; st.routes = []; st.along = null; lay.routes.clearLayers(); lay.along.clearLayers(); fetchRoutes(); }, { label: "How are you travelling?", cls: "nav-modes" }));
    const on = AVOIDS.filter((x) => st.avoid[x[0]] && st.profile === "driving").map((x) => x[1]);
    const when = st.when.mode === "now" ? null : st.when.mode === "leave" ? `Leave at ${st.when.time}` : `Arrive by ${st.when.time}`;
    body.append(disclosure("Route options", { open: !!on.length || !!when, sub: [...on.map((x) => `No ${x.toLowerCase()}`), when].filter(Boolean).join(" · ") || "Avoid, leave at, arrive by" },
      st.profile === "driving" ? h("div.chips.nav-avoid", h("small.muted", "Avoid"), AVOIDS.map(([k, l, ic]) => h("button.chip" + (st.avoid[k] ? ".on" : ""), { type: "button", "aria-pressed": String(!!st.avoid[k]),
        onclick: () => { st.avoid[k] = !st.avoid[k]; try { devicePrefs.setItem(AVOID_KEY, JSON.stringify(st.avoid)); } catch {} st.routes = []; st.along = null; lay.along.clearLayers(); fetchRoutes(); } }, glyph(ic), l))) : null,
      whenBlock()));
    if (st.loading) { body.append(h("p.muted.nav-note", "Finding the best route…")); return; }
    if (st.error) { body.append(h("p.nav-note.nav-err", st.error), button("Try again", () => fetchRoutes(), { icon: "repeat" })); return; }
    if (!st.routes.length) return;
    if (st.notes.includes("exclude_unsupported")) body.append(h("p.nav-note.nav-warn", "This free routing server can't avoid tolls, highways or ferries, so these are the standard routes. Roads that look like expressways are marked."));
    body.append(routeCards());
    const r = st.routes[st.sel], sc = schedule(r);
    if (st.when.mode === "arrive") body.append(h("p.nav-note.nav-leave" + (sc.start < Date.now() ? ".nav-err" : ""), sc.start < Date.now() ? "You would already need to be on the road: leave now." : `Leave by ${hhmm(sc.start)} to arrive by ${hhmm(sc.end)}`));
    body.append(...roadNote(r));
    body.append(
      h("div.nav-go", h("button.btn.block", { type: "button", onclick: () => start() }, glyph("navigate"), "Start")),
      alongBlock(),
      disclosure("Steps", { sub: `${r.steps.length}` }, stepsList(r)),
      h("div.nav-save", h("small.muted", "Save destination as"),
        h("button.btn.small.line", { type: "button", onclick: () => saveAs("home") }, glyph("home"), "Set as home"),
        h("button.btn.small.line", { type: "button", onclick: () => saveAs("work") }, glyph("briefcase"), "Set as work")),
      h("div.nav-handoff", h("small.muted", "Open in"),
        ...handoffs().map(([label, href]) => h("a.btn.small.line", { href, target: "_blank", rel: "noopener" }, label))),
      h("p.muted.nav-note", h("small", "Times are a normal traffic estimate: live traffic isn't included. Speed limits and toll prices aren't available from the free routing data.")));
  }
  /** The steps, grouped by leg when there are stops. */
  function stepsList(r) {
    const stepRow = (s) => row({ lead: kicon(stepIcon(s.type, s.modifier)), title: s.text, value: s.distance ? fmtDist(s.distance) : null });
    if (r.legs.length < 2) return list(r.steps.map(stepRow));
    const name = (i) => (i === 0 ? "Your location" : st.points[i - 1]?.name || `Stop ${i}`);
    return r.legs.map((lg, i) => h("div.nav-leg",
      h("p.nav-legh", h("b", name(i)), " → ", h("b", st.points[i]?.name || ""), h("small", [" ", fmtDist(lg.distance), " · ", fmtDur(lg.duration)])),
      list(r.steps.slice(lg.first, lg.last + 1).map(stepRow))));
  }
  function handoffs() {
    const pts = st.points, d = pts[pts.length - 1], stops = pts.slice(0, -1), ll = (p) => `${p.lat},${p.lng}`;
    const wp = stops.length ? `&waypoints=${encodeURIComponent(stops.map(ll).join("|"))}` : "";
    return [
      ["Google Maps", `https://www.google.com/maps/dir/?api=1&destination=${ll(d)}${wp}&travelmode=${GMODE[st.profile]}`],
      [stops.length ? "Waze (first stop)" : "Waze", `https://waze.com/ul?ll=${ll(stops[0] || d)}&navigate=yes`],
      ["Apple Maps", `https://maps.apple.com/?daddr=${pts.map(ll).join("+to:")}${APPLE[st.profile]}`],
    ];
  }

  // ── navigate mode ──────────────────────────────────────────────────────────
  const voiceOn = () => { try { return devicePrefs.getItem("meowfee.navvoice") === "1"; } catch { return false; } };
  function setVoice(on) { try { devicePrefs.setItem("meowfee.navvoice", on ? "1" : "0"); } catch {} if (!on) speechSynthesis?.cancel(); }
  const startsOf = (route) => { const out = []; let acc = 0; for (const s of route.steps) { out.push(acc); acc += s.distance; } return out; };

  function start() {
    const r = st.routes[st.sel];
    if (!r || go) return;
    if (!getHere()) { toast("Waiting for your location…"); }
    pushRecent(dest());
    go = { route: r, stepStart: startsOf(r), last: 0, following: true, headingUp: true, heading: 0, spun: 0, offCount: 0, lastReroute: 0, rerouting: false,
      announced: {}, pos: null, prev: null, wake: null, ui: {}, done: false, arrived: false, skip: 0, curLeg: 0, speed: null, limit: null };
    go.lastTraffic = Date.now();
    show(false); setPicking(false); lay.along.clearLayers();
    stage.classList.add("nav-live");
    buildUI();
    map.dragging.enable();
    map.on("dragstart", onDrag);
    setTimeout(() => { refresh(); const here = getHere(); if (here) map.setView([here.lat, here.lng], st.profile === "driving" ? 17 : 18, { animate: false }); update(); }, 60);
    keepAwake(); onMode();
    document.addEventListener("visibilitychange", keepAwake);
    update();
    if (voiceOn()) say(r.steps[0]?.text || "", "start", { banner: true });
  }
  async function keepAwake() {
    if (!go || document.visibilityState !== "visible" || !navigator.wakeLock) return;
    try { go.wake = await navigator.wakeLock.request("screen"); } catch {}
  }
  // the map changed size: Leaflet needs to measure again and redraw the route lines
  function refresh() { map.invalidateSize(); map.panBy([1, 0], { animate: false }); map.panBy([-1, 0], { animate: false }); }
  function onDrag() { if (!go) return; go.following = false; go.ui.recenter.hidden = false; }

  function buildUI() {
    const u = go.ui;
    u.icon = h("span.nav-turn");
    u.dist = h("b.nav-dist");
    u.text = h("span.nav-text");
    u.lanes = h("div.nav-lanes", { hidden: true, "aria-hidden": "true" });
    u.then = h("small.nav-then");
    u.top = h("div.nav-top", { role: "status", "aria-live": "polite" }, u.icon, h("div.nav-top-t", u.dist, u.text, u.lanes, u.then));
    u.eta = h("b"); u.left = h("b"); u.km = h("b"); u.spd = h("b");
    u.voice = h("button.icon-btn.nav-btn", { type: "button", "aria-label": "Voice guidance", onclick: () => { setVoice(!voiceOn()); paintBtns(); } });
    u.orient = h("button.icon-btn.nav-btn", { type: "button", "aria-label": "Map direction", onclick: () => { go.headingUp = !go.headingUp; paintBtns(); applyRotation(); } });
    u.recenter = h("button.btn.small.nav-recenter", { type: "button", hidden: true, onclick: () => { go.following = true; u.recenter.hidden = true; follow(); } }, glyph("navigate"), "Re-centre");
    u.bottom = h("div.nav-bottom",
      h("div.nav-sum", h("div", u.eta, h("small", "Arrival")), h("div", u.left, h("small", "Time left")), h("div", u.km, h("small", "Distance")), h("div.nav-spd", u.spd, h("small", "Speed"))),
      h("div.nav-ctl", u.voice, u.orient, h("button.btn.danger.nav-end", { type: "button", onclick: () => end() }, glyph("close"), "End")));
    stage.append(u.top, u.recenter, u.bottom);
    paintBtns();
  }
  function paintBtns() {
    const u = go.ui, v = voiceOn();
    clear(u.voice); u.voice.append(glyph(v ? "voice" : "mute"));
    u.voice.setAttribute("aria-pressed", String(v)); u.voice.title = v ? "Voice guidance on" : "Voice guidance off";
    clear(u.orient); u.orient.append(h("span.nav-compass", glyph("compass")));
    u.orient.setAttribute("aria-pressed", String(go.headingUp)); u.orient.title = go.headingUp ? "Map turns with you. Tap for north up" : "North is up. Tap to turn the map with you";
    u.orient.setAttribute("aria-label", go.headingUp ? "Map turns with you" : "North is up");
  }

  function feed(c) {
    if (!go || go.done) return;
    const pos = { lat: c.latitude, lng: c.longitude, acc: c.accuracy ?? 0 };
    const prev = go.pos;
    go.prev = prev; go.pos = pos;
    go.speed = Number.isFinite(c.speed) && c.speed >= 0 ? c.speed * 3.6 : null;   // m/s to km/h
    if (Number.isFinite(c.heading) && (c.speed ?? 0) > 1) go.heading = c.heading;
    else if (prev && metres(prev, pos) > 8) go.heading = bearing(prev, pos);
    update();
  }

  function update() {
    if (!go) return;
    const { route: r, ui: u } = go;
    const pos = go.pos || getHere();
    drawMe(pos);
    applyRotation();
    u.spd.textContent = go.speed == null ? "–" : String(Math.round(go.speed));
    if (!pos) { u.dist.textContent = ""; u.text.textContent = "Waiting for your location…"; return; }
    // where on the route are we? look just around the last spot first, then everywhere
    let pr = project(r.geometry, r.cum, pos, go.last - 5, go.last + 250);
    if (pr.dist > 50) { const all = project(r.geometry, r.cum, pos); if (all.dist < pr.dist - 10) pr = all; }
    go.last = pr.i;
    const lim = limitAt(r, pr.i);
    if (lim !== go.limit) { go.limit = lim; bus.emit("speedlimit", lim); }
    u.spd.parentNode.classList.toggle("over", lim != null && go.speed != null && go.speed > lim + 3);
    if (r.segments && !go.rerouting && Date.now() - go.lastTraffic > 180000) { go.lastTraffic = Date.now(); offRoute(pos, true); }   // fresh traffic every 3 min
    const total = r.cum[r.cum.length - 1], along = pr.along, left = Math.max(0, total - along);
    // the next manoeuvre: the first step starting ahead of us
    const sf = total / (r.distance || total || 1);
    let k = 1;
    while (k < r.steps.length - 1 && go.stepStart[k] * sf < along - 12) k++;
    const step = r.steps[Math.min(k, r.steps.length - 1)], toStep = Math.max(0, go.stepStart[Math.min(k, r.steps.length - 1)] * sf - along);
    const after = r.steps[k + 1];
    go.curLeg = step.leg || 0;
    clear(u.icon); u.icon.append(kicon(stepIcon(step.type, step.modifier)));
    u.dist.textContent = step.type === "arrive" && toStep < 30 ? "" : fmtDist(toStep);
    u.text.textContent = go.rerouting ? "Rerouting…" : step.text;
    paintLanes(step, toStep);
    clear(u.then); if (after && !go.rerouting && toStep < 250 && step.type !== "arrive") u.then.append(h("span", "Then"), " ", h("span", after.text));
    const secLeft = r.duration * (r.distance ? left / total : 0);
    u.eta.textContent = clock(secLeft); u.left.textContent = fmtDur(secLeft); u.km.textContent = fmtDist(left);
    voiceFor(k, step, toStep);
    if (go.following) follow();
    // arrived?
    if (!go.arrived && left < 25 && along > 0) { go.arrived = true; toast("You have arrived"); if (voiceOn()) say("You have arrived", "arrive"); setTimeout(() => end(), 6000); }
    // off the route?
    const off = Math.max(50, Math.min(pos.acc || 0, 150));
    if (pr.dist > off && !go.arrived) { if (++go.offCount >= 2) offRoute(pos); } else go.offCount = 0;
  }
  // the lane arrows for the next manoeuvre: lanes you can use are bright, the others dim
  function paintLanes(step, toStep) {
    const box = go.ui.lanes, ln = step.lanes && toStep < 800 && !go.rerouting ? laneIcons(step.lanes) : [];
    const key = JSON.stringify(ln);
    if (box._key === key) return;
    box._key = key; clear(box); box.hidden = !ln.length;
    for (const l of ln) box.append(h("span.nav-lane" + (l.valid ? ".on" : ""), l.icons.map((ic) => glyph(ic))));
  }
  async function offRoute(pos, traffic = false) {
    if (go.rerouting || (!traffic && Date.now() - go.lastReroute < 20000)) return;
    go.rerouting = !traffic; if (!traffic) { go.lastReroute = Date.now(); update(); }
    // stops you already passed are not visited again
    const left = st.points.slice(go.skip + go.curLeg);
    const route = await fetchRoutes({ lat: pos.lat, lng: pos.lng }, true, left);
    if (!go) return;
    go.rerouting = false;
    if (route) {
      go.skip += go.curLeg;
      Object.assign(go, { route, stepStart: startsOf(route), last: 0, offCount: 0, announced: {}, curLeg: 0 });
      drawRoutesLive(route);
      if (voiceOn() && !traffic) say("Rerouting", "reroute");
    }
    update();
  }

  // show the new route (with its traffic) while navigating
  function drawRoutesLive(route) { st.routes = [route]; st.sel = 0; drawRoutes(false); }
  function drawMe(pos) {
    if (!pos) return;
    const ll = [pos.lat, pos.lng];
    if (!lay.me) {
      lay.me = L.marker(ll, { interactive: false, zIndexOffset: 2000, icon: L.divIcon({ className: "", iconSize: [44, 44], iconAnchor: [22, 22], html: `<div class="nav-me"><i></i></div>` }) }).addTo(map);
      lay.me.getElement()?.firstChild?.firstChild?.append(glyph("navigate"));
    } else lay.me.setLatLng(ll);
    const arrow = lay.me.getElement()?.firstChild;
    if (arrow) arrow.style.transform = `rotate(${go.heading}deg)`;
  }
  function follow() {
    const pos = go?.pos || getHere();
    if (pos) map.setView([pos.lat, pos.lng], map.getZoom(), { animate: !reduceMotion(), duration: 0.5 });
  }
  function applyRotation() {
    const box = map.getContainer();
    // unwrap so the map never spins the long way round at north
    let target = go?.headingUp ? -go.heading : 0;
    if (go) { const d = ((target - go.spun + 540) % 360) - 180; go.spun += d; target = go.spun; }
    box.style.setProperty("--rot", `${target}deg`);
    const c = go?.ui.orient?.firstChild; if (c) c.style.transform = `rotate(${target}deg)`;   // the compass needle follows the map
  }

  // ── voice ──────────────────────────────────────────────────────────────────
  // `banner`: read the instruction on screen (already in the app's language) after `pre`, e.g. "300 m".
  function say(text, key, { banner = false, pre = "" } = {}) {
    if (!voiceOn() || !window.speechSynthesis || !text) return;
    if (key && go.announced[key + text]) return;
    if (key) go.announced[key + text] = 1;
    setTimeout(() => {
      const said = (banner ? [pre, go?.ui.text.textContent] : [text]).filter(Boolean).join(", ");
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(said);
      u.lang = SPEECH[lang()] || "en-US";
      speechSynthesis.speak(u);
    }, 200);
  }
  function voiceFor(k, step, toStep) {
    if (!voiceOn() || go.rerouting) return;
    const far = st.profile === "driving" ? 350 : 80, near = st.profile === "driving" ? 60 : 25;
    if (toStep <= near) say(step.text, `near${k}`, { banner: true });
    else if (toStep <= far && step.type !== "arrive") say(step.text, `far${k}`, { banner: true, pre: fmtDist(toStep) });
  }

  function end() {
    if (!go) return;
    const was = go; go = null; was.done = true;
    bus.emit("speedlimit", null);
    map.off("dragstart", onDrag);
    document.removeEventListener("visibilitychange", keepAwake);
    try { was.wake?.release(); } catch {}
    try { speechSynthesis?.cancel(); } catch {}
    for (const el of [was.ui.top, was.ui.bottom, was.ui.recenter]) el?.remove();
    if (lay.me) { map.removeLayer(lay.me); lay.me = null; }
    stage.classList.remove("nav-live");
    map.getContainer().style.removeProperty("--rot");
    setTimeout(() => { refresh(); if (st.routes[st.sel]) fitRoute(st.routes[st.sel], false); }, 60);
    show(true); draw(); onMode();
  }

  function destroy() {
    disposed = true; clearTimeout(timer);
    if (go) end();
    try { speechSynthesis?.cancel(); } catch {}
  }

  return { panel, toggle, open, feed, mapClick, pickAt, destroy, get navigating() { return !!go; }, get picking() { return st.picking; } };
}
