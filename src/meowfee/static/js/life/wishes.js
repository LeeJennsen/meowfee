// life/wishes — wishlists for each of you. Yours: what you'd love, how much,
// where to buy it, how much you want it and for which occasion; mark what you
// got. Theirs: reserve a gift, mark it bought and given. Reservations are
// your own private notes, so your partner never sees what's coming.
import { h, store, fail, formSheet, money, dayKey, dateLabel, toast, confirmBox, burst } from "../core.js";
import { mine } from "./common.js";
import { toolPage, card, list as klist, row as krow, stats, stat, empty, fab, segmented } from "../ui/kit.js";
import { addItem, loadItems, removeItem, saveItem } from "../ui/items.js";

const SECTIONS = [{ key: "all", label: "Wishlist", icon: "wishes", cat: "together" }];
const PRIORITY = { 3: ["⭐⭐⭐", "Must-have"], 2: ["⭐⭐", "Would love"], 1: ["⭐", "Nice to have"] };
const OCCASIONS = ["Birthday", "Anniversary", "Christmas", "Hari Raya", "Chinese New Year", "Deepavali", "Valentine's", "Just because"];
const EMOJI = ["🎁", "👗", "👟", "📚", "🎮", "💄", "🎧", "🧸", "✈️", "🍰", "⌚", "💍", "🏡", "🪴"];

export async function wishes(_params, state, draw) {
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

  const item = (w) => {
    const g = state.person === "partner" ? giftFor(w) : null;
    const [stars] = PRIORITY[w.priority || 2];
    return krow({
      emoji: w.emoji || "🎁", title: w.title, onclick: () => (state.person === "me" ? wishForm(w) : giftSheet(w, g)),
      sub: [stars, w.price ? money(w.price) : null, w.occasion, w.note].filter(Boolean).join(" · "),
      extra: w.link ? h("a", { href: w.link, target: "_blank", rel: "noopener noreferrer", onclick: (e) => e.stopPropagation() }, "Open link") : null,
      value: state.person === "partner" ? (g ? { reserved: "You're getting it", bought: "Bought", given: "Given" }[g.status] : "Available") : null,
      tone: g ? (g.status === "reserved" ? "muted" : "in") : "muted",
    });
  };
  const add = () => wishForm();
  return toolPage({ tool: "wishes", sections: SECTIONS, current: "all", cls: "life-tool wishes", action: state.person === "me" ? fab({ label: "Add a wish", onclick: add }) : null },
    store.partner ? segmented([["me", "My wishlist"], ["partner", `${p}'s`]], state.person, (v) => { state.person = v; state.occ = null; draw(); }, { label: "Wishlist" }) : null,
    state.person === "partner" ? card({ title: "Gift plans", icon: "wishes" },
      h("p.muted", `Tap a wish to reserve it. Only you can see what you've reserved or bought: ${p} won't.`),
      stats([stat("You're getting", theirs.filter((w) => giftFor(w) && giftFor(w).status !== "given").length), stat("Gift budget so far", money(reservedCost)),
        ...(nextBday ? [stat(`${p}'s birthday`, `${Math.round((nextBday - new Date(new Date().toDateString())) / 864e5)} days`, { sub: dateLabel(dayKey(nextBday)) })] : [])])) : null,
    occasions.length ? segmented([["", "All"], ...occasions.map((o) => [o, o])], state.occ || "", (v) => { state.occ = v || null; draw(); }, { label: "Occasion", small: true }) : null,
    list.length ? h("div.row", { style: { justifyContent: "flex-end" } }, h("select", { "aria-label": "Sort", onchange: (e) => { state.sort = e.target.value; draw(); } }, [["priority", "Most wanted"], ["price", "Cheapest"], ["new", "Newest"]].map(([v, l]) => h("option", { value: v, selected: state.sort === v }, l)))) : null,
    shown.length ? card({ title: state.person === "me" ? "My wishes" : `${p}'s wishes`, note: total ? `Total ${money(total)}` : null }, klist(shown.map(item)))
      : empty({ icon: "wishes", title: "No wishes yet", text: state.person === "me" ? "Add things you'd love: it makes gifts easy for them." : `${p} hasn't added any wishes yet.`,
        action: state.person === "me" ? { label: "Add a wish", onclick: add } : null }),
    got.length ? card({ title: "Got it", icon: "check", note: String(got.length) }, klist(got.map((w) => krow({ emoji: w.emoji || "🎁", title: w.title, sub: `received ${dateLabel(w.received)}` })))) : null);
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
    h("button.btn.ghost.block", { type: "button", style: { marginBottom: "8px" }, onclick: async () => { await saveItem("wish", w.id, { received: dayKey() }).catch(fail); burst("🎉", 14); close(); } }, "I got it"),
    h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { if (await confirmBox("Remove this wish?", { danger: true, ok: "Remove" })) { await removeItem("wish", w.id).catch(fail); close(); } } }, "Remove")) : null });
}

// Your private plan for a gift from their list.
function giftSheet(w, g) {
  formSheet(`${w.emoji || "🎁"} ${w.title}`, [
    { type: "section", label: [w.price ? `about ${money(w.price)}` : null, w.occasion, w.note].filter(Boolean).join(" · ") || "Gift idea" },
    { name: "status", label: "Your plan", type: "chips", value: g?.status || "reserved", options: [["reserved", "I'll get it"], ["bought", "Bought"], ["given", "Given"]] },
    { name: "paid", label: "What you paid (optional)", type: "number", step: "0.01", value: g?.paid ?? "" },
    { name: "note", label: "Private note", value: g?.note || "", placeholder: "Where it's hidden, wrap it in blue…" },
  ], async (d) => {
    const out = { wish: w.id, status: d.status, paid: d.paid || null, note: d.note || "", private: true };
    g ? await saveItem("gift", g.id, out) : await addItem("gift", out);
    toast(d.status === "reserved" ? "Reserved: only you can see this" : d.status === "bought" ? "Marked bought" : "Given");
  }, { submit: g ? "Save" : "I'll get it", extra: g ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { await removeItem("gift", g.id).catch(fail); close(); } }, "Un-reserve") : null });
}
