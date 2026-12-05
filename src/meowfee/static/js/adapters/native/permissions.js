// adapters/native/permissions — the Android app's permissions (MeowfeePerms): their state, asking
// for them, the app's settings page, and making camera, microphone and location requests from
// anywhere in the app ask first (with the screens' own explanation, `need`). No-op in a browser.
import { plugin } from "../../core/native.js";

const P = () => plugin("MeowfeePerms");

/** Camera, microphone and location requests go through need() first (it explains and asks). */
export function guardDevices(need) {
  if (!P()) return;
  const md = navigator.mediaDevices;
  if (md?.getUserMedia) {
    const gum = md.getUserMedia.bind(md);
    md.getUserMedia = async (c = {}) => {
      if (!(await need([c.audio && "microphone", c.video && "camera"].filter(Boolean)))) throw new DOMException("Permission denied", "NotAllowedError");
      return gum(c);
    };
  }
  const geo = navigator.geolocation;
  if (!geo) return;
  const get = geo.getCurrentPosition.bind(geo), watch = geo.watchPosition.bind(geo), clear = geo.clearWatch.bind(geo);
  const denied = { code: 1, PERMISSION_DENIED: 1, message: "Location is off for Meowfee" };
  const ids = new Map();
  let next = 1;
  geo.getCurrentPosition = (ok, fail, o) => { need(["location"]).then((y) => (y ? get(ok, fail, o) : fail?.(denied))); };
  geo.watchPosition = (ok, fail, o) => {
    const id = next++;
    ids.set(id, null);
    need(["location"]).then((y) => {
      if (!ids.has(id)) return;   // cleared meanwhile
      if (y) ids.set(id, watch(ok, fail, o));
      else fail?.(denied);
    });
    return id;
  };
  geo.clearWatch = (id) => { const real = ids.get(id); ids.delete(id); if (real != null) clear(real); };
}

/**
 * Auto-Sync on this phone: hand the capture link to the app and open notification access. Apps
 * from before MeowfeePerms.captureSetup get the meowfee://capture link instead, which their setup
 * screen reads (navigating the WebView itself: the in-app browser can't open a custom scheme).
 */
async function captureSetup(url, token) {
  if (!P()) return null;
  try { return await P().captureSetup({ url, token }); }
  catch (e) {
    if (/bad link/i.test(String(e?.message || e))) throw e;
    location.assign(`meowfee://capture?url=${encodeURIComponent(url)}&token=${encodeURIComponent(token)}`);
    return null;
  }
}

/** @returns {import("../../application/ports.js").PermissionsPort} */
export function nativePermissions() {
  return {
    available: () => !!P(),
    state: () => (P() ? P().state().catch(() => null) : Promise.resolve(null)),
    ask: (names) => (P() ? P().ask({ permissions: names }).catch(() => null) : Promise.resolve(null)),
    openSettings: () => P()?.openSettings().catch(() => {}),
    captureSetup,
    captureTest: () => (P() ? P().captureTest().catch(() => null) : Promise.resolve(null)),
  };
}
