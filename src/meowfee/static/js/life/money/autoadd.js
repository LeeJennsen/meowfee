// life/money/autoadd — Automatic transactions: what you pay by card, bank or e-wallet is
// added from the alerts they already send (no typing). One private link per person:
//   • Android: the Meowfee app reads bank / e-wallet notifications and SMS alerts
//   • iPhone: a Shortcuts automation sends each Apple Pay tap (merchant, amount, card)
//   • email: forward card alert emails to your own Meowfee address
//   • anything else (SMS forwarders, Tasker, MacroDroid): POST the alert text to the link
// The server reads each alert, picks the account (card digits, bank, the app it came
// from), categorises it and skips duplicates. See services/capture.py.
import { h, sheet, toast, fail, money, dateLabel } from "../../core.js";
import { isNative, BACKEND } from "../../core/native.js";
import { button, disclosure, list, row } from "../../ui/kit.js";
import { canEdit } from "./shared.js";
import { api, del, patch, post } from "../../application/remote.js";
import { services } from "../../application/services.js";

const isAndroid = /Android/i.test(navigator.userAgent);
const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const RESULT = { added: "Added", linked: "Matched one you added", duplicate: "Already added", ignored: "Not a payment", confirm: "Email confirmation", test: "Test alert ✓" };
const SOURCE = { notification: "Phone", email: "Email", wallet: "Apple Pay", paste: "Pasted", link: "Link", phone: "This phone", web: "This page" };

async function copy(text, what = "Copied") {
  try { await navigator.clipboard.writeText(text); toast(what); }
  catch { prompt("Copy this:", text); }
}

const accName = (a) => `${a.emoji ? a.emoji + " " : ""}${a.name}`;
function accountSelect(m, value, onchange) {
  const accs = m.account.filter((a) => canEdit(a) && !a.archived);
  return h("select", { onchange: (e) => onchange(e.target.value ? Number(e.target.value) : null) },
    h("option", { value: "", selected: !value }, "No account (just the spending)"),
    accs.map((a) => h("option", { value: a.id, selected: a.id === value }, accName(a))));
}

/** The status line for the Accounts page. */
export async function autoStatus() {
  try { return await api("/api/capture", { quiet: true }); } catch { return null; }
}

export function autoAddSheet(m) {
  sheet("Automatic transactions", (close) => {
    const box = h("div.stack.autoadd", h("p.muted", "Loading…"));
    const draw = async (st) => {
      try { st ||= await api("/api/capture"); } catch (e) { box.replaceChildren(h("p.warn-text", e.message)); return; }
      box.replaceChildren(...(st.on ? onView(m, st, draw, close) : offView(m, draw)));
    };
    draw();
    return box;
  });
}

function offView(m, draw) {
  let account = null;
  return [
    h("p", "Let Meowfee add what you spend and receive by itself, from the alerts your bank, card and e-wallet already send: phone notifications, SMS, emails and Apple Pay."),
    h("ul.import-help",
      h("li", "Each alert becomes a transaction on the right account, with a category."),
      h("li", "Codes, promotions and declined payments are ignored. Nothing is added twice."),
      h("li", "Alerts go only to your own Meowfee. No bank login is needed or stored.")),
    h("label.field", h("span", "When an alert doesn't say which account"), accountSelect(m, null, (v) => { account = v; })),
    h("button.btn.block", { onclick: async () => { try { draw(await post("/api/capture/link", { account })); toast("Turned on"); } catch (e) { fail(e); } } }, "Turn on"),
  ];
}

/** The link that opens the Android app's notification-access setup (CaptureSetupActivity). */
export function androidSetupUrl(st) {
  const server = encodeURIComponent(isNative ? BACKEND : location.origin);
  return isNative ? `meowfee://capture?url=${server}&token=${st.token}`
    : `intent://capture?url=${server}&token=${st.token}#Intent;scheme=meowfee;package=com.meowfee.app;end`;
}
export { pasteBox };

function onView(m, st, draw, close) {
  const link = st.url;
  // Opens the Android app's setup screen. In the app itself a plain meowfee:// link does it (the
  // server is BACKEND there, not this page's https://localhost); Chrome needs the intent:// form.
  const android = androidSetupUrl(st);
  const events = (st.events || []).slice(0, 8);
  const confirmEv = events.find((e) => e.result === "confirm");
  const stepList = (...items) => h("ol.import-help", items.map((x) => h("li", x)));
  const code = (t) => h("code.no-i18n.auto-code", t);

  return [
    h("div.auto-on", h("b", "On"), h("small.muted", st.count ? ` · ${st.count} added${st.last_used ? `, last ${dateLabel(new Date(st.last_used * 1000).toLocaleDateString("en-CA"))}` : ""}` : " · nothing added yet")),
    confirmEv ? h("div.card.tone-warn", h("b", "Email forwarding needs confirming"),
      h("p", confirmEv.code ? ["Your confirmation code: ", code(confirmEv.code)] : "Open your email settings to finish."),
      confirmEv.link ? h("a.btn.small", { href: confirmEv.link, target: "_blank", rel: "noopener" }, "Confirm forwarding") : null) : null,
    h("label.field", h("span", "When an alert doesn't say which account"),
      accountSelect(m, st.account, async (v) => { try { draw(await patch("/api/capture", { account: v })); toast("Saved"); } catch (e) { fail(e); } })),
    h("small.muted", "Tip: add the last 4 digits of each card to its account (Edit account → Card ending), so card alerts land in the right place."),

    disclosure("Android phone: bank & e-wallet notifications", { open: isAndroid, icon: "bell" },
      stepList(
        "Update the Meowfee Android app to the newest version.",
        ["Tap ", h("b", "Set up on this phone"), ", then allow Meowfee to read notifications."],
        "That's it: payments in Maybank, CIMB, Touch 'n Go, GrabPay, DBS, BCA, GoPay, OVO and other apps, and bank SMS alerts, are added as they happen. Chats are never read."),
      h("div.row.wrap",
        isNative
          ? button("Set up on this phone", () => services.device.permissions.captureSetup(BACKEND, st.token).then(() => draw()).catch(fail), { kind: "", icon: "bell" })
          : h("a.btn.small", { href: android }, "Set up on this phone"),
        button("Copy link", () => copy(link, "Link copied")))),

    disclosure("iPhone: Apple Pay purchases", { open: isIOS, icon: "creditcard" },
      stepList(
        ["Open the ", h("b", "Shortcuts"), " app → Automation → + → ", h("b", "Transaction"), "."],
        "Choose your cards, and \"Run Immediately\". Next → New Blank Automation.",
        ["Add the action ", h("b", "Get Contents of URL"), ". Paste your link as the URL (Copy link below)."],
        ["Tap ▸ next to it: Method ", h("b", "POST"), ", Request Body ", h("b", "JSON"), ", and add three Text fields: ",
          code("merchant"), " = Shortcut Input › Merchant, ", code("amount"), " = Shortcut Input › Amount, ", code("card"), " = Shortcut Input › Card."],
        "Done. Each Apple Pay tap is added with where and how much."),
      button("Copy link", () => copy(link, "Link copied"), { icon: "share" })),

    disclosure("Email: forward card & bank alerts", { icon: "envelope" },
      st.email ? [
        h("p", "Your Meowfee address:"), h("div.row.wrap", code(st.email), button("Copy", () => copy(st.email, "Address copied"))),
        stepList(
          ["Gmail on a computer: Settings → See all settings → ", h("b", "Forwarding and POP/IMAP"), " → Add a forwarding address → paste it."],
          "Gmail sends a confirmation code: it appears here and as a notification. Enter it in Gmail.",
          ["Then make a filter: search ", code("from:(alerts@yourbank)"), " → Create filter → Forward it to your Meowfee address."],
          "DBS, OCBC, UOB, Citi, HSBC, Maybank, CIMB, BCA, Mandiri, Grab and Shopee receipts all work."),
      ] : h("p.muted", "Email forwarding isn't switched on for this Meowfee server yet. Phone notifications, Apple Pay and pasting work already.")),

    disclosure("Other apps (SMS forwarders, Tasker, MacroDroid)", { icon: "chain" },
      h("p", "Send each alert's text to your link with a POST request, as plain text or JSON ", code('{"text": "…"}'), "."),
      h("div.row.wrap", code(link.replace(/(.{40}).+/, "$1…")), button("Copy link", () => copy(link, "Link copied")))),

    pasteBox(m, draw),

    events.length ? disclosure(`Recent alerts (${events.length})`, { icon: "clock" },
      list(events.map((e) => row({ title: e.text || "—", sub: `${SOURCE[e.source] || e.source} · ${RESULT[e.result] || e.result} · ${new Date(e.at * 1000).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}`,
        tone: e.result === "added" ? "in" : null, cls: "no-i18n" })))) : null,

    h("div.row.wrap.auto-foot",
      button("Make a new link", async () => {
        if (!confirm("The old link and email address stop working. Set up your phone and email again with the new one?")) return;
        try { draw(await post("/api/capture/link", {})); toast("New link made"); } catch (e) { fail(e); }
      }),
      button("Turn off", async () => { try { await del("/api/capture/link"); draw(); toast("Turned off"); } catch (e) { fail(e); } })),
    h("small.muted", "The link can only add transactions; it can't read anything. Keep it private, and make a new one if it leaks."),
  ];
}

// Paste (or share) an SMS / notification / email: see what it reads, then add it.
function pasteBox(m, draw, open = false) {
  const t = h("textarea.no-i18n", { rows: 3, placeholder: "Paste a bank SMS, notification or email…" });
  const out = h("div");
  let timer = 0;
  t.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (t.value.trim().length < 8) return out.replaceChildren();
      try {
        const { parsed: p } = await post("/api/capture/paste", { text: t.value, dry: true });
        out.replaceChildren(p ? h("small", `${p.amount < 0 ? "Spent" : "Received"} ${money(Math.abs(p.amount), p.currency || undefined)}${p.merchant ? ` · ${p.merchant}` : ""}${p.card ? ` · card ${p.card}` : ""} · ${dateLabel(p.date)}`)
          : h("small.muted", "That doesn't look like a payment."));
      } catch { out.replaceChildren(); }
    }, 300);
  });
  return disclosure("Paste an alert", { icon: "add", open },
    t, out,
    button("Add it", async () => {
      try {
        const r = await post("/api/capture/paste", { text: t.value });
        if (r.added) { toast(`Added: ${r.title}${r.cat ? ` · ${r.cat}` : ""}${r.account_name ? ` · ${r.account_name}` : ""}`); t.value = ""; out.replaceChildren(); draw(); }
        else toast(r.reason || "Not added");
      } catch (e) { fail(e); }
    }, { kind: "" }));
}

/** Transactions → "Paste an alert" on its own. */
export function pasteAlertSheet(m) {
  sheet("Add from an alert", () => h("div.stack", h("p.muted", "Paste the SMS, notification or email your bank or e-wallet sent."), pasteBox(m, () => {}, true)));
}
