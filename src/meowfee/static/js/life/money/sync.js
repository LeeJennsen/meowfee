// life/money/sync — Auto-Sync: connecting real accounts without typing. Malaysian banks and
// e-wallets have no free consumer open-banking API, so Meowfee uses what they already send:
//   1. Android notifications (AlertListener in the app) — real time, can also carry the balance
//   2. Email alerts forwarded to your own Meowfee address (services/capture.py)
//   3. PDF / CSV / Excel statements (services/statements.py, finance/malaysia.py)
// Each wallet can be tied to the app its alerts come from, and set to follow the balance the
// alerts report. Recent alerts sit underneath, each one tap from a categorising rule.
// Also: the "Auto-Sync" status pill for Overview and Wealth, and the reconciler that applies a
// reported balance (an adjustment, like a statement's closing balance does).
import { h, toast, fail, dayKey, money, sheet, confirmBox } from "../../core.js";
import { services } from "../../application/services.js";
import { post, del } from "../../application/remote.js";
import { isNative, BACKEND } from "../../core/native.js";
import { captureStage, testArrived } from "../../application/finance/capture.js";
import { balanceSyncAdjustment, reconcileDue } from "../../application/finance/balanceSync.js";
import { card, list, row, button, disclosure, kicon } from "../../ui/kit.js";
import { addItem, saveItem } from "../../ui/items.js";
import { accountBalance, curOf, canEdit, isLiability, categories, saveCfg, cfgOf, linkPrivate } from "./shared.js";
import { autoStatus, androidSetupUrl, autoAddSheet, pasteBox } from "./autoadd.js";
import { lastSynced } from "./syncpill.js";
import { importSheet } from "./import.js";

// The apps alerts come from, as the institutions they map to (finance/institutions.json ids),
// with the Android packages they ship as where the id alone doesn't say.
export const ALERT_APPS = [
  ["mae", "Maybank MAE"], ["maybank", "Maybank2u"], ["cimb", "CIMB OCTO"], ["tng", "TNG eWallet", ["my.com.tngdigital.ewallet"]],
  ["ryt", "Ryt Bank", ["my.rytbank.app", "com.ryt.bank", "com.ytldigitalbank.ryt"]], ["grabpay", "GrabPay"],
  ["duitnow", "DuitNow"], ["publicbank", "Public Bank"], ["rhb", "RHB"], ["hongleong", "HLB"], ["ambank", "AmBank"],
  ["boost", "Boost"], ["shopeepay", "ShopeePay"],
];
const WALLET_KINDS = ["bank", "ewallet", "card", "cash"];
const RESULT = { added: "Added", linked: "Matched", paired: "Own transfer paired", duplicate: "Already added", ignored: "Not a payment", confirm: "Email confirmation", test: "Test alert ✓" };
const SOURCE = { notification: "Phone", email: "Email", wallet: "Apple Pay", paste: "Pasted", link: "Link", phone: "This phone", web: "This page" };
const isAndroid = /Android/i.test(navigator.userAgent);
// One wallet change at a time: two quick saves (app, then balance switch) must not race.
let queue = Promise.resolve();
const saveWallet = (id, data) => (queue = queue.catch(() => {}).then(() => saveItem("account", id, data)));
// Coming back from Android's notification-access screen redraws the page with the new state.
let redraw = null, watching = false, testNote = "";
function watchReturn(draw) {
  redraw = draw;
  if (watching) return;
  watching = true;
  const again = () => { if (redraw && document.visibilityState === "visible" && location.hash.startsWith("#/finance/sync")) redraw(); };
  services.device.native.onResume?.(again);
  document.addEventListener("visibilitychange", again);
}
// Your name as banks print it: a DuitNow transfer to or from it is a move between your own
// wallets (one transfer, paired across both banks' alerts), never income or spending.
function ownNames(m) {
  const input = h("input.no-i18n", { value: (cfgOf(m).own_names || []).join(", "), maxlength: 200, autocomplete: "name",
    "aria-label": "Your name as banks show it", placeholder: "e.g. LEE JENNSEN" });
  const save = async () => {
    const names = input.value.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 5);
    try { await saveCfg(m, { own_names: names }); toast(names.length ? "Own transfers will pair up" : "Saved"); } catch (er) { fail(er); }
  };
  input.addEventListener("change", save);
  return h("label.field.sync-own-names", h("span", "Your name as banks show it"), input,
    h("small.muted", "Transfers between your own wallets (say Ryt Bank → TNG) become one transfer, even when one bank's alert arrives late."));
}
const LOG_PAGE = 15;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits (up to 20 s) for the server to see a test alert sent at `sent` (seconds). */
async function waitForTest(sent) {
  for (let i = 0; i < 10; i++) {
    const st = await autoStatus();
    if (testArrived(st, sent)) return st;
    await sleep(2000);
  }
  return null;
}

async function copy(text, what) {
  try { await services.device.clipboard.writeText(text); toast(what); } catch { prompt("Copy this:", text); }
}

/** Apply balances the alerts reported to wallets set to follow them. Returns how many changed. */
export async function reconcileReported(m) {
  let n = 0;
  for (const a of m.account.filter((x) => canEdit(x) && !x.archived && reconcileDue(x))) {
    try {
      await saveItem("account", a.id, { reconciled_at: a.reported_at });   // first: never applied twice
      const cur = curOf(a);
      const adj = balanceSyncAdjustment({ book: accountBalance(m, a), reported: a.reported_balance, currency: cur, liability: isLiability(a) });
      if (!adj) continue;
      await addItem("expense", { type: adj.type, amount: adj.amount, currency: cur, account: a.id,
        title: "Balance sync (alert)", cat: adj.type === "income" ? "Other income" : "Other", split: "mine", private: linkPrivate(m, [a.id]), date: a.reported_at.slice(0, 10) || dayKey(), tags: ["adjustment"] });
      n++;
    } catch (e) { fail(e); }
  }
  return n;
}

export async function autoSync(m, state, draw, ctx) {
  if (await reconcileReported(m)) { toast("Wallet balances updated from your bank alerts"); }
  const [st, perms] = await Promise.all([autoStatus(), services.device.permissions.available() ? services.device.permissions.state() : null]);
  const turnOn = async () => { try { await post("/api/capture/link", { account: null }); toast("Auto-Sync is on"); draw(); } catch (e) { fail(e); } };
  const wallets = m.account.filter((a) => canEdit(a) && !a.archived && WALLET_KINDS.includes(a.type));

  // ── 1. Android notifications ──
  watchReturn(draw);
  const listening = perms?.capture === "granted";
  const stage = captureStage({ native: isNative, android: isAndroid, on: !!st?.on, linked: typeof perms?.capture_link === "boolean" ? perms.capture_link : null,
    listening, phoneAt: st?.phone_at || null, now: Date.now() / 1000 });
  const status = h(`span.mpill.sync-status.t-${stage.tone}`, { "data-stage": stage.stage }, stage.label);
  const ensureLink = async () => {
    if (st?.on) return st;
    await post("/api/capture/link", { account: null });
    toast("Auto-Sync is on");
    return autoStatus();
  };
  // In the app: the link goes straight to the phone (MeowfeePerms), then Android's access screen.
  const enable = async () => {
    try {
      const s2 = await ensureLink();
      if (!s2?.on) return;
      await services.device.permissions.captureSetup(BACKEND || location.origin, s2.token);
      draw();
    } catch (e) { fail(e); }
  };
  const testing = h("p.small.muted.sync-test-note", { role: "status", "aria-live": "polite" }, testNote);
  const say = (t) => { testNote = t; testing.textContent = t; };
  const sendTest = async (btn) => {
    btn.disabled = true;
    const sent = Date.now() / 1000;
    say("Sending a test alert…");
    try {
      if (isNative) {
        const r = await services.device.permissions.captureTest();
        if (r && !r.ok) { say(r.status === 404 ? "This phone has an old link. Tap Enable again." : `Couldn't reach Meowfee (${r.status || "offline"}).`); return; }
        if (!r) await post("/api/capture/test");   // an app without the native test: check the server at least
      } else await post("/api/capture/test");
      const got = await waitForTest(sent);
      say(got ? `Test alert received from ${got.tested_from === "phone" ? "this phone" : "this page"} ✓` : "No test arrived yet. Check your connection and try again.");
      if (got) { toast("Auto-Sync works"); setTimeout(draw, 1200); }
    } catch (e) { say(""); fail(e); }
    finally { btn.disabled = false; }
  };
  const action = stage.action === "open-app"
    ? h("a.btn.block", { href: st?.on ? androidSetupUrl(st) : "#/finance/sync", onclick: async (e) => { if (!st?.on) { e.preventDefault(); try { await ensureLink(); draw(); } catch (er) { fail(er); } } } },
      st?.on ? "Open in the Meowfee app" : "Turn on Auto-Sync")
    : stage.action === "enable" || stage.action === "allow"
      ? button(stage.action === "allow" ? "Allow notification access" : "Enable notification access", enable, { icon: "bell", kind: "", small: false, block: true })
      : stage.action === "test"
        ? button("Send a test alert", (e) => sendTest(e.currentTarget), { icon: "bell", kind: stage.stage === "live" ? "ghost" : "", small: false, block: true })
        : h("p.sync-fallback", "Notification capture runs in the Meowfee Android app. In a desktop browser, use email forwarding or statement import below, or open Meowfee on your Android phone.");
  const mapRow = (a) => {
    const sel = h("select.sync-map", { "aria-label": `App that sends ${a.name}'s alerts`, disabled: !canEdit(a),
      onchange: async (e) => { try { await saveWallet(a.id, { inst: e.target.value || null }); toast(`${a.name}: alerts from ${e.target.selectedOptions[0].text}`); } catch (er) { fail(er); } } },
      h("option", { value: "" }, "Pick the app…"),
      ALERT_APPS.map(([id, label]) => h("option", { value: id, selected: a.inst === id }, label)),
      a.inst && !ALERT_APPS.some(([id]) => id === a.inst) ? h("option", { value: a.inst, selected: true }, a.institution || a.inst) : null);
    const follow = h("input", { type: "checkbox", checked: !!a.auto_balance, disabled: !canEdit(a), "aria-label": `Auto-update ${a.name}'s balance`,
      onchange: async (e) => { try { await saveWallet(a.id, { auto_balance: e.target.checked }); } catch (er) { fail(er); } } });
    return h("li.sync-wallet",
      h("div.sync-wallet-h", h("b", a.name), h("small.muted", [lastSynced(a) || "Not synced yet", a.reported_balance != null ? ` · bank says ${money(a.reported_balance, curOf(a))}` : ""].join(""))),
      sel,
      h("label.row.sync-follow", h("span.switch", follow, h("span")), h("small", "Auto-update wallet balance")));
  };
  // The server keeps the last 30 days (at most 100): show the newest 15, more on request.
  const allEvents = st?.events || [];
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
  const eventRow = (e) => row({ title: e.text || "—", cls: "no-i18n",
    sub: `${SOURCE[e.source] || e.source} · ${RESULT[e.result] || e.result} · ${new Date(e.at * 1000).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}`,
    tone: e.result === "added" ? "in" : null,
    trailing: e.result === "test" ? null : h("button.btn.small.ghost", { type: "button", onclick: (ev) => { ev.stopPropagation(); ruleFor(e); } }, "Rule") });
  const eventLog = h("div.sync-log");
  const showLog = (n) => {
    const older = allEvents.length - n;
    eventLog.replaceChildren(
      allEvents.length ? list(allEvents.slice(0, n).map(eventRow))
        : h("p.muted", st?.on ? "No alerts yet. They show here as they arrive." : "Turn on Auto-Sync and alerts show here."),
      older > 0 ? button(`Show more (${older} older)`, () => showLog(n + LOG_PAGE), { kind: "ghost", small: false, block: true }) : null);
  };
  showLog(LOG_PAGE);
  async function clearLog() {
    if (!(await confirmBox(`Clear all ${allEvents.length} captured alerts from the log? The transactions they added stay.`, { ok: "Clear log", danger: true }))) return;
    try { await del("/api/capture/alerts"); toast("Alert log cleared (the transactions stay)"); draw(); } catch (e) { fail(e); }
  }
  const method1 = card({ title: "1 · Live notification capture", icon: "bell", cls: "sync-card sync-notify" },
    h("div.row.between.sync-head", status, st?.on ? h("small.muted", `${st.count || 0} added`) : null),
    h("p.muted", "Real time: each payment notification from your bank or e-wallet app becomes a transaction on the right wallet. Chats and codes are never read."),
    h("div.sync-apps", { "aria-label": "Supported apps" }, ALERT_APPS.slice(0, 9).map(([, l]) => h("span.chip.sync-app", l))),
    action,
    st?.on && !isNative ? h("div.row.wrap", button("Check the server link", (e) => sendTest(e.currentTarget), { icon: "live" })) : null,
    testing,
    h("ol.import-help.sync-steps",
      h("li", "Tap Enable notification access, then switch Meowfee on."),
      h("li", "Back here, tap Send a test alert: the status turns Connected."),
      h("li", "Below, pick which app sends each wallet's alerts."),
      h("li", "Make a payment: it appears in Activity within seconds.")),
    wallets.length ? h("ul.sync-wallets", wallets.map(mapRow)) : h("p.muted", "Add a wallet in Wealth first."),
    ownNames(m),
    h("div.row.between.sync-log-h", h("h4.sync-sub", "Recent captured alerts & rules"),
      allEvents.length ? button("Clear log", clearLog, { icon: "trash", aria: "Clear the captured alerts log" }) : null),
    eventLog);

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
