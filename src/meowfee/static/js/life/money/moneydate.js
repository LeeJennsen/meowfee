// life/money/moneydate — a monthly money date for the two of you: look back
// at last month together, check bills, goals and debts, plan next month,
// share wins and worries, and pick one thing to change. Each of you ticks
// the steps; when both have finished, it's done for the month.
import { h, store, money, toast, fail, burst, dateLabel } from "../../core.js";
import { mine } from "../common.js";
import { monthKey, shiftMonth, monthStats, goalSaved, curOf, debtOwed, isLiability, toBase, pct, kpi } from "./shared.js";
import { checkinData } from "./coach.js";
import { card, monthSwitch, kicon, glyph } from "../../ui/kit.js";
import { addItem, saveItem } from "../../ui/items.js";

// [key, icon, title, hint, section to open, emoji for the "Classic emoji" style]
const STEPS = [
  ["look", "report", "Look back at last month", "Money in, spent and saved. Anything surprising?", "reports", "👀"],
  ["bills", "bills", "Check bills & subscriptions", "Still using them all? Any price rises?", "bills", "📆"],
  ["goals", "target", "Goals: on track?", "Top up, or adjust the date or amount.", "goals", "🎯"],
  ["debts", "chain", "Debts going down?", "Any to pay off faster?", "debts", "⛓️"],
  ["plan", "compass", "Plan next month", "Big costs coming? Set budgets or fill envelopes.", "envelopes", "🧭"],
  ["talk", "chat", "Wins & worries", "One thing each that went well, and one on your mind.", null, "💬"],
];
const me = () => String(store.me?.id), them = () => String(store.partner?.id || "");

// The money date for a month (created on first use, shared by both of you).
const dateFor = (m, key) => (m.moneydate || []).find((d) => d.month === key) || null;
const doneBy = (d, uid) => !!d?.finished?.[uid];

// Reminder: the last 3 days of a month and the first 5 of the next, until done.
export function moneyDateDue(m) {
  if (!store.partner) return null;
  const today = new Date(), day = today.getDate(), last = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const key = day <= 5 ? shiftMonth(monthKey(), -1) : day > last - 3 ? monthKey() : null;
  if (!key) return null;
  const d = dateFor(m, key);
  return doneBy(d, me()) && doneBy(d, them()) ? null : key;
}

export async function moneyDate(m, state, draw, ctx) {
  const key = state.dateMonth || moneyDateDue(m) || shiftMonth(monthKey(), new Date().getDate() <= 15 ? -1 : 0);
  state.dateMonth = key;
  const d = dateFor(m, key);
  const st = monthStats(m, key, "all"), prev = monthStats(m, shiftMonth(key, -1), "all");
  const ck = await checkinData();
  const goals = m.goal.filter((g) => !g.done && (mine(g) || !g.private));
  const owed = m.account.filter((a) => isLiability(a) && !a.archived && (mine(a) || !a.private)).reduce((t, a) => t + toBase(debtOwed(m, a), curOf(a)), 0);
  // One record per month: remember it the moment it's made, so quick taps don't create two.
  let made = null;
  const ensure = async () => {
    const have = dateFor(m, key) || made;
    if (have) return have;
    made = addItem("moneydate", { month: key, ticks: {}, notes: {}, finished: {}, private: false });
    made = await made;
    return made;
  };
  const tick = async (step, on) => {
    try {
      const doc = await ensure();
      const mineTicks = new Set(doc.ticks?.[me()] || []);
      on ? mineTicks.add(step) : mineTicks.delete(step);
      await saveItem("moneydate", doc.id, { ticks: { ...(doc.ticks || {}), [me()]: [...mineTicks] } });
    } catch (e) { fail(e); }
  };
  const note = async (k, v) => {
    try { const doc = await ensure(); await saveItem("moneydate", doc.id, { notes: { ...(doc.notes || {}), [k]: v.slice(0, 2000) } }); } catch (e) { fail(e); }
  };
  const finish = async () => {
    try {
      const doc = await ensure();
      await saveItem("moneydate", doc.id, { finished: { ...(doc.finished || {}), [me()]: Math.floor(Date.now() / 1000) } });
      burst("💞", 18);
      toast(doneBy(doc, them()) ? "Money date done together 💞" : `Done! Waiting for ${store.partner?.display_name}`);
    } catch (e) { fail(e); }
  };
  const ticksOf = (uid) => new Set(d?.ticks?.[uid] || []);
  const myTicks = ticksOf(me()), theirTicks = ticksOf(them());
  const detail = {
    look: `${money(st.income)} in · ${money(st.spendOnly)} spent · ${money(st.saved)} saved${st.rate != null ? ` (${pct(st.rate)} savings rate)` : ""}${prev.spendOnly ? `; spending ${st.spendOnly >= prev.spendOnly ? "up" : "down"} ${pct(Math.abs(st.spendOnly / prev.spendOnly - 1))} on the month before` : ""}.`,
    bills: ck ? `${ck.increases.length ? ck.increases.map((i) => `${i.title} up ${Math.round(i.pct * 100)}%`).join(", ") : "No price rises spotted"}${ck.duplicates.length ? `, ${ck.duplicates.length} possible double charge${ck.duplicates.length > 1 ? "s" : ""}` : ""}.` : "",
    goals: goals.length ? goals.slice(0, 4).map((g) => `${g.emoji ? g.emoji + " " : ""}${g.title} ${pct(Math.min(1, goalSaved(m, g) / (g.target || 1)))}`).join(" · ") : "No goals yet: pick one together.",
    debts: owed > 0 ? `${money(owed)} owed in total.` : "No debts 🎉",
    plan: "", talk: "",
  };
  const both = doneBy(d, me()) && doneBy(d, them());
  return h("div.moneydate",
    monthSwitch(key, (k) => { state.dateMonth = k; draw(); }),
    card({ cls: "center" },
      h("p", both ? "Done together. See you next month!" : `Sit down together for 20 minutes${store.partner ? ` with ${(store.partner?.display_name ?? "your partner")}` : ""}: tea, snacks, both phones.`),
      h("div.kpis", kpi("In", money(st.income), { tone: "in" }), kpi("Spent", money(st.spendOnly)), kpi("Saved", money(st.saved), { tone: st.saved > 0 ? "in" : "" }))),
    card({ title: "Together, step by step", icon: "money-date" }, h("ul.list.date-steps", STEPS.map(([k, icon, title, hint, go, emoji]) => {
      const box = h("input", { type: "checkbox", checked: myTicks.has(k), "aria-label": `${title} (you)` });
      box.addEventListener("change", () => tick(k, box.checked));
      return h("li.date-step",
        box,
        h("div.grow", h("b", kicon(icon, { emoji }), " ", title), h("br"), h("small.muted", detail[k] || hint),
          go ? h("button.k-act", { type: "button", onclick: () => ctx.go(go) }, "Open", glyph("chevron")) : null),
        h("span.date-who", h("span" + (myTicks.has(k) ? ".on" : ""), "You"), store.partner ? h("span" + (theirTicks.has(k) ? ".on" : ""), (store.partner?.display_name ?? "your partner")) : null));
    }))),
    card({ title: "Notes for this month", icon: "chat" },
      [["wins", "What went well"], ["worries", "What's on our minds"], ["change", "One thing we'll do differently next month"]].map(([k, label]) => {
        const t = h("textarea", { rows: 2, placeholder: label, value: d?.notes?.[k] || "" });
        t.value = d?.notes?.[k] || "";
        t.addEventListener("change", () => note(k, t.value));
        return h("label.field", h("span", label), t);
      })),
    doneBy(d, me()) ? h("p.center.muted", doneBy(d, them()) ? `Both done${d.finished ? ` · ${dateLabel(new Date(Math.max(...Object.values(d.finished)) * 1000).toLocaleDateString("en-CA"))}` : ""}` : `You're done. Waiting for ${store.partner?.display_name}.`)
      : h("button.btn.block", { onclick: finish }, glyph("heart"), "We're done"));
}
