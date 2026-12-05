// life/outfit — what to wear, properly: the day's weather hour by hour, your
// occasion and style, a full outfit (top, bottom or dress, layer, shoes,
// accessories, extras) with the reason for each piece, colours that go together,
// fabric advice, and your own wardrobe so it suggests what you actually own.
import { h, store, toast, fail, formSheet, confirmBox, dayKey, fromKey, dateLabel } from "../core.js";
import { myWeather } from "./daily.js";
import { toolPage, sectionKey, keep, card, list, row, empty, fab, button, glyph, kicon } from "../ui/kit.js";
import { addItem, loadItems, removeItem, saveItem } from "../ui/items.js";

// Today (the suggestion) · Wardrobe (what you own) · History (what you wore). See ui/kit.js.
const SECTIONS = [
  { key: "today", label: "Today", icon: "outfit", cat: "day" },
  { key: "wardrobe", label: "Wardrobe", icon: "grid", cat: "day" },
  { key: "history", label: "History", icon: "calendar", cat: "day" },
];

export const OCCASIONS = [
  ["casual", "Casual"], ["work", "Work"], ["date", "Date"], ["workout", "Workout"], ["formal", "Formal"], ["home", "Home"],
  ["travel", "Travel"], ["outdoor", "Outdoors"], ["beach", "Beach"], ["kenduri", "Wedding / kenduri"], ["prayer", "Prayer / temple"],
  ["interview", "Interview"], ["party", "Party"],
];
const VIBES = [["minimal", "Minimal"], ["smart", "Smart casual"], ["street", "Streetwear"], ["sporty", "Sporty"], ["cute", "Cute / pastel"], ["classic", "Classic"]];
const FITS = [["men", "Menswear"], ["women", "Womenswear"], ["any", "Either / mix"]];
const CATS = [["top", "Top"], ["bottom", "Bottom"], ["dress", "Dress"], ["layer", "Layer"], ["shoes", "Shoes"], ["accessory", "Accessory"]];
const SLOT_ICON = { top: "👕", bottom: "👖", dress: "👗", layer: "🧥", shoes: "👟", accessory: "🧢", extra: "🎒" };

// Palettes per vibe: name + 4 colours that go together.
const PALETTES = {
  minimal: [["Monochrome", ["#1f1f1f", "#7a7a7a", "#d9d9d9", "#ffffff"]], ["Oat & navy", ["#e8dcc8", "#c7b299", "#2c3e5c", "#f7f4ee"]]],
  smart: [["Navy & tan", ["#24324a", "#c19a6b", "#f2efe9", "#6b7b8c"]], ["Olive & cream", ["#5a6142", "#efe6d2", "#8b6f47", "#2f2f2f"]]],
  street: [["Black & neon", ["#121212", "#3b3b3b", "#c6ff00", "#f5f5f5"]], ["Washed earth", ["#7d6b57", "#3e4a3d", "#d8cbb5", "#202020"]]],
  sporty: [["Fresh", ["#0f4c81", "#ffffff", "#ff6f61", "#9fb4c7"]], ["Mono sport", ["#1e1e1e", "#e6e6e6", "#4caf50", "#8a8a8a"]]],
  cute: [["Pastel", ["#f7c6d0", "#c9e4de", "#fdf1c7", "#d7c9f2"]], ["Strawberry milk", ["#f4a6b7", "#fff4f0", "#e8d5c4", "#9b6b7d"]]],
  classic: [["Camel & white", ["#c8a27a", "#ffffff", "#3b2f2f", "#8c8c8c"]], ["Burgundy & grey", ["#6d2735", "#bfbfbf", "#2b2b2b", "#f2f2f2"]]],
};

// What to wear, by occasion and temperature band; each choice has a reason.
// [name, why, menswear?, womenswear?] (undefined = both)
const R = (name, why, m = true, w = true) => ({ name, why, m, w });
const LIB = {
  top: {
    hot: [R("Linen shirt", "Linen breathes best in heat and humidity"), R("Cotton tee", "Light cotton soaks up sweat"), R("Camisole / sleeveless blouse", "Keeps you cool", false), R("Short-sleeve polo", "Cool but still neat")],
    warm: [R("Oxford shirt", "Smart, works rolled up"), R("Fitted tee", "Easy and clean"), R("Blouse", "Polished and light", false), R("Knit polo", "Smart casual sweet spot")],
    cool: [R("Long-sleeve tee", "A little warmth without bulk"), R("Fine-knit sweater", "Warm, still smart"), R("Flannel shirt", "Cosy and layered")],
  },
  bottom: {
    hot: [R("Linen shorts", "Airy for the heat"), R("Light chinos", "Smart, breathable"), R("Flowy midi skirt", "Lets air move", false), R("Culottes", "Cool and covered")],
    warm: [R("Chinos", "Goes with almost anything"), R("Dark jeans", "Dress up or down"), R("Pleated skirt", "Neat and comfy", false), R("Wide-leg trousers", "Comfortable, elegant")],
    cool: [R("Dark jeans", "Warmer denim"), R("Wool-blend trousers", "Warm and sharp"), R("Corduroy pants", "Soft and warm")],
  },
  dress: { hot: [R("Cotton sundress", "One piece, breezy", false)], warm: [R("Wrap dress", "Flattering and easy", false)], cool: [R("Knit dress + tights", "Warm in one go", false)] },
  layer: {
    hot: [R("Light overshirt", "For cold aircon indoors")], warm: [R("Light cardigan", "For air-conditioned rooms"), R("Unlined blazer", "Instant smart")],
    cool: [R("Denim jacket", "Easy warm layer"), R("Bomber jacket", "Warm, casual"), R("Trench coat", "Wind and drizzle proof")],
  },
  shoes: {
    any: [R("White sneakers", "Go with everything"), R("Loafers", "Smart without effort"), R("Sandals", "Best in the heat"), R("Ankle boots", "Smart, good in rain"), R("Ballet flats", "Comfortable and neat", false), R("Block heels", "Dressy but walkable", false)],
  },
  accessory: { any: [R("Watch", "Finishes the look"), R("Tote bag", "Fits the day's things"), R("Simple necklace", "A little detail"), R("Cap", "Sun on your face"), R("Belt matching your shoes", "Ties it together")] },
};
// Occasion overrides: the whole outfit for some, or a nudge for others.
const OCC = {
  workout: { top: [R("Dri-fit tee", "Wicks sweat"), R("Sports bra + tank", "Support and airflow", false)], bottom: [R("Running shorts", "Free movement"), R("Leggings", "Support, no chafing")], shoes: [R("Running shoes", "Cushion and grip")], layer: [], accessory: [R("Water bottle", "Stay hydrated"), R("Sweat towel", "For the gym")] },
  home: { top: [R("Comfy tee", "Soft and loose")], bottom: [R("Lounge pants", "Pure comfort"), R("Shorts", "Cool at home")], shoes: [R("Slippers", "Cosy")], layer: [R("Oversized hoodie", "If the fan is on high")], accessory: [] },
  beach: { top: [R("Loose linen shirt", "Sun cover that breathes"), R("Swimsuit + cover-up", "Ready for the water", false)], bottom: [R("Swim shorts", "Into the sea and out")], shoes: [R("Flip-flops", "Sand-friendly")], layer: [], accessory: [R("Sunglasses", "Glare off the water"), R("Wide-brim hat", "Shade for your face"), R("Reef-safe sunscreen", "Reapply every 2 h")] },
  formal: { top: [R("Crisp dress shirt", "Sharp and proper"), R("Silk blouse", "Elegant", false)], bottom: [R("Tailored trousers", "Clean lines"), R("Pencil skirt", "Classic formal", false)], dress: [R("Elegant midi dress", "One-piece formal", false)], layer: [R("Suit jacket / blazer", "Formal must-have")], shoes: [R("Leather shoes", "Polished"), R("Heels", "Dressy", false)], accessory: [R("Watch", "Classic"), R("Tie or pocket square", "A formal finish", true, false), R("Small clutch", "Holds the essentials", false)] },
  interview: { top: [R("Pressed shirt", "Looks prepared"), R("Plain blouse", "Professional", false)], bottom: [R("Tailored trousers", "Neat and safe"), R("Knee-length skirt", "Professional", false)], layer: [R("Blazer", "Confident and smart")], shoes: [R("Polished leather shoes", "Details get noticed"), R("Closed-toe flats or low heels", "Professional and comfy", false)], accessory: [R("Folder with your CV", "Be ready"), R("Simple watch", "Punctual vibe")] },
  kenduri: { top: [R("Baju Melayu / batik shirt", "Festive and respectful"), R("Baju kurung / kebaya", "Festive and graceful", false)], bottom: [R("Matching trousers / sampin", "Completes the set"), R("Matching kain", "Completes the set", false)], layer: [], shoes: [R("Smart slip-ons", "Easy to take off at the door")], accessory: [R("Songkok", "Traditional finish", true, false), R("Tudung / shawl to match", "Ties the colours together", false), R("Gift envelope", "Don't forget the duit salam")] },
  prayer: { top: [R("Loose long-sleeve top", "Modest and comfortable")], bottom: [R("Long loose trousers / long skirt", "Covers to the ankles")], layer: [], shoes: [R("Slip-on shoes", "Easy at the entrance")], accessory: [R("Scarf / shawl", "To cover if needed")] },
  outdoor: { top: [R("Quick-dry tee", "Dries fast if it rains or you sweat")], bottom: [R("Hiking pants", "Protects from plants and bugs")], layer: [R("Packable rain jacket", "Weather changes fast up there")], shoes: [R("Trail shoes", "Grip on mud and rocks")], accessory: [R("Insect repellent", "Mosquitoes and leeches"), R("Cap", "Sun protection"), R("Water bottle", "Stay hydrated")] },
  travel: { top: [R("Breathable tee", "Comfortable for hours")], bottom: [R("Stretchy joggers / chinos", "Comfy sitting long")], layer: [R("Zip hoodie", "Planes and buses are cold")], shoes: [R("Slip-on sneakers", "Easy at security")], accessory: [R("Crossbody bag", "Passport and phone at hand"), R("Neck pillow", "For the long ride")] },
  party: { top: [R("Statement shirt", "Fun and bold"), R("Sequin or satin top", "Catches the light", false)], bottom: [R("Black jeans", "Easy party base"), R("Mini or slip skirt", "Party ready", false)], shoes: [R("Clean boots", "Dance-ready"), R("Strappy heels", "Dressy", false)], accessory: [R("Bold jewellery", "One statement piece")] },
};
const MODEST = { top: R("Long-sleeve loose top", "Modest and breathable"), bottom: R("Long wide trousers / maxi skirt", "Covers to the ankles"), accessory: R("Matching tudung / scarf", "Pulls the colours together", false) };

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const band = (t) => (t >= 28 ? "hot" : t >= 21 ? "warm" : "cool");
function stylePrefs() {
  const p = store.me.profile || {};
  return { fit: p.style_fit || (p.gender === "female" ? "women" : p.gender === "male" ? "men" : "any"), vibe: p.style_vibe || "smart", modest: !!p.style_modest, dresses: p.style_dresses !== false };
}

/** Build an outfit: {slots: {cat: {name, why, mine}}, extras: [...], palette: [name, colours], fabrics: [...]} */
function suggest(w, occasion, wardrobe, worn) {
  const sp = stylePrefs();
  const now = w?.now || {}, day = w?.days?.[0] || {};
  const feels = now.feels ?? now.temp ?? 30, b = band(feels);
  const hours = w?.hours || [];
  const evening = hours.find((x) => /^(19|20|21):/.test(x.time));
  const rainy = (day.rain ?? 0) >= 50 || hours.slice(0, 10).some((x) => x.rain >= 50);
  const fits = (r) => (sp.fit === "men" ? r.m : sp.fit === "women" ? r.w : true);
  const recently = new Set(worn.filter((x) => x.day >= dayKey(new Date(Date.now() - 3 * 864e5))).flatMap((x) => x.items || []));
  const fromWardrobe = (cat) => {
    const warmth = { hot: ["light"], warm: ["light", "medium"], cool: ["medium", "warm"] }[b];
    const ok = wardrobe.filter((g) => g.cat === cat && warmth.includes(g.warmth || "medium") && (!g.occasions?.length || g.occasions.includes(occasion)) && !recently.has(g.name));
    const fav = ok.filter((g) => g.fav);
    const g = pick(fav.length && Math.random() < 0.6 ? fav : ok.length ? ok : [null]);
    return g ? { name: g.color ? `${g.name} (${g.color})` : g.name, why: "From your wardrobe" + (g.fav ? " (favourite)" : ""), mine: true } : null;
  };
  const occ = OCC[occasion] || {};
  const from = (cat) => {
    const list = (occ[cat] ?? LIB[cat]?.[b] ?? LIB[cat]?.any ?? []).filter(fits);
    return list.length ? { ...pick(list) } : null;
  };
  const slots = {};
  const useDress = sp.fit !== "men" && sp.dresses && ["date", "kenduri", "formal", "party", "casual"].includes(occasion) && Math.random() < 0.35 && (occ.dress || LIB.dress[b]);
  if (useDress) slots.dress = fromWardrobe("dress") || from("dress");
  if (!slots.dress) { slots.top = fromWardrobe("top") || from("top"); slots.bottom = fromWardrobe("bottom") || from("bottom"); }
  if (sp.modest && !["home", "workout", "beach"].includes(occasion)) {
    if (slots.top && !slots.top.mine) slots.top = { ...MODEST.top };
    if (slots.bottom && !slots.bottom.mine) slots.bottom = { ...MODEST.bottom };
  }
  const needLayer = b === "cool" || (evening && evening.temp < 24) || ["work", "formal", "interview", "travel", "outdoor"].includes(occasion) || (occ.layer && occ.layer.length);
  if (needLayer && occ.layer?.length !== 0) slots.layer = fromWardrobe("layer") || from("layer");
  if (slots.layer && evening && evening.temp < 24 && b !== "cool") slots.layer.why = `Cooler evening (${Math.round(evening.temp)}°) and cold aircon`;
  slots.shoes = fromWardrobe("shoes") || from("shoes");
  if (rainy && slots.shoes && /sandal|flip|flats|suede/i.test(slots.shoes.name)) slots.shoes = { name: "Closed, water-friendly shoes", why: "Rain likely: keep your feet dry" };
  slots.accessory = fromWardrobe("accessory") || from("accessory");
  if (sp.modest && MODEST.accessory && sp.fit !== "men" && !["workout", "home"].includes(occasion)) slots.accessory = { ...MODEST.accessory };
  for (const k of Object.keys(slots)) if (!slots[k]) delete slots[k];
  // extras from the weather
  const extras = [];
  if (rainy) extras.push({ name: "Compact umbrella", why: `${Math.max(day.rain ?? 0, ...hours.slice(0, 10).map((x) => x.rain || 0))}% chance of rain` });
  if ((day.uv ?? 0) >= 6 && !["home"].includes(occasion)) extras.push({ name: "Sunscreen SPF 50", why: `UV ${Math.round(day.uv)}: burns in under 20 minutes` });
  if ((day.uv ?? 0) >= 8 && !["home", "formal", "interview"].includes(occasion)) extras.push({ name: "Sunglasses", why: "Very strong sun" });
  if (feels >= 33 && !["home"].includes(occasion)) extras.push({ name: "Water bottle + hand fan", why: `Feels like ${Math.round(feels)}°` });
  if ((now.wind ?? 0) >= 30) extras.push({ name: "Hair tie / clips", why: `Windy: ${Math.round(now.wind)} km/h` });
  // fabrics
  const fabrics = b === "hot" ? ["Linen and cotton breathe best", "Avoid polyester and dark heavy fabrics: they trap heat", "Loose fits let sweat dry"]
    : b === "warm" ? ["Cotton, chambray and light wool blends", "Easy layers for air-conditioned rooms"]
      : ["Knits, flannel and denim keep warmth", "Layer thin pieces instead of one thick one"];
  if (rainy) fabrics.push("Quick-dry fabrics and darker colours hide rain spots");
  const pals = PALETTES[sp.vibe] || PALETTES.smart;
  return { slots, extras, palette: pick(pals), fabrics, band: b, feels };
}

// ── style & wardrobe sheets ─────────────────────────────────────────────────
function styleSheet(after) {
  const sp = stylePrefs();
  formSheet("Your style", [
    { name: "style_fit", label: "Clothes", type: "chips", value: sp.fit, options: FITS },
    { name: "style_vibe", label: "Vibe", type: "chips", value: sp.vibe, options: VIBES },
    { name: "style_modest", label: "Modest wear (long sleeves, covered legs, tudung-friendly)", type: "checkbox", value: sp.modest },
    { name: "style_dresses", label: "Suggest dresses sometimes", type: "checkbox", value: sp.dresses },
  ], async (d) => {
    const { patch } = await import("../core.js");
    const r = await patch("/api/me", { profile: d }); store.me = r.user; after();
  });
}
function garmentSheet(g, after) {
  formSheet(g ? "Edit item" : "Add to wardrobe", [
    { name: "name", label: "What is it?", value: g?.name || "", required: true, placeholder: "e.g. Blue linen shirt, White sneakers" },
    { name: "cat", label: "Type", type: "chips", value: g?.cat || "top", options: CATS },
    { name: "color", label: "Colour", value: g?.color || "", placeholder: "e.g. navy, cream" },
    { name: "warmth", label: "Warmth", type: "chips", value: g?.warmth || "medium", options: [["light", "Light"], ["medium", "Medium"], ["warm", "Warm"]] },
    { name: "occ", label: "Good for (blank = anything)", value: (g?.occasions || []).map((k) => OCCASIONS.find((o) => o[0] === k)?.[1] || k).join(", "), placeholder: "e.g. work, date" },
    { name: "fav", label: "Favourite: suggest it more", type: "checkbox", value: !!g?.fav },
  ], async (d) => {
    const occasions = OCCASIONS.filter(([k, l]) => new RegExp(`\\b(${k}|${l.split(" / ")[0]})\\b`, "i").test(d.occ)).map(([k]) => k);
    const data = { name: d.name, cat: d.cat, color: d.color, warmth: d.warmth, occasions, fav: d.fav, private: true };
    g ? await saveItem("garment", g.id, data) : await addItem("garment", data);
    after();
  }, { extra: g ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "8px" }, onclick: async () => { if (await confirmBox(`Remove ${g.name}?`)) { await removeItem("garment", g.id).catch(fail); close(); after(); } } }, "Remove") : null });
}

// ── the screen ──────────────────────────────────────────────────────────────
export async function outfit(params, state, draw) {
  keep("outfit", state, ["occasion", "pick"]);
  const [w, worn0, wardrobe0] = await Promise.all([myWeather().catch(() => null), loadItems("outfit"), loadItems("garment")]);
  const worn = worn0.filter((x) => x.user_id === store.me.id).sort((a, b) => b.day.localeCompare(a.day));
  const wardrobe = wardrobe0.filter((x) => x.user_id === store.me.id);
  const today = dayKey();
  const key = sectionKey(params, SECTIONS);
  state.occasion ||= "casual";
  state.pick ||= suggest(w, state.occasion, wardrobe, worn);
  const todays = worn.find((x) => x.day === today);
  const theirs = store.partner ? worn0.find((x) => x.user_id !== store.me.id && x.day === today) : null;
  const sp = stylePrefs();
  const page = (action, ...content) => toolPage({ tool: "outfit", sections: SECTIONS, current: key, cls: "life-tool outfit", action }, ...content);

  if (key === "wardrobe") {
    return page(fab({ label: "Add an item", onclick: () => garmentSheet(null, draw) }),
      h("p.muted", h("small", "Add what you own and Meowfee builds outfits from it, matched to the weather and occasion, and avoids what you wore in the last 3 days.")),
      wardrobe.length ? CATS.map(([k, l]) => { const items = wardrobe.filter((g) => g.cat === k); return items.length ? card({ title: l, icon: "outfit", note: String(items.length) },
        list(items.map((g) => row({ icon: "outfit", emoji: SLOT_ICON[k], title: g.name, badge: g.fav ? glyph("star") : null, onclick: () => garmentSheet(g, draw),
          sub: [g.color, { light: "light", medium: "medium", warm: "warm" }[g.warmth || "medium"], (g.occasions || []).join(", ")].filter(Boolean).join(" · ") })))) : null; })
        : empty({ icon: "grid", title: "Your wardrobe is empty", text: "Add a few pieces and suggestions will use them.", action: { label: "Add an item", onclick: () => garmentSheet(null, draw) } }));
  }
  if (key === "history") {
    const count = {};
    for (const o of worn) for (const it of o.items || []) count[it] = (count[it] || 0) + 1;
    const top = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 6);
    return page(null,
      top.length ? card({ title: "Most worn", icon: "star" }, list(top.map(([n, c]) => row({ title: n, value: `${c}×` })))) : null,
      worn.length ? card({ title: "Outfits", icon: "calendar" }, list(worn.slice(0, 60).map((x) => row({
        icon: "outfit", cat: "day", title: x.day === today ? "Today" : dateLabel(fromKey(x.day)),
        sub: [OCCASIONS.find((o) => o[0] === x.occasion)?.[1] || x.occasion || "", x.weather || ""].filter(Boolean).join(" · "),
        extra: [h("small", (x.items || []).join(" · ")), x.palette?.length ? h("div.swatches.sm", x.palette.map((c) => h("i", { style: { background: c } }))) : null],
        value: x.rating ? "★".repeat(x.rating) : null }))))
        : empty({ icon: "outfit", title: "No outfits saved yet", text: "Tap “Wear this” on Today to keep a record." }));
  }

  // today
  const p = state.pick, n = w?.now, d0 = w?.days?.[0] || {};
  const parts = w?.hours ? [["Morning", /^(08|09|10):/], ["Afternoon", /^(13|14|15):/], ["Evening", /^(19|20|21):/]].map(([l, re]) => [l, w.hours.find((x) => re.test(x.time))]).filter(([, x]) => x) : [];
  const items = [...Object.entries(p.slots).map(([k, v]) => [k, v]), ...p.extras.map((v) => ["extra", v])];
  const wear = async () => {
    const data = { day: today, items: items.map(([, v]) => v.name).slice(0, 16), slots: Object.fromEntries(Object.entries(p.slots).map(([k, v]) => [k, v.name.slice(0, 80)])),
      palette: p.palette[1], occasion: state.occasion, weather: n ? `${n.emoji} ${Math.round(n.temp)}°` : "" };
    try { todays ? await saveItem("outfit", todays.id, data) : await addItem("outfit", data); toast("Today's outfit saved"); draw(); } catch (e) { fail(e); }
  };
  return page(fab({ label: todays ? "Wear this instead" : "Wear this", icon: "check", onclick: wear }),
    card({ cls: "outfit-wx", title: "Weather", icon: "weather", note: w?.place || null },
      w && !w.unavailable ? [
        h("div.row.between", h("div", h("b.wx-t", `${n.emoji} ${Math.round(n.temp)}°`), h("small.muted", ` feels ${Math.round(n.feels)}° · ${n.words}`))),
        h("div.wx-facts", h("span", `↑${Math.round(d0.max)}° ↓${Math.round(d0.min)}°`), h("span", `Rain ${d0.rain ?? 0}%`), h("span", `UV ${Math.round(d0.uv ?? 0)}`), h("span", `Humidity ${n.humidity}%`), h("span", `Wind ${Math.round(n.wind)} km/h`)),
        parts.length ? h("div.outfit-parts", parts.map(([l, x]) => h("div", h("small", l), h("b", `${x.emoji} ${Math.round(x.temp)}°`), x.rain >= 30 ? h("small.wx-rain", `${x.rain}% rain`) : null))) : null,
      ] : h("small.muted", "Allow location for weather-aware outfits.")),
    h("div.row", { style: { gap: "8px" } },
      h("select.grow", { "aria-label": "Occasion", onchange: (e) => { state.occasion = e.target.value; state.pick = suggest(w, e.target.value, wardrobe, worn); draw(); } },
        OCCASIONS.map(([k, l]) => h("option", { value: k, selected: state.occasion === k }, l))),
      button("My style", () => styleSheet(() => { state.pick = null; draw(); }), { icon: "settings" })),
    h("small.muted", `${FITS.find((f) => f[0] === sp.fit)?.[1]} · ${VIBES.find((v) => v[0] === sp.vibe)?.[1]}${sp.modest ? " · modest" : ""}`),
    card({ cls: "outfit-card", title: "Your outfit", icon: "outfit", action: { label: "Shuffle", icon: "repeat", onclick: () => { state.pick = suggest(w, state.occasion, wardrobe, worn); draw(); } } },
      h("ul.outfit-slots", items.map(([k, v]) => h("li" + (v.mine ? ".mine" : ""), h("span.ic", kicon("outfit", { emoji: SLOT_ICON[k] || "•", cat: "day" })), h("div.grow", h("b", v.name), h("br"), h("small.muted", v.why))))),
      h("div.outfit-palette", h("small.muted", `Colours: ${p.palette[0]}`), h("div.swatches", p.palette[1].map((c) => h("i", { style: { background: c }, title: c })))),
      theirs ? h("p.muted", h("small", `${store.partner.display_name} is wearing: ${(theirs.items || []).slice(0, 3).join(", ")}${theirs.palette?.length ? ". Their colours:" : ""}`),
        theirs.palette?.length ? h("span.swatches.sm.inline", theirs.palette.map((c) => h("i", { style: { background: c } }))) : null,
        theirs.palette?.length ? h("button.linkish", { onclick: () => { state.pick = { ...p, palette: ["Matching " + store.partner.display_name, theirs.palette] }; draw(); } }, " Match them") : null) : null),
    card({ title: "Fabrics today", icon: "info" }, h("ul.wx-tips", p.fabrics.map((x) => h("li", x)))),
    todays ? card({ title: "How did today's outfit feel?", icon: "star" },
      h("div.chips", [1, 2, 3, 4, 5].map((r) => h("button.chip" + (todays.rating === r ? ".on" : ""), { onclick: () => saveItem("outfit", todays.id, { rating: r }).then(draw).catch(fail) }, "★".repeat(r)))),
      h("small.muted", "Ratings help you spot what works.")) : null,
    !wardrobe.length ? h("p.center.muted", h("small", "Tip: add your own clothes under Wardrobe and Meowfee suggests from them.")) : null);
}
