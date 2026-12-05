import { devicePrefs } from "../application/prefs.js";
// map/gl — Mapbox GL JS as the map, behind the small part of Leaflet's API that map.js and
// map/nav.js use (layer groups, polylines, circles, div-icon markers with pop-ups, fitBounds…),
// so the same code draws partner, places, trail, routes and navigation on either map.
// Only used when the server has a Mapbox token (MEOWFEE_MAPBOX_TOKEN, public pk.*).
const VERSION = "3.8.0";   // pinned; served from api.mapbox.com (allowed by the CSP)
const BASE = `https://api.mapbox.com/mapbox-gl-js/v${VERSION}/`;
let loading = null;

/** Load Mapbox GL once; resolves to window.mapboxgl (or rejects). */
export function loadMapbox() {
  if (window.mapboxgl) return Promise.resolve(window.mapboxgl);
  loading ||= new Promise((res, rej) => {
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = BASE + "mapbox-gl.css";
    document.head.append(css);
    const s = document.createElement("script");
    s.src = BASE + "mapbox-gl.js"; s.async = true;
    s.onload = () => (window.mapboxgl ? res(window.mapboxgl) : rej(new Error("Mapbox didn't load")));
    s.onerror = () => { loading = null; rej(new Error("Mapbox didn't load")); };
    document.head.append(s);
  });
  return loading;
}

export const GL_STYLES = [
  ["auto", "✨ Auto", "Streets by day, dark at night"],
  ["streets", "🗺️ Streets", "Mapbox Streets"],
  ["nav", "🚗 Driving", "Made for navigation, day or night"],
  ["soft", "🤍 Soft", "Quiet light map"],
  ["dark", "🌙 Dark", "Dark map"],
  ["satellite", "🛰️ Satellite", "Photos from above, with streets"],
  ["outdoors", "⛰️ Outdoors", "Terrain, trails and parks"],
];
const isDark = () => document.documentElement.dataset.mode === "dark";
const STYLE_URL = {
  streets: "streets-v12", soft: "light-v11", dark: "dark-v11", satellite: "satellite-streets-v12", outdoors: "outdoors-v12",
  nav: () => (isDark() ? "navigation-night-v1" : "navigation-day-v1"),
};
const KEY = "meowfee.glstyle";
export const glStyle = () => { try { const v = devicePrefs.getItem(KEY); return GL_STYLES.some((x) => x[0] === v) ? v : "auto"; } catch { return "auto"; } };
function styleUrl(k = glStyle()) {
  const v = k === "auto" ? (isDark() ? "dark-v11" : "streets-v12") : STYLE_URL[k];
  return `mapbox://styles/mapbox/${typeof v === "function" ? v() : v}`;
}

let seq = 0;
const ll = (p) => (Array.isArray(p) ? [p[1], p[0]] : [p.lng, p.lat]);   // Leaflet [lat, lng] -> GL [lng, lat]
const cssColor = (c, el) => {
  if (!String(c).startsWith("var(")) return c;
  const v = getComputedStyle(el || document.documentElement).getPropertyValue(c.slice(4, -1).trim()).trim();
  return v || "#ff6c5f";
};
function circleRing(lat, lng, radius) {
  const pts = [], R = 6371000, d = radius / R, la = (lat * Math.PI) / 180, lo = (lng * Math.PI) / 180;
  for (let i = 0; i <= 64; i++) {
    const b = (i / 64) * 2 * Math.PI;
    const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
    const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
    pts.push([(lo2 * 180) / Math.PI, (la2 * 180) / Math.PI]);
  }
  return pts;
}

/** A Leaflet-like map on Mapbox GL. `glMap.gl` is the real mapboxgl.Map. */
export function createGlMap(box, { token, center = [20, 0], zoom = 2 } = {}) {
  const mapboxgl = window.mapboxgl;
  mapboxgl.accessToken = token;
  const gl = new mapboxgl.Map({ container: box, style: styleUrl(), center: ll(center), zoom, attributionControl: true, cooperativeGestures: false });
  gl.addControl(new mapboxgl.NavigationControl({ visualizePitch: true }), "top-right");
  const live = new Set();          // shapes on the map: re-added after a style change
  let ready = false;
  const waiting = [];
  const whenReady = (fn) => (ready ? fn() : waiting.push(fn));
  gl.on("load", () => { ready = true; waiting.splice(0).forEach((fn) => fn()); });
  gl.on("style.load", () => { if (ready) live.forEach((s) => s._add()); });

  const handlers = new Map();
  const wrap = (fn) => (e) => fn({ latlng: e.lngLat ? { lat: e.lngLat.lat, lng: e.lngLat.lng } : null, originalEvent: e.originalEvent });
  const api = {
    gl, isGl: true,
    on(ev, fn) { const w = wrap(fn); handlers.set(fn, w); gl.on(ev, w); return api; },
    off(ev, fn) { const w = handlers.get(fn); if (w) gl.off(ev, w); return api; },
    setView(c, z, o = {}) { gl.easeTo({ center: ll(c), zoom: z ?? gl.getZoom(), duration: o.animate === false ? 0 : (o.duration ?? 0.6) * 1000 }); return api; },
    panTo(c) { gl.panTo(ll(c)); return api; },
    getCenter() { const c = gl.getCenter(); return { lat: c.lat, lng: c.lng }; },
    getZoom() { return gl.getZoom(); },
    getBounds() { return gl.getBounds(); },
    fitBounds(b, o = {}) {
      const pts = (b._pts || b).map(ll);
      if (!pts.length) return api;
      const bounds = pts.reduce((acc, p) => acc.extend(p), new mapboxgl.LngLatBounds(pts[0], pts[0]));
      const p = o.padding || [40, 40], tl = o.paddingTopLeft || p, br = o.paddingBottomRight || p;
      gl.fitBounds(bounds, { padding: { left: tl[0], top: tl[1], right: br[0], bottom: br[1] }, maxZoom: o.maxZoom ?? 17, duration: o.animate === false ? 0 : 700 });
      return api;
    },
    invalidateSize() { gl.resize(); return api; },
    panBy() { return api; },
    dragging: { enable() { gl.dragPan.enable(); }, disable() { gl.dragPan.disable(); } },
    getContainer() { return box; },
    removeLayer(x) { x?.remove?.(); return api; },
    closePopup() { document.querySelectorAll(".mapboxgl-popup").forEach((p) => p.remove()); },
    setStyle(k) { try { devicePrefs.setItem(KEY, k); } catch {} gl.setStyle(styleUrl(k)); },
    remove() { live.clear(); gl.remove(); },
    _live: live, _whenReady: whenReady,
  };
  return api;
}

// ── shapes (Leaflet-like) ─────────────────────────────────────────────────────
class Shape {
  addTo(target) {
    if (target._isGroup) { target._add(this); return this; }
    this._map = target; target._live.add(this); target._whenReady(() => this._map && this._add());
    return this;
  }
  remove() { if (!this._map) return this; this._drop(); this._map._live.delete(this); this._map = null; return this; }
  bindPopup(content, o = {}) { this._popup = [content, o]; this._applyPopup?.(); return this; }
  bindTooltip(text) { this._tip = text; return this; }
  on(ev, fn) { (this._on ||= []).push([ev, fn]); return this; }
}

class Line extends Shape {
  constructor(latlngs, o = {}, kind = "line") { super(); this.pts = latlngs; this.o = o; this.kind = kind; this.id = `mf-${kind}-${++seq}`; }
  _add() {
    const gl = this._map.gl, o = this.o, el = gl.getContainer();
    if (gl.getSource(this.id)) return;
    const coords = this.pts.map(ll);
    gl.addSource(this.id, { type: "geojson", data: { type: "Feature", geometry: this.kind === "fill" ? { type: "Polygon", coordinates: [coords] } : { type: "LineString", coordinates: coords } } });
    const color = cssColor(o.color || "#2f6df6", el);
    if (this.kind === "fill") {
      gl.addLayer({ id: this.id, type: "fill", source: this.id, paint: { "fill-color": cssColor(o.fillColor || o.color || "#2f6df6", el), "fill-opacity": o.fillOpacity ?? 0.2 } });
      gl.addLayer({ id: this.id + "-o", type: "line", source: this.id, paint: { "line-color": color, "line-width": o.weight ?? 1 } });
    } else {
      const paint = { "line-color": color, "line-width": o.weight ?? 3, "line-opacity": o.opacity ?? 1 };
      if (o.dashArray) paint["line-dasharray"] = String(o.dashArray).split(/[ ,]+/).map((n) => Number(n) / Math.max(1, o.weight ?? 3));
      gl.addLayer({ id: this.id, type: "line", source: this.id, layout: { "line-cap": o.lineCap || "round", "line-join": o.lineJoin || "round" }, paint });
    }
    for (const [ev, fn] of this._on || []) { gl.on(ev, this.id, fn); gl.on("mouseenter", this.id, () => (gl.getCanvas().style.cursor = "pointer")); gl.on("mouseleave", this.id, () => (gl.getCanvas().style.cursor = "")); }
    if (this._popup) gl.on("click", this.id, (e) => popupAt(gl, e.lngLat, ...this._popup));
  }
  _drop() {
    const gl = this._map.gl;
    try { for (const id of [this.id + "-o", this.id]) if (gl.getLayer(id)) gl.removeLayer(id); if (gl.getSource(this.id)) gl.removeSource(this.id); } catch {}
  }
}

function popupAt(gl, lngLat, content, o = {}) {
  const p = new window.mapboxgl.Popup({ maxWidth: `${o.maxWidth || 260}px`, offset: 18 }).setLngLat(lngLat);
  if (typeof content === "string") p.setHTML(content); else p.setDOMContent(content);
  return p.addTo(gl);
}
function popupOf(content, o = {}) {
  const p = new window.mapboxgl.Popup({ maxWidth: `${o.maxWidth || 260}px`, offset: 24 });
  if (typeof content === "string") p.setHTML(content); else p.setDOMContent(content);
  return p;
}

class Marker extends Shape {
  constructor(at, o = {}) {
    super(); this.at = at; this.o = o;
    const icon = o.icon?.options || o.icon || {};
    const wrap = document.createElement("div");
    wrap.className = icon.className || "";
    const [w, hgt] = icon.iconSize || [24, 24], [ax, ay] = icon.iconAnchor || [w / 2, hgt / 2];
    Object.assign(wrap.style, { width: `${w}px`, height: `${hgt}px`, zIndex: String(1000 + (o.zIndexOffset || 0)) });
    if (o.interactive === false) wrap.style.pointerEvents = "none";
    if (icon.html instanceof Node) wrap.append(icon.html); else wrap.innerHTML = icon.html || `<div class="gl-dot" style="background:${o.color || "#2f6df6"}"></div>`;
    this.el = wrap;
    this.m = new window.mapboxgl.Marker({ element: wrap, anchor: "top-left", offset: [-ax, -ay] }).setLngLat(ll(at));
  }
  _add() { this.m.addTo(this._map.gl); this._applyPopup(); if (this._tip) this.el.title = this._tip; }
  _applyPopup() { if (this._popup) this.m.setPopup(popupOf(...this._popup)); }
  _drop() { this.m.remove(); }
  setLatLng(at) { this.at = at; this.m.setLngLat(ll(at)); return this; }
  getElement() { return this.el; }
}

class Group {
  constructor(items = []) { this._isGroup = true; this.items = new Set(); this._map = null; items.forEach((x) => this._add(x)); }
  _add(x) { this.items.add(x); if (this._map) x.addTo(this._map); }
  addTo(map) { this._map = map; this.items.forEach((x) => x.addTo(map)); return this; }
  clearLayers() { this.items.forEach((x) => x.remove()); this.items.clear(); return this; }
  remove() { this.items.forEach((x) => x.remove()); this._map = null; return this; }
  eachLayer(fn) { this.items.forEach(fn); }
}

/** The Leaflet-shaped helpers nav.js and map.js call as `L.*`. */
export const GL = {
  layerGroup: (items) => new Group(items),
  polyline: (pts, o) => new Line(pts, o),
  circle: (at, o = {}) => { const c = Array.isArray(at) ? at : [at.lat, at.lng]; return new Line(circleRing(c[0], c[1], Math.max(1, o.radius || 10)).map(([x, y]) => [y, x]), o, "fill"); },
  circleMarker: (at, o = {}) => new Marker(at, { ...o, icon: { className: "", iconSize: [(o.radius || 4) * 2 + 4, (o.radius || 4) * 2 + 4], html: `<div class="gl-cm" style="border-color:${o.color || "#2f6df6"}"></div>` } }),
  marker: (at, o) => new Marker(at, o),
  divIcon: (o) => o,
  latLngBounds: (pts) => ({ _pts: pts }),
};
