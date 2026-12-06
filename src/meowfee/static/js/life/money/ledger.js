// life/money/ledger — Activity: every money movement, newest first, grouped by day (Today,
// Yesterday, Sat, 5 Dec) with each day's net in and out. Search and filters by kind, wallet,
// category and month, shown as pills you can clear in one tap. Drawn a few days at a time as
// you scroll, so thousands of transactions stay smooth. Tap one to edit it in the transaction
// sheet; deleting there gives a 4-second Undo. (GetLedger does the grouping and sums.)
import { h, dayKey } from "../../core.js";
import { services } from "../../application/services.js";
import { CATEGORY_ICON } from "../../application/finance/model.js";
import { icon, kicon } from "../../ui/primitives/icons.js";
import { pill, pills } from "../../ui/primitives/pills.js";
import { segmented } from "../../ui/primitives/segmented.js";
import { emptyState, skeleton } from "../../ui/primitives/states.js";
import { incremental, monthSwitch } from "../../ui/kit.js";
import { mine } from "../common.js";
import { categories, catInfo, convert, fx, inView, txInView, monthKey } from "./shared.js";
import { transactionSheet } from "./txsheet.js";
import { amountsHidden } from "./command.js";
import { importSheet } from "./import.js";
import { pasteAlertSheet } from "./autoadd.js";

/** The ledger's inputs for GetLedger, from the finance model and the view being shown. */
function query(m, filters) {
  const visible = new Set(m.expense.filter((x) => txInView(m, x)).map((x) => x.id));
  const names = new Map(m.account.map((a) => [a.id, a.name]));
  const cats = [...categories(m, "expense"), ...categories(m, "income")];
  return {
    currency: fx.base, today: dayKey(), masked: amountsHidden(), filters, convert,
    include: (t) => visible.has(t.id) || String(t.id).startsWith("tmp:"),
    walletName: (id) => (id == null ? null : names.get(id) || null),
    potName: (id) => (m.goal || []).find((g) => g.id === id)?.title || null,
    categoryIcon: (name) => CATEGORY_ICON[name] || (cats.find((c) => c.name === name) ? "" : "more"),
  };
}

const rowEl = (m, r, onChange) => {
  const item = m.expense.find((x) => x.id === r.id);
  const emoji = !r.icon && item ? catInfo(m, item.cat).emoji : null;
  const canOpen = item && (mine(item) || !item.private) && !r.pending;   // the partner's open read-only
  return h(canOpen ? "button.ledger-row" : "div.ledger-row", canOpen ? { type: "button", onclick: () => transactionSheet(m, { tx: item, onDone: onChange }) } : {},
    h("span.ledger-badge.t-" + r.tone, r.icon ? kicon(r.icon) : h("span.k-emoji", emoji || "")),
    h("span.ledger-text", h("b", r.title), r.sub ? h("small", r.sub) : null, r.pending ? h("small.muted", "Saving when you're back online") : null),
    h("b.ledger-amt.t-" + r.tone, { "data-sensitive": "" }, r.amount));
};
const dayEl = (m, g, onChange) => h("section.ledger-day",
  h("header.ledger-day-h", h("span", g.label), g.net ? h("span.t-" + g.netTone, { "data-sensitive": "" }, g.net) : null),
  h("div.ledger-rows", g.rows.map((r) => rowEl(m, r, onChange))));

/** A short ledger for Overview: the last `recentDays` days with anything in them. */
export async function ledgerList(m, { wallet = null, recentDays = 3, onChange } = {}) {
  const l = await services.finance.getLedger(query(m, { wallet: wallet ?? undefined }));
  if (!l.groups.length) return emptyState({ icon: "receipt", title: "Nothing yet", text: "Add your first expense: it takes three seconds." });
  return h("div.ledger", l.groups.slice(0, recentDays).map((g) => dayEl(m, g, onChange)));
}

export async function ledger(m, state, draw, ctx) {
  const f = (state.lf ||= { text: "", type: "", wallet: null, category: "", month: monthKey() });
  // One wallet focus for all of Finance: the wallet chosen on Overview (or here, or in
  // Insights) filters each of them until it's removed.
  f.wallet = state.wallet ?? null;
  const setWallet = (v) => { f.wallet = state.wallet = v ?? null; draw(); };
  ctx.setAction?.({ label: "Add", onclick: () => transactionSheet(m, { onDone: draw }) });
  const search = h("input.tool-search", { type: "search", placeholder: "Search notes, categories, tags", value: f.text, "aria-label": "Search transactions" });
  let t = 0;
  search.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { f.text = search.value; refill(); }, 180); });
  const box = h("div.ledger", skeleton({ lines: 4, avatar: true }));
  const summary = h("div.tx-summary");
  const wallets = m.account.filter((a) => !a.archived && inView(a) && !["investment", "retirement", "property"].includes(a.type));
  const active = [
    f.category ? pill(f.category, { onRemove: () => { f.category = ""; draw(); } }) : null,
    f.wallet != null ? pill(wallets.find((a) => a.id === f.wallet)?.name || "Wallet", { onRemove: () => setWallet(null) }) : null,
    f.month ? null : pill("All time", { onRemove: () => { f.month = monthKey(); draw(); } }),
  ].filter(Boolean);
  async function refill() {
    const l = await services.finance.getLedger(query(m, { text: f.text, type: f.type || undefined, wallet: f.wallet ?? undefined, category: f.category || undefined, month: f.month || null }));
    summary.replaceChildren(h("span", `${l.count} transaction${l.count === 1 ? "" : "s"}`), h("span.t-in", { "data-sensitive": "" }, `+${l.in.replace(/^[+-]/, "")}`), h("span.t-out", { "data-sensitive": "" }, `−${l.out.replace(/^[+-]/, "")}`));
    box.replaceChildren(l.groups.length
      ? incremental(l.groups, (g) => dayEl(m, g, draw), { first: 12, step: 12 })
      : emptyState({ icon: "receipt", title: "No transactions match", text: "Try another filter or month.",
        action: active.length || f.text || f.type ? { label: "Clear filters", onclick: () => { Object.assign(f, { text: "", type: "", wallet: null, category: "", month: monthKey() }); state.wallet = null; draw(); } } : null }));
  }
  refill();
  return h("div.ledger-page",
    f.month ? monthSwitch(f.month, (k) => { f.month = k; draw(); }) : null,
    h("div.ledger-search", search,
      h("button.icon-btn", { type: "button", title: "Import a statement", "aria-label": "Import a bank or e-wallet statement", onclick: () => importSheet(m, f.wallet) }, icon("download")),
      h("button.icon-btn", { type: "button", title: "Add from a bank alert", "aria-label": "Add from a bank SMS, notification or email", onclick: () => pasteAlertSheet(m) }, icon("sparkle"))),
    segmented([["", "All"], ["expense", "Spending"], ["income", "Income"], ["transfer", "Transfers"], ["pots", "Pots"]], f.type, (v) => { f.type = v; refill(); }, { label: "Kind of transaction", small: true }),
    pills([[null, "Every wallet"], ...wallets.map((a) => [a.id, a.name])], { value: f.wallet, label: "Wallet", onPick: (v) => setWallet(v) }),
    active.length ? h("div.pills.ledger-active", active, h("button.btn.small.ghost", { type: "button", onclick: () => { Object.assign(f, { wallet: null, category: "", month: monthKey() }); draw(); } }, "Reset")) : null,
    h("div.row.between", summary, f.month ? h("button.btn.small.ghost", { type: "button", onclick: () => { f.month = null; draw(); } }, "All time") : null),
    box);
}

/** Open Activity filtered to one category (from Insights). */
export function showCategory(state, category, month) {
  state.lf = { text: "", type: "expense", wallet: state.wallet ?? null, category, month };
}

