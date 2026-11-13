// life/money/coach — the weekly check-in card (the same as Sunday's
// notification, worked out on the server for each of you).
import { h, api, store, money, patch, toast, fail, dateLabel } from "../../core.js";

let cached = null, at = 0;
export async function checkinData(force = false) {
  if (!force && cached && Date.now() - at < 5 * 60_000) return cached;
  try { cached = await api("/api/finance/checkin"); at = Date.now(); } catch { cached = null; }
  return cached;
}

export async function checkinCard(ctx) {
  const d = await checkinData();
  if (!d) return null;
  const M = (v, c = d.currency) => money(v, c);
  const items = [
    ...d.budgets.map((b) => ["🎯", `${b.cat} budget at ${Math.round(b.pct * 100)}%`, `${M(b.used)} of ${M(b.limit)} this month`, "plan"]),
    ...d.unusual.map((u) => ["🔍", `Unusual: ${M(u.amount)} at ${u.title}`, `usually about ${M(u.usual)} · ${dateLabel(u.date)}`, "tx"]),
    ...d.increases.map((i) => ["📈", `${i.title} went up ${Math.round(i.pct * 100)}%`, `${M(i.from, i.currency)} → ${M(i.to, i.currency)}`, "bills"]),
    ...d.duplicates.map((x) => ["👯", `Possible double charge: ${x.title}`, `${M(x.amount, x.currency)} on ${x.dates.map((t) => dateLabel(t)).join(" and ")}`, "tx"]),
  ];
  const off = store.me?.profile?.money_checkin === false;
  return h("details.card.checkin", { open: items.length > 0 },
    h("summary",
      h("b", "📋 This week"), " ",
      h("small.muted", `${M(d.spent)} spent${d.change != null ? ` · ${d.change >= 0 ? "▲" : "▼"} ${Math.abs(Math.round(d.change * 100))}% vs last week` : ""}${items.length ? ` · ${items.length} to look at` : " · nothing unusual"}`)),
    d.movers.length ? h("div.chips.movers", d.movers.map((x) => h("span.mpill" + (x.change > 0 ? ".bad" : ".good"), `${x.cat} ${x.change > 0 ? "+" : "−"}${M(Math.abs(x.change))}`))) : null,
    items.length ? h("ul.list", items.map(([icon, title, sub, go]) => h("li", { onclick: () => ctx?.go(go), style: { cursor: "pointer" } }, h("span.tx-i", icon), h("div.grow", h("b", title), h("br"), h("small.muted", sub))))) : null,
    d.upcoming.length ? h("div", h("small.muted", "Due in the next 7 days: "), h("small", d.upcoming.map((u) => `${u.title} ${M(u.amount, u.currency)} (${dateLabel(u.date)})`).join(" · "))) : null,
    h("label.row.checkin-opt", (() => {
      const c = h("input", { type: "checkbox", checked: !off });
      c.addEventListener("change", async () => {
        try { await patch("/api/me", { profile: { money_checkin: c.checked } }); store.me.profile = { ...(store.me.profile || {}), money_checkin: c.checked }; toast(c.checked ? "You'll get this every Sunday evening" : "Sunday notification off"); } catch (e) { fail(e); }
      });
      return c;
    })(), h("small", "Send me this every Sunday evening")));
}
