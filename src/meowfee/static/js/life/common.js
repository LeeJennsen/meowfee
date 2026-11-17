// life/common
import { h, store, dayKey, fromKey, tsDay, dateLabel } from "../core.js";

// ── common ───
export const fab = (onclick, label = "+") => h("button.fab", { onclick, "aria-label": "Add" }, label);
export const empty = (icon, text) => h("div.empty", h("span.big", icon), text);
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
  return h("div.row.between", { style: { marginBottom: "10px" } },
    h("button.icon-btn", { onclick: () => shift(-1) }, "‹"), h("b", dateLabel(state.day)),
    h("button.icon-btn", { onclick: () => shift(1), disabled: state.day >= dayKey() }, "›"));
}
export const itemDay = (x) => x.day || tsDay(x.created_at);
