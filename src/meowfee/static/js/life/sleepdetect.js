// life/sleepdetect — nobody presses "going to bed". Meowfee notes when you left it
// at night and when you came back in the morning; a long night-time gap becomes a
// suggested night (bed → wake) you save with one tap. Stays on this device.
// Accurate when you check Meowfee before bed and on waking; times can be adjusted.
import { toast, dayKey, store } from "../core.js";
import { addItem, loadItems } from "../ui/items.js";
import { devicePrefs } from "../application/prefs.js";

const HIDDEN = "meowfee.lastHidden", GUESS = "meowfee.sleepGuess";
const get = (k) => { try { return JSON.parse(devicePrefs.getItem(k) || "null"); } catch { return null; } };
const set = (k, v) => { try { v == null ? devicePrefs.removeItem(k) : devicePrefs.setItem(k, JSON.stringify(v)); } catch {} };

export const sleepGuess = () => get(GUESS);
export const dismissGuess = () => set(GUESS, null);

function looksLikeNight(start, end) {
  const hours = (end - start) / 3600;
  const bedHour = new Date(start * 1000).getHours();
  return hours >= 3 && hours <= 14 && (bedHour >= 20 || bedHour < 4);
}
async function check() {
  const start = get(HIDDEN), end = Date.now() / 1000;
  set(HIDDEN, null);
  if (!start || !looksLikeNight(start, end)) return;
  const day = dayKey(new Date(end * 1000));
  const already = (await loadItems("sleep").catch(() => [])).some((x) => x.day === day && x.user_id === store.me?.id);
  if (already || get(GUESS)?.day === day) return;
  const g = { start, end, day, hours: Math.round(((end - start) / 3600) * 100) / 100 };
  set(GUESS, g);
  const hm = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  toast(`😴 Slept ${hm(start)} → ${hm(end)}?`, { action: { label: "Save", fn: () => saveGuess() }, ms: 9000 });
}
export async function saveGuess(quality = null) {
  const g = get(GUESS); if (!g) return;
  await addItem("sleep", { day: g.day, bed: g.start, wake: g.end, hours: g.hours, ...(quality ? { quality } : {}), tags: [] });
  set(GUESS, null);
  toast("Night saved");
}

let on = false;
export function initSleepDetect() {
  if (on) return; on = true;
  check();   // opened from closed: the time since Meowfee was last hidden counts too
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") set(HIDDEN, Date.now() / 1000);
    else check();
  });
  addEventListener("pagehide", () => set(HIDDEN, Date.now() / 1000));
}
