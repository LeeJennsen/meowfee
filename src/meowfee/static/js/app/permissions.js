// app/permissions — the Android app asks for notifications, location, camera and microphone once
// after sign-in (any can be refused), then again whenever a feature needs one that was refused.
// When Android won't show its prompt any more, it offers the app's settings. No-op in a browser
// (and in an older app without the MeowfeePerms plugin).
import { h, sheet, toast } from "../core.js";
import { plugin } from "../core/native.js";
import { enablePush, pushOn } from "../chat/push.js";

const P = () => plugin("MeowfeePerms");
const KEY = "meowfee.permsAsked";
const WHY = {
  notifications: ["🔔", "Notifications", "Messages, calls, alarms and medicine reminders"],
  location: ["📍", "Location", "Share where you are with your partner, the map and weather"],
  camera: ["📷", "Camera", "Photos and video calls"],
  microphone: ["🎙️", "Microphone", "Voice notes and calls"],
};
const label = (names) => names.map((n) => WHY[n][1].toLowerCase()).join(" and ");

/** Once, after sign-in: what each is for, then Android's prompts one after another. */
export async function askOnce() {
  const p = P();
  try { if (!p || localStorage.getItem(KEY)) return; } catch { return; }
  const s = await p.state().catch(() => null);
  const missing = s ? Object.keys(WHY).filter((k) => s[k] !== "granted") : [];
  const done = () => { try { localStorage.setItem(KEY, "1"); } catch {} };
  if (!missing.length) return done();
  sheet("Welcome to Meowfee 💗", (close) => h("div.stack",
    h("p.muted", "Meowfee works best with these. You can say no to any of them: it asks again when you use something that needs it."),
    h("ul.list", missing.map((k) => h("li", h("b", `${WHY[k][0]} ${WHY[k][1]}`), h("br"), h("small.muted", WHY[k][2])))),
    h("button.btn.block", { onclick: async () => {
      close();
      const r = await p.ask({ permissions: missing }).catch(() => null);
      if (r?.notifications === "granted" && !pushOn()) enablePush().catch(() => {});
    } }, "Continue"),
    h("button.btn.ghost.block", { onclick: () => close() }, "Not now")), { onClose: done });
}

/** Before a feature uses them: true when granted (asking again if refused before). */
const offered = {};
export async function need(names) {
  const p = P();
  names = names.filter(Boolean);
  if (!p || !names.length) return true;
  const before = await p.state().catch(() => null);
  const missing = before ? names.filter((n) => before[n] !== "granted") : [];
  if (!missing.length) return true;
  const after = await p.ask({ permissions: missing }).catch(() => before);
  const still = missing.filter((n) => after[n] !== "granted");
  if (!still.length) return true;
  const blocked = still.filter((n) => before[n] === "blocked");
  if (!blocked.length) toast(`Meowfee needs ${label(still)} for this`);
  else if (Date.now() - (offered[blocked] || 0) > 30e3) {
    offered[blocked] = Date.now();
    sheet(`Allow ${label(blocked)}`, (close) => h("div.stack",
      h("p.muted", `${label(blocked)[0].toUpperCase() + label(blocked).slice(1)} is off for Meowfee. Turn it on in the app's settings (Permissions), then come back.`),
      h("button.btn.block", { onclick: () => { close(); p.openSettings().catch(() => {}); } }, "Open settings"),
      h("button.btn.ghost.block", { onclick: () => close() }, "Not now")));
  }
  return false;
}

/** Camera, microphone and location requests from anywhere in the app go through need() first. */
export function guardDevices() {
  if (!P()) return;
  const md = navigator.mediaDevices;
  if (md?.getUserMedia) {
    const gum = md.getUserMedia.bind(md);
    md.getUserMedia = async (c = {}) => {
      if (!(await need([c.audio && "microphone", c.video && "camera"]))) throw new DOMException("Permission denied", "NotAllowedError");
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
