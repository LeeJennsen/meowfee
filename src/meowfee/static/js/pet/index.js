// pet — your pet's own place in Meowfee: its room, caring for it, the shop,
// its looks, visiting your partner's and friends' pets, and games.
//
//   #/pet         the room: needs, care, self-care rewards, decorating
//   #/pet/shop    food, toys, furniture, wallpaper… for coins (no real money)
//   #/pet/style   animal, look, name, accessory and outfit
//   #/pet/visit   your partner's and friends' pets and rooms (#/pet/visit/<user id> opens one)
//   #/pet/games   play with your pet, and every Meowfee game
import { upgrade3D, keep3D } from "../fx/pet3d.js";
import { fxGet, fxSet } from "../fx/state.js";
import { h, fill, store, bus, toast, sheet, confirmBox } from "../core.js";
import { petSVG, SPECIES, ACCESSORIES, OUTFITS, speciesOf, coatOf, firstCoat, validCoat, CUSTOM_RE } from "../fx/pets.js";
import { petVoice, play as sfx } from "../fx/sound.js";
import { confetti } from "../fx/particles.js";
import { playRoutes } from "../games.js";
import { CATS, PLACEABLE, item, itemsIn, itemSVG, foodIcon } from "./catalog.js";
import { mountRoom } from "./room.js";
import { PET_GAMES } from "./games.js";
import { photoMaker } from "./photo.js";
import { safeMedia, removePicture } from "../app/layout.js";
import { petIcon, kicon } from "../ui/primitives/icons.js";
import { renderTalk } from "./talk.js";
import {
  pet, NEEDS, needsNow, asleepNow, moodOf, lowest, feeling, looksOf, petName,
  loadPet, loadCatalog, priceOf, ownedCount, petCall, act, dayBody, loadVisitable, loadFriendPet, patFriendPet, wirePet,
} from "./state.js";
import { navigate } from "../ui/shell/history.js";
import { seasonsOnToday } from "../app/seasons.js";
import { listSets, setFor, setStatus } from "../application/pets/sets.js";
import { visitOrder, pickVisit, canSendOver, moodWord } from "../application/pets/visit.js";

const SC = { water: ["water", "Drank enough water"], habit: ["habits", "Did a habit"], mood: ["moods", "Checked in on your mood"], sleep: ["sleep", "Logged your sleep"], exercise: ["exercise", "Moved your body"] };
// Each need's drawn icon (the pet area's own set).
const NEED_ICON = { hunger: "feed", fun: "play", energy: "sleep", clean: "bathe", love: "cuddle" };
const needIcon = (k) => petIcon(NEED_ICON[k] || "star");
const SC_LINK = { water: "#/life/water", habit: "#/life/habits", mood: "#/life/moods", sleep: "#/life/sleep", exercise: "#/life/exercise" };

// ── shared bits ─────────────────────────────────────────────────────────────
function coinsPill(s) { return h("a.pet-coins", { href: "#/pet/shop", title: "Coins: spend them in the shop" }, petIcon("coin", "🪙"), h("b", String(s.coins ?? 0))); }
function bondBar(s) {
  const span = Math.max(1, (s.next_xp || 1) - (s.level_xp || 0)), p = Math.min(1, Math.max(0, ((s.xp || 0) - (s.level_xp || 0)) / span));
  return h("div.pet-bond", { title: `${s.xp} XP` }, h("small", `Bond level ${s.level}`), h("div.pet-bond-bar", { role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(p * 100), "aria-label": "Bond" }, h("i", { style: { width: `${p * 100}%` } })));
}
/** A pet element (the drawing, with a 3D pet on top when WebGL is on). With a key it is kept
 *  across redraws: the same element and canvas come back with the new class and looks, so the
 *  pet never drops to its drawing and back when a page rebuilds itself. */
function livePet(sel, looks, key = null, opts = {}) {
  const make = () => { const el = h(sel, { "aria-hidden": "true" }); el.innerHTML = petSVG(looks.species, looks.coat, looks.acc, looks.outfit); el._looks = JSON.stringify(looks); upgrade3D(el, looks, opts); return el; };
  if (!key) return make();
  return keep3D(key, make, (el) => {
    el.className = sel.split(".").slice(1).join(" ");
    const lk = JSON.stringify(looks);
    if (el._looks !== lk) { el._looks = lk; el.querySelector(":scope > svg")?.remove(); el.insertAdjacentHTML("afterbegin", petSVG(looks.species, looks.coat, looks.acc, looks.outfit)); el._p3.setLooks(looks); }
  });
}
const sprite = (looks, cls = "", key = null) => livePet(`div.pet-sprite${cls}`, looks, key);
function head(s) {
  const looks = looksOf(store.me);
  return h("div.pet-head",
    sprite(looks, `.${moodOf(needsNow(s))}${asleepNow(s) ? ".sleep" : ".sit"}`, "head"),
    h("div.grow", h("h2", looks.name), h("p.pet-feel", feeling(s, looks.name)), bondBar(s)),
    coinsPill(s));
}
function tabs(active) {
  const list = [["", "room", "Room"], ["talk", "talk", "Talk"], ["shop", "shop", "Shop"], ["style", "style", "Style"], ["visit", "visit", "Visit"], ["games", "games", "Games"]];
  return h("nav.pet-tabs", { "aria-label": "Pet" }, list.map(([k, ic, l]) => h("a" + (active === k ? ".on" : ""), { href: k ? `#/pet/${k}` : "#/pet", "aria-current": active === k ? "page" : null }, petIcon(ic, "", { tile: true }), h("span", l))));
}
function meters(s) {
  const n = needsNow(s);
  return h("div.pet-needs", { role: "list", "aria-label": "Needs" }, NEEDS.map(([k, l, e]) => {
    const v = Math.round(n[k] ?? 0);
    return h("div.pet-need" + (v < 35 ? ".low" : ""), { role: "listitem", "data-k": k, "aria-label": `${l}: ${v}%` },
      h("span.e", { "aria-hidden": "true" }, needIcon(k)), h("small", l), h("div.bar", h("i", { style: { width: `${v}%` } })));
  }));
}
function inPage(view) { document.body.classList.add("pet-page"); return () => document.body.classList.remove("pet-page"); }

async function base(view) {
  wirePet();
  await loadCatalog();
  return loadPet(true);
}

// ── the room ─────────────────────────────────────────────────────────────────
async function renderRoom(view) {
  const offPage = inPage(view);
  let s = await base(view);
  const looks = looksOf(store.me);
  const headBox = h("div"), meterBox = h("div"), careBox = h("div"), editBox = h("div.pet-edit.hidden"), extra = h("div");
  const roomBox = h("div.room-wrap");
  const actions = h("div.pet-actions");
  view.append(headBox, tabs(""), roomBox, meterBox, actions, editBox, careBox, extra);
  const room = mountRoom(roomBox, { room: s.room, looks, state: { needs: needsNow(s), asleep: s.asleep }, guest: s.guest?.looks ? fixLooks(s.guest.looks) : null,
    label: `${looks.name}'s room`, onStroke: strokeLater });
  const tools = h("div.room-tools",
    h("button.room-tool", { type: "button", onclick: () => doSleep(), "aria-label": s.asleep ? "Lights on" : "Lights off", title: "Lights" }, petIcon("bulb", "💡")),
    h("button.room-tool", { type: "button", onclick: startEdit, "aria-label": "Decorate the room", title: "Decorate" }, petIcon("decorate", "🖌️")),
    h("a.room-tool.room-talk", { href: "#/pet/talk", "aria-label": `Talk to ${looks.name}`, title: "Talk" }, "🎤"));
  room.el.append(tools);

  let lastStroke = 0;
  function strokeLater() { if (Date.now() - lastStroke > 6000) { lastStroke = Date.now(); act("pet"); } }
  function drawTop() {
    headBox.replaceChildren(head(s));
    meterBox.replaceChildren(meters(s));
    const asleep = asleepNow(s);
    const btn = (ic, e, l, fn, cls = "") => h("button.pet-act" + cls, { type: "button", onclick: fn }, petIcon(ic, e, { tile: true }), h("span", l));
    actions.replaceChildren(
      btn("feed", "🍚", "Feed", feedSheet), btn("play", "🧶", "Play", playSheet), btn("bathe", "🫧", "Bathe", doBathe), btn("care", "🧴", "Care", careSheet),
      btn("cuddle", "💗", "Cuddle", doCuddle), asleep ? btn("wake", "☀️", "Wake up", () => doSleep(false), ".on") : btn("sleep", "🌙", "Sleep", () => doSleep(true)));
    tools.firstChild.setAttribute("aria-label", asleep ? "Lights on" : "Lights off");
  }
  function drawCare() {
    const today = s.selfcare || [];
    const ready = today.filter((x) => x.done && !x.claimed), earned = today.filter((x) => x.claimed).length;
    const th = s.thrive, tc = pet.cat?.thrive || {};
    const thrive = th ? h("div.card.pet-thrive",
      h("div.row.between", h("div.grow", h("b", "Thriving bonus"), h("br"),
        h("small.muted", `Keep every need at ${th.at} or more and collect ${tc.coins ?? 12}+ coins and bond once a day. Days in a row add +${tc.streak_coins ?? 2} each (up to +${(tc.streak_coins ?? 2) * (tc.streak_max ?? 10)}).`)),
        th.streak ? h("small.pet-sc-coins", `🔥 ${th.streak} day${th.streak === 1 ? "" : "s"}`) : null),
      h("div.pet-thrive-needs", NEEDS.map(([k, l, e]) => h("span" + (th.high.includes(k) ? ".ok" : ""), { title: th.high.includes(k) ? `${l}: high` : `${l}: below ${th.at}` }, needIcon(k), th.high.includes(k) ? " ✓" : " …"))),
      h("div.row.between", h("small.muted", th.best ? `Best streak: ${th.best} days` : "Start a streak today"),
        h("button.btn.small" + (th.ready ? "" : ".ghost"), { type: "button", disabled: !th.ready, onclick: collectThrive },
          th.done ? "Collected today ✓" : th.ready ? `Collect ${th.next} coins` : `${th.high.length} of ${NEEDS.length} needs high`))) : null;
    fillIn(careBox,
      thrive,
      s.daily ? h("button.card.pet-gift", { type: "button", onclick: openGift }, petIcon("gift", "🎁"), h("div.grow", h("b", "A little present for today"), h("br"), h("small", "Tap to open: coins and a treat")), h("span.pet-gift-go", "Open")) : null,
      h("h2.section-title", "Look after yourself too"),
      h("div.card.pet-selfcare",
        h("p.muted", h("small", `Things you do for yourself in Meowfee earn coins for ${looks.name}. Nothing is lost if you skip a day.`)),
        h("ul.list", today.map((x) => h("li" + (x.done ? ".done" : ""),
          h("span.e", { "aria-hidden": "true" }, kicon(SC[x.key][0])),
          h("a.grow", { href: SC_LINK[x.key] }, SC[x.key][1]),
          h("small.pet-sc-coins", x.claimed ? "✓" : `+${x.coins}`)))),
        h("div.row.between", h("small.muted", `${earned} of ${today.length} today`),
          h("button.btn.small" + (ready.length ? "" : ".ghost"), { type: "button", disabled: !ready.length, onclick: claim }, ready.length ? `Collect ${ready.reduce((a, x) => a + x.coins, 0)} coins` : "Nothing to collect yet"))),
    );
    const log = (s.log || []).slice(0, 5);
    fillIn(extra,
      log.length ? [h("h2.section-title", "Lately"), h("ul.list.card", log.map((e) => h("li", h("span.e", e.type === "gift" ? "🎁" : e.type === "pat" ? "💗" : "🏡"),
        h("div.grow", e.type === "gift" ? `${e.name || store.partner?.display_name || "Your partner"} sent ${looks.name} ${item(e.item)?.name?.toLowerCase() || "a treat"}` : e.type === "pat" ? `${e.name || "A friend"} said hi to ${looks.name}` : `${e.name || store.partner?.display_name || "Your partner"}'s pet came to play`),
        h("small.muted", new Date(e.t * 1000).toLocaleDateString([], { month: "short", day: "numeric" })))))] : null,
      h("div.card.pet-notify", h("div.row.between",
        h("div.grow", h("b", "Gentle reminders"), h("br"), h("small.muted", `At most one a day, in the daytime, if ${looks.name} could use some care.`)),
        (() => { const i = h("input", { type: "checkbox", checked: !!s.notify, "aria-label": "Gentle reminders" }); i.addEventListener("change", () => petCall("notify", { on: i.checked })); return h("label.switch", i, h("span")); })())));
  }
  function refresh(ns) { if (ns) s = ns; room.update({ state: { needs: needsNow(s), asleep: asleepNow(s) }, room: s.room, looks: looksOf(store.me), guest: s.guest?.looks ? fixLooks(s.guest.looks) : null }); drawTop(); drawCare(); }
  drawTop(); drawCare();

  // care
  function feedSheet() {
    const foods = itemsIn("food").filter((f) => ownedCount(f.key, "food") > 0);
    sheet(`Feed ${looks.name}`, (close) => h("div.stack",
      h("div.pet-pick", foods.map((f) => h("button.pet-pick-i", { type: "button", onclick: async () => { close(); const r = act("feed", f.key); room.feed(f.key); s = (await r) || s; refresh(); } },
        h("span.art", trusted(foodIcon(f.key))), h("b", f.name), h("small", ownedCount(f.key, "food") === Infinity ? "Free" : `× ${ownedCount(f.key, "food")}`), h("small.fx", fxText(pet.cat?.food?.[f.key]))))),
      h("a.btn.ghost.block", { href: "#/pet/shop", onclick: close }, "Get more food in the shop")));
  }
  function playSheet() {
    const toys = itemsIn("toy").filter((t) => ownedCount(t.key) > 0);
    sheet(`Play with ${looks.name}`, (close) => h("div.stack",
      h("div.pet-pick",
        h("button.pet-pick-i", { type: "button", onclick: async () => { close(); await room.laser(); s = (await petCall("game", { game: "laser", score: 10 })) || s; refresh(); } },
          h("span.art", petIcon("laser", "🔴")), h("b", "Laser pointer"), h("small", "Move your finger in the room")),
        toys.map((t) => h("button.pet-pick-i", { type: "button", onclick: async () => { close(); const r = act("play", t.key); await room.play(t.key); s = (await r) || s; refresh(); } },
          h("span.art", trusted(itemSVG(t.key))), h("b", t.name), h("small", t.key === "toy_ball" ? "Throw it" : "Play"), h("small.fx", fxText(pet.cat?.toys?.[t.key]))))),
      h("p.muted", h("small", `You can also stroke ${looks.name}: drag your finger over them in the room.`)),
      h("a.btn.ghost.block", { href: "#/pet/games", onclick: close }, "Mini-games: fetch, hide and seek, memory…")));
  }
  async function doBathe() { const r = act("bathe"); await room.bathe(); s = (await r) || s; refresh(); }
  async function doCuddle() { room.cuddle(); s = (await act("pet")) || s; refresh(); }
  async function doSleep(on = !asleepNow(s)) { room.sleep(on); s = (await act(on ? "sleep" : "wake")) || s; refresh(); }
  async function collectThrive() {
    const r = await petCall("thrive");
    if (r) { s = r; sfx("success"); confetti(36); toast(`🌟 +${r.gained.coins} coins for a thriving pet${r.streak > 1 ? ` · ${r.streak} days in a row!` : ""}`, { big: true }); room.cuddle(); refresh(); }
  }
  function careSheet() {
    const all = itemsIn("care");
    sheet(`Look after ${looks.name}`, (close) => h("div.stack",
      h("p.muted", h("small", "Something for every need. Some are free and kept, some are used up, some are yours to keep once bought.")),
      NEEDS.filter(([k]) => k !== "hunger").map(([k, l, e]) => [
        h("div.pet-care-need", needIcon(k), ` ${l}`),
        h("div.pet-pick", all.filter((x) => x.need === k).map((x) => {
          const have = ownedCount(x.key, "care"), fx = pet.cat?.care?.[x.key]?.fx;
          return h("button.pet-pick-i" + (have ? "" : ".locked"), { type: "button", onclick: async () => {
            if (!have) { close(); navigate("#/pet/shop/care"); return; }
            close(); room.cuddle(); s = (await act("care", x.key)) || s; refresh();
          } }, h("span.art", trusted(itemSVG(x.key))), h("b", x.name),
          h("small", have ? (careUsedUp(x.key) ? `× ${have}` : priceOf(x.key) === 0 ? "Free" : "Yours") : `🔒 ${priceOf(x.key)} coins`), h("small.fx", fxText(fx)));
        })),
      ]),
      h("div.pet-care-need", "🍚 Food"),
      h("button.btn.ghost.block", { type: "button", onclick: () => { close(); feedSheet(); } }, "Feed (food and treats)"),
      h("a.btn.ghost.block", { href: "#/pet/shop/care", onclick: close }, "More care things in the shop")));
  }
  async function claim() {
    const r = await petCall("claim", dayBody());
    if (r) { s = r; toast(`+${r.gained.coins} coins for looking after yourself`, { big: true }); sfx("success"); room.cuddle(); refresh(); }
  }
  async function openGift() {
    const r = await petCall("daily", dayBody());
    if (!r) return;
    s = r; sfx("success"); confetti(40);
    toast(`🎁 +${r.gift.coins} coins and ${item(r.gift.item)?.name?.toLowerCase() || "a treat"}`, { big: true });
    refresh();
  }

  // decorating
  function startEdit() {
    const ed = room.edit;
    tools.classList.add("hidden"); actions.classList.add("hidden"); meterBox.classList.add("hidden");
    let tab = "things", snap = false;
    const selBar = h("div.pet-sel");
    const tray = h("div.pet-tray");
    const drawSel = (it) => {
      if (!it) { selBar.replaceChildren(h("small.muted", "Tap something in the room to move it, or add things from below. Drag to move, or use the arrows.")); return; }
      const b = (l, fn, txt) => h("button.btn.small.ghost", { type: "button", onclick: fn, "aria-label": l, title: l }, txt);
      const wall = item(it.k)?.zone === "wall";
      selBar.replaceChildren(h("b.pet-sel-name", item(it.k)?.name || ""),
        h("div.pet-sel-btns",
          b("Move left", () => ed.nudge(-10, 0), "◀"), b("Move up", () => ed.nudge(0, -10), "▲"), b("Move down", () => ed.nudge(0, 10), "▼"), b("Move right", () => ed.nudge(10, 0), "▶"),
          b("Flip", ed.flip, "⇋"), b("Tilt", ed.rotate, "⟳"),
          wall ? b("Bring forward", ed.forward, "⬆︎") : null,
          h("button.btn.small.ghost.danger", { type: "button", onclick: ed.remove }, "Put away")));
    };
    const drawTray = () => {
      const chips = h("div.chips", [["things", "Things"], ["wall", "Wallpaper"], ["floor", "Floor"]].map(([k, l]) => h("button.chip" + (tab === k ? ".on" : ""), { type: "button", onclick: () => { tab = k; drawTray(); } }, l)),
        h("label.chip.pet-snap", h("input", { type: "checkbox", checked: snap, onchange: (e) => { snap = e.target.checked; ed.setSnap(snap); } }), " Snap to grid"));
      let grid;
      if (tab === "things") {
        const owned = Object.keys(pet.cat.items).filter((k) => PLACEABLE.has(item(k)?.cat) && ownedCount(k) > 0);
        grid = h("div.pet-pick", owned.map((k) => {
          const left = ownedCount(k) - ed.count(k);
          return h("button.pet-pick-i" + (left > 0 ? "" : ".off"), { type: "button", disabled: left <= 0, onclick: () => { ed.add(k); drawTray(); } },
            h("span.art", trusted(itemSVG(k, { phase: "day" }))), h("b", item(k).name), h("small", left > 0 ? `${left} to place` : "All placed"));
        }));
      } else {
        const cur = ed.room[tab];
        grid = h("div.pet-pick.wide", itemsIn(tab).filter((x) => ownedCount(x.key) > 0).map((x) => h("button.pet-pick-i" + (cur === x.key ? ".on" : ""), { type: "button", onclick: () => { tab === "wall" ? ed.setWall(x.key) : ed.setFloor(x.key); drawTray(); } },
          h("span.art.swatch", trusted(itemSVG(x.key))), h("b", x.name))));
      }
      tray.replaceChildren(chips, grid, h("a.btn.ghost.small", { href: "#/pet/shop" }, "Find more in the shop"));
    };
    const done = async (keep) => {
      if (keep) {
        const r = await petCall("room", ed.room, "PUT");
        if (!r) return;
        s = r; toast("Room saved 🏡");
      }
      ed.stop(keep); editBox.classList.add("hidden"); tools.classList.remove("hidden"); actions.classList.remove("hidden"); meterBox.classList.remove("hidden");
      refresh();
    };
    editBox.replaceChildren(h("div.row.between", h("h3", "Decorating"), h("div.row", h("button.btn.small.ghost", { type: "button", onclick: () => done(false) }, "Cancel"), h("button.btn.small", { type: "button", onclick: () => done(true) }, "Save room"))), selBar, tray);
    editBox.classList.remove("hidden");
    ed.start({ onSelect: drawSel, onChange: () => { if (tab === "things") drawTray(); } });
    drawSel(null); drawTray();
    roomBox.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  // live: needs drift; your partner sends treats or visits
  const iv = setInterval(() => { meterBox.replaceChildren(meters(s)); headBox.replaceChildren(head(s)); }, 30000);
  const offs = [
    bus.on("pet", (ns) => { s = ns; if (!editBox.classList.contains("hidden")) return; refresh(); }),
    bus.on("pet:remote", (m) => {
      if (m.by === store.me?.id) return;
      if (m.type === "gift") { toast(`🎁 ${m.name || store.partner?.display_name || "Your partner"} sent ${looks.name} ${item(m.item)?.name?.toLowerCase() || "a treat"}`, { big: true }); room.cuddle(); }
      if (m.type === "visit" && m.on) toast(`🏡 ${store.partner?.display_name || "Your partner"}'s pet came to visit`);
    }),
    bus.on("profile", () => room.update({ looks: looksOf(store.me) })),
  ];
  return () => { clearInterval(iv); offs.forEach((o) => o()); room.destroy(); offPage(); };
}
const fillIn = (el, ...kids) => fill(el, ...kids);   // like replaceChildren, but skips empty slots
function trusted(markup) { const s = h("span.svgwrap"); s.innerHTML = markup; return s; }
function fixLooks(l) { const sp = SPECIES[l.species] ? l.species : "cat"; const coat = validCoat(sp, l.coat) ? l.coat : firstCoat(sp); return { ...l, species: sp, coat, name: l.name || coatOf(sp, coat).name }; }
const NEED_NAME = Object.fromEntries(NEEDS.map(([k, l]) => [k, l]));
/** "+20 Clean · +5 Love" for an effect like { clean: 20, love: 5 }. */
const fxText = (fx = {}) => Object.entries(fx).map(([k, v]) => `${v > 0 ? "+" : "−"}${Math.abs(v)} ${NEED_NAME[k] || k}`).join(" · ");
const careUsedUp = (k) => !!pet.cat?.care?.[k]?.use;

// ── complete sets ─────────────────────────────────────────────────────────────
// An accessory and an outfit that go together, in one tap (domain/pets/sets). Holiday sets are
// limited: on sale while their season is on, marked as such, and kept once bought.
const setsCtx = (today) => ({ price: (c, k) => priceOf(k, c), owns: (c, k) => !!ownedCount(k, c), on: today.ids });
/** Is this accessory/outfit a holiday piece out of its season (and not yours)? Then it isn't offered. */
const offSeason = (key, cat, today) => { const l = pet.cat?.limited?.[key]; return !!l && !l.some((s) => today.ids.has(s)) && !ownedCount(key, cat); };
function setBadge(x, today) {
  if (!x.limited) return null;
  const s = (pet.cat?.sets?.[x.key]?.season || []).map((id) => today.byId[id]).find(Boolean);
  return h("span.set-badge", { title: s ? `Until ${s.end}` : "Limited-time holiday set" }, `${s?.emoji || "🎁"} Limited-Time Holiday`);
}
function setCard(x, looks, today, { on = false, onclick }) {
  const art = h("span.art"); art.innerHTML = petSVG(looks.species, looks.coat, x.acc, x.outfit);
  const s = (pet.cat?.sets?.[x.key]?.season || []).map((id) => today.byId[id]).find(Boolean);
  return h("button.set-card" + (on ? ".on" : "") + (x.limited ? ".limited" : "") + (x.owned ? ".owned" : ""), { type: "button", "aria-pressed": String(on), onclick },
    setBadge(x, today), art, h("b", x.name),
    h("small", `${ACCESSORIES[x.acc] || x.acc} + ${OUTFITS[x.outfit] || x.outfit}`),
    x.owned ? h("span.price.free", "✓ In your wardrobe")
      : h("span.price", petIcon("coin", "🪙"), String(x.cost), x.cost < x.full ? h("s.muted", ` ${x.full}`) : null),
    x.limited && s && !x.owned ? h("small.muted", `On sale until ${s.end.slice(5).replace("-", "/")}`) : null);
}

// ── shop ──────────────────────────────────────────────────────────────────────
async function renderShop(view, params) {
  const offPage = inPage(view);
  let s = await base(view);
  const today = await seasonsOnToday();
  const SHOP_CATS = [["sets", "Sets", "✨"], ...CATS];
  let cat = params[0] && SHOP_CATS.some(([k]) => k === params[0]) ? params[0] : "food";
  const headBox = h("div"), chips = h("div.chips.pet-cats", { role: "tablist" }), grid = h("div.pet-shop");
  view.append(headBox, tabs("shop"), chips, grid, h("p.center.muted", h("small", "Coins come from caring for your pet, looking after yourself, the daily present and games. There's nothing to buy with real money.")));
  const looks = looksOf(store.me);
  function draw() {
    headBox.replaceChildren(head(s));
    const keep = chips.scrollLeft;
    chips.replaceChildren(...SHOP_CATS.map(([k, l, e]) => h("button.chip" + (cat === k ? ".on" : ""), { type: "button", role: "tab", "aria-selected": String(cat === k), onclick: () => { cat = k; draw(); } }, `${e} ${l}`)));
    chips.scrollLeft = keep;
    requestAnimationFrame(() => { const on = chips.querySelector(".on"); if (on && (on.offsetLeft < chips.scrollLeft || on.offsetLeft + on.offsetWidth > chips.scrollLeft + chips.clientWidth)) chips.scrollLeft = on.offsetLeft - 12; });
    let list;
    if (cat === "sets") {
      const sets = listSets(pet.cat?.sets, setsCtx(today));
      grid.replaceChildren(...sets.map((x) => setCard(x, looks, today, { onclick: () => (x.available ? buySetSheet(x) : x.owned ? navigate("#/pet/style") : null) })));
      return;
    }
    if (cat === "species") {
      list = Object.entries(SPECIES).map(([k, x]) => ({ key: k, name: `${x.icon} ${x.name}`, cat, price: priceOf(k, cat), own: ownedCount(k, cat) }));
    } else if (cat === "acc" || cat === "outfit") {
      const names = cat === "acc" ? ACCESSORIES : OUTFITS;
      list = Object.entries(names).filter(([k]) => k !== "none" && !offSeason(k, cat, today)).map(([k, name]) => ({ key: k, name, cat, price: priceOf(k, cat), own: ownedCount(k, cat) }));
    } else {
      list = itemsIn(cat).map((x) => ({ key: x.key, name: x.name, desc: x.desc, cat, price: priceOf(x.key, cat), own: ownedCount(x.key, cat) }));
    }
    list.sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
    grid.replaceChildren(...list.map((x) => {
      const art = x.cat === "species" ? trusted(petSVG(x.key, firstCoat(x.key), "none", "none"))
        : x.cat === "acc" || x.cat === "outfit"
          ? trusted(petSVG(looks.species, looks.coat, x.cat === "acc" ? x.key : "none", x.cat === "outfit" ? x.key : "none"))
          : trusted(itemSVG(x.key, { phase: "day", food: false }));
      const consumable = x.cat === "food" || (x.cat === "care" && careUsedUp(x.key));
      const ownedTxt = x.price === 0 ? (consumable ? "Free, always" : "Yours") : consumable ? (x.own ? `You have ${x.own}` : "") : x.own ? (PLACEABLE.has(x.cat) ? `You have ${x.own}` : "Yours") : "";
      const canBuy = x.price > 0 && (consumable || PLACEABLE.has(x.cat) || !x.own);
      return h("button.pet-shop-i" + (x.cat === "wall" || x.cat === "floor" ? ".wide" : "") + (canBuy ? "" : ".owned"), { type: "button", onclick: () => canBuy && buySheet(x) },
        h("span.art", art), h("b", x.name), h("small", ownedTxt || " "),
        x.price > 0 ? h("span.price" + (s.coins < x.price ? ".short" : ""), petIcon("coin", "🪙"), String(x.price)) : h("span.price.free", "✓"));
    }));
  }
  function buySetSheet(x) {
    sheet(x.name, (close) => {
      const art = h("div.pet-buy-art"); art.innerHTML = petSVG(looks.species, looks.coat, x.acc, x.outfit);
      upgrade3D(art, { ...looks, acc: x.acc, outfit: x.outfit }, { spin: true });
      const go = h("button.btn.block", { type: "button", disabled: s.coins < x.cost }, s.coins >= x.cost ? `Buy the set for ${x.cost} coins` : "Not enough coins yet");
      go.addEventListener("click", async () => {
        const r = await petCall("buy-set", { set: x.key });
        if (!r) return;
        s = r; close(); sfx("success"); draw();
        if (await confirmBox(`Put the whole ${x.name} look on ${looks.name} now?`, { ok: "Wear it" })) { s = (await petCall("looks", { acc: x.acc, outfit: x.outfit })) || s; draw(); }
      });
      return h("div.stack", art, setBadge(x, today), h("p.muted.center", `${ACCESSORIES[x.acc]} + ${OUTFITS[x.outfit]}${x.cost < x.full ? " · the piece you have already comes off" : ""}. Mix and match each piece freely after.`),
        x.limited ? h("p.center", h("small", "A limited-time holiday set: on sale while the holiday lasts, and yours to keep.")) : null,
        h("p.center", "You have ", h("b", String(s.coins)), " coins"), go);
    });
  }
  function buySheet(x) {
    let qty = 1;
    sheet(x.name, (close) => {
      const total = h("b"), go = h("button.btn.block", { type: "button" });
      const upd = () => { total.textContent = String(x.price * qty); go.textContent = s.coins >= x.price * qty ? `Buy for ${x.price * qty} coins` : "Not enough coins yet"; go.disabled = s.coins < x.price * qty; };
      go.addEventListener("click", async () => {
        const r = await petCall("buy", { item: x.key, qty, cat: ["acc", "outfit", "species"].includes(x.cat) ? x.cat : null });
        if (!r) return;
        s = r; close(); sfx("success"); draw();
        if (x.cat === "species") {
          if (await confirmBox(`Switch your pet to ${speciesOf(x.key).name.toLowerCase()} now?`, { ok: "Switch" })) {
            const coat = firstCoat(x.key), r2 = await petCall("looks", { species: x.key, coat });
            if (r2) { s = r2; store.me.profile = { ...store.me.profile, cat_species: x.key, cat_coat: coat }; bus.emit("profile"); draw(); }
          }
        } else if (x.cat === "care") toast(`${x.name} is ready: tap Care in the room 🧴`);
        else if (x.cat === "acc" || x.cat === "outfit") {
          if (await confirmBox(`Put it on ${looks.name} now?`, { ok: "Wear it" })) { s = (await petCall("looks", { [x.cat]: x.key })) || s; draw(); }
        } else if (PLACEABLE.has(x.cat) || x.cat === "wall" || x.cat === "floor") toast("It's yours! Decorate your room to place it 🏡", { action: { label: "Decorate", fn: () => (navigate("#/pet")) } });
        else toast(`${x.name} is in the pantry 🍙`);
      });
      // try it on before buying: the preview wears it
      const art = h("div.pet-buy-art", x.cat === "species" ? trusted(petSVG(x.key, firstCoat(x.key), looks.acc, looks.outfit))
        : x.cat === "acc" || x.cat === "outfit" ? trusted(petSVG(looks.species, looks.coat, x.cat === "acc" ? x.key : looks.acc, x.cat === "outfit" ? x.key : looks.outfit))
          : trusted(itemSVG(x.key, { phase: "day" })));
      if (x.cat === "species" || x.cat === "acc" || x.cat === "outfit") {
        const l = x.cat === "species" ? { species: x.key, coat: firstCoat(x.key), acc: looks.acc, outfit: looks.outfit } : { ...looks, [x.cat]: x.key };
        upgrade3D(art, l, { spin: true });
      }
      const fx = x.cat === "care" ? pet.cat?.care?.[x.key]?.fx : x.cat === "food" ? pet.cat?.food?.[x.key] : x.cat === "toy" ? pet.cat?.toys?.[x.key] : null;
      const qtyRow = x.cat === "food" || (x.cat === "care" && careUsedUp(x.key)) ? h("div.chips", [1, 3, 5].map((n) => h("button.chip" + (qty === n ? ".on" : ""), { type: "button", onclick: (e) => { qty = n; e.currentTarget.parentElement.querySelectorAll(".chip").forEach((c) => c.classList.remove("on")); e.currentTarget.classList.add("on"); upd(); } }, `× ${n}`))) : null;
      upd();
      return h("div.stack", art, x.desc ? h("p.muted.center", x.desc) : null, fx ? h("p.center", h("small", fxText(fx))) : null, qtyRow, h("p.center", "You have ", h("b", String(s.coins)), " coins"), go);
    });
  }
  draw();
  const off = bus.on("pet", (ns) => { s = ns; draw(); });
  return () => { off(); offPage(); };
}

// ── style ──────────────────────────────────────────────────────────────────────
// Locked animals, accessories and outfits can be tried on here: the preview wears
// them, and a bar offers to buy them (the server checks the coins).
async function renderStyle(view) {
  const offPage = inPage(view);
  let s = await base(view);
  const p = looksOf(store.me);
  const st = { species: p.species, coat: p.coat, acc: p.acc, outfit: p.outfit, name: store.me.profile?.cat_name || "", tab: "sets" };
  const today = await seasonsOnToday();
  const body = h("div.stack.pet-maker");
  view.append(h("div.pet-head-slot"), tabs("style"), body);
  const name = h("input", { type: "text", maxlength: 20, placeholder: "Name" });
  name.addEventListener("input", () => (st.name = name.value));
  const LOOK = { species: "species", acc: "acc", outfit: "outfit" };
  const locked = () => Object.keys(LOOK).filter((k) => !ownedCount(st[k], k));
  const label = (k) => (k === "species" ? speciesOf(st.species).name : k === "acc" ? ACCESSORIES[st.acc] : OUTFITS[st.outfit]);
  function draw() {
    view.querySelector(".pet-head-slot").replaceChildren(head(s));
    // drag to turn it round; the same 3D pet changes clothes in place as you pick
    const preview = livePet("div.pet-preview", { species: st.species, coat: st.coat, acc: st.acc, outfit: st.outfit }, "style-preview", { spin: true });
    name.placeholder = coatOf(st.species, st.coat).name; name.value = st.name;
    const chips = (opts, get, set) => h("div.chips", opts.map(([k, l, isLocked]) => h("button.chip" + (get() === k ? ".on" : "") + (isLocked ? ".locked" : ""), { type: "button", "aria-pressed": String(get() === k), onclick: () => { set(k); draw(); } }, l)));
    const coatChip = ([k, c]) => { const b = h("button.coat-chip" + (st.coat === k ? ".on" : ""), { type: "button", title: c.name, "aria-label": c.name, onclick: () => { st.coat = k; draw(); } }); b.innerHTML = petSVG(st.species, k, "none", "none") + `<small>${c.name.replace(/[<>&]/g, "")}</small>`; return b; };
    // Each accessory / outfit as a card: your pet (animal and coat) wearing that piece with the
    // rest of what it has on, so pieces still mix and match freely across the two slots.
    const lookGrid = (cat, names) => h("div.set-grid.look-grid", Object.entries(names).filter(([k]) => !offSeason(k, cat, today)).map(([k, l]) => {
      const has = !!ownedCount(k, cat), on = st[cat] === k;
      const art = h("span.art"); art.innerHTML = petSVG(st.species, st.coat, cat === "acc" ? k : st.acc, cat === "outfit" ? k : st.outfit);
      return h("button.set-card.look-card" + (on ? ".on" : "") + (has ? ".owned" : ".locked"), { type: "button", "aria-pressed": String(on), onclick: () => { st[cat] = k; draw(); } },
        art, h("b", l), h("small", has ? (on ? "Wearing" : "Yours") : `🔒 ${priceOf(k, cat)} coins${pet.cat?.limited?.[k] ? " · 🎁" : ""}`));
    }));
    const coats = Object.entries(speciesOf(st.species).coats);
    const mine = store.me.profile?.cat_coat;
    if (mine && CUSTOM_RE.test(mine)) coats.unshift([mine, { ...coatOf(st.species, mine), name: "From photo" }]);
    // try-on: what's locked, and buying it (both pieces of a set: the set, at its price)
    const need = locked();
    const asSet = setFor(pet.cat?.sets, st.acc, st.outfit), setNow = asSet ? setStatus(asSet, pet.cat.sets[asSet], setsCtx(today)) : null;
    const tryBar = need.length ? h("div.pet-tryon",
      h("div.grow", h("b", `Trying on: ${need.map(label).join(", ")}`), h("br"), h("small.muted", `You have ${s.coins} coins`)),
      h("div.row.wrap", setNow?.available && need.some((k) => k !== "species")
        ? h("button.btn.small" + (s.coins >= setNow.cost ? "" : ".ghost"), { type: "button", disabled: s.coins < setNow.cost, onclick: () => buySet(setNow, true) }, `Buy the ${setNow.name} set · ${setNow.cost}`) : null,
      need.map((k) => {
        const price = priceOf(st[k], k);
        return h("button.btn.small" + (s.coins >= price ? "" : ".ghost"), { type: "button", disabled: s.coins < price, onclick: () => buy(k) }, `Buy ${label(k)} · ${price}`);
      }))) : null;
    const portrait = safeMedia(store.me.profile?.pet_photo);
    body.replaceChildren(
      preview,
      tryBar,
      h("button.btn.ghost.block", { type: "button", onclick: () => photoMaker({ species: ownedCount(st.species, "species") ? st.species : p.species, name: st.name.trim() || coatOf(st.species, st.coat).name,
        onSaved: (r) => { s = r; const q = looksOf(store.me); Object.assign(st, { species: q.species, coat: q.coat }); draw(); } }) }, "📷 Make my pet from a photo"),
      portrait ? h("div.row", h("img.pet-portrait", { src: portrait, alt: `${st.name || "Your pet"}'s portrait` }), h("small.muted.grow", "Your pet's portrait (your partner can see it)"),
        h("button.btn.small.ghost", { type: "button", onclick: async () => { try { await removePicture("pet_photo"); draw(); } catch (e) { toast(e.message || "Couldn't remove it"); } } }, "Remove")) : null,
      h("label.field", h("span", "Name"), name),
      h("div.field", h("span", "Animal"), chips(Object.entries(SPECIES).map(([k, x]) => [k, ownedCount(k, "species") ? `${x.icon} ${x.name}` : `🔒 ${x.icon} ${x.name} · ${priceOf(k, "species")}`, !ownedCount(k, "species")]), () => st.species, (k) => { st.species = k; st.coat = firstCoat(k); petVoice(k, "meow"); })),
      h("div.field", h("span", "Look"), h("div.coat-grid", coats.map(coatChip))),
      h("div.style-tabs.chips", { role: "tablist", "aria-label": "Wardrobe" }, [["sets", "✨ Sets"], ["acc", "🎀 Accessories"], ["outfit", "👕 Outfits"]].map(([k, l]) =>
        h("button.chip" + (st.tab === k ? ".on" : ""), { type: "button", role: "tab", "aria-selected": String(st.tab === k), onclick: () => { st.tab = k; draw(); } }, l))),
      st.tab === "sets" ? setsPanel()
        : st.tab === "acc" ? h("div.field", h("span", "Accessory"), lookGrid("acc", ACCESSORIES))
          : h("div.field", h("span", "Outfit"), lookGrid("outfit", OUTFITS)),
      h("small.muted", st.tab === "sets" ? "A set puts a matching accessory and outfit on in one tap. Mix and match each piece freely after, in Accessories and Outfits. 🎁 Limited-time holiday sets are on sale while the holiday lasts."
        : "Accessories and outfits use your theme's colours. Tap a 🔒 one to try it on first. Your partner sees your pet too."),
      h("div.grid2",
        h("button.btn.ghost", { type: "button", onclick: () => petVoice(st.species, ["meow", "trill", "purr", "mrrow"][Math.floor(Math.random() * 4)]) }, "Hear it"),
        h("button.btn", { type: "button", onclick: save, disabled: need.length > 0, title: need.length ? "Buy what you're trying on first, or pick something else" : null }, need.length ? "🔒 Buy to save" : "Save")));
  }
  function setsPanel() {
    const sets = listSets(pet.cat?.sets, setsCtx(today)), looks = { species: st.species, coat: st.coat };
    const pick = sets.find((x) => x.acc === st.acc && x.outfit === st.outfit);
    return h("div.stack",
      h("div.set-grid", sets.map((x) => setCard(x, looks, today, { on: x === pick, onclick: () => { st.acc = x.acc; st.outfit = x.outfit; draw(); } }))),
      pick ? (pick.owned
        ? h("button.btn.block", { type: "button", onclick: save }, `Wear the ${pick.name} look`)
        : h("button.btn.block", { type: "button", disabled: !pick.available || s.coins < pick.cost, onclick: () => buySet(pick, true) },
          s.coins >= pick.cost ? `Buy & wear · ${pick.cost} coins` : `Not enough coins yet · ${pick.cost}`)) : null);
  }
  async function buySet(x, wear = false) {
    const r = await petCall("buy-set", { set: x.key });
    if (!r) return;
    s = r; sfx("success");
    st.acc = x.acc; st.outfit = x.outfit;
    if (wear) { await save(); toast(`${x.name}: on, and in your wardrobe for good`); } else draw();
  }
  async function buy(k) {
    const r = await petCall("buy", { item: st[k], cat: k });
    if (!r) return;
    s = r; sfx("success"); toast(`${label(k)} is yours! Tap Save to wear it`); draw();
  }
  async function save() {
    const r = await petCall("looks", { species: st.species, coat: st.coat, acc: st.acc, outfit: st.outfit, name: st.name.trim() });
    if (!r) return;
    s = r;
    store.me.profile = { ...store.me.profile, cat_species: st.species, cat_coat: st.coat, cat_acc: st.acc, cat_outfit: st.outfit, cat_name: st.name.trim() };
    bus.emit("profile");
    toast(`Say hi to ${st.name.trim() || coatOf(st.species, st.coat).name}!`);
    draw();
  }
  draw();
  const off = bus.on("pet", (ns) => { s = ns; });
  return () => { off(); offPage(); };
}

// ── visiting: your partner's pet and friends' pets ─────────────────────────────
const roomWord = (r) => `${item(r?.wall)?.name || "Cosy"} room · ${(r?.items || []).length} things`;
async function renderVisit(view, params = []) {
  const offPage = inPage(view);
  let s = await base(view);
  view.append(h("div.pet-head-slot"), tabs("visit"));
  view.querySelector(".pet-head-slot").replaceChildren(head(s));
  const list = await loadVisitable();
  if (list === null) { view.append(h("p.muted.center", "Couldn't reach your friends' pets just now.")); return offPage; }
  if (!list.length) {
    view.append(h("div.card.center.pet-empty", sprite(looksOf(store.me), ".sit"),
      h("h3", "Pets visit each other"), h("p.muted", "Link with a partner or add friends, and you can visit their pets' rooms, say hi and send treats. It's optional: everything else works on your own."),
      h("div.row", store.partner ? null : h("a.btn", { href: "#/settings/partner" }, "Link a partner"), h("a.btn.ghost", { href: "#/friends" }, "Find friends"))));
    return offPage;
  }
  const mine = looksOf(store.me);
  const pets = visitOrder(list);
  let cur = pickVisit(pets, params[0]);
  const picker = h("div.pet-visit-pick", { role: "tablist", "aria-label": "Whose pet to visit" });
  const info = h("div.pet-visit-info"), roomBox = h("div.room-wrap"), btns = h("div.pet-actions");
  view.append(picker, info, roomBox, btns);
  let v = null, room = null, seq = 0;

  function drawPicker() {
    picker.replaceChildren(...pets.map((x) => {
      const l = fixLooks(x.looks), on = x.user_id === cur.user_id;
      return h("button.pet-visit-card" + (on ? ".on" : ""), { type: "button", role: "tab", "aria-selected": String(on), onclick: () => { if (!on) open(x); } },
        h("span.art", trusted(petSVG(l.species, l.coat, l.acc, l.outfit))),
        h("span.grow", h("b", l.name), h("small.muted", `${x.owner}${x.relation === "partner" ? " · partner" : ""}`),
          h("small", `${SPECIES[l.species]?.name || l.species} · ${moodWord(x.mood)}`), h("small.muted", roomWord(x.room))));
    }));
  }
  const partnerHere = () => canSendOver(cur);
  function draw() {
    if (!v) return;
    const l = fixLooks(v.looks);
    info.replaceChildren(h("div.row", sprite(l, `.${v.mood}${v.asleep ? ".sleep" : ".sit"}`, `visit:${v.user_id}`),
      h("div.grow", h("h3", `${v.owner}'s ${l.name}`), h("p.pet-feel", feeling(v, l.name)), h("small.muted", `${moodWord(v.mood)} · Bond level ${v.level}`))), meters(v));
    btns.replaceChildren(
      partnerHere() ? h("button.pet-act" + (s.visiting ? ".on" : ""), { type: "button", onclick: toggleVisit }, petIcon("visit", "🏡"), h("span", s.visiting ? `Call ${mine.name} home` : `Send ${mine.name} over`)) : null,
      h("button.pet-act", { type: "button", onclick: giveSheet }, petIcon("gift", "🎁"), h("span", "Give a treat")),
      h("button.pet-act", { type: "button", onclick: sayHi }, petIcon("cuddle", "💗"), h("span", "Say hi")));
  }
  const roomOpts = () => ({ state: { needs: needsNow(v), asleep: v.asleep }, room: v.room, looks: fixLooks(v.looks), guest: partnerHere() && s.visiting ? looksOf(store.me) : null });
  async function open(x) {
    cur = x; drawPicker();
    const my = ++seq, nv = await loadFriendPet(x.user_id);
    if (my !== seq) return;
    if (!nv) { info.replaceChildren(h("p.muted.center", `Couldn't reach ${x.owner}'s pet just now.`)); return; }
    v = nv;
    // One room for every pet you visit: switching pets updates it in place (the 3D pet changes its looks, no flash).
    if (room) room.update(roomOpts());
    else room = mountRoom(roomBox, { ...roomOpts(), label: `${v.owner}'s room` });
    room.el.setAttribute("aria-label", `${v.owner}'s room`);
    draw();
  }
  async function reload() { const nv = await loadFriendPet(cur.user_id); if (nv && nv.user_id === cur.user_id) { v = nv; room?.update(roomOpts()); draw(); } }
  async function toggleVisit() {
    const r = await petCall("visit", { on: !s.visiting });
    if (!r) return;
    s = r; room?.update({ guest: s.visiting ? mine : null });
    if (s.visiting) toast(r.gained?.xp ? `Playdate! Both pets are happier 💞` : `${mine.name} went over to play`);
    draw();
  }
  async function sayHi() {
    room?.cuddle();
    const r = await patFriendPet(cur.user_id);
    if (r && r.user_id === cur.user_id) { v = r; draw(); if (r.gained?.xp) toast(`💗 ${fixLooks(v.looks).name} loved that`); }
  }
  function giveSheet() {
    const theirName = fixLooks(v.looks).name;
    const foods = itemsIn("food").filter((f) => f.key !== "kibble" && ownedCount(f.key, "food") > 0);
    sheet(`A treat for ${theirName}`, (close) => h("div.stack",
      foods.length ? h("div.pet-pick", foods.map((f) => h("button.pet-pick-i", { type: "button", onclick: async () => {
        close(); const r = await petCall("give", { item: f.key, to: cur.user_id }); if (!r) return;
        s = r; room?.feed(f.key); toast(`🎁 Sent ${f.name.toLowerCase()} to ${theirName}`);
      } }, h("span.art", trusted(foodIcon(f.key))), h("b", f.name), h("small", `× ${ownedCount(f.key, "food")}`))))
        : h("p.muted", "Your pantry is empty. Treats from the shop or the daily present can be sent."),
      h("a.btn.ghost.block", { href: "#/pet/shop", onclick: close }, "Shop for treats")));
  }
  drawPicker();
  await open(cur);
  const offs = [bus.on("pet:remote", (m) => { if (m.by !== store.me?.id) reload(); }), bus.on("pet", (ns) => { s = ns; draw(); })];
  const iv = setInterval(draw, 30000);
  return () => { offs.forEach((o) => o()); clearInterval(iv); room?.destroy(); offPage(); };
}

// ── games ───────────────────────────────────────────────────────────────────────
async function renderGames(view) {
  const offPage = inPage(view);
  let s = await base(view);
  const looks = looksOf(store.me);
  const stage = h("div.pet-game");
  const all = h("div");
  view.append(h("div.pet-head-slot", head(s)), tabs("games"), h("h2.section-title", `Play with ${looks.name}`), stage, h("h2.section-title", "All games"), all);
  const capped = () => (s.today || {}).game >= (pet.cat?.caps?.game ?? 60);
  function intro() {
    stage.replaceChildren(
      capped() ? h("p.muted", h("small", "You've had today's coins from games: playing is still fun for your pet!")) : h("p.muted", h("small", `Every round is fun for ${looks.name} and earns a few coins (up to ${pet.cat?.caps?.game ?? 60} a day).`)),
      ...PET_GAMES.map(([key, title, desc]) => h("div.card.pet-game-card", sprite(looks, ".happy"),
        h("div.grow", h("b", title), h("br"), h("small.muted", desc), pet.cat?.games?.[key] ? [h("br"), h("small.fx", fxText(pet.cat.games[key]))] : null),
        h("button.btn", { type: "button", onclick: () => run(key) }, "Play"))));
  }
  async function run(key) {
    const [, title, , play] = PET_GAMES.find((g) => g[0] === key);
    const score = await play(stage, looks);
    const r = await petCall("game", { game: key, score });
    if (r) { s = r; view.querySelector(".pet-head-slot").replaceChildren(head(s)); }
    stage.replaceChildren(h("div.card.center.pet-game-card", h("div.grow", h("h3", `${title}: ${score} points!`), h("p", r?.gained?.coins ? `+${r.gained.coins} coins` : `${looks.name} had fun`),
      h("button.btn", { type: "button", onclick: () => run(key) }, "Again"), " ", h("button.btn.ghost", { type: "button", onclick: intro }, "Other games"))));
    if (score >= 15) confetti(30);
  }
  intro();
  const c = playRoutes.play.render(all);
  return () => { offPage(); if (typeof c === "function") c(); };
}

export const petRoutes = {
  pet: { title: () => petName(), render: renderRoom },
  "pet/shop": { title: () => "Pet shop", back: "#/pet", render: renderShop },
  "pet/style": { title: () => "Style", back: "#/pet", render: renderStyle },
  "pet/visit": { title: () => "Visit", back: "#/pet", render: renderVisit },
  "pet/games": { title: () => "Games", back: "#/pet", render: renderGames },
  "pet/talk": { title: () => `Talk to ${petName()}`, back: "#/pet", render: (view) => renderTalk(view) },
};
/** The pet area's own pages, for the menu. */
export const PET_PAGES = [["pet", "room", "🏡", "Room"], ["pet/shop", "shop", "🛍️", "Shop"], ["pet/style", "style", "🎀", "Style"], ["pet/visit", "visit", "💞", "Visit", true], ["pet/games", "games", "🎮", "Games"], ["pet/talk", "talk", "🗣️", "Talk"]];

// ── Home: how your pet is, and one tap to help ─────────────────────────────────
/** "Screen pet: On/Off": the pet that walks along the bottom of the screen (also in Settings). */
function screenPetToggle() {
  const label = () => `Screen pet: ${fxGet().cats ? "On" : "Off"}`;
  const b = h("button.btn.small.ghost.screen-pet-toggle", { type: "button", "aria-pressed": String(fxGet().cats), onclick: () => {
    const on = !fxGet().cats;
    fxSet({ cats: on });   // fx listeners start or stop the screen pets
    b.textContent = label(); b.setAttribute("aria-pressed", String(on));
  } }, label());
  return b;
}

export function petCard() {
  const box = h("section.card.pet-home", { "aria-label": "Your pet" }, h("small.muted", "…"));
  let s = null;
  const looks = () => looksOf(store.me);
  const QUICK = { hunger: ["feed", "🍚", "Feed", () => act("feed", "kibble")], fun: ["play", "🧶", "Play", () => act("play")], energy: ["sleep", "🌙", "Nap time", () => act("sleep")],
    clean: ["bathe", "🫧", "Bathe", () => act("bathe")], love: ["cuddle", "💗", "Cuddle", () => act("pet")] };
  function draw() {
    if (!s) return;
    const n = needsNow(s), l = looks(), k = lowest(n), asleep = asleepNow(s);
    const q = asleep ? ["cuddle", "💗", "Tuck in", () => act("pet")] : (k && n[k] < 70 && QUICK[k]) || QUICK.love;
    const spr = sprite(l, `.${moodOf(n)}${asleep ? ".sleep" : ".sit"}`, "card");
    box.replaceChildren(
      h("a.pet-home-go", { href: "#/pet", "aria-label": `Open ${l.name}'s room` }, spr),
      h("div.grow",
        h("a.pet-home-name", { href: "#/pet" }, h("b", l.name), h("small.muted", ` · Bond level ${s.level}`)),
        h("p.pet-feel", feeling(s, l.name)),
        careLine(s, l.name),
        h("div.pet-mini", NEEDS.map(([key, lab, e]) => h("span" + ((n[key] ?? 0) < 35 ? ".low" : ""), { title: `${lab} ${Math.round(n[key] ?? 0)}%` }, needIcon(key), h("i", h("b", { style: { width: `${Math.round(n[key] ?? 0)}%` } })))))),
      h("div.pet-home-acts",
        h("button.btn.small", { type: "button", onclick: async (e) => { e.currentTarget.disabled = true; spr.className = "pet-sprite happy"; petVoice(l.species, "purr"); const r = await q[3](); if (r) { s = r; draw(); } } }, petIcon(q[0], q[1]), " ", q[2]),
        s.daily ? h("a.btn.small.ghost", { href: "#/pet" }, petIcon("gift", "🎁"), " Present") : h("a.btn.small.ghost", { href: "#/pet" }, "Room"),
        screenPetToggle()));
  }
  wirePet();
  loadPet().then((x) => { s = x; draw(); }).catch(() => box.remove());
  const off = bus.on("pet", (x) => { if (!box.isConnected) { off(); return; } s = x; draw(); });
  // Your pet notices your check-ins: log water, a mood, sleep… and the card reacts.
  let t = 0;
  const offItems = bus.on("items", ({ kind } = {}) => {
    if (!box.isConnected) { offItems(); return; }
    if (!SC[kind]) return;
    clearTimeout(t);
    t = setTimeout(() => loadPet(true).then((x) => { const before = (s?.selfcare || []).filter((y) => y.done).length; s = x; draw();
      if ((x.selfcare || []).filter((y) => y.done).length > before) box.querySelector(".pet-sprite")?.classList.add("happy"); }).catch(() => {}), 600);
  });
  return box;
}

// One line under your pet on Today: what it noticed you logged, a gentle nudge for
// the next check-in, and the coins waiting for you (the server caps them per day).
function careLine(s, name) {
  const care = s.selfcare || [];
  if (!care.length) return null;
  const done = care.filter((x) => x.done), ready = done.filter((x) => !x.claimed), next = care.find((x) => !x.done);
  const msg = !done.length ? `${name} would love to see you check in today.`
    : done.length === care.length ? `${name} is so proud: every check-in done today!`
      : `${name} is happy you ${done.map((x) => SC[x.key][1].toLowerCase()).slice(0, 2).join(" and ")}.`;
  const collect = async (e) => {
    e.currentTarget.disabled = true;
    const r = await petCall("claim", dayBody());
    if (r) { toast(`+${r.gained.coins} coins for looking after yourself`, { big: true }); bus.emit("pet", r); }
  };
  return h("div.pet-care-line",
    h("small", msg, " ", next ? h("a", { href: SC_LINK[next.key] }, `${SC[next.key][1]}?`) : null),
    ready.length ? h("button.btn.small.ghost", { type: "button", onclick: collect }, `Collect ${ready.reduce((a, x) => a + x.coins, 0)} coins`) : null);
}
