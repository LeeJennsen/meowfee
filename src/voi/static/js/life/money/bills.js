// life/money/bills — repeating bills, subscriptions and income.
import { h, money, fromKey, daysBetween, dateLabel, addItem, saveItem, fail, toast } from "../../core.js";
import { mine, who } from "../common.js";
import { catInfo, monthlyCost, addPeriod, pct, kpi, pill, fx, takeHomeBase } from "./shared.js";
import { recurringForm } from "./forms.js";

const EVERY = { weekly: "weekly", monthly: "monthly", quarterly: "every 3 months", yearly: "yearly" };

export function bills(m, state, draw, ctx) {
  const list = m.recurring.filter((r) => mine(r) || !r.private).sort((a, b) => (a.active === false) - (b.active === false) || (a.next || "").localeCompare(b.next || ""));
  const active = list.filter((r) => r.active !== false);
  const out = active.filter((r) => r.type !== "income").reduce((s, r) => s + monthlyCost(r), 0);
  const inc = active.filter((r) => r.type === "income").reduce((s, r) => s + monthlyCost(r), 0);
  const base = takeHomeBase(ctx.pay) || inc;
  const byCat = {};
  for (const r of active.filter((x) => x.type !== "income")) byCat[r.cat || "Other"] = (byCat[r.cat || "Other"] || 0) + monthlyCost(r);

  const postNow = async (r) => {
    try {
      await addItem("expense", { type: r.type, amount: r.amount, currency: r.currency || fx.base, fee_type: r.fee_type || null, title: r.title, cat: r.cat, split: r.split || "mine", date: r.next, account: r.account ?? null, recurring: r.id, private: r.private });
      await saveItem("recurring", r.id, { next: addPeriod(r.next, r.every) });
      toast(`Recorded ${r.title}`);
    } catch (e) { fail(e); }
  };

  return h("div",
    h("div.kpis",
      kpi("Fixed bills / month", money(out)),
      kpi("Per year", money(out * 12)),
      kpi("Share of take-home", base ? pct(out / base) : "—", { tone: base && out / base > 0.5 ? "out" : "" }),
      inc ? kpi("Repeating income", money(inc), { tone: "in" }) : null),
    Object.keys(byCat).length ? h("section.card", h("h3", "Where the fixed money goes"),
      h("ul.list", Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => h("li", h("span.tx-i", catInfo(m, c).emoji), h("div.grow", c), h("b", money(v)), h("small.muted", pct(v / out)))))) : null,
    list.length ? h("section.card", h("h3", "All repeating items"), h("ul.list", list.map((r) => {
      const n = r.next ? daysBetween(new Date(), fromKey(r.next)) : null;
      return h("li.tx" + (r.active === false ? ".off" : ""),
        h("span.tx-i", r.type === "income" ? "💰" : catInfo(m, r.cat).emoji),
        h("div.grow", { onclick: () => mine(r) && recurringForm(m, r), style: { cursor: mine(r) ? "pointer" : "default" } },
          h("b", r.title), h("br"),
          h("small.muted", [EVERY[r.every], r.active === false ? "stopped" : n == null ? null : n < 0 ? "overdue" : n === 0 ? "due today" : `next ${dateLabel(r.next)}`, r.split === "shared" ? "50/50" : null, who(r)].filter(Boolean).join(" · "))),
        h("div.acc-r", h("b.tx-amt" + (r.type === "income" ? ".in" : ""), money(r.amount, r.currency || fx.base)),
          r.active !== false && r.auto === false && n != null && n <= 3 && mine(r) ? h("button.btn.small", { onclick: () => postNow(r) }, "Paid") : r.auto === false ? pill("Reminder", "warn") : pill("Auto", "")));
    }))) : h("div.empty", h("span.big", "📆"), "Add rent, utilities, phone, insurance, subscriptions and your salary. Automatic ones are added to your transactions when they're due."),
    h("button.fab", { onclick: () => recurringForm(m), "aria-label": "Add bill" }, "+"));
}
