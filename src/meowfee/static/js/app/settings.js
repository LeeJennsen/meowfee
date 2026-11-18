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
  loadItems,
  addItem,
  saveItem,
  removeItem,
} from "../core.js";
import { lockSupported, lockEnabled, lockAfter, setPin, setLockAfter, clearPin } from "./lock.js";
import { homeSections, homeHidden, setHomeHidden } from "./home.js";
import { simpleMode, setSimpleMode } from "./solo.js";
import { THEMES } from "../data.js";
import { authScreen, logout, refreshMe, providerButton } from "./session.js";
import { themeGet, themeSet, lookGet, ensureCalmFonts } from "./theme.js";
import { toolIcon } from "./icons.js";
import { avatarFill, uploadPicture, removePicture, pickImage, applyWallpaper } from "./layout.js";
import { devicesCard } from "./devices.js";
import { mediaPrefs, setMediaPrefs } from "./mediadock.js";
import { setMyMusic, FX_EVENTS, anyRingTone } from "../fx/sound.js";
import { uploadChatFile } from "../chat/media.js";
import { soundPrefs, setSound, play, MUSIC_STYLES, setMusicStyle, SOUND_PACKS, previewPack, petVoice, ringTone, RINGTONES, RINGBACKS } from "../fx/sound.js";
import { LANGS, lang, setLang } from "../core/i18n.js";
import { cycleSettingRow } from "../life/period.js";
import { rerender, updatePill, startApp } from "./router.js";
import { stopDevice, syncGeo } from "./device.js";
import { fxGet, fxSet, startCats, stopCats, confetti } from "../fx/index.js";
import { SPECIES, ACCESSORIES, OUTFITS, petSVG, speciesOf, coatOf, firstCoat } from "../fx/pets.js";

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
// A hub of grouped rows, like a phone's settings, with a page for each group.
export const settingsRoutes = Object.fromEntries([
  ["profile", "Personal info", profilePage], ["account", "Sign-in & security", accountPage], ["partner", "Partner", partnerPage],
  ["look", "Appearance", lookPage], ["admin", "Admin", adminPage], ["sound", "Sound & notifications", soundPage], ["privacy", "Privacy & data", privacyPage],
].map(([k, title, render]) => [`settings/${k}`, { title: () => title, back: "#/settings", render: (view) => render(view) }]));

const row = (ic, title, sub, href) => h(typeof href === "string" ? "a.set-row" : "button.set-row", typeof href === "string" ? { href } : { onclick: href },
  h("span.ic", ic), h("span.tx", h("b", title), sub ? h("small", sub) : null), h("span.chev", "›"));
const group = (title, ...rows) => h("div.card.set-group", title ? h("h4", title) : null, rows);

export function renderSettings(view) {
  clear(view);
  const me = store.me, acc = store.account || {}, prof = me.profile || {};
  const done = [prof.gender, prof.birthday, prof.nationality, acc.email].filter(Boolean).length;
  fill(view,
    h("div.card", h("div.set-hero",
      h("button.avatar.lg.av-edit", { onclick: () => changePicture("avatar", view), "aria-label": "Change profile picture", title: "Change profile picture" }, avatarFill(me), h("i.av-cam", "📷")),
      h("div.grow", h("h2", me.display_name), h("small", [`@${me.username}`, acc.email].filter(Boolean).join(" · "))),
      h("a.btn.small.ghost", { href: "#/settings/profile" }, "Edit"))),
    done < 4 ? h("a.card.row", { href: "#/settings/profile", style: { textDecoration: "none", color: "inherit" } },
      h("span", { style: { fontSize: "1.5rem" } }, "📝"),
      h("div.grow", h("b", "Finish your profile"), h("br"), h("small.muted", "Add your email, gender, birthday and nationality.")), h("span.chev", "›")) : null,
    group("Account",
      row("👤", "Personal info", "Name, gender, birthday, nationality, address", "#/settings/profile"),
      row("🔑", "Sign-in & security", [acc.email ? "Email" : null, acc.linked?.length ? acc.linked.map((x) => x.provider[0].toUpperCase() + x.provider.slice(1)).join(", ") : null, "password, devices, app lock"].filter(Boolean).join(" · "), "#/settings/account")),
    simpleCard(view),
    group(store.partner ? "You & your partner" : "Share Meowfee",
      row("💞", store.partner ? `Linked with ${store.partner.display_name}` : "Link a partner", store.partner ? "Couple name, anniversary, uncouple" : "Optional: chat, plan and play together", "#/settings/partner"),
      store.partner ? row("📍", "What you share", "Location, battery, activity, last seen", sharingSheet) : null),
    group("Preferences",
      row("🎨", "Appearance", "Look, colours, background, language, Home screen", "#/settings/look"),
      row("🔔", "Sound & notifications", "Alerts, sounds, music, call devices", "#/settings/sound")),
    group("Privacy",
      row("🛡️", "Privacy & data", "Location history, download or delete your data", "#/settings/privacy")),
    store.account?.role === "admin" ? group("Admin", row("🧑‍✈️", "Run this Meowfee", "Accounts, numbers, suspend misuse", "#/settings/admin")) : null,
    h("div.card", h("h3", "📲 Install"), h("p.muted", "Add Meowfee to your home screen: in Chrome tap ⋮ → “Install app”; in Safari tap Share → “Add to Home Screen”.")),
    h("button.btn.ghost.block", { onclick: logout }, "Sign out"),
    h("p.center.muted", h("small", "Meowfee · your data stays on your own server")),
  );
}

// ── simple mode ────────────────────────────────────────────────────────────
function simpleCard(view) {
  const inp = h("input", { type: "checkbox", checked: simpleMode(), "aria-label": "Simple mode" });
  inp.addEventListener("change", () => { setSimpleMode(inp.checked); toast(inp.checked ? "Simple mode on" : "Simple mode off"); bus.emit("prefs"); });
  return h("div.card.set-group.simple-card",
    h("label.set-row", h("span.ic", "🌱"), h("span.tx", h("b", "Simple mode"), h("small", "Fewer tabs, bigger buttons")),
      h("span.switch", inp, h("span"))));
}

// ── personal info ──────────────────────────────────────────────────────────
const GENDERS = [["", "Prefer not to say"], ["male", "Male"], ["female", "Female"], ["other", "Other"]];
// ISO 3166 codes; names come from the browser in your language.
const REGIONS = "AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI KH CM CA CV CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG KP MK NO OM PK PW PS PA PG PY PE PH PL PT QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA KR SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW".split(" ");
let regionNames = null;
export function regionName(code) {
  if (!code) return "";
  try { regionNames ||= new Intl.DisplayNames([document.documentElement.lang || "en"], { type: "region" }); return regionNames.of(code) || code; } catch { return code; }
}
const regionOptions = (blank) => [["", blank], ...REGIONS.map((c) => [c, regionName(c)]).sort((x, y) => x[1].localeCompare(y[1]))];
const genderLabel = (g) => GENDERS.find((x) => x[0] === g)?.[1] || "";

async function saveProfile(profile, display_name) {
  const r = await patch("/api/me", { profile, ...(display_name ? { display_name } : {}) });
  store.me = r.user; store.account = r.account;
}
const kv = (pairs) => h("dl.kv", pairs.map(([k, v]) => [h("dt", k), h("dd", v || h("span.muted", "Not set"))]));

function profilePage(view) {
  const draw = () => {
    const me = store.me, p = me.profile || {};
    const addr = [p.address1, p.address2, [p.postcode, p.city].filter(Boolean).join(" "), p.state, regionName(p.country)].filter(Boolean).join(", ");
    fill(view,
      h("div.card",
        h("div.row.between", h("h3", "Basics"), h("button.btn.small.ghost", { onclick: () => formSheet("Basics", [
          { name: "display_name", label: "Name (what your partner sees)", value: me.display_name, required: true },
          { name: "emoji", label: "Avatar emoji (optional)", value: p.emoji || "", placeholder: "e.g. 🐻" },
          { name: "gender", label: "Gender", type: "chips", value: p.gender || "", options: GENDERS },
          { name: "pronouns", label: "Pronouns (optional)", value: p.pronouns || "", placeholder: "e.g. she/her, he/him, they/them" },
          { name: "birthday", label: "Birthday", type: "date", value: p.birthday || "" },
          { name: "bio", label: "About me (optional)", type: "textarea", value: p.bio || "" },
        ], async ({ display_name, ...rest }) => { await saveProfile(rest, display_name); draw(); }) }, "Edit")),
        kv([["Name", me.display_name], ["Gender", genderLabel(p.gender)], ["Pronouns", p.pronouns], ["Birthday", p.birthday ? new Date(p.birthday + "T00:00").toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" }) : ""], ["About", p.bio]]),
        cycleSettingRow(draw)),
      h("div.card",
        h("div.row.between", h("h3", "Where you're from"), h("button.btn.small.ghost", { onclick: () => formSheet("Where you're from", [
          { name: "nationality", label: "Nationality", type: "select", value: p.nationality || "", options: regionOptions("Choose…") },
          { name: "languages", label: "Languages you speak (optional)", value: p.languages || "", placeholder: "e.g. English, 中文, Bahasa Melayu" },
          { type: "section", label: "Address (only you and your partner see it)" },
          { name: "address1", label: "Address line 1", value: p.address1 || "" },
          { name: "address2", label: "Address line 2", value: p.address2 || "" },
          { name: "city", label: "City", value: p.city || "" },
          { name: "postcode", label: "Postcode", value: p.postcode || "" },
          { name: "state", label: "State / region", value: p.state || "" },
          { name: "country", label: "Country", type: "select", value: p.country || p.nationality || "", options: regionOptions("Choose…") },
        ], async (d) => { await saveProfile(d); draw(); }) }, "Edit")),
        kv([["Nationality", regionName(p.nationality)], ["Languages", p.languages], ["Address", addr]])),
      h("div.card",
        h("div.row.between", h("h3", "Body & goals"), h("button.btn.small.ghost", { onclick: () => bodySheet(draw) }, "Edit")),
        h("p.muted", h("small", "Used for calorie, water and weight suggestions.")),
        kv([["Height", p.height ? `${p.height} cm` : ""], ["Weight", p.weight ? `${p.weight} kg` : ""], ["Goal", { lose: "Lose weight", keep: "Stay the same", gain: "Gain weight" }[p.goal || "keep"]],
          ["Calories", p.kcal ? `${p.kcal} kcal` : "Calculated"], ["Water", p.water_ml ? `${p.water_ml} ml` : "35 ml × weight"], ["Sleep", `${p.sleep ?? 8} h`]])),
      h("div.card",
        h("div.row.between", h("h3", "Health basics"), h("button.btn.small.ghost", { onclick: () => formSheet("Health basics", [
          { name: "blood_type", label: "Blood type", type: "chips", value: p.blood_type || "", options: [["", "Don't know"], ...["A+", "A−", "B+", "B−", "AB+", "AB−", "O+", "O−"].map((x) => [x, x])] },
          { name: "allergies", label: "Allergies", type: "textarea", value: p.allergies || "", placeholder: "e.g. penicillin, peanuts" },
          { name: "conditions", label: "Ongoing conditions", type: "textarea", value: p.conditions || "", placeholder: "e.g. asthma" },
          { name: "emergency", label: "Emergency contact", value: p.emergency || "", placeholder: "Name and phone" },
        ], async (d) => { await saveProfile(d); draw(); }) }, "Edit")),
        h("p.muted", h("small", "Handy at a clinic or in an emergency. Your partner can see it too.")),
        kv([["Blood type", p.blood_type], ["Allergies", p.allergies], ["Conditions", p.conditions], ["Emergency contact", p.emergency]])),
      h("div.card", h("div.row.between", h("h3", `${speciesOf(p.cat_species).icon} Your pet`), h("button.btn.small.ghost", { onclick: () => catSheet(view) }, "Change")),
        h("small.muted", `${(p.cat_name || coatOf(p.cat_species || "cat", p.cat_coat).name)} the ${speciesOf(p.cat_species).name.toLowerCase()}: your partner sees it too.`)),
    );
  };
  draw();
}

function bodySheet(after) {
  const p = store.me.profile || {};
  formSheet("Body & goals", [
    { name: "sex", label: "Body (for calorie maths)", type: "select", value: p.sex || { male: "m", female: "f" }[p.gender] || "", options: [["", "Prefer not to say"], ["f", "Female"], ["m", "Male"]] },
    { name: "age", label: "Age (blank = from your birthday)", type: "number", value: p.age ?? "" },
    { name: "height", label: "Height (cm)", type: "number", value: p.height ?? "" },
    { name: "weight", label: "Weight (kg)", type: "number", value: p.weight ?? "" },
    { name: "activity", label: "Usual activity", type: "select", value: p.activity || "1.375", options: [["1.2", "Mostly sitting"], ["1.375", "Lightly active"], ["1.55", "Active"], ["1.725", "Very active"]] },
    { name: "goal", label: "Goal", type: "select", value: p.goal || "keep", options: [["lose", "Lose weight"], ["keep", "Stay the same"], ["gain", "Gain weight"]] },
    { name: "kcal", label: "Daily calorie goal (blank = calculate)", type: "number", value: p.kcal ?? "" },
    { name: "water_ml", label: "Daily water goal (ml, blank = 35 ml × your weight)", type: "number", value: p.water_ml ?? "" },
    { name: "sleep", label: "Sleep goal (hours)", type: "number", value: p.sleep ?? 8 },
  ], async (d) => { await saveProfile(d); after?.(); });
}
// Older callers (Food, Weight…) open the body & goals form directly.
export function profileSheet() { bodySheet(() => rerender()); }

// ── sign-in & security ─────────────────────────────────────────────────────
async function accountPage(view) {
  let providers = [];
  try { providers = (await api("/api/signup", { quiet: true })).providers || []; } catch {}
  const draw = () => {
    const acc = store.account || {}, me = store.me;
    const edit = (name, label, type, value, hint) => formSheet(label, [{ name, label, type, value, placeholder: hint }], async (d) => {
      const r = await patch("/api/me", d); store.me = r.user; store.account = r.account; toast("Saved"); draw();
    });
    const line = (ic, label, value, onEdit, onRemove) => h("li", h("span", { style: { fontSize: "1.3rem" } }, ic),
      h("div.grow", h("b", label), h("br"), value ? h("small", value) : h("small.muted", "Not added")),
      onRemove && value ? h("button.btn.small.line", { onclick: onRemove }, "Remove") : null,
      h("button.btn.small.ghost", { onclick: onEdit }, value ? "Change" : "Add"));
    const linked = (key) => acc.linked?.find((x) => x.provider === key);
    fill(view,
      h("div.card", h("h3", "Ways to sign in"), h("p.muted", h("small", "Use any of these with your password.")),
        h("ul.list",
          line("✉️", acc.email ? (acc.email_verified ? "Email ✓ verified" : "Email · not verified") : "Email", acc.email, () => edit("email", "Email", "email", acc.email, "you@example.com"), async () => { await patch("/api/me", { email: "" }).then((r) => { store.account = r.account; draw(); }).catch(fail); }),
          line("👤", "Username", `@${me.username}`, () => edit("username", "Username", "text", me.username, "letters, numbers, . and _")))),
      acc.email && !acc.email_verified ? h("div.card", h("h3", "✉️ Verify your email"),
        h("p.muted", h("small", "So you can reset a forgotten password and get alerts about new sign-ins. We'll send a 6-digit code.")),
        h("button.btn.block", { onclick: verifyEmail }, `Send a code to ${acc.email}`)) : null,
      h("div.card", h("h3", "Linked accounts"),
        h("p.muted", h("small", "Sign in with one tap using an account you already have.")),
        providers.length ? h("div.stack", providers.map((pv) => linked(pv.key)
          ? h("div.row", providerIcon(pv.key), h("div.grow", h("b", pv.name), h("br"), h("small", linked(pv.key).email || "Linked")),
            h("button.btn.small.line", { onclick: async () => {
              if (!(await confirmBox(`Unlink ${pv.name}? You'll sign in with your email or username instead.`, { ok: "Unlink" }))) return;
              try { const r = await del(`/api/oauth/${pv.key}`); store.account = r.account; draw(); } catch (e) { fail(e); }
            } }, "Unlink"))
          : providerButton(pv, true)))
          : h("p.muted", h("small", "Google and Microsoft sign-in aren't switched on for this server yet. Whoever runs Meowfee can turn them on."))),
      h("div.card", h("h3", "Password"),
        h("button.btn.ghost.block", { onclick: passwordSheet }, acc.has_password === false ? "Set a password" : "Change password")),
      lockCard(view),
      sessionsCard(),
    );
  };
  draw();
}
async function verifyEmail() {
  try { await post("/api/me/email/send-code"); } catch (e) { return fail(e); }
  formSheet("Enter the code", [{ name: "code", label: `We sent a 6-digit code to ${store.account?.email}. Check spam too.`, inputmode: "numeric", required: true, placeholder: "123456" }], async (d) => {
    await post("/api/me/email/verify", { code: d.code });
    await refreshMe(); toast("Email verified ✓"); rerender();
  }, { submit: "Verify" });
}
const providerIcon = (key) => { const a = providerButton({ key, name: "" }); return a.querySelector(".prov-icon"); };

// ── partner: link, uncouple ────────────────────────────────────────────────
/** Your code to share, and a field for theirs. */
export function linkPartnerBox() {
  const mine = store.couple?.invite_code;
  const code = h("input", { type: "text", placeholder: "Their 6-letter code", maxlength: 6, autocapitalize: "characters", style: { textAlign: "center", letterSpacing: ".3em", fontWeight: 800 } });
  return h("div.stack",
    !mine ? h("div.stack", h("small.muted", "Get a code to give your partner. If this space still holds history with someone before, you'll start a fresh space (taking everything you made), so they never see it."),
      h("button.btn.ghost.block", { onclick: async () => { try { await post("/api/couple/code"); await refreshMe(); rerender(); } catch (e) { fail(e); } } }, "Get my code")) : null,
    mine ? [h("small.muted", "Your code: your partner types it in their meowfee."), h("div.code", mine),
      h("button.btn.ghost.block", { onclick: () => navigator.share?.({ text: `Link with me on meowfee: my code is ${mine}`, url: location.origin }).catch(() => {}) || navigator.clipboard?.writeText(mine).then(() => toast("Code copied")) }, "Share my code")] : null,
    h("div.or-line", h("span", "or type theirs")),
    code,
    h("button.btn.block", { onclick: async () => {
      try { await post("/api/couple/join", { code: code.value }); await refreshMe(); confetti(80); toast("💞 You're linked!", { big: true }); location.hash = "#/home"; startApp(); }
      catch (e) { fail(e); }
    } }, "Link with my partner"),
    h("small.muted", "What you added on your own comes with you. Your notes to self stay private."));
}

function partnerPage(view) {
  const p = store.partner, c = store.couple || {};
  if (!p) {
    fill(view, h("div.card", h("h3", "💞 Link a partner"),
      h("p.muted", "Everything in Meowfee works on your own. If you like, link with your partner to chat and call, see each other on the map, play live games and share plans and money."),
      linkPartnerBox()));
    return;
  }
  fill(view,
    h("div.card", h("div.row", h("div.avatar.lg.you", avatarFill(p)), h("div.grow", h("h2", p.display_name), h("small", `@${p.username}`)))),
    h("div.card", h("h3", "Us"),
      kv([["Couple name", c.name], ["Anniversary", c.anniversary]]),
      h("div.spacer"), h("button.btn.ghost.block", { onclick: coupleSheet }, "Couple name & anniversary")),
    h("div.card", h("h3", "🔒 What you share"), h("p.muted", `Choose exactly what ${p.display_name} can see.`), h("button.btn.ghost.block", { onclick: sharingSheet }, "Manage sharing")),
    h("div.card", h("h3", "Uncouple"),
      h("p.muted", h("small", "You both go back to using Meowfee on your own. Your personal trackers (sleep, water, weight, food, diary…) and private things come with you; shared history stays with the space. You can link again any time.")),
      h("button.btn.line.block", { onclick: async () => {
        if (!(await confirmBox(`Uncouple from ${p.display_name}? Live sharing stops right away.`, { ok: "Uncouple", danger: true }))) return;
        try { await post("/api/couple/leave"); await refreshMe(); stopDevice(); toast("You're on your own now. Link again any time."); location.hash = "#/home"; startApp(); } catch (e) { fail(e); }
      } }, "Uncouple")));
}

// ── appearance ─────────────────────────────────────────────────────────────
// Quick styles first (each sets several options at once), then a live preview,
// then each option on its own. Everything is saved in meowfee.theme, so it follows
// the account like the colours do.
const LOOK_PRESETS = [
  ["calm", "Calm", "Soft paper, round letters, line icons. The default.",
    { look: "calm", icons: "line", font: "auto", size: "m", density: "comfy", corners: "round", contrast: "normal", hub: "cards" }],
  ["clear", "Clear & simple", "Your phone's font, tidy lists, less decoration",
    { look: "calm", icons: "line", font: "clean", size: "m", density: "compact", corners: "soft", contrast: "normal", hub: "list" }],
  ["big", "Big & easy to read", "Larger, very clear text, stronger contrast, colour icons",
    { look: "calm", icons: "soft", font: "readable", size: "l", density: "comfy", corners: "round", contrast: "more", hub: "list" }],
  ["playful", "Playful", "Candy café, bubbly letters, colour icons",
    { look: "cafe", icons: "soft", font: "playful", size: "m", density: "comfy", corners: "round", contrast: "normal", hub: "cards" }],
];
const LOOK_FONTS = [
  ["auto", "Rounded", "Soft, round letters (the look's own)"],
  ["clean", "Clean", "Your phone's own font"],
  ["readable", "Extra clear", "Atkinson Hyperlegible: letters that are hard to mix up"],
  ["easy", "Easy reading", "Lexend: roomy letters, often easier with dyslexia"],
  ["playful", "Playful", "Fredoka: round and friendly"],
];
const fontSample = (k, look) => ({
  auto: look === "cafe" ? `"M PLUS Rounded 1c", sans-serif` : `"Zen Maru Gothic", "M PLUS Rounded 1c", sans-serif`,
  clean: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  readable: `"Atkinson Hyperlegible", sans-serif`, easy: `"Lexend", sans-serif`, playful: `"Fredoka", sans-serif`,
})[k];
const SAMPLE_ICONS = [["story", "💞"], ["budget", "💰"], ["water", "💧"], ["period", "🌸"], ["diary", "📔"], ["alarms", "⏰"]];

// Reduce motion also turns the effects off, and puts them back as they were after.
function setMotion(on) {
  const t = themeGet();
  if (on && t.motion !== "reduce") { themeSet({ motion: "reduce", fxBefore: fxGet().level }); fxSet({ level: "off" }); }
  else if (!on && t.motion === "reduce") { themeSet({ motion: "auto" }); if (t.fxBefore && t.fxBefore !== "off") fxSet({ level: t.fxBefore }); }
}

function lookPage(view) {
  const t = themeGet();
  const o = lookGet(t);
  const current = THEMES.some((x) => x[0] === t.theme) ? t.theme : THEMES[0][0];
  const again = () => lookPage(clear(view));
  const set = (p) => { themeSet(p); again(); };
  ensureCalmFonts();   // so the "Rounded" sample shows in its own font
  const swatch = ([k, l, a, b, paper]) => h("button" + (current === k ? ".on" : ""), {
    onclick: async () => { themeSet({ theme: k }); again(); patch("/api/me", { profile: { theme: k } }).catch(() => {}); },
  }, h("i.venn", h("b", { style: { background: a } }), h("b", { style: { background: b } })), h("i.paper", { style: { background: paper } }), l);
  const look = t.look === "cafe" ? "cafe" : "calm";
  const presetOn = (p) => Object.entries(p).every(([k, v]) => (k === "look" ? look : o[k]) === v);
  // a row of choices; each is a button with a title, a hint and an optional sample
  const choice = (key, k, title, hint, sample) => h("button.ap-opt" + (o[key] === k ? ".on" : ""), { "aria-pressed": String(o[key] === k), onclick: () => set({ [key]: k }) },
    sample || null, h("b", title), hint ? h("small", hint) : null);
  const chipRow = (key, list) => h("div.chips", list.map(([k, l]) =>
    h("button.chip" + (o[key] === k ? ".on" : ""), { "aria-pressed": String(o[key] === k), onclick: () => set({ [key]: k }) }, l)));
  const toggle = (on, title, sub, change, disabled = false) => {
    const i = h("input", { type: "checkbox", checked: on, disabled, "aria-label": title });
    i.addEventListener("change", () => { change(i.checked); again(); });
    return h("li", h("div.grow", h("b", title), h("br"), h("small.muted", sub)), h("label.switch", i, h("span")));
  };
  const systemReduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  fill(view,
    h("div.card", h("h3", "Language"),
      h("div.chips.no-i18n", LANGS.map(([k, l]) => h("button.chip" + (lang() === k ? ".on" : ""), { onclick: () => lang() !== k && setLang(k) }, l))),
      h("small.muted", "Every screen, menu and button. Things people write (messages, notes, names) stay as written.")),
    h("div.card", h("h3", "Quick styles"), h("p.muted", h("small", "One tap sets the look, icons, font and layout together. You can still change each one below.")),
      h("div.ap-presets", LOOK_PRESETS.map(([k, name, desc, p]) => h("button.ap-preset" + (presetOn(p) ? ".on" : ""), {
        "aria-pressed": String(presetOn(p)),
        onclick: () => { themeSet(p); if (k === "calm") setMotion(false); again(); },
      }, h("span.ap-dots", SAMPLE_ICONS.slice(0, 3).map(([ik, em]) => toolIcon(ik, em, { style: p.icons }))),
        h("b", { style: { fontFamily: fontSample(p.font, p.look) } }, name), h("small", desc))))),
    h("div.card", h("h3", "Preview"),
      h("div.ap-preview",
        h("div.ap-icons", SAMPLE_ICONS.map(([ik, em]) => toolIcon(ik, em))),
        h("h3", "Today"),
        h("p", "This is how text looks across Meowfee. Pick what feels easy on your eyes."),
        h("div.ap-row", h("button.btn.small", { type: "button" }, "Button"), h("span.chip.on", "Chosen"), h("span.chip", "Not chosen")))),
    h("div.card", h("h3", "Icons"),
      h("div.ap-opts.three",
        choice("icons", "line", "Line", "Simple drawings in your theme colour", h("span.ap-sample", SAMPLE_ICONS.slice(0, 3).map(([ik, em]) => toolIcon(ik, em, { style: "line" })))),
        choice("icons", "soft", "Soft colour", "The drawings on pastel tiles", h("span.ap-sample", SAMPLE_ICONS.slice(0, 3).map(([ik, em]) => toolIcon(ik, em, { style: "soft" })))),
        choice("icons", "emoji", "Classic emoji", "The original emoji", h("span.ap-sample", SAMPLE_ICONS.slice(0, 3).map(([ik, em]) => toolIcon(ik, em, { style: "emoji" })))))),
    h("div.card", h("h3", "Text"),
      h("div.theme-group", "Font"),
      h("div.ap-opts", LOOK_FONTS.map(([k, name, hint]) => choice("font", k, name, hint, h("span.ap-font.no-i18n", { style: { fontFamily: fontSample(k, look) } }, "Aa 123")))),
      h("div.theme-group", "Text size"),
      h("div.ap-opts.four", [["s", "Small", .85], ["m", "Default", 1], ["l", "Large", 1.2], ["xl", "Extra large", 1.4]].map(([k, name, z]) =>
        choice("size", k, name, null, h("span.ap-a.no-i18n", { style: { fontSize: `${z * 1.2}rem` } }, "A"))))),
    h("div.card", h("h3", "Layout"),
      h("div.theme-group", "Spacing"), chipRow("density", [["comfy", "Comfortable"], ["compact", "Compact"]]),
      h("div.theme-group", "Corners"), chipRow("corners", [["round", "Round"], ["soft", "Soft"], ["sharp", "Sharp"]]),
      h("div.theme-group", "Life tools"), chipRow("hub", [["cards", "Cards"], ["list", "List"]]),
      h("ul.list.ap-switches",
        toggle(o.motion === "reduce" || systemReduced, "Reduce motion",
          systemReduced ? "Your phone asks apps to reduce motion, so Meowfee does too." : "Fewer animations and no moving effects.", (on) => setMotion(on), systemReduced),
        toggle(o.contrast === "more", "Stronger contrast", "Darker grey text and clearer lines.", (on) => themeSet({ contrast: on ? "more" : "normal" })))),
    h("div.card", h("h3", "Look and colours"),
      h("div.look-pick", [["calm", "Calm notebook", "Soft paper, quiet colours, a little smaller"], ["cafe", "Candy café", "Glossy buttons, gingham, big and bubbly"]]
        .map(([k, name, desc]) => h("button" + (look === k ? ".on" : ""), { onclick: () => { themeSet({ look: k }); again(); } }, h("b", name), h("small", desc)))),
      h("div.spacer"),
      h("div.theme-group", "Pastel"), h("div.theme-swatches", THEMES.filter((x) => x[5] === "pastel").map(swatch)),
      h("div.theme-group", "Café"), h("div.theme-swatches", THEMES.filter((x) => x[5] === "cafe").map(swatch)),
      h("div.spacer"),
      h("div.chips", [["auto", "🌓 Auto"], ["light", "☀️ Light"], ["dark", "🌙 Dark"]].map(([k, l]) =>
        h("button.chip" + ((t.mode || "light") === k ? ".on" : ""), { onclick: () => { themeSet({ mode: k }); again(); } }, l))),
      h("div.theme-group", "Background"), backgroundRow(view, again)),
    effectsCard(view, again),
    homeCard(view),
    h("div.card", h("h3", "💱 Money"),
      h("label.field", h("span", "Currency"), (() => {
        const sel = h("select", ["USD", "EUR", "GBP", "MYR", "SGD", "IDR", "PHP", "THB", "JPY", "KRW", "CNY", "HKD", "TWD", "AUD", "INR", "VND", "CAD"].map((c) =>
          h("option", { selected: defaultCurrency() === c }, c)));
        sel.addEventListener("change", () => { try { localStorage.setItem("meowfee.currency", sel.value); } catch {} toast("Currency set"); });
        return sel;
      })())),
  );
}

// ── sound & notifications ──────────────────────────────────────────────────
function soundPage(view) {
  const notifState = !("Notification" in window) ? "Not supported on this browser" : Notification.permission;
  fill(view,
    h("div.card", h("h3", "🔔 Notifications"), h("p.muted", `Status: ${notifState}. Messages, calls, reminders, alarms and medicine times arrive even when Meowfee is closed.`),
      "Notification" in window && Notification.permission !== "granted"
        ? h("button.btn.ghost.block", { onclick: () => Notification.requestPermission().then(() => soundPage(clear(view))) }, "Turn on notifications") : null),
    soundCard(),
    devicesCard());
}

// ── admin (role = admin): accounts and numbers, never anyone's content ─────
async function adminPage(view) {
  if (store.account?.role !== "admin") { fill(view, h("p.muted", "Admins only.")); return; }
  const list = h("ul.list");
  const q = h("input", { type: "search", placeholder: "Search username, name or email" });
  const load = async () => {
    try {
      const rows = await api(`/api/admin/users?q=${encodeURIComponent(q.value)}`);
      list.replaceChildren(...rows.map((u) => h("li",
        h("div.grow", h("b", `${u.display_name} `), h("small.muted", `@${u.username}${u.role === "admin" ? " · admin" : ""}${u.disabled ? " · suspended" : ""}`), h("br"),
          h("small.muted", `${u.email || "no email"} · joined ${new Date(u.created_at * 1000).toLocaleDateString()} · ${u.last_seen ? `seen ${ago(u.last_seen)}` : "never signed in"}`)),
        u.role === "admin" ? null : h("button.btn.small" + (u.disabled ? ".ghost" : ".line"), { onclick: async () => {
          const reason = u.disabled ? "" : prompt(`Suspend @${u.username}? They're signed out everywhere and can't sign in. Reason (kept in the server log):`, "");
          if (reason === null) return;
          try { await post(`/api/admin/users/${u.id}/suspend`, { suspended: !u.disabled, reason }); toast(u.disabled ? "Restored" : "Suspended"); load(); } catch (e) { fail(e); }
        } }, u.disabled ? "Restore" : "Suspend"))));
    } catch (e) { list.replaceChildren(h("li", h("small.muted", e.message))); }
  };
  q.addEventListener("input", () => { clearTimeout(q.t); q.t = setTimeout(load, 300); });
  let ov = {};
  try { ov = await api("/api/admin/overview"); } catch (e) { fail(e); }
  const stat = (n, l) => h("div.map-stat", h("b", String(n ?? "—")), h("small", l));
  fill(view,
    h("div.card", h("h3", "This server"),
      h("div.map-stats", stat(ov.users, "accounts"), stat(ov.active_7d, "active this week"), stat(ov.couples, "spaces"), stat(ov.suspended, "suspended")),
      h("div.map-stats", stat(ov.messages, "messages"), stat(ov.items, "entries"), stat(`${ov.media_mb ?? 0} MB`, "photos & files")),
      h("small.muted", "Sign-ups, last 14 days: " + (ov.signups || []).map((d) => d.signups).join(" · "))),
    h("div.card", h("h3", "Accounts"), h("p.muted", h("small", "You can see accounts and suspend misuse. You can't see anyone's messages, photos, notes or location.")), q, list));
  load();
}

// ── privacy & data ─────────────────────────────────────────────────────────
function privacyPage(view) {
  fill(view,
    store.partner ? h("div.card", h("h3", "🔒 Sharing"), h("p.muted", "Choose exactly what your partner can see."), h("button.btn.ghost.block", { onclick: sharingSheet }, "Manage sharing")) : null,
    h("div.card", h("h3", "📍 Location history"),
      h("label.field", h("span", "Keep my location history for"),
        (() => {
          const sel = h("select", [0, 1, 3, 7, 14, 30, 90].map((d) => h("option", { value: d, selected: store.sharing.history_days === d }, d ? `${d} day${d > 1 ? "s" : ""}` : "Don't keep history")));
          sel.addEventListener("change", () => saveSharing({ history_days: Number(sel.value) }).then(() => toast("Saved")).catch(fail));
          return sel;
        })())),
    h("div.card", h("h3", "Your data"),
      h("div.stack",
        h("a.btn.ghost.block", { href: "/api/export", download: "meowfee-export.json" }, "Download my data"),
        h("div.row", { style: { justifyContent: "center", gap: "6px 14px", flexWrap: "wrap" } }, h("a", { href: "/privacy", target: "_blank" }, "Privacy policy"), h("a", { href: "/terms", target: "_blank" }, "Terms of use"), h("a", { href: "/privasi", target: "_blank", lang: "ms" }, "Dasar privasi"), h("a", { href: "/terma", target: "_blank", lang: "ms" }, "Terma penggunaan")),
        h("button.btn.danger.block", { onclick: async () => { if (await confirmBox("Delete your account and everything you've added? This can't be undone.", { ok: "Delete forever", danger: true })) { try { await api("/api/me", { method: "DELETE" }); disconnect(); stopDevice(); authScreen("register"); } catch (e) { fail(e); } } } }, "Delete account"))));
}

export function coupleSheet() {
  const c = store.couple || {};
  formSheet("Us", [
    { name: "name", label: "Couple name", value: c.name || "", placeholder: "e.g. Bean & Bun" },
    { name: "anniversary", label: "Anniversary (the day you got together)", type: "date", value: c.anniversary || "" },
  ], async (d) => { const r = await patch("/api/couple", d); store.couple = r.couple; rerender(); });
}

export function passwordSheet() {
  const has = store.account?.has_password !== false;
  formSheet(has ? "Change password" : "Set a password", [
    has ? { name: "old_password", label: "Current password", type: "password", required: true } : null,
    { name: "password", label: "New password (8+)", type: "password", required: true },
  ].filter(Boolean), async (d) => { const r = await patch("/api/me", d); store.account = r.account; toast(has ? "Password changed" : "Password set"); });
}

function effectsCard(view) {
  const fx = fxGet();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const levels = [["full", "✨ Full café"], ["gentle", "🌸 Gentle"], ["off", "🍃 Still"]];
  const cats = h("input", { type: "checkbox", checked: fx.cats });
  cats.addEventListener("change", () => { fxSet({ cats: cats.checked }); cats.checked ? startCats() : stopCats(); });
  return h("div.card", h("h3", "✨ Effects"),
    reduced ? h("p.muted", "Your phone asks apps to reduce motion, so effects are off.") : h("div.chips", levels.map(([k, l]) =>
      h("button.chip" + (fx.level === k ? ".on" : ""), { onclick: () => { fxSet({ level: k }); if (k === "full") confetti(60); rerender(); } }, l))),
    h("small", "Full adds the 3D café, drifting petals and a sparkle trail (uses more battery). Gentle keeps tap effects and the pets, and is the smoothest. Still turns motion off."),
    h("ul.list", { style: { marginTop: "8px" } }, h("li",
      h("span", { style: { fontSize: "1.5rem" } }, "🐈"),
      h("div.grow", h("b", "Pets on screen"), h("br"), h("small", "Drag to carry, flick to throw, tap to pet, hold for commands")),
      h("label.switch", cats, h("span"))),
    h("li",
      h("span", { style: { fontSize: "1.5rem" } }, "🎀"),
      h("div.grow", h("b", "Your pet"), h("br"),
        h("small", `${store.me.profile?.cat_name || coatOf(store.me.profile?.cat_species || "cat", store.me.profile?.cat_coat).name}: animal, look, accessory and outfit. Double-tap your pet for a treat.`)),
      h("button.btn.ghost", { onclick: () => catSheet(view) }, "Change"))));
}

// Sound effects and ambient music (made live in the browser; saved on this device).
function soundCard() {
  const p = soundPrefs();
  const sw = (key, on, after) => { const i = h("input", { type: "checkbox", checked: on }); i.addEventListener("change", () => { setSound({ [key]: i.checked }); after?.(i.checked); }); return h("label.switch", i, h("span")); };
  // one slider per channel; each saves to your account and is heard right away
  const slider = (key, label, max, hear) => {
    const v = soundPrefs()[key];
    const out = h("small.vol-pct", `${Math.round(v * 100)}%`);
    const r = h("input", { type: "range", min: 0, max, step: 0.05, value: v, "aria-label": label });
    r.addEventListener("input", () => { setSound({ [key]: Number(r.value) }); out.textContent = `${Math.round(r.value * 100)}%`; });
    r.addEventListener("change", () => hear?.());
    return h("label.field.vol-row", h("span", label), h("div.row", r, out));
  };
  let preview = null;
  const tryTone = (k) => { preview?.(); preview = ringTone(k, { ramp: false, seconds: 2.6 }); setTimeout(() => { preview?.(); preview = null; }, 3000); };
  const toneChips = (key, list) => { const box = h("div.chips"); const draw = () => box.replaceChildren(...list.map(([k, l]) => h("button.chip" + ((soundPrefs()[key] || list[0][0]) === k ? ".on" : ""), { onclick: () => { setSound({ [key]: k }); if (k !== "none") tryTone(k); draw(); } }, l))); draw(); return box; };
  return h("div.card", h("h3", "🎵 Sound"),
    h("ul.list",
      h("li", h("span", { style: { fontSize: "1.4rem" } }, "🔔"), h("div.grow", h("b", "Sound effects"), h("br"), h("small", "Taps, messages, sending, celebrations")), sw("effects", p.effects, (on) => on && play("success"))),
      h("li", h("span", { style: { fontSize: "1.4rem" } }, "🐾"), h("div.grow", h("b", "Pet sounds"), h("br"), h("small", "Meows, barks, purrs and squeaks")), sw("pets", p.pets !== false)),
      h("li", h("span", { style: { fontSize: "1.4rem" } }, "🎶"), h("div.grow", h("b", "Music"), h("br"), h("small", "Background music while Meowfee is open: pick a style below")), sw("music", p.music))),
    h("div.theme-group", "Volume"),
    slider("volume", "🔊 Overall", 1, () => play("receive")),
    slider("fx_vol", "🔔 Effects", 1, () => play("success")),
    slider("pet_vol", "🐾 Pets", 1, () => petVoice(store.me.profile?.cat_species || "cat", "meow")),
    slider("music_vol", "🎶 Music", 1),
    slider("ring_vol", "📞 Ringtones & alarms", 1, () => tryTone(soundPrefs().ringtone || "phone")),
    slider("call_vol", "🗣️ Call voice (your partner's voice in calls)", 3),
    h("small.muted", "Call voice can go above 100% to boost a quiet call. You can also change it during a call."),
    h("div.theme-group", "Ringtone (incoming calls)"), toneChips("ringtone", [...RINGTONES, ...mySoundChoices()]),
    h("div.theme-group", "While calling (before they answer)"), toneChips("ringback", [...RINGBACKS, ...mySoundChoices()]),
    mySoundsCard(),
    h("div.theme-group", "Chat media (videos, voice notes, YouTube & Spotify links)"),
    h("ul.list",
      mediaSwitch("keep", "📌 Keep playing when I leave the chat", "Until it ends, in a little player you can control anywhere"),
      mediaSwitch("loop", "🔁 Loop", "Play videos, voice notes and songs again and again")),
    h("small.muted", "Background music pauses by itself while anything else is playing."),
    packPicker(),
    musicPicker());
}
function mediaSwitch(key, label, sub) {
  const i = h("input", { type: "checkbox", checked: !!mediaPrefs()[key] });
  i.addEventListener("change", () => setMediaPrefs({ [key]: i.checked }));
  return h("li", h("div.grow", h("b", label), h("br"), h("small.muted", sub)), h("label.switch", i, h("span")));
}
// ── your own sounds ──────────────────────────────────────────────────────────
const mySounds = () => (store.items.sound || []).filter((x) => x.user_id === store.me.id);
const mySoundChoices = () => mySounds().map((x) => [`custom:${x.file}`, `🎵 ${x.name}`]);
export function syncMyMusic() { setMyMusic(mySounds().filter((x) => x.in_music).map((x) => x.file)); }
function mySoundsCard() {
  const box = h("div.my-sounds");
  const input = h("input", { type: "file", accept: "audio/*", multiple: true, style: { display: "none" } });
  let preview = null;
  const draw = () => {
    const list = mySounds(), fx = soundPrefs().custom_fx || {};
    const useMenu = (x) => sheet(`Use “${x.name}” as…`, (close) => {
      const k = `custom:${x.file}`;
      const opt = (label, on, fn) => h("li", { style: { cursor: "pointer" }, onclick: async () => { await fn(); close(); draw(); toast("Saved"); } },
        h("span.grow", label), on ? h("b", "✓") : null);
      return h("ul.list",
        opt("📞 Ringtone", soundPrefs().ringtone === k, () => setSound({ ringtone: k })),
        opt("⏳ While calling", soundPrefs().ringback === k, () => setSound({ ringback: k })),
        opt(x.in_music ? "🎵 Remove from My music" : "🎵 Add to My music", x.in_music, async () => { await saveItem("sound", x.id, { in_music: !x.in_music }); syncMyMusic(); }),
        ...FX_EVENTS.map(([e, l]) => opt(`🔔 ${l}`, fx[e] === k, () => setSound({ custom_fx: { ...fx, [e]: fx[e] === k ? undefined : k } }))),
        h("li", h("small.muted", "Alarms: pick it as the alarm sound when you edit an alarm.")));
    });
    box.replaceChildren(
      h("div.theme-group", "My sounds"),
      list.length ? h("ul.list", list.map((x) => h("li",
        h("button.md-btn", { "aria-label": "Play", onclick: () => { preview?.(); preview = anyRingTone(`custom:${x.file}`, { ramp: false }); setTimeout(() => { preview?.(); preview = null; }, 8000); } }, "▶"),
        h("div.grow", h("b", x.name), h("br"), h("small.muted", [x.in_music ? "in My music" : null, soundPrefs().ringtone === `custom:${x.file}` ? "ringtone" : null,
          ...Object.entries(fx).filter(([, v]) => v === `custom:${x.file}`).map(([e]) => FX_EVENTS.find((f) => f[0] === e)?.[1])].filter(Boolean).join(" · ") || "not used yet")),
        h("button.btn.small.ghost", { onclick: () => useMenu(x) }, "Use as…"),
        h("button.icon-btn", { "aria-label": "Remove", onclick: async () => { if (await confirmBox(`Remove ${x.name}?`)) { await removeItem("sound", x.id).catch(fail); syncMyMusic(); draw(); } } }, "🗑")))) :
        h("p.muted", h("small", "Add your own audio (MP3, M4A, OGG, WAV, up to 25 MB) to use as a ringtone, alarm, background music or sound effect. Only you can hear them.")),
      h("button.btn.ghost.block", { onclick: () => input.click() }, "➕ Add audio files"));
  };
  input.addEventListener("change", async () => {
    for (const f of input.files) {
      try {
        toast(`Uploading ${f.name}…`);
        const up = await uploadChatFile(f, f.name, null, { private: true });
        await addItem("sound", { name: f.name.replace(/\.[^.]+$/, "").slice(0, 80), file: up.file, in_music: false });
      } catch (e) { fail(e); }
    }
    input.value = ""; syncMyMusic(); draw(); toast("Added. Tap “Use as…” to choose where it plays.");
  });
  loadItems("sound").then(draw).catch(() => draw());
  return h("div", box, input);
}

function packPicker() {
  const box = h("div.music-pick");
  const draw = () => box.replaceChildren(h("div.theme-group", "Sound effects style"), h("div.chips", SOUND_PACKS.map(([k, l]) => h("button.chip" + ((soundPrefs().pack || "chimes") === k ? ".on" : ""), {
    onclick: () => { setSound({ pack: k, effects: true }); previewPack(k); draw(); },
  }, l))));
  draw();
  return box;
}

// Music styles, grouped by genre; tapping one plays it (and turns music on).
function musicPicker() {
  const box = h("div.music-pick");
  const draw = () => {
    const cur = soundPrefs().style || "lofi";
    const groups = [...new Set(MUSIC_STYLES.map((x) => x.g))];
    box.replaceChildren(h("div.theme-group", "Music style"), ...groups.flatMap((g) => [
      h("small.muted.music-g", g),
      h("div.chips", MUSIC_STYLES.filter((x) => x.g === g).map((x) => h("button.chip" + (cur === x.k ? ".on" : ""), {
        onclick: () => { if (!soundPrefs().music) setSound({ music: true }); setMusicStyle(x.k); draw(); toast(`Playing ${x.n.replace(/^\S+\s/, "")}`); },
      }, x.n))),
    ]));
  };
  draw();
  return box;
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
    rerender();
  } catch (e) { fail(e); }
}

function backgroundRow(view) {
  const p = store.me.profile || {};
  const dim = h("input", { type: "range", min: 0.1, max: 0.9, step: 0.05, value: p.wall_dim ?? 0.55, "aria-label": "Photo dimming" });
  dim.addEventListener("input", () => { store.me.profile = { ...p, wall_dim: Number(dim.value) }; applyWallpaper(); });
  dim.addEventListener("change", () => patch("/api/me", { profile: { wall_dim: Number(dim.value) } }).catch(fail));
  return h("div.stack",
    h("div.chips",
      h("button.chip" + (p.wallpaper ? "" : ".on"), { onclick: async () => { if (p.wallpaper) { await removePicture("wallpaper").catch(fail); applyWallpaper(); rerender(); } } }, "📓 Dot paper"),
      h("button.chip" + (p.wallpaper ? ".on" : ""), { onclick: () => changePicture("wallpaper", view) }, p.wallpaper ? "🖼️ Change photo" : "🖼️ My photo")),
    p.wallpaper ? h("label.field", h("span", "Dim the photo so text stays easy to read"), dim) : h("small", "Use one of your photos behind everything. Only you see it."));
}

// Your pet: animal, look, accessory, outfit and name, with a live preview.
export function catSheet(view) {
  const p = store.me.profile || {};
  const st = { species: SPECIES[p.cat_species] ? p.cat_species : "cat", coat: p.cat_coat || "", acc: p.cat_acc || "none", outfit: p.cat_outfit || "none", name: p.cat_name || "" };
  if (!speciesOf(st.species).coats[st.coat]) st.coat = firstCoat(st.species);
  sheet("Your pet 🐾", (close) => {
    const body = h("div.stack.pet-maker");
    const name = h("input", { type: "text", maxlength: 20, placeholder: "Name" }); name.addEventListener("input", () => (st.name = name.value));
    const draw = () => {
      const preview = h("div.pet-preview"); preview.innerHTML = petSVG(st.species, st.coat, st.acc, st.outfit);
      name.placeholder = coatOf(st.species, st.coat).name; name.value = st.name;
      const chips = (opts, get, set, cls = "") => h("div.chips" + cls, opts.map(([k, l]) => h("button.chip" + (get() === k ? ".on" : ""), { type: "button", onclick: () => { set(k); draw(); } }, l)));
      const coatChip = ([k, c]) => { const b = h("button.coat-chip" + (st.coat === k ? ".on" : ""), { type: "button", title: c.name, onclick: () => { st.coat = k; draw(); } }); b.innerHTML = petSVG(st.species, k, "none", "none") + `<small>${c.name}</small>`; return b; };
      body.replaceChildren(
        preview,
        h("label.field", h("span", "Name"), name),
        h("div.field", h("span", "Animal"), chips(Object.entries(SPECIES).map(([k, x]) => [k, `${x.icon} ${x.name}`]), () => st.species, (k) => { st.species = k; st.coat = firstCoat(k); petVoice(k, "meow"); })),
        h("div.field", h("span", "Look"), h("div.coat-grid", Object.entries(speciesOf(st.species).coats).map(coatChip))),
        h("div.field", h("span", "Accessory"), chips(Object.entries(ACCESSORIES), () => st.acc, (k) => (st.acc = k))),
        h("div.field", h("span", "Outfit"), chips(Object.entries(OUTFITS), () => st.outfit, (k) => (st.outfit = k))),
        h("small.muted", "Accessories and outfits use your theme's colours. Your partner sees your pet too."),
        h("div.grid2",
          h("button.btn.ghost", { type: "button", onclick: () => petVoice(st.species, ["meow", "trill", "purr", "mrrow"][Math.floor(Math.random() * 4)]) }, "🔊 Hear it"),
          h("button.btn", { type: "button", onclick: async () => {
            try {
              const r = await patch("/api/me", { profile: { cat_species: st.species, cat_coat: st.coat, cat_acc: st.acc, cat_outfit: st.outfit, cat_name: st.name.trim() } });
              store.me = r.user; startCats(); close(); toast(`Say hi to ${st.name.trim() || coatOf(st.species, st.coat).name}!`); if (view) rerender();
            } catch (e) { fail(e); }
          } }, "Save")));
    };
    draw();
    return body;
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
    h("p.muted", "Ask for a PIN when Meowfee opens or comes back from the background, so someone borrowing this phone can't peek. It applies to this device only."),
    on ? h("div.stack",
      h("label.field", h("span", "Lock"), afterSel),
      h("div.grid2",
        h("button.btn.ghost", { onclick: async () => { const a = await askPin("New PIN"); const b = await askPin("Type it again"); if (a !== b) return toast("The PINs didn't match"); await setPin(a, lockAfter()); toast("PIN changed"); } }, "Change PIN"),
        h("button.btn.line", { onclick: async () => { if (await confirmBox("Turn off the app lock on this device?", { ok: "Turn off" })) { clearPin(); rerender(); } } }, "Turn off")))
      : h("button.btn.ghost.block", { onclick: async () => {
        const a = await askPin("Choose a 4-digit PIN"); const b = await askPin("Type it again");
        if (a !== b) return toast("The PINs didn't match. Try again.");
        await setPin(a, 60); toast("App lock is on 🔐"); rerender();
      } }, "Turn on app lock"));
}

// ── home layout ────────────────────────────────────────────────────────────
function homeCard(view) {
  const hidden = homeHidden();
  return h("div.card", h("h3", "🏠 Home screen"), h("p.muted", simpleMode() ? "Choose what shows on Home. Simple mode keeps it short: turn it off in Settings for more." : "Choose what shows on Home."),
    h("ul.list", homeSections().map(([k, label]) => {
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

function sessionsCard() {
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
