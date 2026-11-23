// life/money/transactions — every money movement, searchable and filterable.
import { h, store, money, dateLabel } from "../../core.js";
import { mine } from "../common.js";
import { categories, txDay, isSpend, myShare, amt, itxCash, curOf, toBase, fx, ASSETS, txInView, inView, canEdit, view, shareFor } from "./shared.js";
import { txForm } from "./invest.js";
import { monthNav, txRow } from "./overview.js";
import { importSheet } from "./import.js";
import { pasteAlertSheet } from "./autoadd.js";
import { card, list as kitList, row, empty, segmented, disclosure, button, incremental } from "../../ui/kit.js";
import { transactionForm } from "./forms.js";

export function transactions(m, state, draw) {
  const f = (state.f ||= { q: "", type: "all", who: "all", cat: "", account: "", tag: "", all: false });
  f.tkind ||= "all";
  // Transfers: between your own accounts (internal), or to and from other people (external:
  // spending or income in the Transfer category, e.g. "DuitNow transfer to Ali").
  const internal = (x) => x.type === "transfer";
  const external = (x) => (x.type === "expense" || x.type === "income" || !x.type) && x.cat === "Transfer";
  const ofType = (x) => f.type === "all" || (f.type === "expense" ? isSpend(x)
    : f.type === "transfer" ? (f.tkind === "internal" ? internal(x) : f.tkind === "external" ? external(x) : internal(x) || external(x))
    : x.type === f.type);
  const tags = [...new Set(m.expense.flatMap((x) => x.tags || []))].sort();
  const q = f.q.trim().toLowerCase();
  const list = (f.type === "invest" ? [] : m.expense).filter((x) =>
    (f.all || txDay(x).startsWith(state.month)) &&
    ofType(x) &&
    txInView(m, x) &&
    (!f.cat || x.cat === f.cat) && (!f.account || x.account === Number(f.account) || x.to_account === Number(f.account)) &&
    (!f.tag || (x.tags || []).includes(f.tag)) &&
    (!q || [x.title, x.cat, x.note, ...(x.tags || []), ...Object.values(x.fields || {})].some((v) => String(v ?? "").toLowerCase().includes(q))))
    .sort((a, b) => txDay(b).localeCompare(txDay(a)) || b.created_at - a.created_at);
  // Money moved into or out of investments (shown beside everything else).
  const INV_LABEL = { buy: "Bought", sell: "Sold", deposit: "Put into", withdraw: "Took out of", dividend: "Dividend from", interest: "Interest from" };
  const inv = ["all", "invest"].includes(f.type) && !f.cat && !f.tag ? (m.itx || []).flatMap((t) => {
    const hd = m.holding.find((x) => x.id === t.holding);
    if (!hd || !inView(hd) || !INV_LABEL[t.type]) return [];
    if (!(f.all || t.date.startsWith(state.month))) return [];
    if (f.account && t.account !== Number(f.account)) return [];
    if (q && ![hd.name, hd.platform, t.type].some((v) => String(v || "").toLowerCase().includes(q))) return [];
    return [{ inv: true, t, hd, date: t.date, created_at: t.created_at || 0 }];
  }) : [];
  for (const r of inv) list.push(r);
  list.sort((a, b) => txDay(b).localeCompare(txDay(a)) || b.created_at - a.created_at);
  const invRow = ({ t, hd }) => {
    const cash = itxCash(t), cur = curOf(hd), acc = m.account.find((a) => a.id === t.account);
    return row({ cls: "tx", ...(ASSETS[hd.asset]?.[0] ? { emoji: ASSETS[hd.asset][0] } : { icon: "trending" }),
      title: `${INV_LABEL[t.type]} ${hd.name}`, sub: ["investment", acc ? acc.name : "not from an account here"].join(" · "),
      value: `${cash >= 0 ? "+" : "−"}${money(Math.abs(cash), cur)}`, tone: cash >= 0 ? "in" : "muted",
      valueSub: cur !== fx.base ? `≈ ${money(toBase(Math.abs(cash), cur))}` : null, onclick: () => txForm(m, hd, t) });
  };
  const inSum = list.filter((x) => !x.inv && x.type === "income").reduce((s, x) => s + amt(x), 0);
  const outSum = list.filter((x) => !x.inv && isSpend(x)).reduce((s, x) => s + shareFor(x), 0);
  const byDay = {};
  for (const x of list) (byDay[x.inv ? x.date : txDay(x)] ||= []).push(x);

  const sel = (key, opts, label) => {
    const s = h("select", { "aria-label": label, onchange: (e) => { f[key] = e.target.value; draw(); } }, opts.map(([v, l]) => h("option", { value: v, selected: String(f[key]) === String(v) }, l)));
    return s;
  };
  const search = h("input.tool-search", { type: "search", placeholder: "Search title, tag, note, fields…", value: f.q });
  search.addEventListener("change", () => { f.q = search.value; draw(); });
  search.addEventListener("keydown", (e) => { if (e.key === "Enter") { f.q = search.value; draw(); } });

  const active = [f.cat, f.account, f.tag].filter(Boolean).length + (f.all ? 1 : 0);
  return h("div",
    f.all ? h("div.k-month", h("div.k-month-l", h("b", "All time"), h("button.k-month-now", { type: "button", onclick: () => { f.all = false; draw(); } }, "By month"))) : monthNav(state, draw),
    h("div.row.tx-tools", search, button("Import", () => importSheet(m, f.account ? Number(f.account) : null), { icon: "download", aria: "Import a bank or e-wallet statement" }),
      button("From alert", () => pasteAlertSheet(m), { icon: "sparkle", aria: "Add from a bank SMS, notification or email" })),
    segmented([["all", "All"], ["expense", "Spending"], ["income", "Income"], ["transfer", "Transfers"], ["invest", "Investments"], ["settle", "Settle-ups"]], f.type,
      (v) => { f.type = v; draw(); }, { label: "Kind of transaction", small: true }),
    f.type === "transfer" ? segmented([["all", "All transfers"], ["internal", "Between my accounts"], ["external", "To & from others"]], f.tkind,
      (v) => { f.tkind = v; draw(); }, { label: "Kind of transfer", small: true }) : null,
    disclosure("Filters", { open: !!state.txFilters || active > 0, onToggle: (o) => { state.txFilters = o; }, icon: "filter", sub: active ? "Some filters are on" : "Category, account, tag, all time" },
      h("div.filters",
        sel("cat", [["", "Any category"], ...[...categories(m, "expense"), ...categories(m, "income")].filter((c, i, all) => all.findIndex((d) => d.name === c.name) === i).map((c) => [c.name, `${c.emoji} ${c.name}`])], "Category"),
        sel("account", [["", "Any account"], ...m.account.filter((a) => inView(a)).map((a) => [a.id, a.name])], "Account"),
        tags.length ? sel("tag", [["", "Any tag"], ...tags.map((t) => [t, "#" + t])], "Tag") : null,
        h("button.btn.small.ghost", { onclick: () => { f.all = !f.all; draw(); } }, f.all ? "This month" : "All time"))),
    h("div.tx-summary", h("span", `${list.length} transaction${list.length === 1 ? "" : "s"}`), h("span.in", `+${money(inSum)}`), h("span.out", `−${money(outSum)}`),
      h("a.btn.small.ghost", { href: "/api/export/expense.csv", download: "meowfee-transactions.csv" }, "CSV")),
    // drawn 20 days at a time as you scroll ("All time" can be thousands of transactions)
    list.length ? incremental(Object.entries(byDay), ([d, xs]) => card({ title: dateLabel(d), cls: "day",
      note: `−${money(xs.filter((x) => !x.inv && isSpend(x)).reduce((s, x) => s + shareFor(x), 0))} ${{ all: "together", me: "yours", ours: "shared", partner: "theirs" }[view.scope]}` },
    kitList(xs.map((x) => (x.inv ? invRow(x) : txRow(m, x, (mine(x) || !x.private) ? () => transactionForm(m, x) : null))))), { first: 20, step: 20 })
      : empty({ icon: "receipt", title: "No transactions match", text: "Try another filter or month.", action: active || f.type !== "all" || f.q ? { label: "Clear filters", icon: "close", onclick: () => { Object.assign(f, { q: "", type: "all", cat: "", account: "", tag: "", all: false }); draw(); } } : null }),
  );
}
