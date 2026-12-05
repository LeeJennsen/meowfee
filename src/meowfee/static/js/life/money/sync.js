// life/money/sync — Auto-Sync: connecting real accounts without typing. Malaysian banks and
// e-wallets have no free consumer open-banking API, so Meowfee uses what they already send:
//   1. Android notifications (AlertListener in the app) — real time, can also carry the balance
//   2. Email alerts forwarded to your own Meowfee address (services/capture.py)
//   3. PDF / CSV / Excel statements (services/statements.py, finance/malaysia.py)
// Each wallet can be tied to the app its alerts come from, and set to follow the balance the
// alerts report. Recent alerts sit underneath, each one tap from a categorising rule.
// Also: the "Auto-Sync" status pill for Overview and Wealth, and the reconciler that applies a
// reported balance (an adjustment, like a statement's closing balance does).
import { h, toast, fail, dayKey, money, dateLabel, sheet } from "../../core.js";
import { services } from "../../application/services.js";
import { post } from "../../application/remote.js";
import { isNative } from "../../core/native.js";
import { fromDecimal, toDecimal } from "../../domain/money.js";
import { balanceAdjustment, reconcileDue } from "../../domain/finance/reconcile.js";
import { card, list, row, button, disclosure, kicon } from "../../ui/kit.js";
import { addItem, saveItem } from "../../ui/items.js";
import { accountBalance, curOf, canEdit, isLiability, categories, saveCfg, cfgOf, linkPrivate } from "./shared.js";
import { autoStatus, androidSetupUrl, autoAddSheet, pasteBox } from "./autoadd.js";
import { importSheet } from "./import.js";

// The apps alerts come from, as the institutions they map to (finance/institutions.json ids).
export const ALERT_APPS = [
  ["mae", "Maybank MAE"], ["maybank", "Maybank2u"], ["cimb", "CIMB OCTO"], ["tng", "TNG eWallet"], ["grabpay", "GrabPay"],
  ["duitnow", "DuitNow"], ["publicbank", "Public Bank"], ["rhb", "RHB"], ["hongleong", "HLB"], ["ambank", "AmBank"],
  ["boost", "Boost"], ["shopeepay", "ShopeePay"],
];
const WALLET_KINDS = ["bank", "ewallet", "card", "cash"];
const RESULT = { added: "Added", linked: "Matched", duplicate: "Already added", ignored: "Not a payment", confirm: "Email confirmation" };
const SOURCE = { notification: "Phone", email: "Email", wallet: "Apple Pay", paste: "Pasted", link: "Link" };
const isAndroid = /Android/i.test(navigator.userAgent);

const ago = (iso) => {
  if (!iso) return null;
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  return s < 90 ? "just now" : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : dateLabel(iso.slice(0, 10));
};
/** "Last synced 5 min ago" for a wallet, or null. */
export const lastSynced = (a) => (a.synced_at ? `Synced ${ago(a.synced_at)}` : null);

async function copy(text, what) {
  try { await services.device.clipboard.writeText(text); toast(what); } catch { prompt("Copy this:", text); }
}

/** The small "Auto-Sync ⚡" pill: On / Off at a glance, one tap to the Auto-Sync screen. */
export function syncPill(m, ctx) {
  const state = h("span.sync-pill-s", "…");
  const b = h("button.mpill.sync-pill", { type: "button", "aria-label": "Auto-Sync: connect banks, e-wallets and cards", onclick: () => ctx.go("sync") },
    h("span", "Auto-Sync ⚡"), state);
  autoStatus().then((st) => { state.textContent = st?.on ? "On" : "Off"; b.classList.toggle("on", !!st?.on); });
  return b;
}

/** Apply balances the alerts reported to wallets set to follow them. Returns how many changed. */
export async function reconcileReported(m) {
  let n = 0;
  for (const a of m.account.filter((x) => canEdit(x) && !x.archived && reconcileDue(x))) {
    try {
      await saveItem("account", a.id, { reconciled_at: a.reported_at });   // first: never applied twice
      const cur = curOf(a);
      const diff = balanceAdjustment(fromDecimal(accountBalance(m, a), cur).cents, fromDecimal(a.reported_balance, cur).cents, { liability: isLiability(a) });
      if (!diff) continue;
      await addItem("expense", { type: diff > 0 ? "income" : "expense", amount: toDecimal({ cents: Math.abs(diff), currency: cur }), currency: cur, account: a.id,
        title: "Balance sync (alert)", cat: diff > 0 ? "Other income" : "Other", split: "mine", private: linkPrivate(m, [a.id]), date: a.reported_at.slice(0, 10) || dayKey(), tags: ["adjustment"] });
      n++;
    } catch (e) { fail(e); }
  }
  return n;
}

export async function autoSync(m, state, draw, ctx) {
  if (await reconcileReported(m)) { toast("Wallet balances updated from your bank alerts"); }
  const [st, perms] = await Promise.all([autoStatus(), services.device.permissions.available() ? services.device.permissions.state() : null]);
  const turnOn = async () => { try { await post("/api/capture/link", { account: null }); toast("Auto-Sync is on"); draw(); } catch (e) { fail(e); } };
  const wallets = m.account.filter((a) => !a.archived && WALLET_KINDS.includes(a.type));

  // ── 1. Android notifications ──
  const listening = perms?.capture === "granted";
  const status = !isNative
    ? h("span.mpill.sync-status.t-none", isAndroid ? "Open in the Meowfee app" : "Android app only")
    : listening ? h("span.mpill.sync-status.t-good", "Connected & Listening") : h("span.mpill.sync-status.t-warn", "Permission Needed");
  const enable = () => {
    if (!st?.on) return turnOn().then(() => autoStatus()).then((s) => s?.on && services.device.native.openExternal(androidSetupUrl(s)));
    if (isNative || isAndroid) location.assign(androidSetupUrl(st));
  };
  const mapRow = (a) => {
    const sel = h("select.sync-map", { "aria-label": `App that sends ${a.name}'s alerts`, disabled: !canEdit(a),
      onchange: async (e) => { try { await saveItem("account", a.id, { inst: e.target.value || null }); toast(`${a.name}: alerts from ${e.target.selectedOptions[0].text}`); } catch (er) { fail(er); } } },
      h("option", { value: "" }, "Pick the app…"),
      ALERT_APPS.map(([id, label]) => h("option", { value: id, selected: a.inst === id }, label)),
      a.inst && !ALERT_APPS.some(([id]) => id === a.inst) ? h("option", { value: a.inst, selected: true }, a.institution || a.inst) : null);
    const follow = h("input", { type: "checkbox", checked: !!a.auto_balance, disabled: !canEdit(a), "aria-label": `Auto-update ${a.name}'s balance`,
      onchange: async (e) => { try { await saveItem("account", a.id, { auto_balance: e.target.checked }); } catch (er) { fail(er); } } });
    return h("li.sync-wallet",
      h("div.sync-wallet-h", h("b", a.name), h("small.muted", [lastSynced(a) || "Not synced yet", a.reported_balance != null ? ` · bank says ${money(a.reported_balance, curOf(a))}` : ""].join(""))),
      sel,
      h("label.row.sync-follow", h("span.switch", follow, h("span")), h("small", "Auto-update wallet balance")));
  };
  const events = (st?.events || []).slice(0, 8);
  const cats = categories(m, "expense").map((c) => c.name);
  const ruleFor = (e) => {
    const guess = (e.text || "").replace(/^.*?\b(?:at|to|ke|di)\s+/i, "").split(/[.,·\n]/)[0].trim().slice(0, 40);
    sheet("Always categorise as…", (close) => {
      const match = h("input", { value: guess, "aria-label": "When the alert says", maxlength: 60 });
      const cat = h("select", { "aria-label": "Category" }, cats.map((c) => h("option", { value: c }, c)));
      return h("div.stack",
        h("label.field", h("span", "When an alert or statement line says"), match),
        h("label.field", h("span", "Put it in"), cat),
        button("Save rule", async () => {
          const text = match.value.trim();
          if (text.length < 3) return toast("Type at least 3 letters");
          const rules = (cfgOf(m).import_rules || []).filter((r) => String(r.match).toUpperCase() !== text.toUpperCase());
          try { await saveCfg(m, { import_rules: [...rules, { match: text, cat: cat.value, type: "expense", to_account: null }] }); toast(`Rule saved: ${text} → ${cat.value}`); close(); } catch (er) { fail(er); }
        }, { kind: "", small: false, block: true }));
    });
  };
  const method1 = card({ title: "1 · Live notification capture", icon: "bell", cls: "sync-card sync-notify" },
    h("div.row.between.sync-head", status, st?.on ? h("small.muted", `${st.count || 0} added`) : null),
    h("p.muted", "Real time: each payment notification from your bank or e-wallet app becomes a transaction on the right wallet. Chats and codes are never read."),
    h("div.sync-apps", { "aria-label": "Supported apps" }, ALERT_APPS.slice(0, 9).map(([, l]) => h("span.chip.sync-app", l))),
    isNative || isAndroid
      ? button(listening ? "Notification access is on" : "Enable Notification Access", enable, { icon: "bell", kind: listening ? "ghost" : "", small: false, block: true })
      : h("p.sync-fallback", "Notification capture runs in the Meowfee Android app. In a desktop browser, use email forwarding or statement import below, or open Meowfee on your Android phone."),
    h("ol.import-help.sync-steps",
      h("li", "Tap Enable Notification Access, then switch Meowfee on in the list."),
      h("li", "Below, pick which app sends each wallet's alerts."),
      h("li", "Make a payment: it appears in Activity within seconds.")),
    wallets.length ? h("ul.sync-wallets", wallets.map(mapRow)) : h("p.muted", "Add a wallet in Wealth first."),
    h("h4.sync-sub", "Recent captured alerts & rules"),
    events.length ? list(events.map((e) => row({ title: e.text || "—", cls: "no-i18n",
      sub: `${SOURCE[e.source] || e.source} · ${RESULT[e.result] || e.result} · ${new Date(e.at * 1000).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}`,
      tone: e.result === "added" ? "in" : null,
      trailing: h("button.btn.small.ghost", { type: "button", onclick: (ev) => { ev.stopPropagation(); ruleFor(e); } }, "Rule") })))
      : h("p.muted", st?.on ? "No alerts yet. They show here as they arrive." : "Turn on Auto-Sync and alerts show here."));

  // ── 2. Email forwarding ──
  const method2 = card({ title: "2 · Email alert forwarding", icon: "envelope", cls: "sync-card sync-email" },
    !st?.on ? [h("p.muted", "Turn on Auto-Sync to get your own private Meowfee address."), button("Turn on Auto-Sync", turnOn, { kind: "", small: false, block: true })]
      : st.email ? [
        h("div.row.wrap.sync-addr", h("code.no-i18n.auto-code", st.email), button("Copy", () => copy(st.email, "Address copied"), { icon: "share" })),
        disclosure("Gmail: auto-forward bank alerts", { icon: "envelope" }, h("ol.import-help",
          h("li", "Gmail on a computer → Settings → See all settings → Forwarding and POP/IMAP → Add a forwarding address → paste it."),
          h("li", "Gmail sends a confirmation code: it appears on this page. Enter it in Gmail."),
          h("li", "Create a filter: from:(maybank2u.com.my OR cimb.com OR tngdigital.com.my) → Forward to your Meowfee address."))),
        disclosure("Outlook: auto-forward bank alerts", { icon: "envelope" }, h("ol.import-help",
          h("li", "Outlook.com → Settings → Mail → Rules → Add new rule."),
          h("li", "Condition: From contains your bank's alert address (Maybank, CIMB, TNG, your card issuer)."),
          h("li", "Action: Forward to → your Meowfee address. Save."))),
      ] : h("p.muted", "Email forwarding isn't set up on this Meowfee server. The private link works for SMS forwarders and Tasker instead:"),
    st?.on ? h("div.row.wrap", button("Copy private link", () => copy(st.url, "Link copied"), { icon: "chain" })) : null,
    st?.on ? pasteBox(m, () => draw()) : null);

  // ── 3. Statement import ──
  const drop = h("label.sync-drop", { tabindex: "0" },
    kicon("download"), h("b", "Drop a statement here or choose a file"), h("small.muted", "PDF, CSV or Excel · Maybank, CIMB, Public Bank, TNG eWallet and more"),
    h("input.sync-file", { type: "file", accept: ".csv,.txt,.xlsx,.xlsm,.pdf", onchange: (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importSheet(m, null, { dropped: f }); } }));
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); const f = e.dataTransfer?.files?.[0]; if (f) importSheet(m, null, { dropped: f }); });
  const method3 = card({ title: "3 · Statement import", icon: "doc", cls: "sync-card sync-import" },
    drop,
    h("ul.import-help",
      h("li", "Lines you already have are spotted, so nothing is counted twice."),
      h("li", "The closing balance is checked and the wallet can be matched to it in one tap.")));

  // ── Tools ──
  const tools = card({ title: "Tools", icon: "grid", cls: "sync-tools" },
    list(ctx.tools.map((s) => row({ icon: s.icon, title: s.label, sub: s.desc, chevron: true, onclick: () => (s.open ? s.open() : ctx.go(s.key)) }))));

  return h("div.sync",
    h("p.muted.sync-intro", "Malaysian banks and e-wallets don't offer a free open-banking link, so Meowfee reads the alerts and statements they already send you. No bank login is ever asked for or stored."),
    st == null ? h("p.warn-text", "Couldn't reach Auto-Sync right now. Statement import still works.") : null,
    method1, method2, method3,
    st?.on ? h("div.row.wrap", button("All capture options (iPhone, Tasker…)", () => autoAddSheet(m), { icon: "gear" })) : null,
    tools);
}
