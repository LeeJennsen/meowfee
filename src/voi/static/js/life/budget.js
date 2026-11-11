// life/budget
import {
  h,
  store,
  toast,
  fail,
  formSheet,
  confirmBox,
  loadItems,
  addItem,
  saveItem,
  removeItem,
  dayKey,
  dateLabel,
  money,
  donut,
  PALETTE,
  pad,
} from "../core.js";
import { EXPENSE_CATS, INCOME_CATS } from "../data.js";
import { empty, fab, itemDay, mine, who } from "./common.js";

// ── budget ─────────────────────────────────────────────────────────────────
export async function monthSpend() {
  const ex = await loadItems("expense");
  const m = dayKey().slice(0, 7);
  return ex.filter((x) => x.type !== "income" && x.type !== "settle" && mine(x) && (x.date || itemDay(x)).startsWith(m)).reduce((s, x) => s + myShare(x), 0);
}
// What this expense cost *me*.
export function myShare(x) {
  const amt = x.amount || 0;
  if (x.split === "shared") return amt / 2;
  if (x.split === "for_partner") return mine(x) ? 0 : amt;
  return mine(x) ? amt : 0;
}
// Positive = partner owes me.
export function balance(list) {
  let b = 0;
  for (const x of list) {
    const amt = x.amount || 0, sign = mine(x) ? 1 : -1;
    if (x.type === "settle") {
      // `payer` is relative to the author: "partner" means the author's partner paid.
      const payerIsMe = mine(x) ? x.payer !== "partner" : x.payer === "partner";
      b += payerIsMe ? amt : -amt;
    }
    else if (x.type === "income") continue;
    else if (x.split === "shared") b += sign * amt / 2;
    else if (x.split === "for_partner") b += sign * amt;
  }
  return Math.round(b * 100) / 100;
}
export async function budget(_, state, draw) {
  const [all, budgets] = await Promise.all([loadItems("expense"), loadItems("budget")]);
  state.month ||= dayKey().slice(0, 7);
  const [y, m] = state.month.split("-").map(Number);
  const inMonth = all.filter((x) => (x.date || itemDay(x)).startsWith(state.month) && x.type !== "settle");
  const exp = inMonth.filter((x) => x.type !== "income");
  const myExp = exp.reduce((s, x) => s + myShare(x), 0);
  const together = exp.reduce((s, x) => s + (x.amount || 0), 0);
  const income = inMonth.filter((x) => x.type === "income" && mine(x)).reduce((s, x) => s + (x.amount || 0), 0);
  const byCat = {};
  for (const x of exp) byCat[x.cat || "Other"] = (byCat[x.cat || "Other"] || 0) + (x.amount || 0);
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const bal = balance(all);
  const shift = (n) => { const d = new Date(y, m - 1 + n, 1); state.month = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; draw(); };
  const byDay = {};
  for (const x of inMonth) (byDay[x.date || itemDay(x)] ||= []).push(x);
  const catEmoji = (c) => [...EXPENSE_CATS, ...INCOME_CATS].find((x) => x[1] === c)?.[0] || "📦";
  return h("div",
    h("div.row.between", { style: { marginBottom: "10px" } }, h("button.icon-btn", { onclick: () => shift(-1) }, "‹"), h("b", new Date(y, m - 1).toLocaleDateString([], { month: "long", year: "numeric" })), h("button.icon-btn", { onclick: () => shift(1) }, "›")),
    h("div.grid3", h("div.stat", h("b", { style: { fontSize: "1rem" } }, money(myExp)), h("small", "Your spending")), h("div.stat", h("b", { style: { fontSize: "1rem" } }, money(together)), h("small", "Together")), h("div.stat", h("b", { style: { fontSize: "1rem", color: income - myExp >= 0 ? "var(--good)" : "var(--bad)" } }, money(income - myExp)), h("small", "Your balance"))),
    h("div.spacer"),
    h("div.card", h("h3", "🤝 Settle up"),
      bal === 0 ? h("p", "You're all square ✨") : h("p", h("b", bal > 0 ? `${store.partner.display_name} owes you ${money(bal)}` : `You owe ${store.partner.display_name} ${money(-bal)}`)),
      bal !== 0 ? h("button.btn.small", { onclick: async () => { if (await confirmBox(`Record that ${bal > 0 ? `${store.partner.display_name} paid you` : `you paid ${store.partner.display_name}`} ${money(Math.abs(bal))}?`)) { await addItem("expense", { type: "settle", amount: Math.abs(bal), date: dayKey(), title: "Settled up", payer: bal > 0 ? "partner" : "me" }).catch(fail); toast("Settled 🤝"); } } }, "Mark as settled") : null,
      h("small", { style: { display: "block", marginTop: "6px" } }, "Shared costs split 50/50. “Paid for partner” counts fully to them.")),
    cats.length ? h("div.card", h("h3", "Where it went"), h("div.row", donut(cats.map(([c, v], i) => ({ value: v, color: PALETTE[i % PALETTE.length] })), money(together)),
      h("div.legend", { style: { flexDirection: "column" } }, cats.slice(0, 8).map(([c, v], i) => h("span", h("i", { style: { background: PALETTE[i % PALETTE.length] } }), `${catEmoji(c)} ${c} ${money(v)}`))))) : null,
    h("div.card", h("div.row.between", h("h3", "Monthly budgets"), h("button.btn.small.ghost", { onclick: () => budgetForm() }, "+ Budget")),
      budgets.length ? budgets.map((b) => {
        const spent = byCat[b.cat] || 0, pct = Math.min(100, (100 * spent) / (b.amount || 1));
        return h("div", { style: { margin: "10px 0" }, onclick: () => budgetForm(b) },
          h("div.row.between", h("span", `${catEmoji(b.cat)} ${b.cat}`), h("small", `${money(spent)} / ${money(b.amount)}`)),
          h("div.progress" + (spent > b.amount ? ".over" : ""), h("i", { style: { width: pct + "%" } })));
      }) : h("small", "Set a limit per category and see how you're doing.")),
    h("div.card", h("h3", "Transactions"),
      Object.keys(byDay).length ? Object.entries(byDay).sort((a, b) => b[0].localeCompare(a[0])).map(([d, xs]) => h("div",
        h("small", { style: { fontWeight: 800 } }, dateLabel(d)),
        h("ul.list", xs.map((x) => h("li", { onclick: () => mine(x) && expenseForm(x), style: { cursor: "pointer" } },
          h("span", { style: { fontSize: "1.3rem" } }, catEmoji(x.cat)),
          h("div.grow", h("b", x.title || x.cat), h("br"), h("small", `${who(x)} paid · ${x.type === "income" ? "income" : x.split === "shared" ? "split 50/50" : x.split === "for_partner" ? "for partner" : "personal"}${x.private ? " · 🔒" : ""}`)),
          h("b", { style: { color: x.type === "income" ? "var(--good)" : "inherit" } }, (x.type === "income" ? "+" : "−") + money(x.amount))))))) : empty("🧾", "No transactions this month.")),
    fab(() => expenseForm()));
}
export function expenseForm(x = {}) {
  const income = x.type === "income";
  formSheet(x.id ? "Edit" : "Add money in/out", [
    { name: "type", label: "Type", type: "chips", value: x.type || "expense", options: [["expense", "💸 Expense"], ["income", "💰 Income"]] },
    { name: "amount", label: "Amount", type: "number", value: x.amount ?? "", required: true, inputmode: "decimal" },
    { name: "title", label: "What for", value: x.title || "", placeholder: "Lunch, Groceries…" },
    { name: "cat", label: "Category", type: "chips", value: x.cat || (income ? "Salary" : "Food"), options: [...EXPENSE_CATS, ...INCOME_CATS.filter((c) => c[1] !== "Other")].map(([e, c]) => [c, `${e} ${c}`]) },
    { name: "split", label: "Split", type: "select", value: x.split || "mine", options: [["mine", "Just for me"], ["shared", "Shared 50/50"], ["for_partner", `I paid for ${store.partner?.display_name}`]] },
    { name: "date", label: "Date", type: "date", value: x.date || dayKey() },
    { name: "note", label: "Note", value: x.note || "" },
    { name: "private", label: "Keep private (only you see it)", type: "checkbox", value: x.private },
  ], async (d) => {
    if (d.type === "income") d.split = "mine";
    if (d.private && d.split !== "mine") { toast("Shared expenses can't be private"); return false; }
    x.id ? await saveItem("expense", x.id, d) : await addItem("expense", d);
  }, { extra: x.id ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { await removeItem("expense", x.id).catch(fail); close(); } }, "Delete") : null });
}
export function budgetForm(b = {}) {
  formSheet("Monthly budget", [
    { name: "cat", label: "Category", type: "chips", value: b.cat || "Food", options: EXPENSE_CATS.map(([e, c]) => [c, `${e} ${c}`]) },
    { name: "amount", label: "Limit per month (together)", type: "number", value: b.amount ?? "", required: true },
  ], async (d) => { b.id ? await saveItem("budget", b.id, d) : await addItem("budget", d); },
  { extra: b.id ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { await removeItem("budget", b.id).catch(fail); close(); } }, "Remove budget") : null });
}
