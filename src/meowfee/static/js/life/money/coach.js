// life/money/coach — the weekly check-in card (the same as Sunday's
// notification, worked out on the server for each of you).
import { h, store, money, toast, fail, dateLabel } from "../../core.js";
import { disclosure, list, row } from "../../ui/kit.js";
import { api, patch } from "../../application/remote.js";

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
    ...d.budgets.map((b) => ["target", `${b.cat} budget at ${Math.round(b.pct * 100)}%`, `${M(b.used)} of ${M(b.limit)} this month`, "plan"]),
    ...d.unusual.map((u) => ["fees", `Unusual: ${M(u.amount)} at ${u.title}`, `usually about ${M(u.usual)} · ${dateLabel(u.date)}`, "tx"]),
    ...d.increases.map((i) => ["trending", `${i.title} went up ${Math.round(i.pct * 100)}%`, `${M(i.from, i.currency)} → ${M(i.to, i.currency)}`, "bills"]),
    ...d.duplicates.map((x) => ["receipt", `Possible double charge: ${x.title}`, `${M(x.amount, x.currency)} on ${x.dates.map((t) => dateLabel(t)).join(" and ")}`, "tx"]),
  ];
  const off = store.me?.profile?.money_checkin === false;
  return disclosure("This week", { open: items.length > 0, icon: "report",
    sub: `${M(d.spent)} spent${d.change != null ? ` · ${d.change >= 0 ? "▲" : "▼"} ${Math.abs(Math.round(d.change * 100))}% vs last week` : ""}${items.length ? ` · ${items.length} to look at` : " · nothing unusual"}` },
    d.movers.length ? h("div.chips.movers", d.movers.map((x) => h("span.mpill" + (x.change > 0 ? ".bad" : ".good"), `${x.cat} ${x.change > 0 ? "+" : "−"}${M(Math.abs(x.change))}`))) : null,
    items.length ? list(items.map(([icon, title, sub, go]) => row({ icon, title, sub, chevron: true, onclick: () => ctx?.go(go) }))) : null,
    d.upcoming.length ? h("div", h("small.muted", "Due in the next 7 days: "), h("small", d.upcoming.map((u) => `${u.title} ${M(u.amount, u.currency)} (${dateLabel(u.date)})`).join(" · "))) : null,
    h("label.row.checkin-opt", (() => {
      const c = h("input", { type: "checkbox", checked: !off });
      c.addEventListener("change", async () => {
        try { await patch("/api/me", { profile: { money_checkin: c.checked } }); store.me.profile = { ...(store.me.profile || {}), money_checkin: c.checked }; toast(c.checked ? "You'll get this every Sunday evening" : "Sunday notification off"); } catch (e) { fail(e); }
      });
      return c;
    })(), h("small", "Send me this every Sunday evening")));
}
