// life/money/goals — goals with deadlines, projections and the money set aside for them.
import { h, money, fromKey, daysBetween, saveItem, fail, burst } from "../../core.js";
import { mine, who } from "../common.js";
import { goalSaved, futureValue, neededMonthly, curOf, fx, toBase, pct, kpi, pill } from "./shared.js";
import { goalForm, contributeForm, GOAL_TEMPLATES } from "./forms.js";

export function goals(m) {
  const list = [...m.goal].sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || (a.deadline || "9").localeCompare(b.deadline || "9"));
  const active = list.filter((g) => !g.done);
  const info = (g) => {
    const cur = curOf(g), saved = goalSaved(m, g), left = Math.max(0, g.target - saved);
    const months = g.deadline ? Math.max(0, daysBetween(new Date(), fromKey(g.deadline)) / 30.4) : null;
    const need = months != null ? neededMonthly(g.target, saved, g.expected_return || 0, Math.max(1, Math.round(months))) : null;
    const projected = months != null && g.monthly ? futureValue(saved, g.monthly, g.expected_return || 0, Math.round(months)) : null;
    return { cur, saved, left, months, need, projected };
  };
  const totals = active.reduce((t, g) => { const i = info(g); t.saved += toBase(Math.min(g.target, i.saved), i.cur); t.left += toBase(i.left, i.cur); t.need += toBase(i.need || 0, i.cur); return t; }, { saved: 0, left: 0, need: 0 });

  return h("div",
    active.length ? h("div.kpis", kpi("Set aside for goals", money(totals.saved)), kpi("Still to go", money(totals.left)), kpi("Needed a month", money(totals.need), { sub: "to hit every deadline" })) : null,
    !list.length ? h("section.card",
      h("h3", "What are you saving for?"),
      h("p.muted", "Pick one to start. You can link savings accounts and investments to a goal so their balances count towards it."),
      h("div.money-grid", h("div.mg-row", GOAL_TEMPLATES.map(([k, e, l, d]) => h("button.mg", { onclick: () => goalForm(m, { template: k, emoji: e, title: k === "other" ? "" : l }) }, h("span.mg-i", e), h("b", l), d ? h("small", d) : null))))) : null,
    list.map((g) => {
      const { cur, saved, left, months, need, projected } = info(g), M = (v) => money(v, cur);
      const p = Math.min(1, saved / (g.target || 1));
      let status = null;
      if (p >= 1) status = pill("Reached 🎉", "good");
      else if (g.deadline && months <= 0) status = pill("Past deadline", "bad");
      else if (projected != null) status = projected >= g.target ? pill("On track", "good") : pill("Behind", "warn");
      else if (g.deadline) {
        const span = (fromKey(g.deadline) - g.created_at * 1000) || 1, elapsed = Math.min(1, Math.max(0, (Date.now() - g.created_at * 1000) / span));
        status = p + 0.05 >= elapsed ? pill("On track", "good") : pill("Behind", "warn");
      }
      const linked = [...(g.accounts || []).map((id) => m.account.find((a) => a.id === id)?.name), ...(g.holdings || []).map((id) => m.holding.find((x) => x.id === id)?.name)].filter(Boolean);
      return h("section.card.goal" + (g.done ? ".off" : ""),
        h("div.row", h("div.goal-ring", { style: { "--p": p } }, h("span", g.emoji || "🎯")),
          h("div.grow", h("b", g.title), h("br"), h("small.muted", [who(g), g.private ? "🔒" : null, g.deadline ? `by ${fromKey(g.deadline).toLocaleDateString([], { month: "short", year: "numeric" })}` : null, cur !== fx.base ? cur : null].filter(Boolean).join(" · "))),
          status),
        h("div.progress" + (p >= 1 ? ".good" : ""), h("i", { style: { width: `${p * 100}%` } })),
        h("div.row.between", h("small", `${M(saved)} of ${M(g.target)} · ${pct(p)}`), need ? h("small", h("b", M(need)), " / month needed") : null),
        projected != null && p < 1 ? h("small.muted", `Adding ${M(g.monthly)} a month${g.expected_return ? ` at ${g.expected_return}%` : ""}, you'd have about ${M(projected)} by the deadline${projected >= g.target ? "." : `, ${M(g.target - projected)} short.`}`) : null,
        linked.length ? h("small.muted", { style: { display: "block" } }, `Counting: ${linked.join(", ")}`) : null,
        h("div.row", { style: { marginTop: "10px" } },
          p < 1 && !g.done ? h("button.btn.small", { onclick: () => contributeForm(m, g) }, "+ Add money") : null,
          mine(g) ? h("button.btn.small.ghost", { onclick: () => goalForm(m, g) }, "Edit") : null,
          p >= 1 && !g.done && mine(g) ? h("button.btn.small.ghost", { onclick: () => { saveItem("goal", g.id, { done: true }).catch(fail); burst("🎉", 16); } }, "Mark done") : null));
    }),
    h("button.fab", { onclick: () => goalForm(m), "aria-label": "Add goal" }, "+"));
}
