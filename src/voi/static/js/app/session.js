// app/session
import { h, $, clear, api, post, store, bus, connect, disconnect, toast, fail, burst } from "../core.js";
import { themeGet, themeSet } from "./theme.js";
import { startApp } from "./router.js";
import { stopDevice } from "./device.js";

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
  if (!store.couple || !store.partner) return pairScreen();
  startApp();
}
export function renderOffline(e) {
  clear(app).append(h("div.auth", h("div.logo", h("span", "voi")), h("p.center", "Can't reach the server."), h("p.center.muted", e.message),
    h("button.btn", { onclick: () => location.reload() }, "Try again")));
}

export async function refreshMe() {
  const r = await api("/api/me", { quiet: true });
  store.me = r.user; store.partner = r.partner; store.couple = r.couple; store.sharing = r.sharing;
  if (r.user.profile?.theme && !themeGet().theme) themeSet({ theme: r.user.profile.theme });
  return r;
}

bus.on("signedout", () => { disconnect(); stopDevice(); stopCats(); store.items = {}; authScreen(); });

// ── auth ───────────────────────────────────────────────────────────────────
export async function authScreen(mode = "login") {
  let signup = "open";
  if (mode === "register") { try { signup = (await api("/api/signup", { quiet: true })).mode; } catch { /* older server */ } }
  const code = signup === "code" ? h("input", { type: "text", placeholder: "Invite code", autocomplete: "off", autocapitalize: "none" }) : null;
  const u = h("input", { type: "text", placeholder: "Username", autocomplete: "username", autocapitalize: "none" });
  const n = h("input", { type: "text", placeholder: "Your name (what your partner sees)" });
  const p = h("input", { type: "password", placeholder: "Password (8+ characters)", autocomplete: mode === "login" ? "current-password" : "new-password" });
  const form = h("form.stack", {
    onsubmit: async (e) => {
      e.preventDefault();
      try {
        await post(mode === "login" ? "/api/login" : "/api/register", { username: u.value, password: p.value, display_name: n.value, invite_code: code ? code.value : "" });
        boot();
      } catch (err) { fail(err); }
    },
  }, mode === "register" ? code : null, u, mode === "register" ? n : null, p,
  h("button.btn.block", { type: "submit" }, mode === "login" ? "Sign in" : "Create account"));
  if (mode === "register" && signup === "closed") {
    form.replaceChildren(h("p.center.muted", "Sign-up is closed on this server. Ask whoever runs it to let you in."));
  }
  clear(app).append(h("div.auth",
    h("div.logo", h("span", "voi")),
    h("p.center.muted", "Just the two of you — share your day, your plans and your world."),
    h("div.spacer"), form, h("div.spacer"),
    h("button.btn.ghost.block", { onclick: () => authScreen(mode === "login" ? "register" : "login") },
      mode === "login" ? "New here? Create an account" : "I already have an account"),
  ));
}

// ── pairing ────────────────────────────────────────────────────────────────
export function pairScreen() {
  const box = h("div.auth");
  const render = () => {
    clear(box);
    box.append(h("div.logo", h("span", "voi")), h("p.center", `Hi ${store.me.display_name}! Let's connect you with your partner.`));
    if (store.couple?.invite_code) {
      box.append(
        h("p.center.muted", "Give your partner this code. They sign up, then tap “I have a code”."),
        h("div.code", store.couple.invite_code),
        h("div.spacer"),
        h("button.btn.ghost.block", { onclick: () => navigator.share?.({ text: `Join me on voi with code ${store.couple.invite_code}`, url: location.origin }) || navigator.clipboard?.writeText(store.couple.invite_code).then(() => toast("Code copied")) }, "Share code"),
        h("p.center.muted", "Waiting for your partner…"),
      );
    } else {
      const code = h("input", { type: "text", placeholder: "6-letter code", maxlength: 6, autocapitalize: "characters", style: { textAlign: "center", letterSpacing: ".3em", fontWeight: 800 } });
      box.append(
        h("div.spacer"),
        h("button.btn.block", { onclick: async () => { try { await post("/api/couple"); await refreshMe(); render(); } catch (e) { fail(e); } } }, "Create our space"),
        h("p.center.muted", "— or —"),
        code,
        h("div.spacer"),
        h("button.btn.ghost.block", { onclick: async () => { try { await post("/api/couple/join", { code: code.value }); await refreshMe(); startApp(); } catch (e) { fail(e); } } }, "I have a code"),
      );
    }
    box.append(h("div.spacer"), h("button.btn.line.block", { onclick: logout }, "Sign out"));
  };
  render();
  clear(app).append(box);
  connect();
}
bus.on("ws:paired", async () => { await refreshMe(); toast("💞 You're connected!", { big: true }); burst("💞"); startApp(); });
bus.on("ws:unpaired", async () => { await refreshMe(); toast("Your partner disconnected"); stopDevice(); stopCats(); pairScreen(); });

export async function logout() {
  try { await post("/api/logout"); } catch {}
  disconnect(); stopDevice(); store.items = {}; authScreen();
}
