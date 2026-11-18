// app/solo — on your own or with someone, and simple mode.
// Meowfee is complete on your own: wording follows who's actually here
// ("you" when single, "you two" with a partner), and nothing is a locked wall.
import { store } from "../core.js";

/** No partner linked (a space of one). */
export const single = () => !store.partner;
/** Pick wording: `duo` with a partner, `solo` on your own. */
export const us = (duo, solo) => (store.partner ? duo : solo);
/** The partner's name, or a neutral fallback. */
export const partnerName = () => store.partner?.display_name || "your partner";

/** Questions written for a couple ("…about us", "…with me") don't fit when you're on your own. */
const ABOUT_US = /\b(us|me|my|mine|I|we|our|together)\b|love language/i;
export const forMe = (list) => (store.partner ? list : list.filter((x) => !ABOUT_US.test(x)));

// ── simple mode ────────────────────────────────────────────────────────────
// Fewer tabs, bigger buttons, a short Home and the tools you use first.
// Saved to the account (see core/prefsync.js), on by default for new accounts.
const SIMPLE_KEY = "meowfee.simple";
export function simpleMode() { try { return localStorage.getItem(SIMPLE_KEY) === "1"; } catch { return false; } }
export function setSimpleMode(on) {
  try { localStorage.setItem(SIMPLE_KEY, on ? "1" : "0"); } catch {}
  applySimple();
}
export function applySimple() { document.body.classList.toggle("simple", simpleMode()); }

// ── a dismissible invitation (Home), never a wall ───────────────────────────
const INVITE_KEY = "meowfee.invite.hidden";
export function inviteHidden() { try { return localStorage.getItem(INVITE_KEY) === "1"; } catch { return false; } }
export function hideInvite() { try { localStorage.setItem(INVITE_KEY, "1"); } catch {} }
