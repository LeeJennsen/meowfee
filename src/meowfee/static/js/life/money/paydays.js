// life/money/paydays — salaries don't always land on payday. Income set to
// "ask me first" waits for you to confirm it arrived; you can record it early
// (it moves on to next month's payday) or say "not yet" and Meowfee waits until
// the date you pick. Recording it also runs its payday auto-transfers.
import { h, store, money, sheet, bus, toast, fail, dayKey, fromKey, daysBetween, dateLabel } from "../../core.js";
import { mine } from "../common.js";
import { fx, earnedByMe, isLiability, canEdit, ACCOUNT_TYPES } from "./shared.js";
import { partnersTx, viewRecurring } from "./viewonly.js";
import { recurringForm } from "./forms.js";
import { kicon, glyph } from "../../ui/kit.js";
import { loadItems, saveItem } from "../../ui/items.js";
import { post } from "../../application/remote.js";

const today = () => dayKey();
const addDays = (key, n) => { const d = fromKey(key); d.setDate(d.getDate() + n); return dayKey(d); };
const whose = (r) => (earnedByMe(r) ? "your" : `${store.partner?.display_name || "your partner"}'s`);
export const isHeld = (r) => !!r.hold_until && r.hold_until > today();
// Waiting for someone to confirm: "ask me first", payday reached, not delayed.
export const awaitingConfirm = (r) => r.type === "income" && r.active !== false && r.auto === false && r.next && r.next <= today() && !isHeld(r);

// The pay-day banners at the top of Overview: one per salary waiting for you.
export function paydayPrompts(m) {
  const list = m.recurring.filter((r) => awaitingConfirm(r) && (mine(r) || !r.private) && (earnedByMe(r) || mine(r)));
  if (!list.length) return null;
  return h("div.payday-prompts", list.map((r) => {
    const late = daysBetween(fromKey(r.next), new Date());
    return h("section.card.payday-ask",
      kicon("income"), h("div.grow", h("b", `Has ${whose(r)} ${r.title} arrived?`), h("br"),
        h("small.muted", `${late === 0 ? "Payday is today" : `Payday was ${dateLabel(r.next)} (${late} day${late > 1 ? "s" : ""} ago)`} · ${money(r.amount, r.currency || fx.base)}`)),
      h("div.row", h("button.btn.small", { onclick: () => receivedSheet(m, r) }, "Yes, it arrived"),
        h("button.btn.small.ghost", { onclick: () => delaySheet(m, r) }, "Not yet")));
  }));
}

// Tapping a repeating income: what you can do with this period's pay.
export function incomeActions(m, r) {
  if (partnersTx(r)) return viewRecurring(m, r);
  const n = r.next ? daysBetween(new Date(), fromKey(r.next)) : null;
  sheet(r.title, (close) => h("div.stack",
    h("p.muted", [
      `${earnedByMe(r) ? "Yours" : `${store.partner?.display_name}'s`} · ${money(r.amount, r.currency || fx.base)}`,
      r.next ? (isHeld(r) ? `late: expected ${dateLabel(r.hold_until)} (payday was ${dateLabel(r.next)})` : n > 0 ? `next payday ${dateLabel(r.next)}` : n === 0 ? "payday is today" : `payday was ${dateLabel(r.next)}`) : null,
      r.auto === false ? "you confirm it each time" : "added automatically",
    ].filter(Boolean).join(" · ")),
    r.active !== false && r.next ? h("button.btn.block", { onclick: () => { close(); receivedSheet(m, r); } }, glyph("check"), n > 0 ? "It came early: record it now" : "It arrived") : null,
    r.active !== false && r.next ? h("button.btn.ghost.block", { onclick: () => { close(); delaySheet(m, r); } }, glyph("clock"), isHeld(r) ? "Still not here: change the date" : "Not yet: it's late") : null,
    isHeld(r) ? h("button.btn.ghost.block", { onclick: async () => { await saveItem("recurring", r.id, { hold_until: null }).catch(fail); toast("Delay removed"); close(); } }, glyph("undo"), "Remove the delay") : null,
    h("button.btn.ghost.block", { onclick: () => { close(); recurringForm(m, r); } }, glyph("edit"), "Edit")));
}

// "It arrived": on which day, how much and where, with the transfers it sets off.
export function receivedSheet(m, r) {
  const cur = r.currency || fx.base;
  const transfers = m.recurring.filter((t) => t.type === "transfer" && t.after === r.id && t.active !== false && (mine(t) || !t.private));
  const accounts = m.account.filter((a) => canEdit(a) && !a.archived && !isLiability(a));
  sheet(`${r.title} arrived`, (close) => {
    const day = h("input", { type: "date", value: today(), max: today() });
    const amount = h("input", { type: "number", min: 0, step: "any", value: r.amount ?? "", inputmode: "decimal" });
    const acc = h("select", [h("option", { value: "" }, "No account"), ...accounts.map((a) =>
      h("option", { value: a.id, selected: a.id === r.account }, `${a.emoji || ACCOUNT_TYPES[a.type]?.[0] || "🏦"} ${a.name}${a.joint ? " (ours)" : mine(a) ? "" : ` (${store.partner?.display_name}'s)`}`))]);
    const info = h("small.muted"), moves = h("ul.list");
    const redraw = () => {
      const d = day.value || today(), diff = r.next ? daysBetween(fromKey(r.next), fromKey(d)) : 0, amt = Number(amount.value) || 0;
      info.textContent = !r.next ? "" : diff < 0 ? `${-diff} day${diff < -1 ? "s" : ""} early. The next payday stays on schedule: after this one comes ${dateLabel(nextAfter(r))}.`
        : diff > 0 ? `${diff} day${diff > 1 ? "s" : ""} late. Recorded on the day it arrived; the next payday is ${dateLabel(nextAfter(r))}.`
        : `On time. Next payday: ${dateLabel(nextAfter(r))}.`;
      moves.replaceChildren(...transfers.map((t) => {
        const v = t.percent ? Math.round(amt * t.percent) / 100 : t.amount, c = t.percent ? cur : t.currency || fx.base;
        const to = m.account.find((a) => a.id === t.to_account);
        return h("li", h("span.tx-i", kicon("repeat")), h("div.grow", h("b", t.title), h("br"), h("small.muted", `to ${to?.name || "another account"}${t.percent ? ` · ${t.percent}%` : ""}`)), h("b", money(v, c)));
      }));
    };
    for (const el of [day, amount]) el.addEventListener("input", redraw);
    redraw();
    return h("div.stack",
      h("label.field", h("span", "Arrived on"), day),
      h("label.field", h("span", `Amount that arrived (${cur})`), amount, h("small.muted", "Change it if overtime, unpaid leave or a bonus made it different this time.")),
      h("label.field", h("span", "Paid into"), acc),
      info,
      transfers.length ? [h("h3", "These auto-transfers run too"), moves] : null,
      h("button.btn.block", { onclick: async (e) => {
        const amt = Number(amount.value);
        if (!(amt > 0)) return toast("Enter the amount that arrived");
        if (day.value > today()) return toast("Pick today or an earlier day");
        e.target.disabled = true;
        try {
          const { posted } = await post(`/api/finance/recurring/${r.id}/received`, {
            received_on: day.value || today(), today: today(), amount: amt === r.amount ? null : amt, account: acc.value ? Number(acc.value) : null });
          await Promise.all([loadItems("expense", true), loadItems("recurring", true)]);
          bus.emit("items", { kind: "recurring" });
          const moved = posted.filter((x) => x.type === "transfer").length;
          toast(`Recorded ${money(amt, cur)}${moved ? ` and ${moved} auto-transfer${moved > 1 ? "s" : ""}` : ""}`);
          close();
        } catch (err) { fail(err); e.target.disabled = false; }
      } }, "Record it"));
  });
}

// The payday after this one (the schedule never shifts with an early or late payment).
function nextAfter(r) {
  const d = fromKey(r.next), day = Number(r.anchor_day) || d.getDate();
  if (r.every === "weekly") { d.setDate(d.getDate() + 7); return dayKey(d); }
  const months = { monthly: 1, quarterly: 3, yearly: 12 }[r.every] || 1;
  const t = new Date(d.getFullYear(), d.getMonth() + months, 1);
  t.setDate(Math.min(day, new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()));
  return dayKey(t);
}

// "Not yet": wait until a date. Automatic income is added on that day instead;
// "ask me first" income asks again then.
export function delaySheet(m, r) {
  const from = r.next && r.next > today() ? r.next : today();
  sheet(`${r.title} hasn't arrived`, (close) => {
    const pick = h("input", { type: "date", min: addDays(today(), 1), value: r.hold_until && r.hold_until > today() ? r.hold_until : addDays(from, 1) });
    const save = async (key) => {
      if (!key || key <= today()) return toast("Pick a day after today");
      try {
        await saveItem("recurring", r.id, { hold_until: key });
        toast(r.auto === false ? `OK, Meowfee will ask again on ${dateLabel(key)}` : `OK, it will be added on ${dateLabel(key)} instead`);
        close();
      } catch (e) { fail(e); }
    };
    return h("div.stack",
      h("p.muted", r.auto === false ? "Meowfee won't count it until you confirm it arrived. When should it ask again?" : "It won't be added until then, so your balance doesn't show money you don't have yet."),
      h("div.chips", [[1, "Tomorrow"], [3, "In 3 days"], [7, "In a week"]].map(([n, l]) => h("button.chip", { onclick: () => save(addDays(today(), n)) }, l))),
      h("label.field", h("span", "Or pick a day"), pick),
      h("button.btn.block", { onclick: () => save(pick.value) }, "Wait until then"));
  });
}

