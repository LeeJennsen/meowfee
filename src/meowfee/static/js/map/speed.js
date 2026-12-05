// map/speed — a floating, draggable live speed widget. It watches your position only while
// it's on screen and the app is visible (battery), uses the GPS speed when the phone gives
// one, otherwise works it out from successive fixes (smoothed), and compares with the
// speed limit when TomTom routing provides one ("speedlimit" on the bus).
import { h, bus } from "../core.js";
import { devicePrefs } from "../application/prefs.js";

const POS_KEY = "meowfee.speedpos";
const MPH_REGIONS = new Set(["US", "GB", "LR", "MM"]);
export function usesMph(locale = navigator.language) {
  try { return MPH_REGIONS.has(new Intl.Locale(locale).maximize().region); } catch { return false; }
}
function metres(a, b) {
  const R = 6371000, r = (x) => (x * Math.PI) / 180;
  const s = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** A speed estimator: feed(coords, timestamp) -> km/h or null. Exported for tests. */
export function speedMeter({ alpha = 0.35, staleMs = 8000 } = {}) {
  let prev = null, smooth = null;
  return {
    feed(c, at = Date.now()) {
      const here = { lat: c.latitude, lng: c.longitude, at };
      let kmh = null;
      if (Number.isFinite(c.speed) && c.speed >= 0) kmh = c.speed * 3.6;
      else if (prev && at - prev.at > 500 && at - prev.at < staleMs) {
        const d = metres(prev, here);
        if (d > Math.max(3, (c.accuracy || 0) / 4)) kmh = (d / ((at - prev.at) / 1000)) * 3.6;
        else kmh = 0;
      }
      prev = here;
      if (kmh == null || kmh > 400) return smooth;   // GPS jumps aren't speeds
      smooth = smooth == null ? kmh : smooth + alpha * (kmh - smooth);
      if (smooth < 1) smooth = 0;
      return smooth;
    },
    get value() { return smooth; },
    reset() { prev = null; smooth = null; },
  };
}

/** Put the widget in `parent`; returns a function that removes it and stops watching. */
export function speedWidget(parent) {
  const mph = usesMph(), unit = mph ? "mph" : "km/h", conv = (k) => (mph ? k / 1.609344 : k);
  const num = h("b.spw-num", "—"), lim = h("span.spw-limit", { hidden: true });
  const el = h("div.spw", { role: "status", "aria-label": "Your speed", title: "Drag to move" }, lim, num, h("small", unit));
  let saved = null;
  try { saved = JSON.parse(devicePrefs.getItem(POS_KEY)); } catch {}
  if (saved && Number.isFinite(saved.x)) Object.assign(el.style, { left: `${saved.x}px`, top: `${saved.y}px`, right: "auto", bottom: "auto" });
  parent.append(el);

  const meter = speedMeter();
  let watch = null, limit = null, stale = 0;
  const paint = (kmh) => {
    num.textContent = kmh == null ? "—" : String(Math.round(conv(kmh)));
    lim.hidden = limit == null;
    if (limit != null) lim.textContent = String(Math.round(conv(limit)));
    el.classList.toggle("over", limit != null && kmh != null && kmh > limit + 3);
  };
  const start = () => {
    if (watch != null || !navigator.geolocation || document.visibilityState !== "visible" || !el.isConnected) return;
    watch = navigator.geolocation.watchPosition((p) => {
      clearTimeout(stale);
      paint(meter.feed(p.coords, p.timestamp || Date.now()));
      stale = setTimeout(() => { meter.reset(); paint(null); }, 15000);   // no fixes: unknown, not "still moving"
    }, () => paint(null), { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  };
  const stop = () => { if (watch != null) navigator.geolocation.clearWatch(watch); watch = null; clearTimeout(stale); meter.reset(); paint(null); };
  const onVis = () => (document.visibilityState === "visible" ? start() : stop());
  document.addEventListener("visibilitychange", onVis);
  const offLimit = bus.on("speedlimit", (v) => { limit = Number.isFinite(v) ? v : null; paint(meter.value); });

  // drag anywhere on the screen
  el.addEventListener("pointerdown", (e) => {
    const r = el.getBoundingClientRect(), pr = parent.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const x = Math.max(0, Math.min(pr.width - r.width, ev.clientX - pr.left - dx)), y = Math.max(0, Math.min(pr.height - r.height, ev.clientY - pr.top - dy));
      Object.assign(el.style, { left: `${x}px`, top: `${y}px`, right: "auto", bottom: "auto" });
    };
    const up = () => {
      el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up);
      try { devicePrefs.setItem(POS_KEY, JSON.stringify({ x: parseFloat(el.style.left) || 0, y: parseFloat(el.style.top) || 0 })); } catch {}
    };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up);
  });
  start();
  return () => { stop(); offLimit(); document.removeEventListener("visibilitychange", onVis); el.remove(); };
}
