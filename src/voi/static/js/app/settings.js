// app/settings
import {
  h,
  $,
  clear,
  fill,
  api,
  post,
  patch,
  store,
  bus,
  disconnect,
  toast,
  fail,
  sheet,
  confirmBox,
  formSheet,
  initial,
  defaultCurrency,
  ago,
  del,
} from "../core.js";
import { lockSupported, lockEnabled, lockAfter, setPin, setLockAfter, clearPin } from "./lock.js";
import { HOME_SECTIONS, homeHidden, setHomeHidden } from "./home.js";
import { THEMES } from "../data.js";
import { authScreen, logout, pairScreen, refreshMe } from "./session.js";
import { themeGet, themeSet } from "./theme.js";
import { avatarFill, uploadPicture, removePicture, pickImage, applyWallpaper } from "./layout.js";
import { devicesCard } from "./devices.js";
import { soundPrefs, setSound, play } from "../fx/sound.js";
import { LANGS, lang, setLang } from "../core/i18n.js";
import { rerender, updatePill } from "./router.js";
import { stopDevice, syncGeo } from "./device.js";
import { fxGet, fxSet, startCats, stopCats, COATS, ACCESSORIES, confetti } from "../fx/index.js";

// ── sharing ────────────────────────────────────────────────────────────────
export async function saveSharing(patchData) {
  const r = await patch("/api/me", { sharing: patchData });
  store.sharing = r.sharing;
  syncGeo();
  updatePill();
  bus.emit("sharing");
}

export function sharingSheet() {
  sheet("What you share", (close) => {
    const s = store.sharing;
    const paused = s.paused_until > Date.now() / 1000;
    const row = (key, icon, label, desc) => {
      const inp = h("input", { type: "checkbox", checked: !!s[key] });
      inp.addEventListener("change", async () => {
        try {
          if (key === "location" && inp.checked && navigator.geolocation) {
            await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { timeout: 15000 })).catch(() => {
              toast("Allow location in your browser to share it"); throw new Error("Location permission denied");
            });
          }
          await saveSharing({ [key]: inp.checked });
        } catch (e) { inp.checked = !inp.checked; fail(e); }
      });
      return h("li", h("span", { style: { fontSize: "1.4rem" } }, icon), h("div.grow", h("b", label), h("br"), h("small", desc)), h("label.switch", inp, h("span")));
    };
    const pause = async (secs) => { try { await saveSharing({ paused_until: secs ? Date.now() / 1000 + secs : 0 }); close(); sharingSheet(); } catch (e) { fail(e); } };
    return h("div",
      h("p.muted", `${store.partner?.display_name || "Your partner"} only sees what you switch on here. You can change it any time.`),
      h("ul.list",
        row("location", "📍", "Live location", "Your position on their map, and arrivals at saved places"),
        row("battery", "🔋", "Battery", "Level and whether you're charging"),
        row("activity", "✨", "Activity & status", "In the app / away, your status, workouts, sleep mode"),
        row("last_seen", "🕒", "Online & last seen", "Whether you're online and when you were last active")),
      h("h3", { style: { marginTop: "14px" } }, paused ? `⏸ Paused until ${new Date(s.paused_until * 1000).toLocaleString([], { hour: "2-digit", minute: "2-digit", weekday: "short" })}` : "Need a break?"),
      h("small", "Pausing hides everything above until the time is up."),
      h("div.chips", { style: { marginTop: "8px" } },
        paused ? h("button.chip.on", { onclick: () => pause(0) }, "Resume sharing") : null,
        h("button.chip", { onclick: () => pause(3600) }, "1 hour"), h("button.chip", { onclick: () => pause(4 * 3600) }, "4 hours"),
        h("button.chip", { onclick: () => pause(12 * 3600) }, "12 hours"), h("button.chip", { onclick: () => pause(24 * 3600) }, "1 day")),
    );
  });
}

// ── settings ───────────────────────────────────────────────────────────────
export function renderSettings(view) {
  clear(view);
  const me = store.me, prof = me.profile || {}, t = themeGet();
  const current = THEMES.some((x) => x[0] === t.theme) ? t.theme : THEMES[0][0];
  const swatch = ([k, l, a, b, paper]) => h("button" + (current === k ? ".on" : ""), {
    onclick: async () => { themeSet({ theme: k }); renderSettings(clear(view)); patch("/api/me", { profile: { theme: k } }).catch(() => {}); },
  }, h("i.venn", h("b", { style: { background: a } }), h("b", { style: { background: b } })), h("i.paper", { style: { background: paper } }), l);
  const themeBox = h("div",
    h("div.theme-group", "Pastel"), h("div.theme-swatches", THEMES.filter((x) => x[5] === "pastel").map(swatch)),
    h("div.theme-group", "Café"), h("div.theme-swatches", THEMES.filter((x) => x[5] === "cafe").map(swatch)));
  const look = t.look === "cafe" ? "cafe" : "calm";
  const lookPick = h("div.look-pick", [
    ["calm", "Calm notebook", "Soft paper, quiet colours, a little smaller"],
    ["cafe", "Candy café", "Glossy buttons, gingham, big and bubbly"],
  ].map(([k, name, desc]) => h("button" + (look === k ? ".on" : ""), { onclick: () => { themeSet({ look: k }); renderSettings(clear(view)); } },
    h("b", name), h("small", desc))));
  const modeChips = h("div.chips", [["auto", "🌓 Auto"], ["light", "☀️ Light"], ["dark", "🌙 Dark"]].map(([k, l]) =>
    h("button.chip" + ((t.mode || "auto") === k ? ".on" : ""), { onclick: () => { themeSet({ mode: k }); renderSettings(clear(view)); } }, l)));
  const notifState = !("Notification" in window) ? "Not supported on this browser" : Notification.permission;
  fill(view,
    h("div.card", h("div.row",
      h("button.avatar.lg.av-edit", { onclick: () => changePicture("avatar", view), "aria-label": "Change profile picture", title: "Change profile picture" }, avatarFill(me), h("i.av-cam", "📷")),
      h("div.grow", h("h2", me.display_name), h("small", `@${me.username}`),
        prof.avatar ? h("button.linkish", { onclick: async () => { await removePicture("avatar").catch(fail); toast("Profile picture removed"); renderSettings(view); } }, "Remove picture") : null),
      h("button.btn.small.ghost", { onclick: profileSheet }, "Edit"))),
    h("div.card", h("h3", "🔒 Sharing"), h("p.muted", "Choose exactly what your partner can see."), h("button.btn.ghost.block", { onclick: sharingSheet }, "Manage sharing"),
      h("label.field", { style: { marginTop: "10px" } }, h("span", "Keep my location history for"),
        (() => {
          const sel = h("select", [0, 1, 3, 7, 14, 30, 90].map((d) => h("option", { value: d, selected: store.sharing.history_days === d }, d ? `${d} day${d > 1 ? "s" : ""}` : "Don't keep history")));
          sel.addEventListener("change", () => saveSharing({ history_days: Number(sel.value) }).then(() => toast("Saved")).catch(fail));
          return sel;
        })())),
    h("div.card", h("h3", "🌐 ", h("span", "Language")),
      h("div.chips.no-i18n", LANGS.map(([k, l]) => h("button.chip" + (lang() === k ? ".on" : ""), { onclick: () => lang() !== k && setLang(k) }, l))),
      h("small.muted", "Menus, buttons and main screens so far; more screens follow.")),
    h("div.card", h("h3", "🎨 Look and colours"), lookPick, h("div.spacer"), themeBox, h("div.spacer"), modeChips,
      h("div.theme-group", "Background"), backgroundRow(view)),
    effectsCard(view),
    soundCard(),
    devicesCard(),
    h("div.card", h("h3", "💞 Us"),
      h("p", `Paired with ${store.partner?.display_name}`),
      h("button.btn.ghost.block", { onclick: coupleSheet }, "Couple name & anniversary"),
      h("div.spacer"),
      h("label.field", h("span", "Currency"), (() => {
        const sel = h("select", ["USD", "EUR", "GBP", "MYR", "SGD", "IDR", "PHP", "THB", "JPY", "KRW", "CNY", "HKD", "TWD", "AUD", "INR", "VND", "CAD"].map((c) =>
          h("option", { selected: defaultCurrency() === c }, c)));
        sel.addEventListener("change", () => { try { localStorage.setItem("voi.currency", sel.value); } catch {} toast("Currency set"); });
        return sel;
      })())),
    h("div.card", h("h3", "🔔 Notifications"), h("p.muted", `Status: ${notifState}. Alerts show while voi is open in the background.`),
      "Notification" in window && Notification.permission !== "granted"
        ? h("button.btn.ghost.block", { onclick: () => Notification.requestPermission().then(() => renderSettings(clear(view))) }, "Turn on notifications") : null),
    lockCard(view),
    homeCard(view),
    devicesCard(),
    h("div.card", h("h3", "📲 Install"), h("p.muted", "Add voi to your home screen: in Chrome tap ⋮ → “Install app”; in Safari tap Share → “Add to Home Screen”.")),
    h("div.card", h("h3", "Account"),
      h("div.stack",
        h("button.btn.ghost.block", { onclick: passwordSheet }, "Change password"),
        h("a.btn.ghost.block", { href: "/api/export", download: "voi-export.json" }, "Download my data"),
        h("button.btn.ghost.block", { onclick: logout }, "Sign out"),
        h("button.btn.line.block", { onclick: async () => { if (await confirmBox(`Unpair from ${store.partner?.display_name}? Live sharing stops immediately.`, { ok: "Unpair", danger: true })) { try { await post("/api/couple/leave"); await refreshMe(); stopDevice(); pairScreen(); } catch (e) { fail(e); } } } }, "Unpair"),
        h("button.btn.danger.block", { onclick: async () => { if (await confirmBox("Delete your account and everything you've added? This can't be undone.", { ok: "Delete forever", danger: true })) { try { await api("/api/me", { method: "DELETE" }); disconnect(); stopDevice(); authScreen("register"); } catch (e) { fail(e); } } } }, "Delete account"))),
    h("p.center.muted", h("small", "voi · your data stays on your own server")),
  );
}

export function profileSheet() {
  const p = store.me.profile || {};
  formSheet("Your profile", [
    { name: "display_name", label: "Name", value: store.me.display_name, required: true },
    { name: "emoji", label: "Avatar emoji (optional)", value: p.emoji || "", placeholder: "e.g. 🐻" },
    { name: "birthday", label: "Birthday", type: "date", value: p.birthday || "" },
    { type: "section", label: "For calorie goals (optional)" },
    { name: "sex", label: "Body", type: "select", value: p.sex || "", options: [["", "Prefer not to say"], ["f", "Female"], ["m", "Male"]] },
    { name: "age", label: "Age", type: "number", value: p.age ?? "" },
    { name: "height", label: "Height (cm)", type: "number", value: p.height ?? "" },
    { name: "weight", label: "Weight (kg)", type: "number", value: p.weight ?? "" },
    { name: "activity", label: "Usual activity", type: "select", value: p.activity || "1.375", options: [["1.2", "Mostly sitting"], ["1.375", "Lightly active"], ["1.55", "Active"], ["1.725", "Very active"]] },
    { name: "goal", label: "Goal", type: "select", value: p.goal || "keep", options: [["lose", "Lose weight"], ["keep", "Stay the same"], ["gain", "Gain weight"]] },
    { name: "kcal", label: "Daily calorie goal (blank = calculate)", type: "number", value: p.kcal ?? "" },
    { name: "water_ml", label: "Daily water goal (ml, blank = 35 ml × your weight)", type: "number", value: p.water_ml ?? "" },
    { name: "sleep", label: "Sleep goal (hours)", type: "number", value: p.sleep ?? 8 },
    { type: "section", label: "Your cat 🐾 (your partner sees it too)" },
    { name: "cat_name", label: "Cat's name", value: p.cat_name || "", placeholder: "Mochi" },
    { name: "cat_coat", label: "Coat", type: "chips", value: p.cat_coat || "", options: [["", "Surprise me"], ...Object.entries(COATS).map(([k, c]) => [k, c.name])] },
  ], async (d) => {
    const { display_name, ...profile } = d;
    const r = await patch("/api/me", { display_name, profile });
    store.me = r.user;
    startCats();
    rerender();
  });
}

export function coupleSheet() {
  const c = store.couple || {};
  formSheet("Us", [
    { name: "name", label: "Couple name", value: c.name || "", placeholder: "e.g. Bean & Bun" },
    { name: "anniversary", label: "Anniversary (the day you got together)", type: "date", value: c.anniversary || "" },
  ], async (d) => { const r = await patch("/api/couple", d); store.couple = r.couple; rerender(); });
}

export function passwordSheet() {
  formSheet("Change password", [
    { name: "old_password", label: "Current password", type: "password", required: true },
    { name: "password", label: "New password (8+)", type: "password", required: true },
  ], async (d) => { await patch("/api/me", d); toast("Password changed"); });
}

function effectsCard(view) {
  const fx = fxGet();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const levels = [["full", "✨ Full café"], ["gentle", "🌸 Gentle"], ["off", "🍃 Still"]];
  const cats = h("input", { type: "checkbox", checked: fx.cats });
  cats.addEventListener("change", () => { fxSet({ cats: cats.checked }); cats.checked ? startCats() : stopCats(); });
  return h("div.card", h("h3", "✨ Effects"),
    reduced ? h("p.muted", "Your phone asks apps to reduce motion, so effects are off.") : h("div.chips", levels.map(([k, l]) =>
      h("button.chip" + (fx.level === k ? ".on" : ""), { onclick: () => { fxSet({ level: k }); if (k === "full") confetti(60); renderSettings(view); } }, l))),
    h("small", "Full adds the 3D café, drifting petals and a sparkle trail. Gentle keeps tap effects and the cats. Still turns motion off."),
    h("ul.list", { style: { marginTop: "8px" } }, h("li",
      h("span", { style: { fontSize: "1.5rem" } }, "🐈"),
      h("div.grow", h("b", "Cats on screen"), h("br"), h("small", "Drag one to carry it, flick to throw, tap to pet")),
      h("label.switch", cats, h("span"))),
    h("li",
      h("span", { style: { fontSize: "1.5rem" } }, "🎀"),
      h("div.grow", h("b", "Your cat"), h("br"),
        h("small", `${store.me.profile?.cat_name || COATS[store.me.profile?.cat_coat]?.name || "Surprise coat"}: name, coat and accessory. Double-tap a cat for a treat.`)),
      h("button.btn.ghost", { onclick: () => catSheet(view) }, "Change"))));
}

// Sound effects and ambient music (made live in the browser; saved on this device).
function soundCard() {
  const p = soundPrefs();
  const sw = (key, on) => { const i = h("input", { type: "checkbox", checked: on }); i.addEventListener("change", () => { setSound({ [key]: i.checked }); if (key === "effects" && i.checked) play("success"); }); return h("label.switch", i, h("span")); };
  const vol = h("input", { type: "range", min: 0, max: 1, step: 0.05, value: p.volume, "aria-label": "Volume" });
  vol.addEventListener("input", () => setSound({ volume: Number(vol.value) }));
  vol.addEventListener("change", () => play("receive"));
  return h("div.card", h("h3", "🎵 Sound"),
    h("ul.list",
      h("li", h("span", { style: { fontSize: "1.4rem" } }, "🔔"), h("div.grow", h("b", "Sound effects"), h("br"), h("small", "Soft chimes for messages, sending, celebrations and the cats")), sw("effects", p.effects)),
      h("li", h("span", { style: { fontSize: "1.4rem" } }, "🎶"), h("div.grow", h("b", "Calm music"), h("br"), h("small", "Gentle ambient chimes while voi is open")), sw("music", p.music))),
    h("label.field", { style: { marginTop: "8px" } }, h("span", "Volume"), vol));
}

// Your own photos: profile picture (your partner sees it) and app background (only you).
async function changePicture(kind, view) {
  const file = await pickImage();
  if (!file) return;
  try {
    toast(kind === "avatar" ? "Uploading your picture…" : "Setting your background…");
    await uploadPicture(kind, file);
    if (kind === "wallpaper") applyWallpaper();
    toast(kind === "avatar" ? "Profile picture updated" : "Background updated");
    renderSettings(view);
  } catch (e) { fail(e); }
}

function backgroundRow(view) {
  const p = store.me.profile || {};
  const dim = h("input", { type: "range", min: 0.1, max: 0.9, step: 0.05, value: p.wall_dim ?? 0.55, "aria-label": "Photo dimming" });
  dim.addEventListener("input", () => { store.me.profile = { ...p, wall_dim: Number(dim.value) }; applyWallpaper(); });
  dim.addEventListener("change", () => patch("/api/me", { profile: { wall_dim: Number(dim.value) } }).catch(fail));
  return h("div.stack",
    h("div.chips",
      h("button.chip" + (p.wallpaper ? "" : ".on"), { onclick: async () => { if (p.wallpaper) { await removePicture("wallpaper").catch(fail); applyWallpaper(); renderSettings(view); } } }, "📓 Dot paper"),
      h("button.chip" + (p.wallpaper ? ".on" : ""), { onclick: () => changePicture("wallpaper", view) }, p.wallpaper ? "🖼️ Change photo" : "🖼️ My photo")),
    p.wallpaper ? h("label.field", h("span", "Dim the photo so text stays easy to read"), dim) : h("small", "Use one of your photos behind everything. Only you see it."));
}

// Name and coat of your cat (also in "Your profile", at the bottom).
export function catSheet(view) {
  const p = store.me.profile || {};
  formSheet("Your cat 🐾", [
    { name: "cat_name", label: "Cat's name", value: p.cat_name || "", placeholder: "Mochi" },
    { name: "cat_coat", label: "Coat", type: "chips", value: p.cat_coat || "", options: [["", "Surprise me"], ...Object.entries(COATS).map(([k, c]) => [k, c.name])] },
    { name: "cat_acc", label: "Accessory (in your theme's colour)", type: "chips", value: p.cat_acc || "none", options: Object.entries(ACCESSORIES) },
  ], async (profile) => {
    const r = await patch("/api/me", { profile });
    store.me = r.user;
    startCats();
    toast("Saved — say hi to your cat");
    if (view) renderSettings(view);
  });
}

// ── app lock ───────────────────────────────────────────────────────────────
function askPin(title) {
  return new Promise((resolve) => {
    formSheet(title, [{ name: "pin", label: "4 digits", type: "password", inputmode: "numeric", required: true, placeholder: "••••" }],
      async (d) => {
        if (!/^\d{4}$/.test(d.pin)) { toast("Use exactly 4 digits"); return false; }
        resolve(d.pin);
      }, { submit: "Continue" });
    // Dismissing the sheet leaves this pending, which simply cancels the flow.
  });
}

function lockCard(view) {
  if (!lockSupported()) return h("div.card", h("h3", "🔐 App lock"), h("p.muted", "App lock needs a secure (https) connection."));
  const on = lockEnabled();
  const afterSel = h("select", [[0, "Right away"], [60, "After 1 minute"], [300, "After 5 minutes"], [900, "After 15 minutes"]]
    .map(([v, l]) => h("option", { value: v, selected: lockAfter() === v }, l)));
  afterSel.addEventListener("change", () => { setLockAfter(Number(afterSel.value)); toast("Saved"); });
  return h("div.card", h("h3", "🔐 App lock"),
    h("p.muted", "Ask for a PIN when voi opens or comes back from the background, so someone borrowing this phone can't peek. It applies to this device only."),
    on ? h("div.stack",
      h("label.field", h("span", "Lock"), afterSel),
      h("div.grid2",
        h("button.btn.ghost", { onclick: async () => { const a = await askPin("New PIN"); const b = await askPin("Type it again"); if (a !== b) return toast("The PINs didn't match"); await setPin(a, lockAfter()); toast("PIN changed"); } }, "Change PIN"),
        h("button.btn.line", { onclick: async () => { if (await confirmBox("Turn off the app lock on this device?", { ok: "Turn off" })) { clearPin(); renderSettings(view); } } }, "Turn off")))
      : h("button.btn.ghost.block", { onclick: async () => {
        const a = await askPin("Choose a 4-digit PIN"); const b = await askPin("Type it again");
        if (a !== b) return toast("The PINs didn't match. Try again.");
        await setPin(a, 60); toast("App lock is on 🔐"); renderSettings(view);
      } }, "Turn on app lock"));
}

// ── home layout ────────────────────────────────────────────────────────────
function homeCard(view) {
  const hidden = homeHidden();
  return h("div.card", h("h3", "🏠 Home screen"), h("p.muted", "Choose what shows on Home."),
    h("ul.list", HOME_SECTIONS.map(([k, label]) => {
      const inp = h("input", { type: "checkbox", checked: !hidden.includes(k) });
      inp.addEventListener("change", () => {
        const now = homeHidden();
        setHomeHidden(inp.checked ? now.filter((x) => x !== k) : [...now, k]);
      });
      return h("li", h("div.grow", h("b", label)), h("label.switch", inp, h("span")));
    })));
}

// ── signed-in devices ──────────────────────────────────────────────────────
export function deviceName(ua) {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : null;
  const os = /iPhone|iPad/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser || os || ua.slice(0, 40);
}

function devicesCard() {
  const list = h("ul.list", h("li", h("small.muted", "Loading…")));
  const load = async () => {
    try {
      const rows = await api("/api/sessions");
      list.replaceChildren(...rows.map((s) => h("li",
        h("span", { style: { fontSize: "1.4rem" } }, /iPhone|Android/.test(s.user_agent) ? "📱" : "💻"),
        h("div.grow", h("b", deviceName(s.user_agent)), s.current ? h("span.tag", "This device") : null, h("br"),
          h("small", `Active ${ago(s.last_used_at)}${s.ip ? ` · ${s.ip}` : ""} · signed in ${new Date(s.created_at * 1000).toLocaleDateString()}`)),
        s.current ? null : h("button.btn.small.line", { onclick: async () => {
          if (!(await confirmBox(`Sign out ${deviceName(s.user_agent)}?`, { ok: "Sign out" }))) return;
          try { await del(`/api/sessions/${s.id}`); toast("Signed out"); load(); } catch (e) { fail(e); }
        } }, "Sign out"))));
      if (rows.length > 1) list.append(h("li", h("button.btn.line.block", { onclick: async () => {
        if (!(await confirmBox("Sign out every other device?", { ok: "Sign out others", danger: true }))) return;
        try { const r = await post("/api/sessions/revoke-others"); toast(`Signed out ${r.revoked} device${r.revoked === 1 ? "" : "s"}`); load(); } catch (e) { fail(e); }
      } }, "Sign out everywhere else")));
    } catch (e) { list.replaceChildren(h("li", h("small.muted", e.message))); }
  };
  load();
  return h("div.card", h("h3", "📱 Signed-in devices"), h("p.muted", "Changing your password also signs out every other device."), list);
}
