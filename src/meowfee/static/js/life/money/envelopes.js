// life/money/envelopes — give every ringgit a job. Money that came in is
// assigned to envelopes (rent, food, kids…) until nothing is left to assign;
// spending in an envelope's categories comes out of it; leftovers and
// overspending roll into next month. Plus "age of money": how many days, on
// average, your money sat before you spent it.
import { h, store, money, sheet, toast, fail, confirmBox } from "../../core.js";
import { mine } from "../common.js";
import { partnersThing, viewEnvelope } from "./viewonly.js";
import {
  monthKey,
  shiftMonth,
  monthStats,
  categories,
  isSpend,
  shareFor,
  txDay,
  amt,
  inView,
  view,
  canEdit,
  toBase,
  curOf,
  isLiquid,
  isLiability,
  viewLabel,
  lastMonths,
  kpi,
  earnedByMe,
  accountBalance,
} from "./shared.js";
import { card, empty, banner, monthSwitch, kicon, glyph } from "../../ui/kit.js";
import { addItem, removeItem, saveItem } from "../../ui/items.js";

const scopeOf = (e) => (e.joint ? "all" : mine(e) ? "me" : "partner"); // whose spending an envelope pays for
const months = (from, to) => { const out = []; for (let k = from; k <= to && out.length < 240; k = shiftMonth(k, 1)) out.push(k); return out; };
const startOf = (list) => list.flatMap((e) => Object.keys(e.assigned || {})).sort()[0] || null;

// Spending from an envelope in a month: its categories, its people's share.
function spentIn(m, e, key) {
  const cats = new Set(e.cats || []);
  if (!cats.size) return 0;
  const sc = scopeOf(e);
  return m.expense.filter((x) => isSpend(x) && cats.has(x.cat || "Other") && txDay(x).startsWith(key)).reduce((t, x) => t + shareFor(x, sc), 0);
}
// Where an envelope stands in a month: carried in, assigned, spent, available.
export function envelopeMonth(m, e, key) {
  const first = Object.keys(e.assigned || {}).sort()[0] || key;
  let carry = 0;
  if (e.rollover !== false) for (const k of months(first, shiftMonth(key, -1))) carry += (e.assigned?.[k] || 0) - spentIn(m, e, k);
  const assigned = e.assigned?.[key] || 0, spent = spentIn(m, e, key);
  return { carry, assigned, spent, available: carry + assigned - spent };
}
// Money that hasn't been given a job yet: the cash you had when envelopes
// began, plus everything that came in since, minus what's assigned and minus
// spending in categories no envelope covers (that money left without a job).
export function readyToAssign(m, list, key, scope = view.scope) {
  const first = startOf(list) && startOf(list) < key ? startOf(list) : key;
  const before = shiftMonth(first, -1);
  const [y, mo] = before.split("-").map(Number);
  const endBefore = `${before}-${String(new Date(y, mo, 0).getDate()).padStart(2, "0")}`;
  const accs = m.account.filter((a) => isLiquid(a) && !isLiability(a) && !a.archived && inView(a, scope));
  const start = accs.reduce((t, a) => t + toBase(accountBalance(m, a, endBefore), curOf(a)), 0);
  const covered = new Set(list.flatMap((e) => e.cats || []));
  let income = 0, assigned = 0, outside = 0;
  for (const k of months(first, key)) {
    const st = monthStats(m, k, scope);
    income += st.income;
    for (const [c, v] of Object.entries(st.byCat)) if (!covered.has(c)) outside += v;
    for (const e of list) assigned += e.assigned?.[k] || 0;
  }
  return { ready: start + income - assigned - outside, start, income, assigned, outside, first };
}
// Age of money: spending in the last 30 days, matched first-in-first-out to the
// money that arrived (starting with what was in your accounts), in days.
export function ageOfMoney(m, scope = view.scope) {
  const lots = [];
  const accs = m.account.filter((a) => isLiquid(a) && !isLiability(a) && inView(a, scope));
  const opening = accs.reduce((t, a) => t + toBase(a.opening || 0, curOf(a)), 0); // what was there before any record
  const all = m.expense.filter((x) => (x.type === "income" || isSpend(x)) && txDay(x)).sort((a, b) => txDay(a).localeCompare(txDay(b)));
  if (!all.length) return null;
  const day0 = new Date(txDay(all[0]));
  if (opening > 0) lots.push({ t: day0.getTime() - 864e5, left: opening });
  const recent = Date.now() - 30 * 864e5;
  let weighted = 0, total = 0;
  for (const x of all) {
    const t = new Date(txDay(x)).getTime();
    if (x.type === "income") { const v = incomeFor(m, x, scope); if (v > 0) lots.push({ t, left: v }); continue; }
    let need = shareFor(x, scope);
    while (need > 0.005 && lots.length) {
      const lot = lots[0], take = Math.min(lot.left, need);
      if (t >= recent) { weighted += take * (t - lot.t) / 864e5; total += take; }
      lot.left -= take; need -= take;
      if (lot.left <= 0.005) lots.shift();
    }
  }
  return total > 0 ? Math.round(weighted / total) : null;
}
// Income that belongs to a view (as Overview counts it).
function incomeFor(m, x, scope) {
  if (scope === "all") return amt(x);
  if (scope === "ours") return m.account.some((a) => a.id === x.account && a.joint) ? amt(x) : 0;
  return earnedByMe(x) === (scope === "me") ? amt(x) : 0;
}

// ── the section ────────────────────────────────────────────────────────────
export function envelopes(m, state, draw, ctx) {
  const key = (state.month ||= monthKey());
  const list = (m.envelope || []).filter((e) => inView(e)).sort((a, b) => (a.order || 0) - (b.order || 0) || a.name.localeCompare(b.name));
  const rows = list.map((e) => ({ e, ...envelopeMonth(m, e, key) }));
  const rta = readyToAssign(m, list, key);
  const age = ageOfMoney(m);
  const covered = new Set(list.flatMap((e) => e.cats || []));
  const outside = Object.entries(monthStats(m, key).byCat).filter(([c, v]) => !covered.has(c) && v > 0.005);
  const over = rows.filter((r) => r.available < -0.005);

  ctx?.setAction?.({ label: "New envelope", onclick: () => envelopeForm(m) });
  // What this page is, and its tie to Budgets: pots linked to a category count in that budget.
  const linkedPots = (m.goal || []).filter((g) => !g.done && g.budget_cat && inView(g));
  const helper = h("div.k-helper.env-helper",
    h("p", "Ring-fenced cash inside your wallets — linked pots sync with your monthly budget."),
    h("div.row.wrap", h("a.btn.small.ghost", { href: "#/finance/plan" }, "Monthly budgets ›"), h("a.btn.small.ghost", { href: "#/finance/goals" }, "Savings pots ›")),
    linkedPots.length ? h("small.muted", `Counting toward budgets: ${linkedPots.map((g) => `${g.emoji || "🐷"} ${g.title} → ${g.budget_cat}`).join(" · ")}`) : null);
  if (!list.length) return h("div.envelopes", helper, card({},
    empty({ icon: "envelope", title: "Give every ringgit a job",
      text: "Envelopes split the money you have into jobs: rent, food, petrol, the kids, fun. Spending comes out of its envelope; whatever's left rolls into next month. When “ready to assign” is zero, every ringgit has a job.",
      action: { label: "Start with suggested envelopes", icon: "sparkle", onclick: () => starter(m, draw) } })));

  const assign = (r) => {
    const inp = h("input.num", { type: "number", step: "any", value: r.assigned || "", placeholder: "0", inputmode: "decimal", "aria-label": `Assign to ${r.e.name}`, disabled: !canEdit(r.e) });
    inp.addEventListener("change", async () => {
      const v = Math.round((Number(inp.value) || 0) * 100) / 100;
      try { await saveItem("envelope", r.e.id, { assigned: { ...(r.e.assigned || {}), [key]: v } }); } catch (e) { fail(e); }
    });
    return inp;
  };
  return h("div.envelopes",
    helper,
    monthSwitch(key, (k) => { state.month = k; draw(); }),
    card({ cls: "rta." + (Math.abs(rta.ready) < 0.005 ? "zero" : rta.ready > 0 ? "pos" : "neg") },
      h("small.muted", `Ready to assign · ${viewLabel()}`),
      h("div.rta-big", money(rta.ready)),
      h("small", Math.abs(rta.ready) < 0.005 ? "Every ringgit has a job." : rta.ready > 0 ? "Give this money a job: put it in envelopes below." : "You've assigned more than came in. Take some back from an envelope."),
      h("div.row", { style: { marginTop: "8px", gap: "6px", flexWrap: "wrap" } },
        h("button.btn.small", { onclick: () => fillUsual(m, list, key, rta.ready) }, "Fill with usual amounts"),
        h("button.btn.small.ghost", { onclick: () => moveSheet(m, rows, key) }, "Move money"))),
    h("div.kpis",
      kpi("Assigned this month", money(rows.reduce((t, r) => t + r.assigned, 0))),
      kpi("Spent from envelopes", money(rows.reduce((t, r) => t + r.spent, 0))),
      kpi("Age of money", age != null ? `${age} days` : "—", { sub: age != null ? (age >= 30 ? "spending last month's money" : "living close to payday") : "needs a few weeks of data", tone: age >= 30 ? "in" : "" })),
    over.length ? banner({ icon: "alert", tone: "warn", text: `${over.map((r) => r.e.name).join(", ")} ${over.length > 1 ? "are" : "is"} overspent by ${money(-over.reduce((t, r) => t + r.available, 0))}.`,
      action: { label: "Cover it", onclick: () => moveSheet(m, rows, key, over[0].e.id) } }) : null,
    card({},
      h("ul.list.env-list", rows.map((r) => {
        const base = Math.max(0, r.carry + r.assigned), p = base > 0 ? Math.min(1, r.spent / base) : r.spent > 0 ? 1 : 0;
        return h("li.env",
          h("span.k-lead", r.e.emoji ? h("span.k-emoji", r.e.emoji) : kicon("envelope")),
          h("div.grow",
            h("div.row.between", h("b", { onclick: () => canEdit(r.e) && envelopeForm(m, r.e), style: { cursor: "pointer" } }, r.e.name), h("b.env-avail." + (r.available < -0.005 ? "out" : r.available > 0.005 ? "in" : ""), money(r.available))),
            h("div.progress.thin" + (p >= 1 ? ".bad" : ""), h("i", { style: { width: `${p * 100}%` } })),
            h("small.muted", [r.carry ? `${r.carry > 0 ? "+" : "−"}${money(Math.abs(r.carry))} from before` : null, `spent ${money(r.spent)}`, (r.e.cats || []).slice(0, 3).join(", ") + ((r.e.cats || []).length > 3 ? "…" : ""), r.e.joint ? "ours" : !mine(r.e) ? `${store.partner?.display_name}'s` : null].filter(Boolean).join(" · "))),
          h("label.env-assign", h("small.muted", "Assign"), assign(r)));
      }))),
    outside.length ? card({ title: "Spent outside envelopes", icon: "alert" },
      h("p.muted", "These categories aren't in any envelope, so this spending isn't planned for:"),
      h("ul.list", outside.map(([c, v]) => h("li", h("div.grow", c), h("b", money(v)), h("button.btn.small.ghost", { onclick: () => envelopeForm(m, {}, { name: c, cats: [c] }) }, glyph("add"), "Envelope"))))) : null,
    h("small.muted.center", { style: { display: "block" } }, `Ready to assign = ${money(rta.start)} in your accounts when envelopes began, + ${money(rta.income)} that came in since, − ${money(rta.assigned)} assigned${rta.outside ? `, − ${money(rta.outside)} spent outside envelopes` : ""}. Pay still waiting to be confirmed isn't counted yet.`));
}

// Suggested envelopes from what you actually spend.
async function starter(m, draw) {
  // Average spending per category over the last 3 full months.
  const avg = {}, ks = lastMonths(3, shiftMonth(monthKey(), -1));
  for (const k of ks) for (const [c, v] of Object.entries(monthStats(m, k).byCat)) avg[c] = (avg[c] || 0) + v / ks.length;
  // Little history yet: this month's spending so far is a better guide.
  for (const [c, v] of Object.entries(monthStats(m, monthKey()).byCat)) avg[c] = Math.max(avg[c] || 0, v);
  const groups = [["🏠", "Home", ["Rent", "Bills", "Loan"]], ["🛒", "Groceries", ["Groceries"]], ["🍔", "Eating out", ["Food", "Dates"]], ["🚌", "Transport", ["Transport"]],
    ["💊", "Health & insurance", ["Health", "Insurance"]], ["📱", "Subscriptions", ["Subscriptions"]], ["🧸", "Kids & family", ["Kids", "Education", "Family support"]],
    ["🎬", "Fun & shopping", ["Fun", "Shopping", "Gifts", "Travel"]], ["🤲", "Giving", ["Charity & zakat"]], ["📦", "Everything else", ["Other", "Fees & charges", "Tax"]]];
  try {
    let i = 0;
    for (const [emoji, name, cats] of groups) {
      const monthly = Math.ceil(cats.reduce((t, c) => t + (avg[c] || 0), 0) / 10) * 10;
      await addItem("envelope", { name, emoji, cats, monthly, rollover: true, joint: view.scope === "ours", order: i++, private: false });
    }
    toast("Envelopes added from your usual spending. Now assign this month's money.");
  } catch (e) { fail(e); }
  draw();
}

async function fillUsual(m, list, key, ready) {
  const todo = list.filter((e) => canEdit(e) && e.monthly > 0 && !(e.assigned?.[key]));
  if (!todo.length) return toast("Every envelope already has money this month (or no usual amount is set)");
  const need = todo.reduce((t, e) => t + e.monthly, 0);
  if (need > ready + 0.005 && !(await confirmBox(`That assigns ${money(need)}, but only ${money(Math.max(0, ready))} is ready to assign. Assign anyway?`))) return;
  try { for (const e of todo) await saveItem("envelope", e.id, { assigned: { ...(e.assigned || {}), [key]: e.monthly } }); toast(`Assigned ${money(need)}`); } catch (e) { fail(e); }
}

function moveSheet(m, rows, key, toId = null) {
  const mine_ = rows.filter((r) => canEdit(r.e));
  sheet("Move money between envelopes", (close) => {
    // From: the envelope with the most to spare (not the one being covered).
    const spare = [...mine_].filter((r) => r.e.id !== toId).sort((a, b) => b.available - a.available)[0];
    const from = h("select", mine_.map((r) => h("option", { value: r.e.id, selected: r === spare }, `${r.e.emoji || "✉️"} ${r.e.name} (${money(r.available)})`)));
    const to = h("select", mine_.map((r) => h("option", { value: r.e.id, selected: r.e.id === toId }, `${r.e.emoji || "✉️"} ${r.e.name} (${money(r.available)})`)));
    const toRow = mine_.find((r) => r.e.id === toId);
    const amount = h("input", { type: "number", min: 0, step: "any", inputmode: "decimal", value: toRow && toRow.available < 0 ? +(-toRow.available).toFixed(2) : "" });
    return h("div.stack",
      h("div.grid2", h("label.field", h("span", "From"), from), h("label.field", h("span", "To"), to)),
      h("label.field", h("span", "Amount"), amount),
      h("button.btn.block", { onclick: async () => {
        const v = Number(amount.value), a = mine_.find((r) => String(r.e.id) === from.value), b = mine_.find((r) => String(r.e.id) === to.value);
        if (!(v > 0) || !a || !b || a === b) return toast("Pick two envelopes and an amount");
        try {
          await saveItem("envelope", a.e.id, { assigned: { ...(a.e.assigned || {}), [key]: Math.round(((a.e.assigned?.[key] || 0) - v) * 100) / 100 } });
          await saveItem("envelope", b.e.id, { assigned: { ...(b.e.assigned || {}), [key]: Math.round(((b.e.assigned?.[key] || 0) + v) * 100) / 100 } });
          toast(`Moved ${money(v)} from ${a.e.name} to ${b.e.name}`); close();
        } catch (e) { fail(e); }
      } }, "Move"));
  });
}

export function envelopeForm(m, e = {}, preset = {}) {
  if (partnersThing(e)) return viewEnvelope(m, e);
  e = { ...preset, ...e };
  const used = new Set((m.envelope || []).filter((x) => x.id !== e.id).flatMap((x) => x.cats || []));
  sheet(e.id ? `Edit ${e.name}` : "New envelope", (close) => {
    const name = h("input", { value: e.name || "", placeholder: "Groceries, Rent, Kids, Fun…", maxlength: 60 });
    const emoji = h("input", { value: e.emoji || "", placeholder: "✉️", maxlength: 4, style: { width: "4.5rem" } });
    const monthly = h("input", { type: "number", min: 0, step: "any", value: e.monthly || "", inputmode: "decimal", placeholder: "Usual amount a month" });
    const roll = h("input", { type: "checkbox", checked: e.rollover !== false });
    const share = h("select", [["me", "🙋 Mine"], ["joint", "💞 Ours (both of you spend from it)"]].map(([v, l]) => h("option", { value: v, selected: (e.joint ? "joint" : "me") === v }, l)));
    const picked = new Set(e.cats || []);
    const cats = categories(m, "expense").map((c) => {
      const box = h("input", { type: "checkbox", checked: picked.has(c.name) });
      box.addEventListener("change", () => (box.checked ? picked.add(c.name) : picked.delete(c.name)));
      return h("label.cat-pick" + (used.has(c.name) ? ".taken" : ""), box, h("span", `${c.emoji} ${c.name}`), used.has(c.name) ? h("small.muted", " (in another)") : null);
    });
    return h("div.stack",
      h("div.row", emoji, name),
      h("label.field", h("span", "Usual amount to assign each month"), monthly),
      h("div", h("small.muted", "Spending in these categories comes out of this envelope:"), h("div.cat-grid", cats)),
      h("label.row", roll, h("span", "Carry leftovers (and overspending) into next month")),
      !e.id || mine(e) ? h("label.field", h("span", "Whose"), share) : null,
      h("button.btn.block", { onclick: async () => {
        if (!name.value.trim()) return toast("Give the envelope a name");
        const out = { name: name.value.trim(), emoji: emoji.value.trim(), cats: [...picked], monthly: Number(monthly.value) || 0, rollover: roll.checked };
        if (!e.id || mine(e)) out.joint = share.value === "joint";
        try { e.id ? await saveItem("envelope", e.id, out) : await addItem("envelope", { ...out, private: false, assigned: {} }); close(); } catch (err) { fail(err); }
      } }, e.id ? "Save" : "Add envelope"),
      e.id && mine(e) ? h("button.btn.line.block", { onclick: async () => { if (await confirmBox(`Delete ${e.name}? Its spending stays; the money it held becomes ready to assign.`, { danger: true, ok: "Delete" })) { await removeItem("envelope", e.id).catch(fail); close(); } } }, "Delete") : null);
  });
}

