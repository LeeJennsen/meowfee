// life/money/assets — things you own that hold value: your home, car, land,
// jewellery, gadgets. Each one's value moves at a yearly rate from what you
// paid (or a valuation you enter): homes and land usually gain, cars and
// gadgets lose. Linked to its loan, it shows your equity. All of it counts in
// net worth, so a car loan is no longer only a minus.
import { h, money, sheet, formSheet, toast, fail, confirmBox, dayKey, dateLabel } from "../../core.js";
import { mine } from "../common.js";
import { ASSET_TYPES, assetValue, assetEquity, assetsIn, curOf, fx, toBase, hasRate, pct, kpi, isLiability, currencyOptions,
  canEdit, ownerPill, sharingField, applySharing, view, inView } from "./shared.js";
import { card, list as klist, row, kicon } from "../../ui/kit.js";
import { addItem, removeItem, saveItem } from "../../ui/items.js";

const typeOf = (x) => ASSET_TYPES[x.type] || ASSET_TYPES.other;
const LOAN_FOR = { home: ["home"], land: ["home", "personal", "business"], car: ["car"], motorbike: ["car", "personal"] };

// One line per asset: worth now, and the change since it was bought.
// Asset types with a drawn icon; the others show their emoji in every style.
const ASSET_ICON = { home: "home", land: "sprout", jewellery: "sparkle", other: "grid" };
function assetRow(m, x, onClick) {
  const cur = curOf(x), v = assetValue(x), [emoji, label] = typeOf(x);
  const change = x.purchase_price ? v - x.purchase_price : null;
  const eq = x.loan ? assetEquity(m, x) : null;
  const sub = [label, x.rate ? `${x.rate > 0 ? "+" : ""}${x.rate}% a year` : null, eq?.loan ? `equity ${money(eq.equity, cur)}` : null].filter(Boolean).join(" · ");
  const extra = [cur !== fx.base ? (hasRate(cur) ? `≈ ${money(toBase(v, cur))}` : "no rate") : null,
    change != null ? `${change >= 0 ? "+" : "−"}${pct(Math.abs(change) / x.purchase_price, 0)} since bought` : null].filter(Boolean).join(" · ");
  return row({ lead: kicon(ASSET_ICON[x.type] || "", { emoji }), title: x.name, badge: ownerPill(x), sub, value: money(v, cur), valueSub: extra || null, onclick: onClick });
}

// The card on Accounts (and wherever things you own are listed).
export function assetsCard(m, ctx) {
  const list = assetsIn(m).sort((a, b) => toBase(assetValue(b), curOf(b)) - toBase(assetValue(a), curOf(a)));
  const total = list.reduce((t, x) => t + toBase(assetValue(x), curOf(x)), 0);
  const sold = (m.asset || []).filter((x) => x.sold && inView(x)).length;
  return card({ id: "acc-things", title: "Things you own", icon: "home", action: { label: "Add", icon: "add", onclick: () => assetForm(m) } },
    list.length ? [klist(list.map((x) => assetRow(m, x, () => assetSheet(m, x)))),
      h("div.row.between", { style: { marginTop: "6px" } }, h("small.muted", "Total worth now"), h("b", money(total)))]
      : h("p.muted", view.scope === "partner" ? "Nothing shared here yet." : "Add your home, car, land or anything valuable. They count in your net worth, and their value goes up or down each year."),
    sold ? h("small.muted", { style: { display: "block", marginTop: "6px" } }, `${sold} sold item${sold > 1 ? "s" : ""} kept in history.`) : null);
}

// Details, equity and a quick value update.
export function assetSheet(m, x) {
  const cur = curOf(x), M = (v) => money(v, cur), [emoji, label] = typeOf(x);
  const eq = assetEquity(m, x), editable = canEdit(x);
  const change = x.purchase_price ? eq.value - x.purchase_price : null;
  sheet(x.name, (close) => {
    const val = h("input", { type: "number", min: 0, step: "any", placeholder: "Valuation or market price today", inputmode: "decimal" });
    return h("div.stack",
      ownerPill(x),
      h("div.kpis",
        kpi("Worth now", M(eq.value), { sub: x.value_date ? `from ${dateLabel(x.value_date)}, ${x.rate ? `${x.rate > 0 ? "+" : ""}${x.rate}%/yr` : "unchanged"}` : x.rate ? `${x.rate > 0 ? "+" : ""}${x.rate}% a year` : "" }),
        x.purchase_price ? kpi("Bought for", M(x.purchase_price), { sub: x.purchase_date ? dateLabel(x.purchase_date) : "" }) : null,
        change != null ? kpi(change >= 0 ? "Gained" : "Lost", M(Math.abs(change)), { tone: change >= 0 ? "in" : "out", sub: pct(Math.abs(change) / x.purchase_price, 1) }) : null,
        eq.loan ? kpi("Still owed", M(eq.owed), { tone: "out", sub: eq.loan.name }) : null,
        eq.loan ? kpi("Your equity", M(eq.equity), { tone: eq.equity >= 0 ? "in" : "out", sub: eq.ltv != null ? `loan is ${pct(eq.ltv)} of its value` : "" }) : null),
      eq.loan && eq.equity < 0 ? h("p.warn-text", `You owe more than it's worth (negative equity). Selling it wouldn't clear ${eq.loan.name}.`) : null,
      x.note ? h("p.muted", x.note) : null,
      editable ? h("div.row", val, h("button.btn.small", { onclick: async () => {
        const v = Number(val.value); if (!(v >= 0) || val.value === "") return toast("Enter what it's worth today");
        await saveItem("asset", x.id, { value: v, value_date: dayKey() }).catch(fail); toast("Value updated"); close();
      } }, "Update value")) : h("small.muted", "View only: it's theirs to update."),
      editable ? h("small.muted", "From a bank valuation, an insurer's market value, or listings for the same model. It moves at the yearly rate from here.") : null,
      editable ? h("button.btn.small.ghost", { onclick: () => { close(); assetForm(m, x); } }, "Edit, share or mark sold") : null);
  });
}

export function assetForm(m, x = {}, type = null) {
  type ||= x.type || "home";
  const [, , typical] = ASSET_TYPES[type];
  const loans = m.account.filter((a) => isLiability(a) && canEdit(a) && !a.archived);
  const prefer = LOAN_FOR[type] || [];
  const loanOpts = [["", "No loan on it"], ...loans.sort((a, b) => prefer.includes(b.loan_kind) - prefer.includes(a.loan_kind)).map((a) => [a.id, `${a.emoji || "🧾"} ${a.name}`])];
  const fields = [
    { name: "type", label: "What is it", type: "chips", value: type, options: Object.entries(ASSET_TYPES).map(([k, [e, l]]) => [k, `${e} ${l}`]),
      onPick: (v) => { if (v !== type) { ref.close?.(); assetForm(m, { ...x, type: v, rate: x.id ? x.rate : undefined }, v); } } },
    { name: "name", label: "Name", value: x.name || "", required: true, placeholder: { home: "Our condo in Cheras", car: "Myvi 1.5 AV", land: "Land in Seremban", jewellery: "Wedding rings" }[type] || "Name" },
    { name: "currency", label: "Currency", type: "select", value: x.currency || fx.base, options: currencyOptions() },
    { name: "purchase_price", label: "What you paid", type: "number", value: x.purchase_price || "", inputmode: "decimal" },
    { name: "purchase_date", label: "When you bought it", type: "date", value: x.purchase_date || "" },
    { name: "value", label: "What it's worth today (optional)", type: "number", value: x.value ?? "", inputmode: "decimal",
      hint: "A bank valuation, insurer's market value or listing price. Blank = work it out from the price and the rate." },
    { name: "rate", label: "Value change per year (%)", type: "number", value: x.rate ?? typical, step: "0.5",
      hint: type === "car" || type === "motorbike" ? "Cars usually lose 15–20% in year one, then about 10% a year. Use a minus sign."
        : type === "electronics" ? "Gadgets lose value fast: around −25% a year."
        : type === "home" || type === "land" ? "Malaysian homes have averaged roughly 2–5% a year over the long run; some areas fall. Use a minus sign for that."
        : "0 = keeps its value. Minus = loses value each year." },
    { name: "loan", label: "Loan secured on it (shows your equity)", type: "select", value: x.loan ?? "", options: loanOpts },
    sharingField(x, "private"),
    { name: "note", label: "Notes (optional)", value: x.note || "" },
  ];
  if (x.id) fields.push(
    { type: "section", label: "Sold it?" },
    { name: "sold", label: "Sold or no longer owned", type: "checkbox", value: !!x.sold },
    { name: "sold_date", label: "Sold on", type: "date", value: x.sold_date || "" },
    { name: "sold_price", label: "Sold for", type: "number", value: x.sold_price ?? "", inputmode: "decimal" });
  const ref = {};
  ref.close = formSheet(x.id ? `Edit ${x.name}` : "Add something you own", fields, async (d) => {
    const n = (v) => (v === "" || v == null ? null : Number(v));
    const out = { type: d.type || type, name: d.name, currency: d.currency || fx.base, purchase_price: n(d.purchase_price) || 0, purchase_date: d.purchase_date || null,
      rate: n(d.rate) ?? 0, loan: d.loan ? Number(d.loan) : null, note: d.note || "" };
    const v = n(d.value);
    out.value = v;
    out.value_date = v == null ? null : v === x.value && x.value_date ? x.value_date : dayKey();
    if (!out.purchase_price && v == null) { toast("Enter what you paid or what it's worth today"); return false; }
    if (x.id) Object.assign(out, { sold: !!d.sold, sold_date: d.sold ? d.sold_date || dayKey() : null, sold_price: d.sold ? n(d.sold_price) : null });
    if (!x.id) out.private = true;
    applySharing(out, d, x);
    x.id ? await saveItem("asset", x.id, out) : await addItem("asset", out);
    toast(x.id ? (out.sold && !x.sold ? "Marked as sold" : "Saved") : "Added to your net worth");
  }, { submit: x.id ? "Save" : "Add", extra: x.id && mine(x) ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => {
    if (await confirmBox(`Delete ${x.name}? Mark it as sold instead to keep it in your history.`, { danger: true, ok: "Delete" })) { await removeItem("asset", x.id).catch(fail); close(); }
  } }, "Delete") : null });
}

