// life/money/plan — how take-home is split (50/30/20 and friends), the
// emergency fund, and category budgets with pace and roll-over.
import { h, toast, fail, money, store } from "../../core.js";
import {
  view,
  takeHomeBase,
  monthStats,
  monthKey,
  shiftMonth,
  monthLabel,
  lastMonths,
  catInfo,
  categories,
  avgSpend,
  netWorth,
  cfgOf,
  saveCfg,
  pct,
  kpi,
} from "./shared.js";
import { budgetForm, settingsSheet } from "./forms.js";
import { card, segmented, empty, kicon } from "../../ui/kit.js";
import { addItem } from "../../ui/items.js";

export const PLANS = {
  "50/30/20": { label: "50 / 30 / 20", split: { needs: 0.5, wants: 0.3, savings: 0.2 }, about: "Half on needs, 30% on wants, 20% saved. The classic starting point." },
  "70/20/10": { label: "70 / 20 / 10", split: { needs: 0.7, wants: 0.1, savings: 0.2 }, about: "For high living costs: 70% to live on, 20% saved or invested, 10% for fun or giving." },
  "6 jars": { label: "6 jars", split: { needs: 0.65, wants: 0.15, savings: 0.2 }, about: "Necessities 55% + education 10% (needs), play 10% + give 5% (wants), long-term savings 10% + financial freedom 10% (savings)." },
  "80/20": { label: "Pay yourself first", split: { needs: 0.55, wants: 0.25, savings: 0.2 }, about: "Move 20% to savings on payday; spend the rest freely, keeping needs near 55%." },
  custom: { label: "Custom", split: null, about: "Your own split." },
};
const BUCKETS = [["needs", "Needs", "home", "🏠"], ["wants", "Wants", "sparkle", "🎈"], ["savings", "Savings", "coins", "🐷"]];
const bucketIcon = (icon, emoji) => kicon(icon, { emoji });

export function planSplit(cfg) {
  if (cfg.plan === "custom") {
    const c = cfg.plan_custom || {};
    return { needs: c.needs ?? 0.5, wants: c.wants ?? 0.3, savings: c.savings ?? 0.2 };
  }
  return (PLANS[cfg.plan] || PLANS["50/30/20"]).split;
}
// What the plan splits: the matching take-home pay(s) for the view, else this
// month's recorded income. `pays` is one payroll result or a list of them.
export function planBase(m, st, pays) {
  const list = (Array.isArray(pays) ? pays : [pays]).filter((p) => p?.monthly?.net);
  if (list.length) {
    const scope = view.scope, p = store.partner?.display_name || "your partner";
    const from = list.length > 1 ? "both your take-home pays" : scope === "partner" ? `${p}'s take-home pay` : "your take-home pay";
    return { amount: list.reduce((t, x) => t + takeHomeBase(x), 0), from };
  }
  return st.income ? { amount: st.income, from: "this month's income" } : { amount: 0, from: "" };
}

export function allocationBars(m, st, pays) {
  const split = planSplit(cfgOf(m)), base = planBase(m, st, pays);
  if (!base.amount) return h("p.muted", "Add your salary in Pay & tax, or record this month's income, to see your plan.");
  return h("div.alloc", BUCKETS.map(([k, label, icon, emoji]) => {
    const target = base.amount * split[k], actual = st.byGroup[k] || 0, used = target ? actual / target : 0;
    const tone = k === "savings" ? (used >= 1 ? "good" : "") : used > 1 ? "bad" : used > 0.85 ? "warn" : "";
    return h("div.alloc-row",
      h("div.row.between", h("span.alloc-l", bucketIcon(icon, emoji), " ", label, h("small.muted", ` ${pct(split[k])}`)), h("small", `${money(actual)} of ${money(target)}`)),
      h("div.progress" + (tone ? "." + tone : ""), h("i", { style: { width: `${Math.min(100, used * 100)}%` } })));
  }), h("small.muted", `Based on ${base.from}: ${money(base.amount)} a month.`));
}

function budgetRow(m, b, st, prevSt) {
  // spending in the category, plus money moved into savings pots linked to it
  const spent = st.byBudget[b.cat] || 0;
  const carried = b.rollover ? Math.max(0, b.amount - (prevSt.byBudget[b.cat] || 0)) : 0;
  const limit = b.amount + carried, used = limit ? spent / limit : 0;
  const isNow = st.key === monthKey();
  const day = new Date().getDate(), dim = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
  const pace = isNow ? (spent / Math.max(1, day)) * dim : spent;
  const alert = (b.alert ?? 80) / 100;
  const tone = used > 1 ? "bad" : used >= alert ? "warn" : "";
  const c = catInfo(m, b.cat);
  return h("div.budget-row", { onclick: () => budgetForm(m, b), tabindex: 0 },
    h("div.row.between", h("span", `${c.emoji} ${b.cat}`), h("small", `${money(spent)} / ${money(limit)}`)),
    h("div.progress" + (tone ? "." + tone : ""), h("i", { style: { width: `${Math.min(100, used * 100)}%` } })),
    h("small.muted", [
      used > 1 ? `${money(spent - limit)} over` : `${money(limit - spent)} left`,
      carried ? `includes ${money(carried)} carried over` : null,
      isNow && pace > limit && used <= 1 ? `on pace for ${money(pace)}` : null,
    ].filter(Boolean).join(" · ")));
}

export function plan(m, state, draw, ctx) {
  const cfg = cfgOf(m), split = planSplit(cfg);
  const st = monthStats(m, state.month), prev = monthStats(m, shiftMonth(state.month, -1));
  const base = planBase(m, st, ctx.paysFor ? ctx.paysFor() : ctx.pay);
  const avg = avgSpend(m), nw = netWorth(m), target = avg * (cfg.emergency_months || 6);

  const setPlan = async (k) => { try { await saveCfg(m, { plan: k }); } catch (e) { fail(e); } };
  // Custom split: the three boxes are checked together, as you type them (not each one
  // against the saved split), with a running total; saved as soon as they make 100%.
  const custom = cfg.plan === "custom" ? (() => {
    const boxes = {}, total = h("small.split-total");
    const read = () => Object.fromEntries(BUCKETS.map(([k]) => [k, Math.max(0, Math.min(100, Number(boxes[k].value) || 0))]));
    const check = async (save) => {
      const pct = read(), sum = pct.needs + pct.wants + pct.savings;
      total.textContent = sum === 100 ? "Adds up to 100% ✓" : `Adds up to ${sum}%: ${sum > 100 ? `take off ${sum - 100}%` : `add ${100 - sum}%`} to make 100%.`;
      total.classList.toggle("warn-text", sum !== 100);
      const same = BUCKETS.every(([k]) => Math.round(split[k] * 100) === pct[k]);
      if (save && sum === 100 && !same) {
        await saveCfg(m, { plan_custom: { needs: pct.needs / 100, wants: pct.wants / 100, savings: pct.savings / 100 } }).catch(fail);
      }
    };
    const grid = h("div.grid3", BUCKETS.map(([k, label]) => {
      const inp = (boxes[k] = h("input", { type: "number", min: 0, max: 100, step: 1, inputmode: "numeric", value: Math.round(split[k] * 100), "aria-label": `${label} %` }));
      inp.addEventListener("input", () => check(false));
      inp.addEventListener("change", () => check(true));
      return h("label.field", h("span", label + " %"), inp);
    }));
    check(false);
    return h("div", grid, total);
  })() : null;

  // Budget suggestions: average of the last 3 full months, rounded up to 10.
  const suggestBudgets = async () => {
    const months = lastMonths(3, shiftMonth(monthKey(), -1)).map((k) => monthStats(m, k).byCat);
    const have = new Set(m.budget.map((b) => b.cat));
    const avgBy = {};
    for (const mo of months) for (const [c, v] of Object.entries(mo)) avgBy[c] = (avgBy[c] || 0) + v / months.length;
    const add = Object.entries(avgBy).filter(([c, v]) => !have.has(c) && v >= 20 && catInfo(m, c).group !== "savings");
    if (!add.length) return toast("Nothing to suggest yet. It needs a month or two of spending.");
    for (const [c, v] of add) await addItem("budget", { cat: c, amount: Math.ceil(v / 10) * 10, alert: 80 }).catch(fail);
    toast(`Added ${add.length} budget${add.length > 1 ? "s" : ""} from your average spending`);
  };

  ctx.setAction?.({ label: "Add budget", onclick: () => budgetForm(m) });
  return h("div",
    card({ title: "Allocation plan", icon: "compass", action: { label: "Settings", icon: "gear", onclick: () => settingsSheet(m) } },
      h("div.plan-seg", segmented(Object.entries(PLANS).map(([k, p]) => [k, p.label]), PLANS[cfg.plan] ? cfg.plan : "50/30/20", setPlan, { label: "Allocation plan", small: true })),
      h("p.muted", (PLANS[cfg.plan] || PLANS["50/30/20"]).about),
      custom,
      base.amount ? h("div.alloc-table", BUCKETS.map(([k, label, icon, emoji]) => {
        const cats = Object.entries(st.byCat).filter(([c]) => catInfo(m, c).group === k).sort((a, b) => b[1] - a[1]).slice(0, 4);
        return h("div.alloc-cell", h("small", bucketIcon(icon, emoji), " ", label), h("b", money(base.amount * split[k])), h("small.muted", `${pct(split[k])} a month`),
          cats.length ? h("small", cats.map(([c, v]) => `${catInfo(m, c).emoji} ${money(v)}`).join("  ")) : null);
      })) : null,
      h("div.spacer"),
      allocationBars(m, st, ctx.paysFor ? ctx.paysFor() : ctx.pay),
      h("small.muted", { style: { display: "block", marginTop: "8px" } }, `Which categories count as needs, wants or savings is set in Settings. ${categories(m).length} categories.`)),

    card({ title: "Emergency fund", icon: "coins" },
      avg > 0 ? [
        h("div.kpis.two", kpi("Saved (cash, bank, e-wallet)", money(nw.liquid)), kpi(`Target: ${cfg.emergency_months} months`, money(target))),
        h("div.progress" + (nw.liquid >= target ? ".good" : ""), h("i", { style: { width: `${Math.min(100, (100 * nw.liquid) / (target || 1))}%` } })),
        h("small.muted", `${(nw.liquid / avg).toFixed(1)} months covered, based on ${money(avg)} average monthly spending.`),
      ] : h("p.muted", "Once you've tracked a month of spending and added your accounts, this shows how many months you could cover.")),

    card({ title: "Budgets", icon: "target", note: monthLabel(state.month, { month: "long" }), action: { label: "Suggest", icon: "sparkle", onclick: suggestBudgets } },
      h("p.k-helper", "Monthly spending caps by category. ", h("a", { href: "#/finance/envelopes" }, "Savings pots & envelopes ›")),
      m.budget.length ? [
        h("div.kpis.two", kpi("Budgeted", money(m.budget.reduce((s, b) => s + b.amount, 0))), kpi("Spent in budgets", money(m.budget.reduce((s, b) => s + (st.byBudget[b.cat] || 0), 0)))),
        ...m.budget.slice().sort((a, b) => ((st.byBudget[b.cat] || 0) / b.amount) - ((st.byBudget[a.cat] || 0) / a.amount)).map((b) => budgetRow(m, b, st, prev)),
      ] : empty({ icon: "target", text: "Set a monthly limit per category, or tap Suggest to start from what you usually spend.", action: { label: "Add budget", onclick: () => budgetForm(m) } })),
  );
}
