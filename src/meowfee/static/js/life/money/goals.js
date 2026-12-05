// life/money/goals — goals with deadlines, projections and the money set aside for them.
import { h, money, fromKey, daysBetween, fail, burst, sheet, dateLabel } from "../../core.js";
import { mine } from "../common.js";
import {
  goalSaved,
  futureValue,
  neededMonthly,
  curOf,
  fx,
  toBase,
  convert,
  pct,
  kpi,
  pill,
  inView,
  canEdit,
  ownerPill,
  monthlyCost,
  isActiveTransfer,
  txDay,
} from "./shared.js";
import { describe, setAsideForm } from "./setaside.js";
import { txRow } from "./overview.js";
import { transactionForm } from "./forms.js";
import { goalForm, contributeForm, GOAL_TEMPLATES } from "./forms.js";
import { card, list as klist, row as krow, kicon, button } from "../../ui/kit.js";
import { saveItem } from "../../ui/items.js";

// Auto-transfers that feed a goal: tagged with it, or paying into an account it counts.
const feeders = (m, g) => m.recurring.filter((r) => isActiveTransfer(m, r) && (mine(r) || !r.private) && (r.goal === g.id || (g.accounts || []).includes(r.to_account)));
// Money that went into a goal: transactions tagged with it, or moved into its accounts.
const goalHistory = (m, g) => m.expense.filter((x) => (mine(x) || !x.private) && (x.goal === g.id || (x.type === "transfer" && (g.accounts || []).includes(x.to_account))))
  .sort((a, b) => txDay(b).localeCompare(txDay(a)));

function historySheet(m, g) {
  const list = goalHistory(m, g);
  sheet(`${g.emoji ? g.emoji + " " : ""}${g.title}: money in`, () => h("div.stack",
    list.length ? h("ul.list", list.slice(0, 100).map((x) => txRow(m, x, () => (mine(x) || !x.private) && transactionForm(m, x))))
      : h("p.muted", "Nothing yet. Add money, or set up an auto-transfer to fill it every payday.")));
}

export function goals(m, state, draw, ctx) {
  ctx?.setAction?.({ label: "New goal", onclick: () => goalForm(m) });
  const list = m.goal.filter((g) => inView(g)).sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || (a.deadline || "9").localeCompare(b.deadline || "9"));
  const active = list.filter((g) => !g.done);
  const info = (g) => {
    const cur = curOf(g), saved = goalSaved(m, g), left = Math.max(0, g.target - saved);
    const months = g.deadline ? Math.max(0, daysBetween(new Date(), fromKey(g.deadline)) / 30.4) : null;
    const need = months != null ? neededMonthly(g.target, saved, g.expected_return || 0, Math.max(1, Math.round(months))) : null;
    // A month's saving: what you said you'd add, else what the auto-transfers put in.
    const auto = convert(feeders(m, g).reduce((t, r) => t + monthlyCost(r, m), 0), fx.base, cur);
    const monthly = g.monthly || auto;
    const projected = months != null && monthly ? futureValue(saved, monthly, g.expected_return || 0, Math.round(months)) : null;
    return { cur, saved, left, months, need, projected, monthly, auto };
  };
  const totals = active.reduce((t, g) => { const i = info(g); t.saved += toBase(Math.min(g.target, i.saved), i.cur); t.left += toBase(i.left, i.cur); t.need += toBase(i.need || 0, i.cur); return t; }, { saved: 0, left: 0, need: 0 });

  return h("div",
    active.length ? h("div.kpis", kpi("Set aside for goals", money(totals.saved)), kpi("Still to go", money(totals.left)), kpi("Needed a month", money(totals.need), { sub: "to hit every deadline" })) : null,
    !list.length ? card({ title: "What are you saving for?", icon: "target" },
      h("p.muted", "Pick one to start. You can link savings accounts and investments to a goal so their balances count towards it."),
      klist(GOAL_TEMPLATES.map(([k, e, l, d]) => krow({ emoji: e, title: l, sub: d || null, chevron: true, onclick: () => goalForm(m, { template: k, emoji: e, title: k === "other" ? "" : l }) })))) : null,
    list.map((g) => {
      const { cur, saved, left, months, need, projected, monthly } = info(g), M = (v) => money(v, cur);
      const feeds = feeders(m, g), history = goalHistory(m, g);
      const p = Math.min(1, saved / (g.target || 1));
      let status = null;
      if (p >= 1) status = pill("Reached", "good");
      else if (g.deadline && months <= 0) status = pill("Past deadline", "bad");
      else if (projected != null) status = projected >= g.target ? pill("On track", "good") : pill("Behind", "warn");
      else if (g.deadline) {
        const span = (fromKey(g.deadline) - g.created_at * 1000) || 1, elapsed = Math.min(1, Math.max(0, (Date.now() - g.created_at * 1000) / span));
        status = p + 0.05 >= elapsed ? pill("On track", "good") : pill("Behind", "warn");
      }
      const linked = [...(g.accounts || []).map((id) => m.account.find((a) => a.id === id)?.name), ...(g.holdings || []).map((id) => m.holding.find((x) => x.id === id)?.name)].filter(Boolean);
      return card({ cls: "goal" + (g.done ? ".off" : "") },
        h("div.row", h("div.goal-ring", { style: { "--p": p } }, h("span", g.emoji ? g.emoji : kicon("target"))),
          h("div.grow", h("b", g.title), " ", ownerPill(g), h("br"), h("small.muted", [g.deadline ? `by ${fromKey(g.deadline).toLocaleDateString([], { month: "short", year: "numeric" })}` : null, cur !== fx.base ? cur : null].filter(Boolean).join(" · "))),
          status),
        h("div.progress" + (p >= 1 ? ".good" : ""), h("i", { style: { width: `${p * 100}%` } })),
        h("div.row.between", h("small", `${M(saved)} of ${M(g.target)} · ${pct(p)}`), need ? h("small", h("b", M(need)), " / month needed") : null),
        projected != null && p < 1 ? h("small.muted", `Adding ${M(monthly)} a month${g.monthly ? "" : " (auto-transfers)"}${g.expected_return ? ` at ${g.expected_return}%` : ""}, you'd have about ${M(projected)} by the deadline${projected >= g.target ? "." : `, ${M(g.target - projected)} short.`}`) : null,
        linked.length ? h("small.muted", { style: { display: "block" } }, `Counting: ${linked.join(", ")}`) : null,
        feeds.length ? h("ul.list.goal-feeds", feeds.map((r) => {
          const { when, amount, currency } = describe(m, r), from = m.account.find((a) => a.id === r.account);
          return krow({ icon: "repeat", title: money(amount, currency), sub: `${when}${from ? ` from ${from.name}` : ""}`, onclick: () => (mine(r) || !r.private) && setAsideForm(m, r) });
        }), { cls: "goal-feeds" }) : null,
        history.length ? h("small.muted", { style: { display: "block", marginTop: "4px" } }, `Last added ${dateLabel(txDay(history[0]))}`) : null,
        h("div.row", { style: { marginTop: "10px" } },
          p < 1 && !g.done && canEdit(g) ? button("Add money", () => contributeForm(m, g), { icon: "add", kind: "" }) : null,
          history.length ? h("button.btn.small.ghost", { onclick: () => historySheet(m, g) }, "History") : null,
          canEdit(g) ? h("button.btn.small.ghost", { onclick: () => goalForm(m, g) }, "Edit") : h("small.muted", "View only: it's theirs."),
          p >= 1 && !g.done && canEdit(g) ? h("button.btn.small.ghost", { onclick: () => { saveItem("goal", g.id, { done: true }).catch(fail); burst("🎉", 16); } }, "Mark done") : null));
    }));
}
