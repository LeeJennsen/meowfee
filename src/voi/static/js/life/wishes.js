// life/wishes — wishlists for each of you. Yours: what you'd love, how much,
// where to buy it, how much you want it and for which occasion; mark what you
// got. Theirs: reserve a gift, mark it bought and given. Reservations are
// your own private notes, so your partner never sees what's coming.
import { h, store, fail, formSheet, loadItems, addItem, saveItem, removeItem, money, dayKey, dateLabel, toast, confirmBox, burst } from "../core.js";
import { empty, fab, mine } from "./common.js";

const PRIORITY = { 3: ["⭐⭐⭐", "Must-have"], 2: ["⭐⭐", "Would love"], 1: ["⭐", "Nice to have"] };
const OCCASIONS = ["Birthday", "Anniversary", "Christmas", "Hari Raya", "Chinese New Year", "Deepavali", "Valentine's", "Just because"];
const EMOJI = ["🎁", "👗", "👟", "📚", "🎮", "💄", "🎧", "🧸", "✈️", "🍰", "⌚", "💍", "🏡", "🪴"];

export async function wishes(_, state, draw) {
  const [all, gifts] = await Promise.all([loadItems("wish"), loadItems("gift").catch(() => [])]);
  state.person ||= "me"; state.sort ||= "priority";
  const p = store.partner?.display_name || "Partner";
  const giftFor = (w) => gifts.find((g) => g.wish === w.id && mine(g));
  const sortFn = state.sort === "price" ? (a, b) => (a.price || 0) - (b.price || 0) : state.sort === "new" ? (a, b) => b.created_at - a.created_at : (a, b) => (b.priority || 2) - (a.priority || 2) || (a.price || 0) - (b.price || 0);
  const mineList = all.filter(mine), theirs = all.filter((x) => !mine(x));
  const list = (state.person === "me" ? mineList : theirs).filter((w) => !w.received).sort(sortFn);
  const got = (state.person === "me" ? mineList : theirs).filter((w) => w.received).sort((a, b) => b.received.localeCompare(a.received));
  const occasions = [...new Set(list.map((w) => w.occasion).filter(Boolean))];
  const shown = state.occ ? list.filter((w) => w.occasion === state.occ) : list;
  const total = shown.reduce((t, w) => t + (w.price || 0), 0);
  const reservedCost = theirs.filter((w) => giftFor(w) && giftFor(w).status !== "given").reduce((t, w) => t + (giftFor(w).paid ?? w.price ?? 0), 0);
  const birthday = store.partner?.profile?.birthday;
  const nextBday = birthday ? (() => { const b = new Date(birthday), n = new Date(); const d = new Date(n.getFullYear(), b.getMonth(), b.getDate()); if (d < new Date(n.toDateString())) d.setFullYear(n.getFullYear() + 1); return d; })() : null;

  const row = (w) => {
    const g = state.person === "partner" ? giftFor(w) : null;
    const [stars] = PRIORITY[w.priority || 2];
    return h("li.wish", { onclick: () => (state.person === "me" ? wishForm(w) : giftSheet(w, g)), style: { cursor: "pointer" } },
      h("span.tx-i", w.emoji || "🎁"),
      h("div.grow", h("b", w.title), h("br"),
        h("small.muted", [stars, w.price ? money(w.price) : null, w.occasion, w.note].filter(Boolean).join(" · ")),
        w.link ? h("div", h("a", { href: w.link, target: "_blank", rel: "noopener noreferrer", onclick: (e) => e.stopPropagation() }, "Open link ↗")) : null),
      state.person === "partner" ? h("span.mpill" + (g ? (g.status === "reserved" ? ".warn" : ".good") : ""), g ? { reserved: "🔒 You're getting it", bought: "🛍️ Bought", given: "🎁 Given" }[g.status] : "Available") : null);
  };

  return h("div.life-tool.wishes",
    h("div.chips", h("button.chip" + (state.person === "me" ? ".on" : ""), { onclick: () => { state.person = "me"; state.occ = null; draw(); } }, "My wishlist"),
      store.partner ? h("button.chip" + (state.person === "partner" ? ".on" : ""), { onclick: () => { state.person = "partner"; state.occ = null; draw(); } }, `${p}'s`) : null),
    state.person === "partner" ? h("section.card.tips",
      h("p", `Tap a wish to reserve it. Only you can see what you've reserved or bought: ${p} won't.`),
      h("div.kpis", h("div.kpi", h("small", "You're getting"), h("b", theirs.filter((w) => giftFor(w) && giftFor(w).status !== "given").length)),
        h("div.kpi", h("small", "Gift budget so far"), h("b", money(reservedCost))),
        nextBday ? h("div.kpi", h("small", `${p}'s birthday`), h("b", `${Math.round((nextBday - new Date(new Date().toDateString())) / 864e5)} days`), h("span", dateLabel(dayKey(nextBday)))) : null)) : null,
    h("div.row.photo-tools",
      occasions.length ? h("div.chips", h("button.chip" + (!state.occ ? ".on" : ""), { onclick: () => { state.occ = null; draw(); } }, "All"), occasions.map((o) => h("button.chip" + (state.occ === o ? ".on" : ""), { onclick: () => { state.occ = o; draw(); } }, o))) : h("span.grow"),
      h("select", { "aria-label": "Sort", onchange: (e) => { state.sort = e.target.value; draw(); } }, [["priority", "Most wanted"], ["price", "Cheapest"], ["new", "Newest"]].map(([v, l]) => h("option", { value: v, selected: state.sort === v }, l)))),
    shown.length ? h("section.card", h("ul.list", shown.map(row)), total ? h("small.muted", `Total ${money(total)}`) : null)
      : empty("🎁", state.person === "me" ? "Add things you'd love: it makes gifts easy for them." : `${p} hasn't added any wishes yet.`),
    got.length ? h("details.card", h("summary", `🎉 Got it (${got.length})`), h("ul.list", got.map((w) => h("li", h("span.tx-i", w.emoji || "🎁"), h("div.grow", h("b", w.title), h("br"), h("small.muted", `received ${dateLabel(w.received)}`)))))) : null,
    state.person === "me" ? fab(() => wishForm()) : null);
}

function wishForm(w = {}) {
  formSheet(w.id ? "Edit wish" : "Add a wish", [
    { name: "title", label: "What", value: w.title || "", required: true },
    { name: "priority", label: "How much do you want it?", type: "chips", value: String(w.priority || 2), options: Object.entries(PRIORITY).reverse().map(([k, [s, l]]) => [k, `${s} ${l}`]) },
    { name: "price", label: "Price (about)", type: "number", step: "0.01", value: w.price ?? "" },
    { name: "link", label: "Where to buy (link)", type: "url", value: w.link || "" },
    { name: "occasion", label: "For (optional)", type: "chips", value: w.occasion || "", options: [["", "Any time"], ...OCCASIONS.map((o) => [o, o])] },
    { name: "note", label: "Size, colour, details", value: w.note || "" },
    { name: "emoji", label: "Icon", type: "chips", value: w.emoji || "🎁", options: EMOJI },
  ], async (d) => {
    const out = { ...d, priority: Number(d.priority) || 2, price: d.price || null, link: d.link || null };
    w.id ? await saveItem("wish", w.id, out) : await addItem("wish", out);
  }, { submit: w.id ? "Save" : "Add", extra: w.id ? (_, close) => h("div",
    h("button.btn.ghost.block", { type: "button", style: { marginBottom: "8px" }, onclick: async () => { await saveItem("wish", w.id, { received: dayKey() }).catch(fail); burst("🎉", 14); close(); } }, "🎉 I got it"),
    h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { if (await confirmBox("Remove this wish?", { danger: true, ok: "Remove" })) { await removeItem("wish", w.id).catch(fail); close(); } } }, "Remove")) : null });
}

// Your private plan for a gift from their list.
function giftSheet(w, g) {
  formSheet(`${w.emoji || "🎁"} ${w.title}`, [
    { type: "section", label: [w.price ? `about ${money(w.price)}` : null, w.occasion, w.note].filter(Boolean).join(" · ") || "Gift idea" },
    { name: "status", label: "Your plan", type: "chips", value: g?.status || "reserved", options: [["reserved", "🔒 I'll get it"], ["bought", "🛍️ Bought"], ["given", "🎁 Given"]] },
    { name: "paid", label: "What you paid (optional)", type: "number", step: "0.01", value: g?.paid ?? "" },
    { name: "note", label: "Private note", value: g?.note || "", placeholder: "Where it's hidden, wrap it in blue…" },
  ], async (d) => {
    const out = { wish: w.id, status: d.status, paid: d.paid || null, note: d.note || "", private: true };
    g ? await saveItem("gift", g.id, out) : await addItem("gift", out);
    toast(d.status === "reserved" ? "Reserved: only you can see this" : d.status === "bought" ? "Marked bought 🛍️" : "Given 🎁");
  }, { submit: g ? "Save" : "I'll get it", extra: g ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { await removeItem("gift", g.id).catch(fail); close(); } }, "Un-reserve") : null });
}
