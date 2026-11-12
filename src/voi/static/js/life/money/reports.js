// life/money/reports — trends over months, year to date, top spending, per person.
import { h, store, money, bars, donut, PALETTE, dateLabel } from "../../core.js";
import { mine } from "../common.js";
import { monthStats, lastMonths, monthLabel, monthKey, catInfo, isSpend, txDay, pct, kpi } from "./shared.js";

export function reports(m, state, draw) {
  state.span ||= 6;
  const months = lastMonths(state.span);
  const stats = months.map((k) => monthStats(m, k));
  const year = String(new Date().getFullYear());
  const ytd = lastMonths(new Date().getMonth() + 1, monthKey()).map((k) => monthStats(m, k));
  const sum = (arr, f) => arr.reduce((s, x) => s + f(x), 0);
  const yIncome = sum(ytd, (x) => x.income), ySpend = sum(ytd, (x) => x.spendOnly), ySaved = sum(ytd, (x) => x.saved);
  const catTotals = {};
  for (const s of stats) for (const [c, v] of Object.entries(s.byCat)) catTotals[c] = (catTotals[c] || 0) + v;
  const cats = Object.entries(catTotals).sort((a, b) => b[1] - a[1]);
  const total = cats.reduce((s, [, v]) => s + v, 0);
  const inSpan = m.expense.filter((x) => isSpend(x) && months.some((k) => txDay(x).startsWith(k)));
  const biggest = [...inSpan].sort((a, b) => b.amount - a.amount).slice(0, 6);
  const me = sum(inSpan.filter(mine), (x) => x.amount), them = sum(inSpan.filter((x) => !mine(x)), (x) => x.amount);

  return h("div",
    h("div.chips.range", [[3, "3 months"], [6, "6 months"], [12, "12 months"]].map(([n, l]) => h("button.chip" + (state.span === n ? ".on" : ""), { onclick: () => { state.span = n; draw(); } }, l))),
    h("section.card", h("h3", `${year} so far`),
      h("div.kpis", kpi("Income", money(yIncome), { tone: "in" }), kpi("Spent", money(ySpend)), kpi("Saved & invested", money(ySaved)),
        kpi("Savings rate", yIncome ? pct((yIncome - ySpend) / yIncome) : "—"))),
    h("section.card", h("h3", "Money in vs out"),
      bars(stats.map((s) => ({ label: monthLabel(s.key, { month: "short" }), a: Math.round(s.income), b: Math.round(s.spendOnly) })), { fmt: (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v) }),
      h("div.legend", h("span", h("i", { style: { background: "var(--me)" } }), "In"), h("span", h("i", { style: { background: "var(--you)" } }), "Out")),
      h("table.slip.report", h("tr.head", h("td", "Month"), h("td", "In"), h("td", "Out"), h("td", "Rate")),
        ...[...stats].reverse().map((s) => h("tr", h("td", monthLabel(s.key, { month: "short", year: "2-digit" })), h("td", money(s.income)), h("td", money(s.spendOnly)), h("td", pct(s.rate)))))),
    cats.length ? h("section.card", h("h3", "Spending by category"), h("div.row.wrap",
      donut(cats.map(([, v], i) => ({ value: v, color: PALETTE[i % PALETTE.length] })), money(total / state.span)),
      h("ul.legend-list", cats.slice(0, 10).map(([c, v], i) => h("li", h("i", { style: { background: PALETTE[i % PALETTE.length] } }),
        h("span.grow", `${catInfo(m, c).emoji} ${c}`), h("b", money(v / state.span)), h("small.muted", "/mo"))))),
      h("small.muted", "Centre: average spent together per month.")) : null,
    biggest.length ? h("section.card", h("h3", "Biggest expenses"), h("ul.list", biggest.map((x) =>
      h("li", h("span.tx-i", catInfo(m, x.cat).emoji), h("div.grow", h("b", x.title || x.cat), h("br"), h("small.muted", dateLabel(txDay(x)))), h("b", money(x.amount)))))) : null,
    me + them > 0 ? h("section.card", h("h3", "Who paid"),
      h("div.duo.big", h("i.a", { style: { width: `${(100 * me) / (me + them)}%` } }), h("i.b", { style: { width: `${(100 * them) / (me + them)}%` } })),
      h("div.row.between", h("small", `You ${money(me)} (${pct(me / (me + them))})`), h("small", `${store.partner?.display_name} ${money(them)}`))) : null,
    h("section.card", h("h3", "Export"), h("p.muted", "Every transaction with tags and your custom fields, ready for Excel or Google Sheets."),
      h("div.chips", h("a.chip", { href: "/api/export/expense.csv", download: "voi-transactions.csv" }, "🧾 Transactions"),
        h("a.chip", { href: "/api/export/recurring.csv", download: "voi-bills.csv" }, "📆 Bills"), h("a.chip", { href: "/api/export/goal.csv", download: "voi-goals.csv" }, "🎯 Goals"))));
}
