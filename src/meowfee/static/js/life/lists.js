// life/lists — shared lists that fit what they're for: shopping (quantity,
// price, and the total sent to Money when you're done), to-dos (who's doing
// it, when it's due, how urgent), bucket lists (ticking one adds it to your
// story), packing, places to eat, things to watch. Templates, reorder, edit,
// filter, and who ticked what.
import { h, store, fail, formSheet, confirmBox, toast, money, dayKey, dateLabel, burst } from "../core.js";
import { DATE_IDEAS } from "../data.js";
import { toolPage, card, list as klist, row, empty, fab, segmented, disclosure, button, glyph, go } from "../ui/kit.js";
import { addItem, loadItems, removeItem, saveItem } from "../ui/items.js";
import { back } from "../ui/shell/history.js";

const SECTIONS = [{ key: "all", label: "Lists", icon: "lists", cat: "together" }];

const LIST_KINDS = {
  shopping: ["🛒", "Shopping", "Milk, eggs, rice…"], todo: ["✅", "To-do", "Book the dentist…"], bucket: ["🌍", "Bucket list", "See the northern lights…"],
  packing: ["🧳", "Packing", "Passport, charger…"], watch: ["🎬", "To watch", "A film or show…"], eat: ["🍽️", "Places to eat", "That ramen place…"],
  ideas: ["💡", "Date ideas", "Picnic at the park…"], other: ["📝", "List", "Add an item…"],
};
const TEMPLATES = {
  "Weekly groceries": ["shopping", ["Rice", "Eggs", "Milk", "Bread", "Chicken", "Vegetables", "Fruit", "Cooking oil", "Onions & garlic", "Coffee / tea"]],
  "Trip packing": ["packing", ["Passport / IC", "Phone charger", "Power bank", "Toiletries", "Medicine", "Clothes", "Swimwear", "Sunscreen", "Travel adapter", "Cash"]],
  "Moving house": ["todo", ["Book movers", "Change address (bank, JPJ, LHDN)", "Transfer TNB & water", "Set up internet", "Pack the kitchen", "Deep clean old place", "Return keys"]],
  "Date ideas": ["ideas", DATE_IDEAS.slice(0, 10)],
  "Bucket list together": ["bucket", ["Watch the sunrise at a mountain top", "Learn to cook a dish together", "Take a road trip", "Go scuba diving", "Visit Japan in spring"]],
};
const kindOf = (l) => LIST_KINDS[l.kind] ? l.kind : l.title?.toLowerCase().includes("shop") ? "shopping" : l.title?.toLowerCase().includes("do") ? "todo" : l.title?.toLowerCase().includes("bucket") ? "bucket" : "other";
const nameOf = (uid) => (uid === store.me.id ? "you" : store.partner?.display_name || "partner");

export async function lists(params, state, draw) {
  const all = await loadItems("list");
  const open = all.find((l) => String(l.id) === params?.[0]);
  if (open) return listView(open, state, draw);
  const live = all.filter((l) => !l.archived), archived = all.filter((l) => l.archived);
  return toolPage({ tool: "lists", sections: SECTIONS, current: "all", cls: "life-tool lists", action: fab({ label: "New list", onclick: () => listForm() }) },
    live.length ? card({}, klist(live.map((l) => {
      const items = l.items || [], n = items.length, d = items.filter((x) => x.done).length, k = kindOf(l);
      const due = items.filter((x) => !x.done && x.due && x.due <= dayKey()).length;
      const mineToDo = items.filter((x) => !x.done && x.who === store.me.id).length;
      return row({ cls: "list-card", emoji: l.emoji || LIST_KINDS[k][0], title: l.title, badge: l.private ? glyph("lock") : null, chevron: true, onclick: () => go("lists", String(l.id)),
        sub: [LIST_KINDS[k][1], `${d}/${n} done`, due ? `${due} due` : null, mineToDo ? `${mineToDo} for you` : null, k === "shopping" && estimate(l) ? `≈ ${money(estimate(l))}` : null].filter(Boolean).join(" · "),
        extra: h("div.progress.thin", h("i", { style: { width: n ? `${(100 * d) / n}%` : 0 } })) });
    })))
      : empty({ icon: "lists", title: "No lists yet", text: "Shopping, to-dos, your bucket list, packing, places to eat…", action: { label: "New list", onclick: () => listForm() } }),
    disclosure("Start from a template", { icon: "sparkle", sub: "Groceries, packing, date ideas…" },
      h("div.chips", Object.entries(TEMPLATES).map(([t, [k, items]]) =>
        h("button.chip", { onclick: () => addItem("list", { title: t, kind: k, emoji: LIST_KINDS[k][0], items: items.map((text) => ({ text, done: false, by: store.me.id })) }).then(() => toast(`“${t}” added`)).catch(fail) }, `${LIST_KINDS[k][0]} ${t}`)))),
    archived.length ? disclosure(`Archived (${archived.length})`, { icon: "doc" }, klist(archived.map((l) => row({ emoji: l.emoji || "📝", title: l.title,
      trailing: button("Restore", () => saveItem("list", l.id, { archived: false }).catch(fail), { icon: "undo" }) })))) : null);
}

const estimate = (l) => (l.items || []).filter((x) => !x.done || x.bought).reduce((t, x) => t + (x.price || 0) * (x.qty || 1), 0);

function listView(open, state, draw) {
  const k = kindOf(open), items = open.items || [];
  const save = (next) => saveItem("list", open.id, { items: next }).catch(fail);
  state.lf ||= "all";
  const input = h("input", { type: "text", placeholder: LIST_KINDS[k][2] });
  const addOne = async () => {
    const t = input.value.trim(); if (!t) return;
    // "2 x eggs", "eggs x2", "3 bananas" set a quantity on shopping lists.
    let text = t, qty = null;
    if (k === "shopping") { const m = t.match(/^(\d+)\s*(?:x\s*)?(.+)$/i) || t.match(/^(.+?)\s*x\s*(\d+)$/i); if (m) { qty = Number(/^\d+$/.test(m[1]) ? m[1] : m[2]); text = /^\d+$/.test(m[1]) ? m[2] : m[1]; } }
    await save([...items, { text, done: false, by: store.me.id, ...(qty ? { qty } : {}) }]);
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") addOne(); });
  const toggle = (i) => {
    const x = items[i], done = !x.done;
    if (done && k === "bucket") burst("🌟", 12);
    save(items.map((y, j) => (j === i ? { ...y, done, done_by: store.me.id, done_at: done ? dayKey() : null } : y)));
    if (done && k === "bucket") setTimeout(() => confirmBox(`Add “${x.text}” to your story?`, { ok: "Add to our story" }).then((yes) => yes && addItem("moment", { title: x.text, date: dayKey(), emoji: "🌟" }).then(() => toast("Added to your story")).catch(fail)), 400);
  };
  const move = (i, d) => { const j = i + d; if (j < 0 || j >= items.length) return; const next = [...items]; [next[i], next[j]] = [next[j], next[i]]; save(next); };
  const visible = items.map((x, i) => [x, i]).filter(([x]) => state.lf === "all" || (state.lf === "open" ? !x.done : state.lf === "mine" ? x.who === store.me.id && !x.done : x.done));
  // To-dos: overdue and urgent first; done last.
  if (k === "todo") visible.sort(([a], [b]) => (a.done - b.done) || ((b.prio || 0) - (a.prio || 0)) || (a.due || "9").localeCompare(b.due || "9"));
  else visible.sort(([a], [b]) => a.done - b.done);
  const total = estimate(open);
  return toolPage({ tool: "lists", sections: SECTIONS, current: "all", cls: "life-tool lists" },
    card({ title: open.title, emoji: open.emoji || LIST_KINDS[k][0], action: { label: "Edit", icon: "edit", onclick: () => listForm(open) } },
      h("div.row", input, button("Add", addOne, { icon: "add", kind: "" })),
      segmented([["all", "All"], ["open", "To do"], ...(k === "todo" ? [["mine", "Mine"]] : []), ["done", "Done"]], state.lf, (f) => { state.lf = f; draw(); }, { label: "Show", small: true }),
      visible.length ? klist(visible.map(([x, i]) => {
        const overdue = !x.done && x.due && x.due < dayKey();
        return row({ cls: "list-item" + (x.done ? " done" : ""), lead: h("input", { type: "checkbox", checked: x.done, onchange: () => toggle(i), "aria-label": x.text }),
          title: `${x.qty > 1 ? `${x.qty} × ` : ""}${x.text}`, badge: x.prio === 2 ? h("span.mpill.bad", "urgent") : x.prio === 1 ? h("span.mpill.warn", "soon") : null,
          sub: [x.who ? nameOf(x.who) : null, x.due ? `${overdue ? "overdue · " : ""}${dateLabel(x.due)}` : null, x.price ? money((x.price || 0) * (x.qty || 1)) : null, x.note,
            x.done && x.done_by ? `done by ${nameOf(x.done_by)}${x.done_at ? `, ${dateLabel(x.done_at)}` : ""}` : null].filter(Boolean).join(" · "),
          trailing: [h("button.icon-btn.small", { onclick: () => itemSheet(open, i), "aria-label": "Edit item" }, glyph("edit")),
            h("button.icon-btn.small", { onclick: () => move(i, -1), "aria-label": "Move up" }, glyph("chevron-up")), h("button.icon-btn.small", { onclick: () => move(i, 1), "aria-label": "Move down" }, glyph("chevron-down"))] });
      })) : h("p.muted", "Nothing here."),
      h("div.row", { style: { gap: "6px", flexWrap: "wrap", marginTop: "8px" } },
        items.some((x) => x.done) ? button("Clear done", () => save(items.filter((x) => !x.done)), { icon: "delete", kind: "line" }) : null,
        items.some((x) => x.done) ? button("Untick all", () => save(items.map((x) => ({ ...x, done: false, done_by: null, done_at: null }))), { icon: "undo" }) : null,
        k === "shopping" && items.some((x) => x.done && x.price) ? button(`Add ${money(items.filter((x) => x.done).reduce((t, x) => t + (x.price || 0) * (x.qty || 1), 0))} to Money`, () => toMoney(open), { icon: "budget", kind: "" }) : null),
      k === "shopping" && total ? h("p.muted.center", `Estimated total: ${money(total)}`) : null),
    disclosure("More for this list", { icon: "more" },
      h("div.row", { style: { gap: "6px" } },
        h("button.btn.line.grow", { onclick: async () => { await addItem("list", { ...open, id: undefined, title: `${open.title} (copy)`, items: items.map((x) => ({ ...x, done: false, done_by: null, done_at: null })) }).catch(fail); toast("Copied"); } }, "Duplicate"),
        h("button.btn.line.grow", { onclick: async () => { await saveItem("list", open.id, { archived: true }).catch(fail); back(); } }, "Archive"),
        h("button.btn.line.grow", { onclick: async () => { if (await confirmBox(`Delete “${open.title}”?`, { danger: true, ok: "Delete" })) { await removeItem("list", open.id).catch(fail); back(); } } }, "Delete"))));
}

function itemSheet(list, i) {
  const x = list.items[i], k = kindOf(list);
  formSheet("Edit item", [
    { name: "text", label: "Item", value: x.text, required: true },
    ...(k === "shopping" ? [{ name: "qty", label: "Quantity", type: "number", value: x.qty || 1, min: 1 }, { name: "price", label: "Price each (optional)", type: "number", step: "0.01", value: x.price ?? "" }] : []),
    ...(k === "todo" || k === "packing" ? [{ name: "who", label: "Who's doing it", type: "chips", value: x.who ? String(x.who) : "", options: [["", "Anyone"], [String(store.me.id), "Me"], ...(store.partner ? [[String(store.partner?.id), (store.partner?.display_name ?? "your partner")]] : [])] }] : []),
    ...(k === "todo" ? [{ name: "due", label: "Due", type: "date", value: x.due || "" }, { name: "prio", label: "Priority", type: "chips", value: String(x.prio || 0), options: [["0", "Normal"], ["1", "Soon"], ["2", "Urgent"]] }] : []),
    { name: "note", label: "Note", value: x.note || "" },
  ], async (d) => {
    const next = { ...x, text: d.text, note: d.note || "", ...(d.qty ? { qty: Number(d.qty) } : {}), ...("price" in d ? { price: d.price || null } : {}),
      ...("who" in d ? { who: d.who ? Number(d.who) : null } : {}), ...("due" in d ? { due: d.due || null } : {}), ...("prio" in d ? { prio: Number(d.prio) || 0 } : {}) };
    await saveItem("list", list.id, { items: list.items.map((y, j) => (j === i ? next : y)) });
  }, { extra: (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { await saveItem("list", list.id, { items: list.items.filter((_, j) => j !== i) }).catch(fail); close(); } }, "Remove item") });
}

function listForm(l = {}) {
  formSheet(l.id ? "Edit list" : "New list", [
    { name: "title", label: "Name", value: l.title || "", required: true },
    { name: "kind", label: "What kind", type: "chips", value: l.kind || kindOf(l) || "other", options: Object.entries(LIST_KINDS).map(([k, [e, n]]) => [k, `${e} ${n}`]) },
    { name: "private", label: "Only for me", type: "checkbox", value: !!l.private },
  ], async (d) => {
    const out = { title: d.title, kind: d.kind, emoji: LIST_KINDS[d.kind][0], private: d.private };
    l.id ? await saveItem("list", l.id, out) : await addItem("list", { ...out, items: [] });
  });
}

// The ticked shopping as one expense in Money, then clear those items.
function toMoney(list) {
  const done = (list.items || []).filter((x) => x.done);
  const total = Math.round(done.reduce((t, x) => t + (x.price || 0) * (x.qty || 1), 0) * 100) / 100;
  formSheet("Add to Money", [
    { name: "amount", label: "Amount spent", type: "number", step: "0.01", value: total, required: true },
    { name: "title", label: "What for", value: list.title },
    { name: "split", label: "Who it's for", type: "select", value: "shared", options: [["mine", "Just me"], ["shared", "Shared 50/50"]] },
  ], async (d) => {
    await addItem("expense", { type: "expense", amount: d.amount, title: d.title, cat: "Groceries", split: d.split, date: dayKey(), tags: [] });
    await saveItem("list", list.id, { items: list.items.filter((x) => !x.done) });
    toast("Added to Money and cleared the ticked items");
  }, { submit: "Add" });
}

