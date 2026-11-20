// app/profile — who someone is, in a sheet: tap your own or your partner's picture
// (Home, the chat, the menu, Insights) to see it. Only the friendly parts of a profile:
// name, @username, pronouns, gender, birthday and age, about, languages, where they're
// from, and how long you've been together. Never the address, health or body details.
import { h, store, sheet } from "../core.js";
import { avatarFill } from "./layout.js";

const GENDER = { male: "Male", female: "Female", other: "Other" };
let names = null;
const region = (code) => {
  if (!code) return "";
  try { names ||= new Intl.DisplayNames([document.documentElement.lang || "en"], { type: "region" }); return names.of(code) || code; } catch { return code; }
};
const longDate = (d) => d.toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" });
function ageOn(b) {
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a >= 0 && a < 130 ? a : null;
}
function together() {
  const c = store.couple;
  if (!c || !store.partner) return "";
  const since = c.anniversary ? new Date(c.anniversary + "T00:00") : c.created_at ? new Date(c.created_at * 1000) : null;
  if (!since || isNaN(since)) return "";
  const days = Math.max(1, Math.round((Date.now() - since) / 86400000));
  return `${longDate(since)} · ${days.toLocaleString()} ${days === 1 ? "day" : "days"}`;
}

/** Open someone's profile. who: "me", "partner", or a user object (store.me / store.partner). */
export function openProfile(who = "me") {
  const u = who === "me" ? store.me : who === "partner" ? store.partner : who;
  if (!u) return;
  const mine = u.id === store.me?.id;
  const p = u.profile || {};
  const bday = p.birthday ? new Date(p.birthday + "T00:00") : null;
  const age = bday && !isNaN(bday) ? ageOn(bday) : null;
  const facts = [
    ["Pronouns", p.pronouns],
    ["Gender", GENDER[p.gender]],
    ["Birthday", bday && !isNaN(bday) ? `${bday.toLocaleDateString([], { day: "numeric", month: "long" })}${age !== null ? ` · ${age}` : ""}` : ""],
    ["From", region(p.nationality)],
    ["Lives in", p.country && p.country !== p.nationality ? region(p.country) : ""],
    ["Languages", p.languages],
    ["Together since", together()],
  ].filter(([, v]) => v);
  sheet(null, (close) => h("div.profile-sheet",
    h("div.ps-head",
      h("span.avatar.xl" + (mine ? ".me" : ".you"), avatarFill(u)),
      h("h2.no-i18n", u.display_name || "Someone"),
      h("div.muted.no-i18n", `@${u.username || ""}`),
      p.bio ? h("p.ps-bio.no-i18n", p.bio) : null),
    facts.length ? h("dl.kv.ps-facts", facts.map(([k, v]) => [h("dt", k), h("dd.no-i18n", String(v))]))
      : h("p.muted.center", mine ? "Add a few things about you so your partner and friends know you better." : "Nothing added yet."),
    h("div.ps-actions",
      mine ? h("a.btn.block", { href: "#/settings/profile", onclick: () => close() }, "Edit profile")
        : h("a.btn.block", { href: "#/chat/partner", onclick: () => close() }, "Message"),
      h("button.btn.ghost.block", { onclick: () => close() }, "Close"))));
}

/** Make an avatar open a profile when tapped (keeps it a real button for keyboards). */
export function tapProfile(el, who) {
  el.classList.add("tap-profile");
  el.setAttribute("role", "button");
  el.setAttribute("tabindex", "0");
  el.setAttribute("aria-label", "Show profile");
  const go = (e) => { e.preventDefault(); e.stopPropagation(); openProfile(who); };
  el.addEventListener("click", go);
  el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") go(e); });
  return el;
}
