// life/money/transactions — every money movement, searchable and filterable.
import { h, store, money, dateLabel } from "../../core.js";
import { mine } from "../common.js";
import { categories, txDay, isSpend, myShare, amt, itxCash, curOf, toBase, fx, ASSETS, txInView, inView, canEdit, view, shareFor } from "./shared.js";
import { txForm } from "./invest.js";
import { monthNav, txRow } from "./overview.js";
import { importSheet } from "./import.js";
import { transactionForm } from "./forms.js";

export function transactions(m, state, draw) {
  const f = (state.f ||= { q: "", type: "all", who: "all", cat: "", account: "", tag: "", all: false });
  const tags = [...new Set(m.expense.flatMap((x) => x.tags || []))].sort();
  const q = f.q.trim().toLowerCase();
  const list = (f.type === "invest" ? [] : m.expense).filter((x) =>
    (f.all || txDay(x).startsWith(state.month)) &&
    (f.type === "all" || (f.type === "expense" ? isSpend(x) : x.type === f.type)) &&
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
    return h("li.tx", { tabindex: 0, onclick: () => txForm(m, hd, t) },
      h("span.tx-i", ASSETS[hd.asset]?.[0] || "📈"),
      h("div.grow", h("b", `${INV_LABEL[t.type]} ${hd.name}`), h("br"), h("small", ["investment", acc ? acc.name : "not from an account here"].join(" · "))),
      h("div.acc-r", h("b.tx-amt" + (cash >= 0 ? ".in" : ".mv"), `${cash >= 0 ? "+" : "−"}${money(Math.abs(cash), cur)}`),
        cur !== fx.base ? h("small.muted", `≈ ${money(toBase(Math.abs(cash), cur))}`) : null));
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

  return h("div",
    f.all ? h("div.month-nav", h("b", "All time"), h("button.btn.small.ghost", { onclick: () => { f.all = false; draw(); } }, "By month")) : monthNav(state, draw),
    h("div.row.tx-tools", search, h("button.btn.small.ghost", { onclick: () => importSheet(m, f.account ? Number(f.account) : null), title: "Import a bank or e-wallet statement" }, "📥 Import")),
    h("div.chips", [["all", "All"], ["expense", "Spending"], ["income", "Income"], ["transfer", "Transfers"], ["invest", "Investments"], ["settle", "Settle-ups"]].map(([v, l]) =>
      h("button.chip" + (f.type === v ? ".on" : ""), { onclick: () => { f.type = v; draw(); } }, l))),
    h("div.filters",
      sel("cat", [["", "Any category"], ...[...categories(m, "expense"), ...categories(m, "income")].map((c) => [c.name, `${c.emoji} ${c.name}`])], "Category"),
      sel("account", [["", "Any account"], ...m.account.filter((a) => inView(a)).map((a) => [a.id, a.name])], "Account"),
      tags.length ? sel("tag", [["", "Any tag"], ...tags.map((t) => [t, "#" + t])], "Tag") : null,
      h("button.btn.small.ghost", { onclick: () => { f.all = !f.all; draw(); } }, f.all ? "This month" : "All time")),
    h("div.tx-summary", h("span", `${list.length} transaction${list.length === 1 ? "" : "s"}`), h("span.in", `+${money(inSum)}`), h("span.out", `−${money(outSum)}`),
      h("a.btn.small.ghost", { href: "/api/export/expense.csv", download: "meowfee-transactions.csv" }, "CSV")),
    list.length ? Object.entries(byDay).map(([d, xs]) => h("section.card.day",
      h("div.row.between", h("small.day-h", dateLabel(d)), h("small.muted", `−${money(xs.filter((x) => !x.inv && isSpend(x)).reduce((s, x) => s + shareFor(x), 0))} ${{ all: "together", me: "yours", ours: "shared", partner: "theirs" }[view.scope]}`)),
      h("ul.list", xs.map((x) => (x.inv ? invRow(x) : txRow(m, x, () => (mine(x) || !x.private) && transactionForm(m, x)))))))
      : h("div.empty", h("span.big", "🧾"), "No transactions match. Try another filter or month."),
  );
}
