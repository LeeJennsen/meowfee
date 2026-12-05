// app/session
import { h, $, clear, store, bus, disconnect, toast, fail, burst, sheet } from "../core.js";
import { applyAccountPrefs, stopPrefSync } from "../core/prefsync.js";
import { formKit, busy } from "../core/forms.js";
import { apply as applyFx } from "../fx/state.js";
import { applySound, stopMusic } from "../fx/sound.js";
import { logo } from "../ui/brand.js";
import { themeGet, themeSet } from "./theme.js";
import { startApp, forgetPages } from "./router.js";
import { stopDevice } from "./device.js";
import { initNative, syncLive } from "./native.js";
import { isNative } from "../core/native.js";

export const app = document.getElementById("app");

import { stopCats } from "../fx/index.js";
import { api, post } from "../application/remote.js";
import { devicePrefs, sessionPrefs } from "../application/prefs.js";
import { setAddress } from "../ui/shell/history.js";

// ── boot ───────────────────────────────────────────────────────────────────
export async function boot() {
  themeSet({});
  initNative();   // the Android app's parts (Back, updates, status bar…); nothing in a browser
  // The offline copy. Not in the app: its files are on the phone.
  if ("serviceWorker" in navigator && !isNative) navigator.serviceWorker.register("/sw.js").catch(() => {});
  try {
    await refreshMe();
  } catch (e) {
    if (e.status === 401) return authScreen();
    return renderOffline(e);
  }
  if (needsTerms()) return consentScreen();   // once: 18+ and the terms
  if (!store.couple) return pairScreen();
  startApp();  // with or without a partner: on your own, the couple parts are greyed out
}
export function renderOffline(e) {
  clear(app).append(h("div.auth", logo(), h("p.center", "Can't reach the server."), h("p.center.muted", e?.offline ? "Check your connection and try again." : e.message),
    h("button.btn", { onclick: () => location.reload() }, "Try again")));
}

export async function refreshMe() {
  const r = await api("/api/me", { quiet: true });
  store.me = r.user; store.partner = r.partner; store.couple = r.couple; store.sharing = r.sharing; store.account = r.account || {}; store.features = r.features || {};
  if (r.user.profile?.theme && !themeGet().theme) themeSet({ theme: r.user.profile.theme });
  applyPrefs(applyAccountPrefs(r.account?.prefs));
  syncLive();
  return r;
}

// Your account's settings arrived (sign-in, or changed on another device): use them here.
function applyPrefs(changed) {
  if (!changed.length) return;
  if (changed.includes("meowfee.lang")) {
    try { if (sessionPrefs.getItem("meowfee.langReload") !== devicePrefs.getItem("meowfee.lang")) { sessionPrefs.setItem("meowfee.langReload", devicePrefs.getItem("meowfee.lang") || "en"); location.reload(); return; } } catch {}
  }
  if (changed.includes("meowfee.theme")) themeSet({});
  if (changed.includes("meowfee.fx")) applyFx();
  if (changed.includes("meowfee.sound")) applySound();
  if (changed.some((k) => /home|pins|side|currency|money|mapstyle|simple|invite/.test(k))) bus.emit("prefs");
}
// Coming back to meowfee: pick up settings changed on your other devices (at most once a minute).
let lastPrefCheck = Date.now();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !store.me || Date.now() - lastPrefCheck < 60000) return;
  lastPrefCheck = Date.now();
  refreshMe().catch(() => {});
});

// Forget the account in this tab (store.me = null stops every background check).
function forget() { stopPrefSync(); stopMusic(); disconnect(); stopDevice(); stopCats(); store.items = {}; store.me = null; store.partner = null; store.couple = null; store.account = {}; }
// The server says we're not signed in. Only act if we thought we were: a stray
// late request must never wipe a sign-up form someone is filling in.
bus.on("signedout", () => { if (!store.me) return; forget(); authScreen(); });

// ── auth ───────────────────────────────────────────────────────────────────
// Sign in with your email or username; sign up with an email you verify by code;
// or continue with Google / Microsoft when this server has them set up.
const PROVIDER_ICON = {
  google: '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.8 6C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.5 5.8c4.4-4 6.8-10 6.8-17.2z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.8-6z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.8 6C6.6 42.6 14.6 48 24 48z"/></svg>',
  microsoft: '<svg viewBox="0 0 23 23" width="18" height="18" aria-hidden="true"><path fill="#F35325" d="M1 1h10v10H1z"/><path fill="#81BC06" d="M12 1h10v10H12z"/><path fill="#05A6F0" d="M1 12h10v10H1z"/><path fill="#FFBA08" d="M12 12h10v10H12z"/></svg>',
};
export function providerButton(p, link = false) {
  const icon = h("span.prov-icon"); icon.innerHTML = PROVIDER_ICON[p.key] || "";
  return h("a.btn.ghost.block.prov-btn", { href: `/api/oauth/${p.key}/start${link ? "?link=1" : ""}` }, icon,
    link ? `Link ${p.name}` : `Continue with ${p.name}`);
}
// A message from a Google/Microsoft round trip (?signin_error=…), once.
function signinError() {
  const q = new URLSearchParams(location.search || location.hash.split("?")[1] || "");
  const msg = q.get("signin_error");
  if (msg) setAddress(location.pathname + location.hash.split("?")[0], null);
  return msg || "";
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const USERNAME_RE = /^[A-Za-z0-9_.]{3,32}$/;
const authHead = (compact) => logo({ compact });
const newTab = (href, text) => h("a", { href, target: "_blank", rel: "noopener" }, text);
const termsLabel = () => ["I'm 18 or older and I agree to the ", newTab("/terms", "Terms of use"), " and ", newTab("/privacy", "Privacy policy")];
const TERMS_MISSING = "Tick the box to confirm you're 18 or older and agree to the terms";
const passwordProblem = (v, avoid) => {
  if (!v) return "Choose a password";
  if (v.length < 8) return "Use at least 8 characters";
  const low = v.toLowerCase();
  if (avoid.some((w) => w && w.length >= 3 && low.includes(w.toLowerCase()))) return "Don't use your username or email in your password";
  return "";
};

// "Send a new code", greyed out with a countdown so it isn't pressed again and again.
function resendButton(send, wait = 30) {
  let left = 0, timer = 0;
  const count = h("span.f-count");
  const btn = h("button.linkish.f-resend", { type: "button", onclick: async () => {
    if (left > 0 || btn.disabled) return;
    btn.disabled = true;
    try { await send(); tick(60); } catch { btn.disabled = false; }
  } }, "Send a new code", count);
  function tick(s) {
    left = s; clearInterval(timer);
    const draw = () => {
      if (!btn.isConnected && left < s) { clearInterval(timer); return; }
      btn.disabled = left > 0;
      count.textContent = left > 0 ? ` (${left}s)` : "";
      if (left-- <= 0) clearInterval(timer);
    };
    draw(); timer = setInterval(draw, 1000);
  }
  tick(wait);
  return btn;
}

// ── sign in / create account ────────────────────────────────────────────────
// keep: what was typed before (coming back from the code step, or switching tabs);
// problem: {field, message} to show on that field straight away.
export async function authScreen(mode = "login", { keep = {}, problem = null, focus = "" } = {}) {
  let info = { mode: "open", providers: [] };
  try { info = { ...info, ...(await api("/api/signup", { quiet: true })) }; } catch { /* older server */ }
  const oauthMsg = signinError();
  const register = mode === "register";
  const f = formKit();
  const withEmail = register && info.email;   // sign-up has a second step: the emailed code

  let fields, submit, focusFirst;
  if (!register) {
    const who = f.field("who", { label: "Email or username", autocomplete: "username", value: keep.who || "",
      validate: (v) => (v.trim() ? "" : "Enter your email or username") });
    const pw = f.password("password", { label: "Password", autocomplete: "current-password",
      validate: (v) => (v ? "" : "Enter your password") });
    const forgot = info.email ? h("div.f-aside", h("button.linkish", { type: "button", onclick: () => forgotSheet(who.input.value.trim(), done) }, "Forgot password?")) : null;
    // after a reset: their email filled in, the cursor on the password
    const done = (email) => { who.input.value = email; pw.input.value = ""; f.showBanner("Password changed. Sign in with your new password.", "info"); pw.input.focus(); };
    fields = [who.el, pw.el, forgot];
    submit = h("button.btn.block", { type: "submit" }, "Sign in");
    focusFirst = () => (keep.who ? pw : who).input.focus();
  } else {
    const code = info.mode === "code" ? f.field("invite_code", { label: "Invite code", autocomplete: "off", value: keep.invite_code || "",
      help: "Whoever runs this Meowfee gave it to you.", validate: (v) => (v.trim() ? "" : "Enter the invite code") }) : null;
    const name = f.field("display_name", { label: "Your name", autocomplete: "name", autocapitalize: "words", autocorrect: "off", spellcheck: false, maxlength: 40,
      value: keep.display_name || "", help: "What your partner sees. You can change it later.", validate: (v) => (v.trim() ? "" : "Enter your name") });
    const email = f.field("email", { label: "Email", type: "email", inputmode: "email", autocomplete: "email", value: keep.email || "",
      help: withEmail ? "We'll send a 6-digit code to check it's yours." : "For signing in and resetting your password.",
      validate: (v) => (!v.trim() ? "Enter your email" : EMAIL_RE.test(v.trim()) ? "" : "That email doesn't look right. Check it and try again.") });
    const user = f.field("username", { label: "Username", autocomplete: "username", maxlength: 32, value: keep.username || "",
      help: "3–32 letters, numbers, dots or underscores. You can sign in with it too.",
      validate: (v) => (!v.trim() ? "Choose a username" : USERNAME_RE.test(v.trim()) ? "" : "Use 3–32 letters, numbers, dots or underscores, with no spaces") });
    const avoid = () => [user.input.value.trim(), email.input.value.trim().split("@")[0]];
    const pw = f.password("password", { label: "Password", autocomplete: "new-password", rules: true, avoid, value: keep.password || "",
      validate: (v) => passwordProblem(v, avoid()) });
    const terms = f.checkbox("accept_terms", { label: termsLabel(), checked: !!keep.accept_terms, validate: (v) => (v ? "" : TERMS_MISSING) });
    pw.refresh();
    fields = [code?.el, name.el, email.el, user.el, pw.el, terms.el];
    submit = h("button.btn.block", { type: "submit" }, withEmail ? "Continue" : "Create account");
    focusFirst = () => (code || name).input.focus();
  }

  const form = h("form.f-form", { noValidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (submit.dataset.busy || !f.validate()) return;
    const v = f.values();
    try {
      if (!register) {
        busy(submit, true, "Signing in…");
        await post("/api/login", { username: v.who, password: f.fields.get("password").input.value });
        boot(); return;
      }
      const account = { username: v.username, email: v.email, password: f.fields.get("password").input.value,
        display_name: v.display_name, invite_code: v.invite_code || "", accept_terms: v.accept_terms };
      if (!withEmail) { busy(submit, true, "Creating account…"); await post("/api/register", account); boot(); return; }
      busy(submit, true, "Sending code…");
      const { email, username, password, invite_code, accept_terms } = account;
      await post("/api/signup/code", { email, username, password, invite_code, accept_terms });
      codeStep(account);
    } catch (err) {
      busy(submit, false);
      f.fail(err, { username: register ? "username" : "who" });
    }
  } }, f.banner, fields, submit);

  const closed = register && info.mode === "closed";
  const card = h("div.auth-card",
    withEmail && !closed ? h("p.auth-step", "Step 1 of 2") : null,
    closed ? h("p.center.muted", "Sign-up is closed on this server. Ask whoever runs it to let you in.") : form);
  // Google/Microsoft sign-in ends on meowfee's own page, in the browser: not offered in the app.
  const social = info.providers.length && !isNative && !(register && info.mode !== "open")
    ? [h("div.or-line", h("span", "or")), h("div.stack", info.providers.map((x) => providerButton(x)))] : null;
  // Switching tabs keeps what you typed.
  const carry = () => {
    const v = f.values();
    if (register) return { who: v.email || v.username || "" };
    return /@/.test(v.who || "") ? { email: v.who } : { username: v.who || "" };
  };
  const tab = (m, text) => h("button" + (mode === m ? ".on" : ""), { type: "button", "aria-pressed": String(mode === m),
    onclick: () => mode !== m && authScreen(m, { keep: carry() }) }, text);

  clear(app).append(h("div.auth.auth-flow.auth-" + mode,
    authHead(register),
    h("h1.auth-title", register ? "Create your account" : "Welcome back"),
    h("p.auth-sub", register ? "Your day, your plans, your world: on your own or with your person." : "Sign in to pick up where you left off."),
    h("div.seg.auth-tabs", { role: "group", "aria-label": "Sign in or create account" }, tab("login", "Sign in"), tab("register", "Create account")),
    card, social,
    !register ? h("p.center.muted.auth-foot", h("small", "Signed up with a username? That still works. Add your email later in Settings.")) : null,
    !register ? h("p.center.muted.legal", h("small", newTab("/terms", "Terms"), " · ", newTab("/privacy", "Privacy policy"))) : null,
  ));
  if (oauthMsg) f.showBanner(oauthMsg);
  if (problem && f.fields.get(problem.field)) { const x = f.fields.get(problem.field); x.set(problem.message); x.focus(); }
  else if (problem) f.showBanner(problem.message);
  else if (f.fields.get(focus)) f.fields.get(focus).input.select();
  else focusFirst?.();
}

// ── sign up, step 2: the code we emailed ────────────────────────────────────
function codeStep(account) {
  const f = formKit();
  const back = (problem) => authScreen("register", { keep: account, problem });
  const go = h("button.btn.block", { type: "submit" }, "Create account");
  const code = f.code("code", { label: "6-digit code", onComplete: () => { if (!go.dataset.busy) form.requestSubmit(); } });
  const form = h("form.f-form", { noValidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (go.dataset.busy || !f.validate()) return;
    busy(go, true, "Creating account…");
    try { await post("/api/register", { ...account, email_code: code.input.value }); boot(); }
    catch (err) {
      busy(go, false);
      // Something on the first step is wrong after all (say, the username was just taken):
      // back to the form, everything still filled in, the message on that field.
      if (err.field && err.field !== "email_code") return back({ field: err.field, message: err.message });
      f.fail(err, { email_code: "code" });
      code.input.select();   // easy to type the right one over it
    }
  } }, f.banner, code.el, go);
  const resend = resendButton(async () => {
    try {
      const { email, username, password, invite_code, accept_terms } = account;
      await post("/api/signup/code", { email, username, password, invite_code, accept_terms });
      code.clear(); code.input.value = ""; code.input.focus();
      f.showBanner("New code sent. Check your email.", "info");
    } catch (err) { f.fail(err, { email_code: "code" }); throw err; }
  });
  clear(app).append(h("div.auth.auth-flow.auth-code",
    authHead(true),
    h("h1.auth-title", "Check your email"),
    h("p.auth-sub", `We sent a 6-digit code to ${account.email}. It works for 15 minutes (look in spam too).`),
    h("div.auth-card", h("p.auth-step", "Step 2 of 2"), form,
      h("div.auth-links", resend, h("button.linkish", { type: "button", onclick: () => authScreen("register", { keep: account, focus: "email" }) }, "Change email")))));
  code.input.focus();
}

// ── one time: 18+ and the terms (Google/Microsoft sign-ups, older accounts, new terms) ──
export const needsTerms = () => !!store.account?.terms_current && store.account.terms_version !== store.account.terms_current;
function consentScreen() {
  const f = formKit();
  const terms = f.checkbox("accept", { label: termsLabel(), validate: (v) => (v ? "" : TERMS_MISSING) });
  const go = h("button.btn.block", { type: "submit" }, "Agree and continue");
  const form = h("form.f-form", { noValidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (go.dataset.busy || !f.validate()) return;
    busy(go, true, "Saving…");
    try { await post("/api/me/terms", { accept: true }); boot(); }
    catch (err) { busy(go, false); f.fail(err); }
  } }, f.banner, terms.el, go);
  clear(app).append(h("div.auth.auth-flow.auth-consent",
    authHead(true),
    h("h1.auth-title", "One more thing"),
    h("p.auth-sub", "Before you start, please confirm this for your Meowfee account."),
    h("div.auth-card", form),
    h("p.center", h("button.linkish", { type: "button", onclick: logout }, "Sign out"))));
}

// ── forgot password: a code by email, then a new password ───────────────────
// onDone(email): back on the sign-in form with it filled in.
function forgotSheet(prefill = "", onDone) {
  sheet("Forgot your password?", (close) => {
    const box = h("div");
    const step1 = (value = prefill) => {
      const f = formKit();
      const who = f.field("who", { label: "Email or username", autocomplete: "username", value,
        help: "We'll email a 6-digit code to the address on your account.", validate: (v) => (v.trim() ? "" : "Enter your email or username") });
      const go = h("button.btn.block", { type: "submit" }, "Email me a code");
      const form = h("form.f-form", { noValidate: true, onsubmit: async (e) => {
        e.preventDefault();
        if (go.dataset.busy || !f.validate()) return;
        busy(go, true, "Sending…");
        try { await post("/api/password/forgot", { who: who.input.value.trim() }); step2(who.input.value.trim()); }
        catch (err) { busy(go, false); f.fail(err); }
      } }, f.banner, who.el, go);
      box.replaceChildren(h("p.auth-step", "Step 1 of 2"), form, h("p.f-help.center", "Signed up without an email? Ask the person who runs Meowfee to help."));
      who.input.focus();
    };
    const step2 = (whoValue) => {
      const f = formKit();
      const code = f.code("code", { label: "6-digit code", onComplete: () => pw.input.focus() });
      const pw = f.password("password", { label: "New password", autocomplete: "new-password", rules: true,
        avoid: () => [whoValue.split("@")[0]], validate: (v) => passwordProblem(v, [whoValue.split("@")[0]]) });
      const go = h("button.btn.block", { type: "submit" }, "Save new password");
      const form = h("form.f-form", { noValidate: true, onsubmit: async (e) => {
        e.preventDefault();
        if (go.dataset.busy || !f.validate()) return;
        busy(go, true, "Saving…");
        try {
          await post("/api/password/reset", { who: whoValue, code: code.input.value, password: pw.input.value });
          close(); onDone ? onDone(whoValue) : toast("Password changed. Sign in with your new password.", { big: true });
        } catch (err) { busy(go, false); f.fail(err); }
      } },
      // for password managers: which account this new password belongs to
      h("input.f-sr", { type: "text", name: "username", autocomplete: "username", value: whoValue, readOnly: true, tabindex: "-1", "aria-hidden": "true" }),
      f.banner, code.el, pw.el, go);
      const resend = resendButton(async () => {
        try { await post("/api/password/forgot", { who: whoValue }); f.showBanner("New code sent. Check your email.", "info"); }
        catch (err) { f.fail(err); throw err; }
      });
      box.replaceChildren(
        h("p.auth-step", "Step 2 of 2"),
        h("p.f-help", `If ${whoValue} has a Meowfee account, a code is on its way. It works for 15 minutes (check spam too).`),
        form, h("div.auth-links", resend, h("button.linkish", { type: "button", onclick: () => step1(whoValue) }, "Use a different email")));
      code.input.focus();
    };
    step1();
    return box;
  });
}

// ── first run: your own space, or join your partner's ────────────────────────
// Starting on your own is the main path (everything works); a code from someone
// is the second, smaller one.
export { single } from "./solo.js";
export function pairScreen() {
  const code = h("input", { type: "text", placeholder: "6-letter code", maxlength: 6, autocapitalize: "characters", "aria-label": "Their 6-letter code", style: { textAlign: "center", letterSpacing: ".3em", fontWeight: 800 } });
  // after refreshMe (which brings the account's saved settings down), so the choice sticks
  const start = async () => { try { await post("/api/couple"); await refreshMe(); startApp(); } catch (e) { fail(e); } };
  const join = async () => { try { await post("/api/couple/join", { code: code.value }); await refreshMe(); burst("💞"); startApp(); } catch (e) { fail(e); } };
  const joinBox = h("div.stack.hidden", code, h("button.btn.ghost.block", { onclick: join }, "Link up"));
  clear(app).append(h("div.auth",
    logo(),
    h("p.center", `Hi ${store.me.display_name}!`),
    h("p.center.muted", "Your notes, plans, habits, money and memories, all in one calm place."),
    h("div.spacer"),
    h("button.btn.block", { onclick: start }, "Let's start"),
    h("div.spacer"),
    h("p.center", h("button.linkish", { onclick: (e) => { joinBox.classList.remove("hidden"); e.currentTarget.remove(); code.focus(); } }, "Someone gave me a code")),
    joinBox,
    h("div.spacer"), h("button.btn.line.block", { onclick: logout }, "Sign out")));
}
bus.on("ws:paired", async () => { await refreshMe(); toast("💞 You're connected!", { big: true }); burst("💞"); startApp(); });
// An admin suspended this account (or it was signed out elsewhere): leave right away.
bus.on("ws:signedout", () => { if (store.me) { toast("You've been signed out."); bus.emit("signedout"); } });
bus.on("ws:unpaired", async () => { await refreshMe(); toast("You're no longer linked. Everything you need carries on here."); stopDevice(); startApp(); });

export async function logout() {
  try { await post("/api/logout"); } catch {}
  forgetPages();   // kept tabs (and their timers) go with you
  forget(); authScreen();
}
