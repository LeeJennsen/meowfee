// app/session
import { h, $, clear, api, post, store, bus, connect, disconnect, toast, fail, burst, sheet } from "../core.js";
import { applyAccountPrefs, stopPrefSync } from "../core/prefsync.js";
import { apply as applyFx } from "../fx/state.js";
import { applySound, stopMusic } from "../fx/sound.js";
import { themeGet, themeSet } from "./theme.js";
import { startApp } from "./router.js";
import { stopDevice } from "./device.js";
import { setSimpleMode } from "./solo.js";

export const app = document.getElementById("app");

import { stopCats } from "../fx/index.js";

// ── boot ───────────────────────────────────────────────────────────────────
export async function boot() {
  themeSet({});
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  try {
    await refreshMe();
  } catch (e) {
    if (e.status === 401) return authScreen();
    return renderOffline(e);
  }
  if (!store.couple) return pairScreen();
  startApp();  // with or without a partner: on your own, the couple parts are greyed out
}
export function renderOffline(e) {
  clear(app).append(h("div.auth", h("div.logo", h("img.logo-icon", { src: "/static/icon.svg", alt: "" }), h("span", "Meowfee")), h("p.center", "Can't reach the server."), h("p.center.muted", e.message),
    h("button.btn", { onclick: () => location.reload() }, "Try again")));
}

export async function refreshMe() {
  const r = await api("/api/me", { quiet: true });
  store.me = r.user; store.partner = r.partner; store.couple = r.couple; store.sharing = r.sharing; store.account = r.account || {};
  if (r.user.profile?.theme && !themeGet().theme) themeSet({ theme: r.user.profile.theme });
  applyPrefs(applyAccountPrefs(r.account?.prefs));
  return r;
}

// Your account's settings arrived (sign-in, or changed on another device): use them here.
function applyPrefs(changed) {
  if (!changed.length) return;
  if (changed.includes("meowfee.lang")) {
    try { if (sessionStorage.getItem("meowfee.langReload") !== localStorage.getItem("meowfee.lang")) { sessionStorage.setItem("meowfee.langReload", localStorage.getItem("meowfee.lang") || "en"); location.reload(); return; } } catch {}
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
function signinError() {  // after a Google/Microsoft round trip
  const q = new URLSearchParams(location.search || location.hash.split("?")[1] || "");
  const msg = q.get("signin_error");
  if (msg) { toast(msg); history.replaceState(null, "", location.pathname + location.hash.split("?")[0]); }
}

export async function authScreen(mode = "login") {
  let info = { mode: "open", providers: [] };
  try { info = { ...info, ...(await api("/api/signup", { quiet: true })) }; } catch { /* older server */ }
  signinError();
  const field = (attrs) => h("input", { autocapitalize: "none", autocorrect: "off", spellcheck: false, ...attrs });
  const code = info.mode === "code" ? field({ type: "text", placeholder: "Invite code", autocomplete: "off" }) : null;
  const who = field({ type: "text", placeholder: "Email or username", autocomplete: "username" });
  const n = field({ type: "text", placeholder: "Your name", autocomplete: "name", autocapitalize: "words", maxlength: 40 });
  const u = field({ type: "text", placeholder: "Username (letters, numbers, . _)", autocomplete: "username", maxlength: 32 });
  const em = field({ type: "email", placeholder: "Email", autocomplete: "email", inputmode: "email" });
  const pwBox = (placeholder, autocomplete) => {
    const input = field({ type: "password", placeholder, autocomplete });
    const show = h("button.linkish.pw-show", { type: "button", "aria-label": "Show password", onclick: () => {
      input.type = input.type === "password" ? "text" : "password";
      show.textContent = input.type === "password" ? "Show" : "Hide";
    } }, "Show");
    return [input, h("div.pw-wrap", input, show)];
  };
  const [p, pWrap] = pwBox(mode === "login" ? "Password" : "Password (8+ characters)", mode === "login" ? "current-password" : "new-password");
  const [p2, p2Wrap] = pwBox("Confirm password", "new-password");
  // Everything is needed to sign up; say which one is missing or off, and put the cursor there.
  const check = () => {
    const bad = (el, msg) => { toast(msg); el.focus(); return false; };
    if (code && !code.value.trim()) return bad(code, "Enter the invite code");
    if (!n.value.trim()) return bad(n, "Enter your name");
    if (!/^[A-Za-z0-9_.]{3,32}$/.test(u.value.trim())) return bad(u, "Username: 3–32 letters, numbers, . or _");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em.value.trim())) return bad(em, "Enter a valid email");
    if (p.value.length < 8) return bad(p, "Password needs at least 8 characters");
    if (p.value !== p2.value) return bad(p2, "The passwords don't match");
    return true;
  };
  const submit = h("button.btn.block", { type: "submit" }, mode === "login" ? "Sign in" : "Create account");
  const form = h("form.stack", {
    noValidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      if (mode === "register" && !check()) return;
      submit.disabled = true;
      try {
        if (mode === "login") { await post("/api/login", { username: who.value, password: p.value }); boot(); return; }
        const account = { username: u.value.trim(), email: em.value.trim(), password: p.value, display_name: n.value.trim(), invite_code: code ? code.value.trim() : "" };
        if (!info.email) { await post("/api/register", account); boot(); return; }   // this server can't send email
        await post("/api/signup/code", { email: account.email });   // step 2: the code sent to their email
        codeStep(account);
      } catch (err) { fail(err); } finally { submit.disabled = false; }
    },
  },
  mode === "login" ? [who, pWrap] : [code, n, u, em, pWrap, p2Wrap],
  submit);
  const closed = mode === "register" && info.mode === "closed";
  if (closed) form.replaceChildren(h("p.center.muted", "Sign-up is closed on this server. Ask whoever runs it to let you in."));
  const social = info.providers.length && !(mode === "register" && info.mode !== "open")
    ? [h("div.or-line", h("span", "or")), h("div.stack", info.providers.map((x) => providerButton(x)))] : null;
  clear(app).append(h("div.auth",
    h("div.logo", h("img.logo-icon", { src: "/static/icon.svg", alt: "" }), h("span", "Meowfee")),
    h("p.center.muted", mode === "login" ? "Welcome back." : "Your day, your plans, your world: on your own or with your person."),
    h("div.seg.auth-tabs", h("button" + (mode === "login" ? ".on" : ""), { onclick: () => mode !== "login" && authScreen("login") }, "Sign in"),
      h("button" + (mode === "register" ? ".on" : ""), { onclick: () => mode !== "register" && authScreen("register") }, "Create account")),
    form, social,
    mode === "login" && info.email ? h("p.center", h("button.linkish", { onclick: forgotSheet }, "Forgot password?")) : null,
    mode === "login" ? h("p.center.muted", h("small", "Signed up with a username? That still works. Add your email later in Settings.")) : null,
    h("p.center.muted.legal", h("small", mode === "register" ? "By creating an account you agree to the " : "", h("a", { href: "/terms", target: "_blank" }, "Terms"), " · ", h("a", { href: "/privacy", target: "_blank" }, "Privacy policy"))),
  ));
  (mode === "login" ? who : code || n).focus?.();
}

// ── sign up, step 2: the code we emailed ────────────────────────────────────
function codeStep(account) {
  const input = h("input.code-input", { type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, placeholder: "••••••" });
  const go = h("button.btn.block", { onclick: async () => {
    if (!/^\d{6}$/.test(input.value.trim())) return toast("Enter the 6-digit code");
    go.disabled = true;
    try { await post("/api/register", { ...account, email_code: input.value.trim() }); boot(); }
    catch (e) { fail(e); } finally { go.disabled = false; }
  } }, "Create account");
  input.addEventListener("input", () => { if (/^\d{6}$/.test(input.value.trim())) go.click(); });
  clear(app).append(h("div.auth",
    h("div.logo", h("img.logo-icon", { src: "/static/icon.svg", alt: "" }), h("span", "Meowfee")),
    h("p.center", "Check your email"),
    h("p.center.muted", `We sent a 6-digit code to ${account.email}. It works for 15 minutes (look in spam too).`),
    h("div.stack", input, go),
    h("p.center", h("button.linkish", { onclick: async () => { try { await post("/api/signup/code", { email: account.email }); toast("New code sent"); } catch (e) { fail(e); } } }, "Send a new code"),
      " · ", h("button.linkish", { onclick: () => authScreen("register") }, "Change email"))));
  input.focus();
}

// ── forgot password: a code by email, then a new password ───────────────────
function forgotSheet() {
  sheet("Forgot your password?", (close) => {
    const box = h("div.stack");
    const step1 = () => {
      const who = h("input", { type: "email", placeholder: "Your email", autocomplete: "email", autocapitalize: "none", inputmode: "email" });
      const go = h("button.btn.block", { onclick: async () => {
        if (!who.value.trim()) return toast("Enter your email");
        go.disabled = true;
        try { await post("/api/password/forgot", { who: who.value.trim() }); step2(who.value.trim()); }
        catch (e) { fail(e); } finally { go.disabled = false; }
      } }, "Email me a code");
      box.replaceChildren(h("p.muted", "We'll email you a 6-digit code to choose a new password."), who, go,
        h("small.muted", "Signed up without an email? Ask the person who runs Meowfee to help."));
      who.focus();
    };
    const step2 = (who) => {
      const code = h("input.code-input", { type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, placeholder: "••••••" });
      const p1 = h("input", { type: "password", placeholder: "New password (8+ characters)", autocomplete: "new-password" });
      const p2 = h("input", { type: "password", placeholder: "Type it again", autocomplete: "new-password" });
      const go = h("button.btn.block", { onclick: async () => {
        if (!/^\d{6}$/.test(code.value.trim())) return toast("Enter the 6-digit code");
        if (p1.value.length < 8) return toast("Use at least 8 characters");
        if (p1.value !== p2.value) return toast("The passwords don't match");
        go.disabled = true;
        try { await post("/api/password/reset", { who, code: code.value.trim(), password: p1.value }); close(); toast("Password changed. Sign in with your new password.", { big: true }); }
        catch (e) { fail(e); } finally { go.disabled = false; }
      } }, "Save new password");
      box.replaceChildren(h("p.muted", `If ${who} has a Meowfee account, a code is on its way. It works for 15 minutes (check spam too).`),
        code, p1, p2, go, h("button.linkish", { onclick: step1 }, "Use a different email"));
      code.focus();
    };
    step1();
    return box;
  });
}

// ── first run: your own space, or join your partner's ────────────────────────
// Starting on your own is the main path (everything works); a code from someone
// is the second, smaller one. Simple mode starts on for new people.
export { single } from "./solo.js";
export function pairScreen() {
  const code = h("input", { type: "text", placeholder: "6-letter code", maxlength: 6, autocapitalize: "characters", "aria-label": "Their 6-letter code", style: { textAlign: "center", letterSpacing: ".3em", fontWeight: 800 } });
  const simple = h("input", { type: "checkbox", checked: true });
  const keepSimple = () => setSimpleMode(simple.checked);
  // after refreshMe (which brings the account's saved settings down), so the choice sticks
  const start = async () => { try { await post("/api/couple"); await refreshMe(); keepSimple(); startApp(); } catch (e) { fail(e); } };
  const join = async () => { try { await post("/api/couple/join", { code: code.value }); await refreshMe(); keepSimple(); burst("💞"); startApp(); } catch (e) { fail(e); } };
  const joinBox = h("div.stack.hidden", code, h("button.btn.ghost.block", { onclick: join }, "Link up"));
  clear(app).append(h("div.auth",
    h("div.logo", h("img.logo-icon", { src: "/static/icon.svg", alt: "" }), h("span", "Meowfee")),
    h("p.center", `Hi ${store.me.display_name}!`),
    h("p.center.muted", "Your notes, plans, habits, money and memories, all in one calm place."),
    h("div.spacer"),
    h("button.btn.block", { onclick: start }, "Let's start"),
    h("label.simple-pick", simple, h("span", h("b", "Keep it simple"), h("small.muted", "Fewer buttons and a short Home. Change it any time in Settings."))),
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
  forget(); authScreen();
}
