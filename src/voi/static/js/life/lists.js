// life/lists
import { h, store, fail, formSheet, confirmBox, loadItems, addItem, saveItem, removeItem } from "../core.js";
import { DATE_IDEAS } from "../data.js";
import { empty, fab } from "./common.js";

// ── lists ──────────────────────────────────────────────────────────────────
export async function lists(params, state, draw) {
  const all = await loadItems("list");
  const open = all.find((l) => String(l.id) === state.open);
  if (open) {
    const input = h("input", { type: "text", placeholder: "Add an item…" });
    const addOne = async () => { const t = input.value.trim(); if (!t) return; await saveItem("list", open.id, { items: [...(open.items || []), { text: t, done: false, by: store.me.id }] }).catch(fail); };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") addOne(); });
    const items = open.items || [];
    const toggle = (i) => saveItem("list", open.id, { items: items.map((x, j) => j === i ? { ...x, done: !x.done, done_by: store.me.id } : x) }).catch(fail);
    return h("div",
      h("button.btn.small.ghost", { onclick: () => { state.open = null; draw(); } }, "‹ All lists"), h("div.spacer"),
      h("div.card", h("h2", `${open.emoji || "📝"} ${open.title}`),
        h("div.row", input, h("button.btn", { onclick: addOne }, "Add")),
        h("ul.list", items.map((x, i) => h("li", h("input", { type: "checkbox", checked: x.done, onchange: () => toggle(i) }),
          h("div.grow", { style: { textDecoration: x.done ? "line-through" : "none", opacity: x.done ? .55 : 1 } }, x.text),
          h("button.icon-btn", { onclick: () => saveItem("list", open.id, { items: items.filter((_, j) => j !== i) }).catch(fail) }, "✕")))),
        items.some((x) => x.done) ? h("button.btn.small.line", { onclick: () => saveItem("list", open.id, { items: items.filter((x) => !x.done) }).catch(fail) }, "Clear done") : null),
      h("button.btn.line.block", { onclick: async () => { if (await confirmBox(`Delete “${open.title}”?`, { danger: true, ok: "Delete" })) { await removeItem("list", open.id).catch(fail); state.open = null; } } }, "Delete list"));
  }
  return h("div",
    all.length ? h("div.stack", all.map((l) => {
      const n = (l.items || []).length, d = (l.items || []).filter((x) => x.done).length;
      return h("div.card.row", { style: { cursor: "pointer", marginBottom: 0 }, onclick: () => { state.open = String(l.id); draw(); } },
        h("span", { style: { fontSize: "1.6rem" } }, l.emoji || "📝"), h("div.grow", h("b", l.title), h("div.progress", { style: { marginTop: "6px" } }, h("i", { style: { width: n ? `${(100 * d) / n}%` : 0 } }))), h("small", `${d}/${n}`));
    })) : empty("✅", "Shopping, to-dos, movies to watch, your bucket list…"),
    h("div.spacer"),
    h("div.card.flat", h("h3", "Quick start"), h("div.chips", { style: { flexWrap: "wrap" } },
      [["🛒", "Shopping"], ["✅", "To-do"], ["🌍", "Bucket list"], ["🎬", "Movies to watch"], ["🍽️", "Places to eat"], ["💡", "Date ideas"]].map(([e, t]) =>
        h("button.chip", { onclick: () => addItem("list", { title: t, emoji: e, items: t === "Date ideas" ? DATE_IDEAS.slice(0, 6).map((x) => ({ text: x, done: false })) : [] }).catch(fail) }, `${e} ${t}`)))),
    fab(() => formSheet("New list", [{ name: "title", label: "Name", required: true }, { name: "emoji", label: "Icon", type: "chips", value: "📝", options: ["📝", "🛒", "✅", "🌍", "🎬", "🍽️", "🎁", "🏠", "✈️"] }],
      async (d) => { await addItem("list", { ...d, items: [] }); })));
}
