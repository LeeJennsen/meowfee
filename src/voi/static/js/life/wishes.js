// life/wishes
import { h, store, fail, formSheet, loadItems, addItem, saveItem, removeItem, money } from "../core.js";
import { empty, fab, mine, who } from "./common.js";

// ── wishlist ───────────────────────────────────────────────────────────────
export async function wishes(_, state, draw) {
  const all = await loadItems("wish");
  state.person ||= "me";
  const mineList = all.filter(mine), theirs = all.filter((x) => !mine(x));
  const list = state.person === "me" ? mineList : theirs;
  return h("div",
    h("div.chips", h("button.chip" + (state.person === "me" ? ".on" : ""), { onclick: () => { state.person = "me"; draw(); } }, "My wishlist"),
      h("button.chip" + (state.person === "partner" ? ".on" : ""), { onclick: () => { state.person = "partner"; draw(); } }, `${store.partner.display_name}'s`)),
    h("div.spacer"),
    state.person === "partner" ? h("p.muted", h("small", `Tap “I'll get it” to reserve a gift — ${store.partner.display_name} won't see who reserved what.`)) : null,
    list.length ? h("ul.list.card", list.map((w) => h("li",
      h("span", { style: { fontSize: "1.4rem" } }, w.emoji || "🎁"),
      h("div.grow", h("b", w.title), h("br"), h("small", [w.price ? money(w.price) : null, w.note].filter(Boolean).join(" · ")), w.link ? h("div", h("a", { href: w.link, target: "_blank", rel: "noopener noreferrer" }, "Link ↗")) : null),
      state.person === "me"
        ? h("button.icon-btn", { onclick: () => removeItem("wish", w.id).catch(fail) }, "✕")
        : h("button.btn.small" + (w.reserved ? "" : ".ghost"), { onclick: () => saveItem("wish", w.id, { reserved: w.reserved ? null : store.me.id }).catch(fail) }, w.reserved ? "Reserved ✓" : "I'll get it")))) : empty("🎁", state.person === "me" ? "Add things you'd love — it helps with gift ideas!" : "Nothing on their list yet."),
    state.person === "me" ? fab(() => formSheet("Add a wish", [
      { name: "title", label: "What", required: true }, { name: "price", label: "Price", type: "number" }, { name: "link", label: "Link", type: "url" },
      { name: "note", label: "Note (size, colour…)" }, { name: "emoji", label: "Icon", type: "chips", value: "🎁", options: ["🎁", "👗", "👟", "📚", "🎮", "💄", "🎧", "🧸", "✈️", "🍰"] },
    ], async (d) => { await addItem("wish", d); })) : null);
}
