// map/nav — directions on the Map: search or pick a destination, see the routes,
// then navigate (live position, big next-turn banner, re-routing, optional voice).
// Routing itself happens on the server (/api/nav/search, /api/nav/route: Nominatim and
// OSRM, cached), so the phone never contacts those services.
//
//   const nav = createNav({ map, stage, getHere, getPartner, getPlaces });
//   nav.panel      the Directions card (hidden until nav.toggle())
//   nav.feed(coords)   call with every geolocation fix (GeolocationCoordinates)
//   nav.mapClick(latlng) / nav.pickAt(latlng)   map taps (used while "Pick on map" is on)
//   nav.navigating     true while navigate mode is on
//   nav.destroy()
import { h, clear, api, store, toast, fail, sheet, lang } from "../core.js";
import { card, list, row, segmented, disclosure, kicon, glyph, button } from "../ui/kit.js";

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

export function createNav({ map, stage, getHere, getPartner, getPlaces, onMode = () => {} }) {
  const st = { profile: "driving", dest: null, routes: [], sel: 0, loading: false, error: "", picking: false };
  const lay = { routes: L.layerGroup().addTo(map), dest: null, me: null };
  let go = null;   // navigate-mode state, null while planning
  let searchToken = 0, timer = null, disposed = false;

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
  function open() { show(true); draw(); stage.scrollIntoView({ block: "start", behavior: reduceMotion() ? "auto" : "smooth" }); input.focus({ preventScroll: true }); }
  function close() {
    if (go) return;
    show(false); st.picking = false; setPicking(false); clearRoutes(); st.dest = null; st.routes = [];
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
    input.value = p.name;
    setDest({ lat: p.lat, lng: p.lng, name: p.name, sub: p.address });
  }
  function setDest(d) {
    st.dest = d; st.routes = []; st.sel = 0; st.error = "";
    if (lay.dest) map.removeLayer(lay.dest);
    lay.dest = L.marker([d.lat, d.lng], { icon: L.divIcon({ className: "", iconSize: [34, 34], iconAnchor: [8, 30], html: `<div class="nav-flag"></div>` }), zIndexOffset: 900 }).addTo(map);
    lay.dest.getElement()?.firstChild?.append(glyph("flag"));
    map.panTo([d.lat, d.lng]);
    fetchRoutes();
  }
  const partnerDest = () => {
    const p = getPartner();
    if (!p?.loc) { toast("No location from them yet"); return; }
    input.value = "";
    clear(results);
    setDest({ lat: p.loc.lat, lng: p.loc.lng, name: p.name, sub: p.loc.at ? "Their location now" : "" });
  };
  async function placesSheet() {
    const places = await getPlaces();
    if (!places.length) { toast("No saved places yet. Use Save place first."); return; }
    sheet("My places", (done) => list(places.map((pl) => row({ emoji: String(pl.emoji || "⭐").slice(0, 8), title: pl.name, chevron: true,
      onclick: () => { done(); input.value = pl.name; clear(results); setDest({ lat: pl.lat, lng: pl.lng, name: pl.name, sub: "" }); } }))));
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

  async function fetchRoutes(from = null, quiet = false) {
    const o = from || origin();
    if (!st.dest) return null;
    if (!o) { st.error = "Waiting for your location. Allow location access, then try again."; draw(); return null; }
    st.loading = !quiet; st.error = ""; if (!quiet) draw();
    const d = st.dest, profile = st.profile;
    let res;
    try { res = await api(`/api/nav/route?profile=${profile}&from_lat=${o.lat.toFixed(6)}&from_lng=${o.lng.toFixed(6)}&to_lat=${d.lat.toFixed(6)}&to_lng=${d.lng.toFixed(6)}`); }
    catch (e) { st.loading = false; st.error = e.message || "Couldn't get directions"; if (!quiet) draw(); return null; }
    if (disposed || d !== st.dest || profile !== st.profile) return null;
    st.loading = false;
    if (res.unavailable) { st.error = "The routing service isn't reachable right now. Try again in a moment."; if (!quiet) draw(); return null; }
    if (!res.routes.length) { st.error = "No route found for this way of travelling."; if (!quiet) draw(); return null; }
    st.routes = res.routes.map((r) => ({ ...r, cum: cumulative(r.geometry) }));
    st.sel = 0;
    drawRoutes(false);
    if (!quiet) draw();
    if (!go) fitRoute(st.routes[0]);
    return st.routes[0];
  }

  // ── routes on the map ──────────────────────────────────────────────────────
  function clearRoutes() { lay.routes.clearLayers(); if (lay.dest) { map.removeLayer(lay.dest); lay.dest = null; } }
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
    if (fit) fitRoute(r);
  }
  // leave room for the panel that covers the lower part of the map (or the left on a desktop)
  function fitRoute(r, animate = !reduceMotion()) {
    const wide = matchMedia("(min-width: 900px)").matches, ph = panel.hidden || wide ? 0 : Math.min(panel.offsetHeight, stage.clientHeight * 0.62);
    map.fitBounds(L.latLngBounds(r.geometry), { paddingTopLeft: [wide && !panel.hidden ? 400 : 40, 40], paddingBottomRight: [40, ph + 20], animate });
  }
  function select(i) { if (i === st.sel || !st.routes[i]) return; st.sel = i; drawRoutes(false); draw(); }

  // ── panel content ──────────────────────────────────────────────────────────
  function draw() {
    clear(body);
    if (go) return;
    const p = getPartner();
    const picks = h("div.chips.nav-picks",
      p?.loc ? h("button.chip", { type: "button", onclick: partnerDest }, glyph("users"), `Go to ${p.name}`) : null,
      h("button.chip" + (st.picking ? ".on" : ""), { type: "button", onclick: () => { setPicking(!st.picking); draw(); if (st.picking) toast("Tap the map to choose a destination"); } }, glyph("pin"), "Pick on map"),
      h("button.chip", { type: "button", onclick: placesSheet }, glyph("star"), "My places"));
    if (!st.routes.length) body.append(picks);
    if (st.picking) body.append(h("p.nav-note", "Tap the map to choose a destination"));
    if (!st.dest) return;
    body.append(
      input.value ? "" : h("div.nav-dest", kicon("flag"), h("span.k-text", h("b", st.dest.name), st.dest.sub ? h("small", st.dest.sub) : null)),
      segmented(PROFILES.map(([v, l, ic]) => [v, l, ic]), st.profile, (v) => { st.profile = v; st.routes = []; lay.routes.clearLayers(); fetchRoutes(); }, { label: "How are you travelling?", cls: "nav-modes" }));
    if (st.loading) { body.append(h("p.muted.nav-note", "Finding the best route…")); return; }
    if (st.error) { body.append(h("p.nav-note.nav-err", st.error), button("Try again", () => fetchRoutes(), { icon: "repeat" })); return; }
    if (!st.routes.length) return;
    body.append(list(st.routes.map((r, i) => {
      const via = mainRoad(r);
      return row({ lead: kicon(PROFILES.find((x) => x[0] === st.profile)[2]), current: i === st.sel, cls: "nav-route", onclick: () => select(i),
        title: fmtDur(r.duration),
        sub: [fmtDist(r.distance), " · ", h("span", `Arrive ${clock(r.duration)}`), via ? [" · ", h("span", `via ${via}`)] : null, i === 0 ? [" · ", h("span", "Fastest")] : null],
      });
    })));
    const r = st.routes[st.sel];
    body.append(
      h("div.nav-go", h("button.btn.block", { type: "button", onclick: () => start() }, glyph("navigate"), "Start")),
      disclosure("Steps", { sub: `${r.steps.length}` }, list(r.steps.map((s) => row({ lead: kicon(stepIcon(s.type, s.modifier)), title: s.text, value: s.distance ? fmtDist(s.distance) : null })))),
      h("div.nav-handoff", h("small.muted", "Open in"),
        ...handoffs().map(([label, href]) => h("a.btn.small.line", { href, target: "_blank", rel: "noopener" }, label))));
  }
  function handoffs() {
    const { lat, lng } = st.dest, ll = `${lat},${lng}`;
    return [
      ["Google Maps", `https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=${GMODE[st.profile]}`],
      ["Waze", `https://waze.com/ul?ll=${ll}&navigate=yes`],
      ["Apple Maps", `https://maps.apple.com/?daddr=${ll}${APPLE[st.profile]}`],
    ];
  }

  // ── navigate mode ──────────────────────────────────────────────────────────
  const voiceOn = () => { try { return localStorage.getItem("meowfee.navvoice") === "1"; } catch { return false; } };
  function setVoice(on) { try { localStorage.setItem("meowfee.navvoice", on ? "1" : "0"); } catch {} if (!on) speechSynthesis?.cancel(); }

  function start() {
    const r = st.routes[st.sel];
    if (!r || go) return;
    if (!getHere()) { toast("Waiting for your location…"); }
    const stepStart = [];
    let acc = 0;
    for (const s of r.steps) { stepStart.push(acc); acc += s.distance; }
    go = { route: r, stepStart, last: 0, following: true, headingUp: true, heading: 0, spun: 0, offCount: 0, lastReroute: 0, rerouting: false,
      announced: {}, pos: null, prev: null, wake: null, ui: {}, done: false, arrived: false };
    show(false); setPicking(false);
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
    u.then = h("small.nav-then");
    u.top = h("div.nav-top", { role: "status", "aria-live": "polite" }, u.icon, h("div.nav-top-t", u.dist, u.text, u.then));
    u.eta = h("b"); u.left = h("b"); u.km = h("b");
    u.voice = h("button.icon-btn.nav-btn", { type: "button", "aria-label": "Voice guidance", onclick: () => { setVoice(!voiceOn()); paintBtns(); } });
    u.orient = h("button.icon-btn.nav-btn", { type: "button", "aria-label": "Map direction", onclick: () => { go.headingUp = !go.headingUp; paintBtns(); applyRotation(); } });
    u.recenter = h("button.btn.small.nav-recenter", { type: "button", hidden: true, onclick: () => { go.following = true; u.recenter.hidden = true; follow(); } }, glyph("navigate"), "Re-centre");
    u.bottom = h("div.nav-bottom",
      h("div.nav-sum", h("div", u.eta, h("small", "Arrival")), h("div", u.left, h("small", "Time left")), h("div", u.km, h("small", "Distance"))),
      h("div.nav-ctl", u.voice, u.orient, h("button.btn.danger.nav-end", { type: "button", onclick: () => end() }, glyph("close"), "End")));
    stage.append(u.top, u.recenter, u.bottom);
    paintBtns();
  }
  function paintBtns() {
    const u = go.ui, v = voiceOn();
    clear(u.voice); u.voice.append(glyph(v ? "voice" : "mute"));
    u.voice.setAttribute("aria-pressed", String(v)); u.voice.title = v ? "Voice guidance on" : "Voice guidance off";
    clear(u.orient); u.orient.append(glyph(go.headingUp ? "navigate" : "compass"));
    u.orient.setAttribute("aria-pressed", String(go.headingUp)); u.orient.title = go.headingUp ? "Map turns with you" : "North is up";
  }

  function feed(c) {
    if (!go || go.done) return;
    const pos = { lat: c.latitude, lng: c.longitude, acc: c.accuracy ?? 0 };
    const prev = go.pos;
    go.prev = prev; go.pos = pos;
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
    if (!pos) { u.dist.textContent = ""; u.text.textContent = "Waiting for your location…"; return; }
    // where on the route are we? look just around the last spot first, then everywhere
    let pr = project(r.geometry, r.cum, pos, go.last - 5, go.last + 250);
    if (pr.dist > 50) { const all = project(r.geometry, r.cum, pos); if (all.dist < pr.dist - 10) pr = all; }
    go.last = pr.i;
    const total = r.cum[r.cum.length - 1], along = pr.along, left = Math.max(0, total - along);
    // the next manoeuvre: the first step starting ahead of us
    const sf = total / (r.distance || total || 1);
    let k = 1;
    while (k < r.steps.length - 1 && go.stepStart[k] * sf < along - 12) k++;
    const step = r.steps[Math.min(k, r.steps.length - 1)], toStep = Math.max(0, go.stepStart[Math.min(k, r.steps.length - 1)] * sf - along);
    const after = r.steps[k + 1];
    clear(u.icon); u.icon.append(kicon(stepIcon(step.type, step.modifier)));
    u.dist.textContent = step.type === "arrive" && toStep < 30 ? "" : fmtDist(toStep);
    u.text.textContent = go.rerouting ? "Rerouting…" : step.text;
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
  async function offRoute(pos) {
    if (go.rerouting || Date.now() - go.lastReroute < 20000) return;
    go.rerouting = true; go.lastReroute = Date.now(); update();
    const route = await fetchRoutes({ lat: pos.lat, lng: pos.lng }, true);
    if (!go) return;
    go.rerouting = false;
    if (route) {
      const stepStart = []; let acc = 0;
      for (const s of route.steps) { stepStart.push(acc); acc += s.distance; }
      Object.assign(go, { route, stepStart, last: 0, offCount: 0, announced: {} });
      if (voiceOn()) say("Rerouting", "reroute");
    }
    update();
  }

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
