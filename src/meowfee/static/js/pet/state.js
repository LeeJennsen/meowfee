// pet/state — your pet's state from the server, kept fresh, plus the needs maths.
// The server (services/pets.py) is in charge of coins, what you own and the
// needs; this file mirrors its drift maths so the meters move live on screen.
import { store, bus, dayKey, fail, toast } from "../core.js";
import { coatOf, SPECIES, firstCoat, validCoat } from "../fx/pets.js";
import { item } from "./catalog.js";
import { api, post } from "../application/remote.js";

export const NEEDS = [
  ["hunger", "Food", "🍚"], ["fun", "Fun", "🧶"], ["energy", "Energy", "⚡"], ["clean", "Clean", "🫧"], ["love", "Love", "💗"],
];
// keep in step with services/pets.py
const RATES = { hunger: 4, fun: 4, energy: 3, clean: 1.5, love: 3 }, SLEEP_GAIN = 20, FLOOR = 10, MAX_SLEEP_H = 12;

export const pet = { s: null, cat: null, at: 0 };

/** Needs right now, from a snapshot (`needs` as of `needs_at`), like the server. */
export function needsNow(s, now = Date.now() / 1000) {
  if (!s?.needs) return {};
  const clamp = (v) => Math.max(FLOOR, Math.min(100, v));
  const hours = Math.max(0, (now - (s.needs_at || now)) / 3600);
  let asleepH = 0;
  if (s.asleep_at) asleepH = Math.min(hours, Math.max(0, (s.asleep_at + MAX_SLEEP_H * 3600 - s.needs_at) / 3600));
  const out = { ...s.needs };
  if (asleepH) for (const k in RATES) out[k] = clamp(k === "energy" ? out[k] + SLEEP_GAIN * asleepH : out[k] - (RATES[k] * asleepH) / 2);
  for (const k in RATES) out[k] = clamp(out[k] - RATES[k] * (hours - asleepH));
  return out;
}
export const asleepNow = (s, now = Date.now() / 1000) => !!s?.asleep_at && now < s.asleep_at + MAX_SLEEP_H * 3600;
export function moodOf(n) {
  const v = Object.values(n);
  if (!v.length) return "okay";
  const avg = v.reduce((a, b) => a + b, 0) / v.length, low = Math.min(...v);
  return avg >= 75 && low >= 50 ? "happy" : avg >= 50 ? "okay" : "low";
}
/** The need that matters most right now, if any is low. */
export function lowest(n) {
  let k = null;
  for (const [key] of NEEDS) if (n[key] != null && (k == null || n[key] < n[k])) k = key;
  return k;
}
const FEEL = {
  hunger: "is a little hungry", fun: "wants to play", energy: "is sleepy", clean: "could use a bath", love: "would love a cuddle",
};
/** One short line about how the pet feels. */
export function feeling(s, name = petName()) {
  const n = needsNow(s);
  if (asleepNow(s)) return `${name} is fast asleep`;
  const k = lowest(n);
  if (k && n[k] < 45) return `${name} ${FEEL[k]}`;
  return moodOf(n) === "happy" ? `${name} is feeling great` : `${name} is doing okay`;
}

// ── looks ──────────────────────────────────────────────────────────────────
export function looksOf(user) {
  const p = user?.profile || {};
  const species = SPECIES[p.cat_species] ? p.cat_species : "cat";
  const coat = validCoat(species, p.cat_coat) ? p.cat_coat : species === "cat" ? "white" : firstCoat(species);
  return { species, coat, acc: p.cat_acc || "none", outfit: p.cat_outfit || "none", name: p.cat_name || coatOf(species, coat).name };
}
export const petName = (user = store.me) => looksOf(user).name;

// ── talking to the server ─────────────────────────────────────────────────────
export async function loadPet(force = false) {
  if (!force && pet.s && Date.now() - pet.at < 20000) return pet.s;
  pet.s = await api(`/api/pet?day=${dayKey()}`);
  pet.at = Date.now();
  return pet.s;
}
export async function loadCatalog() {
  if (!pet.cat) pet.cat = await api("/api/pet/catalog");
  return pet.cat;
}
export function priceOf(key, cat) {
  const c = pet.cat;
  if (!c) return null;
  if (cat === "acc" || cat === "outfit" || cat === "species") return c[cat]?.[key] ?? null;
  return c.items?.[key]?.price ?? null;
}
export function ownedCount(key, cat) {
  const s = pet.s, c = pet.cat;
  if (!s) return 0;
  if (cat === "acc" || cat === "outfit" || cat === "species") return priceOf(key, cat) === 0 || s.inventory?.[`${cat}:${key}`] ? 1 : 0;
  const price = c?.items?.[key]?.price;
  if (price === 0) return item(key)?.cat === "food" ? Infinity : 1;   // free care things are kept and reused
  return s.inventory?.[key] || 0;
}

function set(s) { pet.s = s; pet.at = Date.now(); bus.emit("pet", s); return s; }
/** Call a pet endpoint; returns the new state (or null after showing the error). */
export async function petCall(path, body, method = "POST") {
  try {
    const s = await api(`/api/pet/${path}`, { method, body });
    set(s);
    const g = s.gained;
    if (g?.level_up) toast(`💞 Bond level ${g.level_up}! +${g.coins} coins`, { big: true });
    return s;
  } catch (e) { fail(e); return null; }
}
export const act = (action, item) => petCall("act", { action, item });
export const dayBody = () => ({ day: dayKey() });
export async function loadPartnerPet() {
  try { return await api("/api/pet/partner"); } catch { return null; }
}
/** Pets you can visit: your partner's first, then accepted friends' who have one. */
export async function loadVisitable() {
  try { return (await api("/api/pet/visitable")).pets || []; } catch { return null; }
}
/** One of those pets (looks, mood, room; never their coins). */
export async function loadFriendPet(uid) {
  try { return await api(`/api/pet/friend/${uid}`); } catch { return null; }
}
/** Say hi to a visited pet: it gets a little love. Returns its new view (not yours). */
export async function patFriendPet(uid) {
  try { return await api(`/api/pet/friend/${uid}/pat`, { method: "POST" }); } catch (e) { fail(e); return null; }
}

// Live: your other phone, or your partner, changed something.
let wired = false;
export function wirePet() {
  if (wired) return;
  wired = true;
  bus.on("ws:pet", async (m) => {
    if (m.by === store.me?.id && Date.now() - pet.at < 1500) return;   // our own echo
    try { set(await api(`/api/pet?day=${dayKey()}`)); } catch {}
    bus.emit("pet:remote", m);
  });
}
export { post };
