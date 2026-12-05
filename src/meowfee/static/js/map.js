// Map: both of you live, partner's trail, saved places (arrive/leave alerts).
// On your own it's "My places": where you are and the places you save.
import { h, clear, store, bus, toast, fail, formSheet, sheet, confirmBox, ago } from "./core.js";
import { avatarHTML } from "./app/layout.js";
import { socialSrc } from "./community/shared.js";
import { single } from "./app/solo.js";
import { createNav } from "./map/nav.js";
import { glyph, segmented } from "./ui/kit.js";
import { syncGeo } from "./app/device.js";
import { loadMapbox, createGlMap, GL, GL_STYLES, glStyle } from "./map/gl.js";
import { speedWidget } from "./map/speed.js";
import { TRAFFIC_COLORS } from "./map/nav.js";
import { addItem, loadItems, removeItem } from "./ui/items.js";
import { api } from "./application/remote.js";
import { devicePrefs } from "./application/prefs.js";

const divIcon = (o) => (window.L ? window.L.divIcon(o) : o);   // the Mapbox map takes the plain options too
const SPEED_KEY = "meowfee.speedwidget";
const speedOn = () => { try { return devicePrefs.getItem(SPEED_KEY) !== "0"; } catch { return true; } };

export const mapRoutes = { map: { title: () => (single() ? "My places" : "Map"), render: renderMap } };

const accent = () => getComputedStyle(document.documentElement).getPropertyValue("--you").trim() || "#ff6c5f";

export function distanceKm(a, b) {
  const R = 6371, rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// Map tiles from services that need no API key (CARTO now asks for one and
// draws "API KEY REQUIRED" over its tiles). OpenStreetMap's own servers need the
// site in the Referer, which Meowfee's privacy header strips, so the tiles ask for it.
const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const ESRI_ATTR = 'Tiles © <a href="https://www.esri.com">Esri</a>';
const esri = (path, opts = {}) => L.tileLayer(`https://server.arcgisonline.com/ArcGIS/rest/services/${path}/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, maxNativeZoom: 16, attribution: ESRI_ATTR, ...opts });
const isDark = () => document.documentElement.dataset.mode === "dark";
export const MAP_STYLES = [
  ["auto", "✨ Auto", "Streets by day, dark at night"],
  ["streets", "🗺️ Streets", "OpenStreetMap: detailed, every shop and lane"],
  ["soft", "🤍 Soft", "Quiet light grey with labels"],
  ["dark", "🌙 Dark", "Dark grey with labels"],
  ["satellite", "🛰️ Satellite", "Real photos from above"],
  ["humanitarian", "🧭 Humanitarian", "OpenStreetMap, bold colours"],
];
const MAP_SOURCES = {
  streets: () => [L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, referrerPolicy: "strict-origin-when-cross-origin", attribution: OSM_ATTR })],
  soft: () => [esri("Canvas/World_Light_Gray_Base"), esri("Canvas/World_Light_Gray_Reference")],
  dark: () => [esri("Canvas/World_Dark_Gray_Base"), esri("Canvas/World_Dark_Gray_Reference")],
  satellite: () => [esri("World_Imagery", { maxNativeZoom: 18 }), esri("Reference/World_Boundaries_and_Places", { maxNativeZoom: 18 })],
  humanitarian: () => [L.tileLayer("https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png", { maxZoom: 19, subdomains: "abc", referrerPolicy: "strict-origin-when-cross-origin", attribution: `${OSM_ATTR}, HOT` })],
  backup: () => [esri("World_Street_Map", { maxNativeZoom: 18 })],
};
const SRC_KEY = "meowfee.mapstyle";
const mapStyle = () => { try { const v = devicePrefs.getItem(SRC_KEY); return MAP_STYLES.some((x) => x[0] === v) ? v : "auto"; } catch { return "auto"; } };
const resolve = (style) => (style === "auto" ? (isDark() ? "dark" : "streets") : style);
// The tile layers for `map`; if a source keeps failing, fall back to Esri's street map by itself.
function tiles(map, src = resolve(mapStyle())) {
  const group = L.layerGroup(MAP_SOURCES[src]());
  let errors = 0;
  group.eachLayer((layer) => layer.on("tileerror", () => {
    if (++errors !== 6 || !map || src === "backup") return;
    map.removeLayer(group); tiles(map, "backup").addTo(map);
    toast("That map style didn't load, so Meowfee switched to a backup map");
  }));
  return group;
}
function setTiles(map, style) {
  try { devicePrefs.setItem(SRC_KEY, style); } catch {}
  map.eachLayer((l) => l instanceof L.TileLayer && map.removeLayer(l));
  tiles(map).addTo(map);
}
const kmText = (km) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`);
// Rough travel times, straight line × 1.3 for real roads.
function travel(km) {
  const road = km * 1.3, t = (h) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${Math.floor(h)} h ${Math.round((h % 1) * 60)} min`);
  return road < 3 ? `🚶 ${t(road / 5)} walk · 🚗 ${t(road / 30)} drive` : `🚗 ${t(road / (road > 60 ? 80 : 40))} drive`;
}

const pct = (v) => Math.max(0, Math.min(100, Math.round(Number(v)) || 0));   // a number, whatever arrives
const esc = (t) => String(t ?? "").replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]);
/**
 * A person's pin: their photo in a round frame (their initial when there's none), a status
 * bubble above it (the emoji and words they set), and a label under it: name, online dot, battery.
 * tone: "me" | "you" (partner) | "friend" | "pinned" (a spot a friend sent). The point is the
 * middle of the photo.
 */
function pin(user, tone, live = null, { photo = null, status = null } = {}) {
  const b = live?.battery;
  const label = live
    ? `<div class="map-label"><i class="dot${live.online ? " on" : ""}"></i><span>${esc(user?.display_name || "")}</span>${b ? `<span class="map-batt">${b.charging ? "⚡" : "🔋"}${pct(b.level)}%</span>` : ""}</div>`
    : `<div class="map-label"><span>You</span></div>`;
  const st = status?.text || status?.emoji
    ? `<div class="map-status">${status.emoji ? `<span class="map-status-e">${esc(String(status.emoji).slice(0, 8))}</span>` : ""}${status.text ? `<span class="map-status-t">${esc(String(status.text).slice(0, 40))}</span>` : ""}</div>`
    : "";
  const face = photo ? `<img class="av-img" src="${esc(photo)}" alt="" draggable="false">` : avatarHTML(user);
  return divIcon({ className: "map-mark-wrap", iconSize: [160, 78], iconAnchor: [80, 23],
    html: `<div class="map-mark${st ? " has-status" : ""}">${st}<div class="map-pin t-${tone}">${face}</div>${label}</div>` });
}
/** What the partner's pin says: the status they set, else what they're doing. */
const partnerStatus = (l) => (l?.status?.text || l?.status?.emoji ? l.status : l?.activity?.text ? l.activity : null);
/** Everything you can know about your partner, for the pin's pop-up. */
function partnerPopup(l) {
  const p = l.location, b = l.battery, st = l.status, act = l.activity;
  const row = (k, v) => (v ? `<tr><td>${k}</td><td>${v}</td></tr>` : "");
  const online = l.online ? (l.app_state === "active" ? "🟢 In Meowfee now" : "🟢 Online") : l.last_seen ? `⚪ Last seen ${ago(l.last_seen)}` : "⚪ Offline";
  return `<div class="map-pop"><b>${esc(store.partner?.display_name || "")}</b><table>
    ${row("Status", online)}
    ${row("Doing", st?.text ? `${esc(st.emoji || "")} ${esc(st.text)}` : act?.text ? `${esc(act.emoji || "")} ${esc(act.text)}` : "")}
    ${row("Battery", b ? `${b.charging ? "⚡ Charging, " : "🔋 "}${pct(b.level)}%` : "")}
    ${row("Place", l.place ? `📍 ${esc(l.place)}` : "")}
    ${row("Speed", Number(p?.speed) > 1 ? `${Math.round(Number(p.speed) * 3.6)} km/h` : "")}
    ${row("Location", p ? `±${Math.round(Number(p.acc) || 0)} m · ${esc(ago(p.at))}` : "")}
  </table></div>`;
}

/** The small map on Home. Made once and kept: later calls only move the pins
 * (it used to be rebuilt on every live update, piling up maps and slowing things). */
export function miniMap(el) {
  if (!window.L) return;
  const p = store.live.partner?.location;
  if (!p) return;
  if (!el._map) {
    const m = L.map(el, { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, keyboard: false }).setView([p.lat, p.lng], 15);
    tiles(m).addTo(m);
    el._map = m; el._pins = L.layerGroup().addTo(m);
    // Leaflet measures its box once; measure again whenever the box changes size
    // (it first appears while the card is still settling in).
    // (moving the map into a refreshed card detaches it for a moment: only clean up
    // once it has really been gone for a while)
    const ro = new ResizeObserver(() => {
      if (el.isConnected) { m.invalidateSize(); return; }
      setTimeout(() => { if (!el.isConnected) { ro.disconnect(); try { m.remove(); } catch {} el._map = null; } }, 3000);
    });
    ro.observe(el);
    for (const ms of [120, 450, 1000]) setTimeout(() => el.isConnected && m.invalidateSize(), ms);
  }
  updateMiniMap(el);
}
export function updateMiniMap(el) {
  const m = el._map, p = store.live.partner?.location;
  if (!m || !p) return;
  el._pins.clearLayers();
  L.marker([p.lat, p.lng], { icon: pin(store.partner, "you", store.live.partner, { status: partnerStatus(store.live.partner) }) }).addTo(el._pins);
  const me = store.live.me?.location;
  if (me) L.marker([me.lat, me.lng], { icon: pin(store.me, "me") }).addTo(el._pins);
  const key = `${p.lat.toFixed(4)},${p.lng.toFixed(4)},${me ? me.lat.toFixed(4) + "," + me.lng.toFixed(4) : ""}`;
  if (key === el._view) return;   // only re-frame when someone actually moved
  el._view = key;
  if (me && distanceKm(p, me) < 30) m.fitBounds([[p.lat, p.lng], [me.lat, me.lng]], { padding: [30, 30], maxZoom: 16 });
  else m.setView([p.lat, p.lng], 15);
}

async function renderMap(view) {
  // Mapbox GL when the server has a Mapbox token, else Leaflet (also if Mapbox can't load)
  const token = store.features?.mapbox_token;
  let gl = false;
  if (token) { try { await loadMapbox(); gl = true; } catch { toast("Mapbox didn't load, so Meowfee is using the basic map"); } }
  if (!gl && !window.L) { view.append(h("p", "The map library didn't load — check your connection.")); return; }
  const L = gl ? GL : window.L;
  try { const lv = await api("/api/live"); store.live.me = { ...store.live.me, ...lv.me }; store.live.partner = lv.partner; } catch {}
  const box = h("div.map-full");
  const stage = h("div.map-stage", box);
  const info = h("div.card", { style: { marginTop: "12px" } });
  const friendsInfo = h("div.card.map-friends", { style: { marginTop: "12px" } });
  let friends = [], myShares = [], friendsShown = false;
  let showTrail = false;
  view.append(
    h("div.chips", { style: { marginBottom: "10px" } },
      h("button.chip", { id: "dir-chip", onclick: () => nav.toggle() }, glyph("route"), "Directions"),
      store.partner ? h("button.chip", { onclick: () => focus("partner") }, glyph("map"), store.partner.display_name) : null,
      h("button.chip", { onclick: () => focus("me") }, glyph("user"), "Me"),
      h("button.chip.map-sharebtn", { onclick: () => shareSheet() }, glyph("share"), "Share location"),
      h("button.chip", { id: "friends-chip", onclick: () => focus("friends") }, glyph("users"), "Friends"),
      store.partner ? h("button.chip", { onclick: () => focus("both") }, glyph("users"), "Both") : null,
      store.partner ? h("button.chip", { id: "trail-chip", onclick: async (e) => { showTrail = !showTrail; e.currentTarget.classList.toggle("on", showTrail); await drawTrail(); } }, glyph("clock"), "Their day") : null,
      h("button.chip", { onclick: () => addPlace() }, glyph("add"), "Save place"),
      h("button.chip" + (speedOn() ? ".on" : ""), { title: "Live speed", onclick: (e) => { const on = !speedOn(); try { devicePrefs.setItem(SPEED_KEY, on ? "1" : "0"); } catch {} e.currentTarget.classList.toggle("on", on); toggleSpeed(on); } }, glyph("navigate"), "Speed"),
      store.features?.traffic ? h("button.chip", { id: "traffic-chip", onclick: (e) => { showTraffic = !showTraffic; e.currentTarget.classList.toggle("on", showTraffic); drawIncidents(); } }, glyph("alert"), "Traffic") : null,
      h("button.chip", { title: "Change the map style", onclick: () => sheet("Map style", (close) => h("ul.list", (gl ? GL_STYLES : MAP_STYLES).map(([k, l, d]) =>
        h("li", { style: { cursor: "pointer" }, onclick: () => { if (gl) map.setStyle(k); else setTiles(map, k); close(); } }, h("div.grow", h("b", l), h("br"), h("small", d)), (gl ? glStyle() : mapStyle()) === k ? h("span", "✓") : null)))) }, glyph("grid"), "Map style")),
    stage, info, friendsInfo);

  let showTraffic = false, offSpeed = null;
  const toggleSpeed = (on) => { offSpeed?.(); offSpeed = on ? speedWidget(stage) : null; };
  const map = gl ? createGlMap(box, { token }) : L.map(box, { zoomControl: true }).setView([20, 0], 2);
  // Set when you leave the map: anything still waiting (the server, your location, a timer)
  // must not touch a map that's been taken down.
  let gone = false;
  if (!gl) tiles(map).addTo(map);
  else {   // Mapbox's own live location: blue dot, heading cone and accuracy circle
    const geo = new window.mapboxgl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, showUserHeading: true, showAccuracyCircle: true });
    map.gl.addControl(geo, "top-right");
    map.gl.on("load", () => { if (!gone && navigator.geolocation) try { geo.trigger(); } catch {} });
  }
  const layers = { partner: null, partnerAcc: null, me: null, link: null, trail: null, places: L.layerGroup().addTo(map), incidents: L.layerGroup().addTo(map), friends: L.layerGroup().addTo(map) };
  // Your own dot from this device, even if you don't share your location with your partner.
  let here = null;
  const partnerNow = () => (store.partner ? { name: store.partner.display_name, loc: store.live.partner?.location } : null);
  const nav = createNav({ map, stage, getHere: () => here, getPartner: partnerNow, getPlaces: () => loadItems("place"), onMode: () => drawPins(), lib: L });
  map.on("click", (e) => nav.mapClick(e.latlng));
  map.on("contextmenu", (e) => nav.pickAt(e.latlng));   // long-press / right-click: directions to here
  const watch = navigator.geolocation?.watchPosition((pos) => {
    here = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy, at: Date.now() / 1000 };
    drawPins();
    nav.feed(pos.coords);
  }, () => {}, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });

  function drawPins() {
    if (gone) return;
    const p = store.live.partner?.location, me = here || store.live.me?.location;
    for (const k of ["partner", "partnerAcc", "me", "link"]) if (layers[k]) { map.removeLayer(layers[k]); layers[k] = null; }
    if (p) {
      layers.partnerAcc = L.circle([p.lat, p.lng], { radius: Math.min(p.acc || 0, 500), color: accent(), weight: 1, fillOpacity: 0.08 }).addTo(map);
      layers.partner = L.marker([p.lat, p.lng], { icon: pin(store.partner, "you", store.live.partner, { status: partnerStatus(store.live.partner) }), zIndexOffset: 1000 }).addTo(map)
        .bindPopup(partnerPopup(store.live.partner), { maxWidth: 260 });
    }
    if (me && !nav.navigating && !gl) {   // while navigating, the route arrow is your dot (Mapbox draws its own)
      layers.me = L.layerGroup([
        L.circle([me.lat, me.lng], { radius: Math.min(me.acc || 0, 300), color: "var(--me)", weight: 1, fillOpacity: 0.08, interactive: false }),
        L.marker([me.lat, me.lng], { icon: pin(store.me, "me") }).bindPopup(`<b>You</b><br>±${Math.round(me.acc || 0)} m`),
      ]).addTo(map);
    }
    if (p && me) {   // a dashed line between you two, with the distance in the middle
      const km = distanceKm(p, me);
      layers.link = L.layerGroup([
        L.polyline([[me.lat, me.lng], [p.lat, p.lng]], { color: accent(), weight: 3, opacity: 0.7, dashArray: "6 8" }),
        L.marker([(p.lat + me.lat) / 2, (p.lng + me.lng) / 2], { interactive: false,
          icon: divIcon({ className: "", html: `<div class="map-dist">💞 ${kmText(km)}</div>`, iconSize: [90, 26], iconAnchor: [45, 13] }) }),
      ]).addTo(map);
    }
    drawInfo();
  }
  function drawInfo() {
    const l = store.live.partner || {}, p = l.location, me = here || store.live.me?.location;
    clear(info);
    if (single()) {   // your own map: no one else's dot to wait for
      info.append(h("p", h("b", "Your places")), h("p.muted", h("small", "Save the places that matter (home, work, the gym) with ➕ Save place. Only you see this map.")));
      return;
    }
    if (l.paused_until > Date.now() / 1000) { info.append(h("p", `⏸ ${(store.partner?.display_name ?? "your partner")} paused sharing.`)); return; }
    if (!p) {
      info.append(h("p", l.sharing?.location ? `Waiting for ${(store.partner?.display_name ?? "your partner")}'s location…` : `${(store.partner?.display_name ?? "your partner")} isn't sharing their location.`));
    } else {
      const km = me ? distanceKm(p, me) : null, b = l.battery;
      const stat = (big, small) => h("div.map-stat", h("b", big), h("small", small));
      info.append(
        h("div.row",
          h("div.grow", h("b", (store.partner?.display_name ?? "your partner")), h("br"),
            h("small", `${l.place ? `At ${l.place} · ` : ""}updated ${ago(p.at)} · ±${Math.round(p.acc || 0)} m`)),
          h("a.btn.small", { href: `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`, target: "_blank", rel: "noopener" }, "Directions")),
        h("div.map-stats",
          km != null ? stat(kmText(km), "apart") : stat("—", "share yours to see the distance"),
          b ? stat(`${b.charging ? "⚡" : "🔋"} ${b.level}%`, b.charging ? "charging" : "battery") : null,
          l.status?.text ? stat(l.status.emoji || "💬", l.status.text) : l.activity?.text ? stat(l.activity.emoji || "🏃", l.activity.text) : null,
          stat(l.online ? "🟢" : "⚪", l.online ? "online" : l.last_seen ? `seen ${ago(l.last_seen)}` : "offline")),
        km != null ? h("p.muted", h("small", travel(km))) : null);
    }
    if (!store.sharing?.location) info.append(h("p.muted", h("small", "You're not sharing your location. Turn it on from the sharing button at the top.")));
  }
  // ── friends on the map, and sharing your location with them ──
  const friendLabel = (p) => (p.live ? (p.until ? `live · until ${new Date(p.until * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "live") : `pinned ${ago(p.location.at)}`);
  function drawFriends() {
    layers.friends.clearLayers();
    for (const p of friends) {
      const loc = p.location;
      if (!loc) continue;
      const user = { display_name: p.name, profile: {} };
      L.marker([loc.lat, loc.lng], { icon: pin(user, p.live ? "friend" : "pinned", { online: p.live }, { photo: socialSrc(p.avatar), status: p.status }) })
        .addTo(layers.friends)
        .bindPopup(h("div.map-pop", h("b", p.name), h("br"), h("small", friendLabel(p)), h("br"),
          h("a", { href: `https://www.google.com/maps/dir/?api=1&destination=${loc.lat},${loc.lng}`, target: "_blank", rel: "noopener" }, "Directions")));
    }
    const chip = document.getElementById("friends-chip");
    if (chip) { chip.hidden = !friends.length; chip.lastChild.textContent = friends.length ? `Friends (${friends.length})` : "Friends"; }
    drawFriendsInfo();
  }
  function drawFriendsInfo() {
    clear(friendsInfo);
    const me = here || store.live.me?.location;
    // Always on, like with your partner: your friends see you on their map until you turn it off.
    const always = h("input", { type: "checkbox", checked: !!store.sharing?.friends_location, "aria-label": "Always show my location to friends" });
    always.addEventListener("change", async () => {
      const on = always.checked;
      try {
        if (on && navigator.geolocation) await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, () => no(new Error("Allow location in your browser to share it")), { timeout: 15000 }));
        const { saveSharing } = await import("./app/settings.js");
        await saveSharing({ friends_location: on });
        toast(on ? "Your friends can see you on their map" : "Friends can't see you on the map any more"); loadFriends();
      } catch (e) { always.checked = !on; fail(e); }
    });
    friendsInfo.append(
      h("div.map-always", h("div.grow", h("b", "Always show my location to friends"), h("br"),
        h("small.muted", "Like with your partner: your friends see where you are, all the time, until you turn this off. Pausing sharing hides you.")),
        h("label.switch", always, h("span"))),
      h("div.row.between", { style: { marginTop: "12px" } }, h("b", "Friends on the map"), h("button.btn.small.ghost", { type: "button", onclick: () => shareSheet() }, "Share location")));
    if (!friends.length) friendsInfo.append(h("p.muted", h("small", "No friends are sharing with you yet. They appear here, all the time, once they turn on “Always show my location to friends” (or when they send you their location).")));
    else friendsInfo.append(h("ul.list", friends.map((p) => h("li", { style: { cursor: "pointer" }, onclick: () => { map.setView([p.location.lat, p.location.lng], 16); } },
      h("span.map-fdot" + (p.live ? ".live" : ""), { "aria-hidden": "true" }),
      h("div.grow", h("b.no-i18n", p.name), h("br"), h("small.muted", `${friendLabel(p)}${me ? ` · ${kmText(distanceKm(p.location, me))} away` : ""}`))))));
    if (myShares.length) {
      friendsInfo.append(h("p", h("small", h("b", "You're sharing: ")), ...myShares.map((x) => h("span.chip.on", { style: { marginRight: "6px" } },
        `${x.mode === "live" ? "📡 Live" : "📍 Pin"} with ${x.viewer ? (friendName(x.viewer) || "1 person") : "all friends"} · ${x.always || !x.until ? "always" : `until ${new Date(x.until * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}`)),
        h("button.btn.small.danger", { type: "button", style: { marginLeft: "6px" }, onclick: stopSharing }, "Stop sharing")));
    }
  }
  let people = [];
  const friendName = (id) => people.find((x) => x.id === id)?.name;
  async function loadFriends() {
    try {
      [friends, myShares] = await Promise.all([api("/api/map/people"), api("/api/map/shares")]);
      if (gone) return;
      drawFriends();
      // first time: nothing else to look at yet (no partner or own position)? show the friends
      if (!friendsShown && friends.length && !store.live.partner?.location && !here && !store.live.me?.location) focus("friends");
      friendsShown = true;
    } catch {}
  }
  async function stopSharing() {
    try { await api("/api/map/shares", { method: "DELETE" }); store.sharing = { ...store.sharing, friends_location: false }; try { devicePrefs.removeItem("meowfee.liveshare.until"); } catch {} syncGeo(); toast("Stopped sharing your location"); loadFriends(); } catch (e) { fail(e); }
  }
  const currentSpot = () => here || store.live.me?.location || new Promise((ok, no) => navigator.geolocation
    ? navigator.geolocation.getCurrentPosition((pos) => ok({ lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy }), () => no(new Error("Allow location in your browser to share it")), { enableHighAccuracy: true, timeout: 15000 })
    : no(new Error("This browser can't find your location")));
  async function shareSheet() {
    try {
      people = [...(store.partner ? [{ id: store.partner.id, name: store.partner.display_name }] : [])];
      for (const f of (await api("/api/social/friends")).friends || []) if (!people.some((x) => x.id === f.id)) people.push({ id: f.id, name: f.name });
    } catch {}
    if (!people.length) return toast("Add friends (Together → Friends) to share your location with them");
    sheet("Share your location", (close) => {
      let mode = "live", minutes = 0, to = "friends";
      const picked = new Set();
      const body = h("div.stack");
      const draw = () => body.replaceChildren(
        segmented([["live", "📡 Live"], ["once", "📍 Just once"]], mode, (k) => { mode = k; draw(); }, { label: "How to share" }),
        h("small.muted", mode === "live" ? "They see where you are as you move: always (until you stop), or for a while." : "They get a pin of where you are now. It stays on their map for an hour."),
        mode === "live" ? segmented([["0", "Always"], ["15", "15 min"], ["60", "1 hour"], ["480", "8 hours"]], String(minutes), (k) => { minutes = Number(k); }, { label: "For how long", small: true }) : null,
        segmented([["friends", "All friends"], ["pick", "Choose people"]], to, (k) => { to = k; draw(); }, { label: "With whom", small: true }),
        to === "pick" ? h("div.map-pick", people.map((p) => {
          const c = h("input", { type: "checkbox", checked: picked.has(p.id), onchange: () => (c.checked ? picked.add(p.id) : picked.delete(p.id)) });
          return h("label.row", c, h("span.no-i18n", p.name));
        })) : null,
        h("button.btn.block", { type: "button", onclick: async (e) => {
          if (to === "pick" && !picked.size) return toast("Pick at least one person");
          const btn = e.currentTarget; btn.disabled = true;
          try {
            const spot = mode === "once" ? await currentSpot() : {};
            await api("/api/map/shares", { method: "POST", body: { mode, to: to === "friends" ? "friends" : [...picked], ...(mode === "live" ? { minutes } : { lat: spot.lat, lng: spot.lng, acc: spot.acc }) } });
            if (mode === "live" && minutes === 0 && to === "friends") store.sharing = { ...store.sharing, friends_location: true };
            if (mode === "live") {
              const until = minutes === 0 ? Date.now() / 1000 + 3650 * 86400 : Date.now() / 1000 + minutes * 60;
              try { devicePrefs.setItem("meowfee.liveshare.until", String(Math.max(until, Number(devicePrefs.getItem("meowfee.liveshare.until")) || 0))); } catch {}
              syncGeo(); if (minutes) setTimeout(syncGeo, minutes * 60000 + 2000);
            }
            toast(mode === "live" ? "Sharing your live location" : "Location sent");
            close(); loadFriends();
          } catch (err) { fail(err); } finally { btn.disabled = false; }
        } }, mode === "live" ? "Start sharing" : "Send my location"));
      draw();
      return body;
    });
  }

  function focus(which) {
    const p = store.live.partner?.location, me = store.live.me?.location;
    if (which === "friends") {
      const pts = friends.map((f) => [f.location.lat, f.location.lng]);
      if (me) pts.push([me.lat, me.lng]);
      if (pts.length === 1) map.setView(pts[0], 15); else if (pts.length) map.fitBounds(pts, { padding: [40, 40] });
      return;
    }
    if (which === "partner" && p) map.setView([p.lat, p.lng], 16);
    else if (which === "me" && (here || me)) map.setView([(here || me).lat, (here || me).lng], 16);
    else if (which === "both" && p && me) map.fitBounds([[p.lat, p.lng], [me.lat, me.lng]], { padding: [40, 40], maxZoom: 16 });
    else if (which === "me" && navigator.geolocation) navigator.geolocation.getCurrentPosition((pos) => !gone && map.setView([pos.coords.latitude, pos.coords.longitude], 15), () => toast("Couldn't get your location"));
    else toast("No location yet");
  }
  async function drawTrail() {
    if (layers.trail) { map.removeLayer(layers.trail); layers.trail = null; }
    if (!showTrail) return;
    const pts = await api("/api/locations?who=partner&hours=24");
    if (gone) return;
    if (pts.length < 2) { toast("No trail for today yet"); return; }
    layers.trail = L.layerGroup([
      L.polyline(pts.map((x) => [x.lat, x.lng]), { color: accent(), weight: 4, opacity: .7 }),
      ...pts.filter((_, i) => i % Math.ceil(pts.length / 12) === 0).map((x) => L.circleMarker([x.lat, x.lng], { radius: 4, color: accent() }).bindTooltip(new Date(x.at * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }))),
    ]).addTo(map);
    map.fitBounds(L.latLngBounds(pts.map((x) => [x.lat, x.lng])), { padding: [30, 30] });
  }
  async function drawPlaces() {
    layers.places.clearLayers();
    const places = await loadItems("place");
    if (gone) return;
    for (const pl of places) {
      L.circle([pl.lat, pl.lng], { radius: pl.radius || 150, color: "#8b5cf6", weight: 1, fillOpacity: 0.1 }).addTo(layers.places);
      L.marker([pl.lat, pl.lng], { icon: L.divIcon({ className: "", html: `<div style="font-size:22px">${esc(String(pl.emoji || "⭐").slice(0, 8))}</div>`, iconSize: [24, 24], iconAnchor: [12, 12] }) })
        .addTo(layers.places).bindPopup(h("div", h("b", pl.name), h("br"), h("small", store.partner ? `${pl.radius || 150} m · arrival alerts on` : `${pl.radius || 150} m`), h("br"),
          h("button.btn.small.line", { style: { marginTop: "6px" }, onclick: async () => { if (await confirmBox(`Remove “${pl.name}”?`)) { await removeItem("place", pl.id).catch(fail); drawPlaces(); } } }, "Remove")));
    }
  }
  function addPlace() {
    const c = map.getCenter();
    formSheet("Save a place", [
      { name: "name", label: "Name", placeholder: "Home, Work, Gym…", required: true },
      { name: "emoji", label: "Icon", type: "chips", value: "🏠", options: ["🏠", "🏢", "🏫", "🏋️", "☕", "🛒", "🏥", "⭐"] },
      { name: "radius", label: "Radius (metres)", type: "number", value: 150 },
      { name: "where", label: "Location", type: "select", value: "center", options: [["center", "Centre of the map now"], ["me", "Where I am now"]] },
    ], async (d) => {
      let lat = c.lat, lng = c.lng;
      if (d.where === "me") {
        const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { timeout: 15000 }));
        lat = pos.coords.latitude; lng = pos.coords.longitude;
      }
      await addItem("place", { name: d.name, emoji: d.emoji, radius: d.radius || 150, lat, lng });
      toast(store.partner ? `Saved — you'll both get a note when someone arrives or leaves ${d.name}` : `Saved ${d.name}`);
      drawPlaces();
    }, { submit: "Save place" });
  }

  // accidents, jams, closures and road works in view (TomTom), refreshed as you move the map
  let incTimer = 0;
  async function drawIncidents() {
    layers.incidents.clearLayers();
    if (!showTraffic || gone) return;
    const b = map.getBounds();
    let res;
    try { res = await api(`/api/nav/incidents?w=${b.getWest().toFixed(4)}&s=${b.getSouth().toFixed(4)}&e=${b.getEast().toFixed(4)}&n=${b.getNorth().toFixed(4)}`); }
    catch (e) { toast(e.message || "Couldn't load traffic"); return; }
    if (gone || !showTraffic || res.unavailable) return;
    const ICON = { accident: "💥", jam: "🚗", road_closed: "⛔", road_works: "🚧", lane_closed: "🚧", flooding: "🌊", broken_down: "🛻" };
    for (const i of res.incidents) {
      L.marker([i.lat, i.lng], { icon: divIcon({ className: "", iconSize: [26, 26], iconAnchor: [13, 13], html: `<div class="map-inc" style="border-color:${i.magnitude >= 3 ? TRAFFIC_COLORS.jam : TRAFFIC_COLORS.slow}">${ICON[i.kind] || "⚠️"}</div>` }) })
        .addTo(layers.incidents).bindPopup(`<b>${esc(i.text || i.kind.replace("_", " "))}</b>${i.from ? `<br><small>${esc(i.from)} → ${esc(i.to)}</small>` : ""}${i.delay ? `<br><small>+${Math.round(i.delay / 60)} min</small>` : ""}`);
    }
  }
  map.on("moveend", () => { clearTimeout(incTimer); if (showTraffic) incTimer = setTimeout(drawIncidents, 800); });
  if (speedOn()) toggleSpeed(true);
  drawPins(); drawPlaces(); drawFriendsInfo(); loadFriends();
  // friends move: their phones tell the server, which tells us (and we check every half minute too)
  let friendsTimer = setInterval(loadFriends, 30000), reloadSoon = 0;
  const soon = () => { clearTimeout(reloadSoon); reloadSoon = setTimeout(loadFriends, 1500); };
  focus(store.live.partner?.location && store.live.me?.location ? "both" : store.live.partner?.location ? "partner" : "me");
  setTimeout(() => !gone && map.invalidateSize(), 200);
  const offs = [bus.on("live", drawPins), bus.on("mylocation", drawPins), bus.on("items", ({ kind }) => kind === "place" && drawPlaces()),
    bus.on("ws:maploc", soon), bus.on("ws:mapshare", soon)];
  return () => { gone = true; clearInterval(friendsTimer); clearTimeout(reloadSoon); clearTimeout(incTimer); offSpeed?.(); nav.destroy(); offs.forEach((o) => o()); if (watch != null) navigator.geolocation.clearWatch(watch); map.remove(); };
}
