// life/money/transactions — every money movement, searchable and filterable.
import { h, store, money, dateLabel } from "../../core.js";
import { mine } from "../common.js";
import { categories, txDay, isSpend, myShare, amt } from "./shared.js";
import { monthNav, txRow } from "./overview.js";
import { transactionForm } from "./forms.js";

export function transactions(m, state, draw) {
  const f = (state.f ||= { q: "", type: "all", who: "all", cat: "", account: "", tag: "", all: false });
  const tags = [...new Set(m.expense.flatMap((x) => x.tags || []))].sort();
  const q = f.q.trim().toLowerCase();
  const list = m.expense.filter((x) =>
    (f.all || txDay(x).startsWith(state.month)) &&
    (f.type === "all" || (f.type === "expense" ? isSpend(x) : x.type === f.type)) &&
    (f.who === "all" || (f.who === "me" ? mine(x) : !mine(x))) &&
    (!f.cat || x.cat === f.cat) && (!f.account || x.account === Number(f.account) || x.to_account === Number(f.account)) &&
    (!f.tag || (x.tags || []).includes(f.tag)) &&
    (!q || [x.title, x.cat, x.note, ...(x.tags || []), ...Object.values(x.fields || {})].some((v) => String(v ?? "").toLowerCase().includes(q))))
    .sort((a, b) => txDay(b).localeCompare(txDay(a)) || b.created_at - a.created_at);
  const inSum = list.filter((x) => x.type === "income").reduce((s, x) => s + amt(x), 0);
  const outSum = list.filter(isSpend).reduce((s, x) => s + amt(x), 0);
  const byDay = {};
  for (const x of list) (byDay[txDay(x)] ||= []).push(x);

  const sel = (key, opts, label) => {
    const s = h("select", { "aria-label": label, onchange: (e) => { f[key] = e.target.value; draw(); } }, opts.map(([v, l]) => h("option", { value: v, selected: String(f[key]) === String(v) }, l)));
    return s;
  };
  const search = h("input.tool-search", { type: "search", placeholder: "Search title, tag, note, fields…", value: f.q });
  search.addEventListener("change", () => { f.q = search.value; draw(); });
  search.addEventListener("keydown", (e) => { if (e.key === "Enter") { f.q = search.value; draw(); } });

  return h("div",
    f.all ? h("div.month-nav", h("b", "All time"), h("button.btn.small.ghost", { onclick: () => { f.all = false; draw(); } }, "By month")) : monthNav(state, draw),
    search,
    h("div.chips", [["all", "All"], ["expense", "Spending"], ["income", "Income"], ["transfer", "Transfers"], ["settle", "Settle-ups"]].map(([v, l]) =>
      h("button.chip" + (f.type === v ? ".on" : ""), { onclick: () => { f.type = v; draw(); } }, l))),
    h("div.filters",
      sel("who", [["all", "Both of you"], ["me", "Just me"], ["them", store.partner?.display_name || "Partner"]], "Person"),
      sel("cat", [["", "Any category"], ...[...categories(m, "expense"), ...categories(m, "income")].map((c) => [c.name, `${c.emoji} ${c.name}`])], "Category"),
      sel("account", [["", "Any account"], ...m.account.filter(mine).map((a) => [a.id, a.name])], "Account"),
      tags.length ? sel("tag", [["", "Any tag"], ...tags.map((t) => [t, "#" + t])], "Tag") : null,
      h("button.btn.small.ghost", { onclick: () => { f.all = !f.all; draw(); } }, f.all ? "This month" : "All time")),
    h("div.tx-summary", h("span", `${list.length} transaction${list.length === 1 ? "" : "s"}`), h("span.in", `+${money(inSum)}`), h("span.out", `−${money(outSum)}`),
      h("a.btn.small.ghost", { href: "/api/export/expense.csv", download: "voi-transactions.csv" }, "CSV")),
    list.length ? Object.entries(byDay).map(([d, xs]) => h("section.card.day",
      h("div.row.between", h("small.day-h", dateLabel(d)), h("small.muted", `−${money(xs.filter(isSpend).reduce((s, x) => s + myShare(x), 0))} yours`)),
      h("ul.list", xs.map((x) => txRow(m, x, () => mine(x) && transactionForm(m, x))))))
      : h("div.empty", h("span.big", "🧾"), "No transactions match. Try another filter or month."),
  );
}
