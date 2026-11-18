// life/common
import { h, store, dayKey, fromKey, tsDay, dateLabel } from "../core.js";
import { glyph } from "../ui/kit.js";
import { catArt } from "../ui/brand.js";

// ── common ───
export const fab = (onclick, label = "+") => h("button.fab", { onclick, "aria-label": "Add" }, label);
export const empty = (icon, text) => h("div.empty.has-cat", catArt("auto", String(text)), text);
export const mine = (x) => x.user_id === store.me.id;
export const who = (x) => mine(x) ? "You" : store.partner?.display_name;
export function personChips(state, draw, { both = true } = {}) {
  if (!store.partner) { state.person = "me"; return null; }  // on your own: nothing to switch
  const opts = [["me", "You"], ["partner", store.partner?.display_name], ...(both ? [["both", "Both"]] : [])];
  state.person ||= "me";
  return h("div.chips", opts.map(([k, l]) => h("button.chip" + (state.person === k ? ".on" : ""), { onclick: () => { state.person = k; draw(); } }, l)));
}
export const forPerson = (state) => (x) => state.person === "both" || (state.person === "me" ? mine(x) : !mine(x));
export function dayNav(state, draw) {
  state.day ||= dayKey();
  const shift = (n) => { const d = fromKey(state.day); d.setDate(d.getDate() + n); state.day = dayKey(d); draw(); };
  return h("div.k-month", { role: "group", "aria-label": "Day" },
    h("button.k-month-b", { type: "button", onclick: () => shift(-1), "aria-label": "Previous day" }, glyph("back")),
    h("div.k-month-l", h("b", dateLabel(state.day)),
      state.day !== dayKey() ? h("button.k-month-now", { type: "button", onclick: () => { state.day = dayKey(); draw(); } }, "Today") : null),
    h("button.k-month-b.next", { type: "button", onclick: () => shift(1), "aria-label": "Next day", disabled: state.day >= dayKey() }, glyph("chevron")));
}
export const itemDay = (x) => x.day || tsDay(x.created_at);
