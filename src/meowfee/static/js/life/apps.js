// life/apps — "My apps": your links to banking, telco, chat and work apps and favourite sites,
// in your own sections (rename, colour, emoji, drag to reorder), with site icons fetched safely
// by the server, notes, search, pins on Home, quick-add suggestions and JSON import/export.
// Stored as items "applink" and "appsection" (private unless you share one with your partner).
import { h, toast, fail, sheet, confirmBox, formSheet } from "../core.js";
import { button, empty } from "../ui/kit.js";
import { addItem, loadItems, removeItem, saveItem } from "../ui/items.js";
import { api } from "../application/remote.js";

const BAD = /^(javascript|data|vbscript|file|blob|about|chrome|view-source):/i;
/** A link we're willing to save and open: https, or an app link (whatsapp://, tel:, mailto:…). */
export function safeLink(url) {
  const u = String(url || "").trim();
  if (!/^[a-z][a-z0-9+.-]{0,30}:/i.test(u) || /[\s<>"`]/.test(u) || BAD.test(u)) return null;
  if (/^http:/i.test(u)) return null;
  if (/^https:/i.test(u) && !/^https:\/\/[^/\s]+/i.test(u)) return null;
  return u;
}
const COLORS = ["#ff6c5f", "#f59e0b", "#16a34a", "#0ea5e9", "#6366f1", "#a855f7", "#ec4899", "#64748b"];

export const SUGGESTIONS = [
  ["🏦 Banks", [["Maybank2u", "https://www.maybank2u.com.my"], ["CIMB Clicks", "https://www.cimbclicks.com.my"], ["Public Bank", "https://www.pbebank.com"],
    ["RHB", "https://www.rhbgroup.com"], ["Hong Leong Connect", "https://www.hongleongconnect.my"], ["AmBank", "https://www.ambank.com.my"],
    ["Bank Islam", "https://www.bankislam.com"], ["DBS", "https://www.dbs.com.sg"], ["OCBC", "https://www.ocbc.com"], ["UOB", "https://www.uob.com.sg"],
    ["BCA", "https://www.bca.co.id"], ["GXBank", "https://gxbank.my"]]],
  ["👛 E-wallets", [["Touch 'n Go eWallet", "https://www.touchngo.com.my"], ["GrabPay", "https://www.grab.com"], ["Boost", "https://www.myboost.com.my"],
    ["ShopeePay", "https://shopeepay.com.my"], ["MAE", "https://www.maybank2u.com.my/maybank2u/malaysia/en/personal/services/digital_banking/mae.page"],
    ["BigPay", "https://www.bigpayme.com"], ["GoPay", "https://gopay.co.id"], ["PayNow", "https://www.abs.org.sg/consumer-banking/pay-now"]]],
  ["📶 Telcos", [["Maxis", "https://www.maxis.com.my"], ["CelcomDigi", "https://www.celcomdigi.com"], ["U Mobile", "https://www.u.com.my"],
    ["Unifi", "https://unifi.com.my"], ["Yes", "https://www.yes.my"], ["Hotlink", "https://www.hotlink.com.my"], ["Singtel", "https://www.singtel.com"]]],
  ["💬 Chat", [["WhatsApp", "https://web.whatsapp.com"], ["Telegram", "https://web.telegram.org"], ["Messenger", "https://www.messenger.com"],
    ["WeChat", "https://web.wechat.com"], ["LINE", "https://line.me"], ["Signal", "https://signal.org"], ["Discord", "https://discord.com/app"]]],
  ["💼 Work", [["Gmail", "https://mail.google.com"], ["Google Drive", "https://drive.google.com"], ["Google Calendar", "https://calendar.google.com"],
    ["Google Meet", "https://meet.google.com"], ["Outlook", "https://outlook.office.com"], ["Teams", "https://teams.microsoft.com"],
    ["OneDrive", "https://onedrive.live.com"], ["Microsoft 365", "https://www.office.com"], ["Slack", "https://app.slack.com"], ["Zoom", "https://zoom.us"]]],
  ["⭐ Everyday", [["Shopee", "https://shopee.com.my"], ["Lazada", "https://www.lazada.com.my"], ["Grab", "https://www.grab.com"], ["foodpanda", "https://www.foodpanda.my"],
    ["YouTube", "https://www.youtube.com"], ["Google Maps", "https://maps.google.com"], ["MySejahtera", "https://mysejahtera.moh.gov.my"], ["LHDN MyTax", "https://mytax.hasil.gov.my"]]],
];

function open(link) {
  const u = safeLink(link.url);
  if (!u) return toast("That link can't be opened");
  if (/^https:/i.test(u)) window.open(u, "_blank", "noopener,noreferrer");
  else location.href = u;   // app links: the phone opens the app
}
const initials = (n) => String(n || "?").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
function tileIcon(link, color) {
  if (link.icon && /^data:image\/(png|x-icon|vnd\.microsoft\.icon|jpeg|gif|webp);base64,/.test(link.icon)) return h("img.app-ico", { src: link.icon, alt: "" });
  return h("span.app-ico.txt", { style: { background: color || "#64748b" } }, link.emoji || initials(link.name));
}
async function fetchIcon(url) {
  if (!/^https:/i.test(url)) return "";
  try { return (await api(`/api/apps/icon?url=${encodeURIComponent(url)}`)).icon || ""; } catch { return ""; }
}

function linkForm(link, sections, done) {
  formSheet(link ? "Edit link" : "Add a link or app", [
    { name: "name", label: "Name", value: link?.name || "", required: true, placeholder: "Maybank2u, WhatsApp, Teams…" },
    { name: "url", label: "Link", value: link?.url || "https://", required: true, placeholder: "https://… or whatsapp://, tel:, mailto:" },
    { name: "section", label: "Section", type: "select", value: String(link?.section ?? ""), options: [["", "No section"], ...sections.map((s) => [String(s.id), `${s.emoji || ""} ${s.name}`])] },
    { name: "emoji", label: "Emoji instead of the site icon (optional)", value: link?.emoji || "" },
    { name: "notes", label: "Notes", type: "textarea", value: link?.notes || "", placeholder: "Account nickname, what it's for… (never passwords)" },
    { name: "private", label: "Only me (don't share with my partner)", type: "checkbox", value: link ? link.private !== false : true },
  ], async (d) => {
    const url = safeLink(d.url);
    if (!url) throw new Error("Use a full https:// link or an app link like whatsapp:// (no javascript: or data:)");
    const icon = d.emoji ? "" : (link?.url === url && link?.icon) || (await fetchIcon(url));
    const data = { name: d.name.trim(), url, section: d.section ? Number(d.section) : null, emoji: d.emoji.trim(), notes: d.notes, icon, private: !!d.private, pinned: !!link?.pinned, order: link?.order ?? Date.now() % 100000 };
    if (link) await saveItem("applink", link.id, data); else await addItem("applink", data);
    done?.();
  }, { submit: link ? "Save" : "Add" });
}

function sectionForm(sec, done) {
  formSheet(sec ? "Edit section" : "New section", [
    { name: "name", label: "Name", value: sec?.name || "", required: true, placeholder: "Banking, Chat, Work…" },
    { name: "emoji", label: "Icon", type: "chips", value: sec?.emoji || "📁", options: ["📁", "🏦", "👛", "📶", "💬", "💼", "🛒", "🎮", "📺", "🏥", "✈️", "⭐"] },
    { name: "color", label: "Colour", type: "chips", value: sec?.color || COLORS[0], options: COLORS },
  ], async (d) => {
    const data = { name: d.name.trim(), emoji: d.emoji, color: d.color, order: sec?.order ?? Date.now() % 100000 };
    if (sec) await saveItem("appsection", sec.id, data); else await addItem("appsection", data);
    done?.();
  }, { submit: "Save" });
}

function suggestSheet(sections, done) {
  sheet("Quick add", (close) => h("div.stack", SUGGESTIONS.map(([group, items]) => h("div",
    h("b", group),
    h("div.chips", items.map(([name, url]) => h("button.chip", { type: "button", onclick: async (e) => {
      e.currentTarget.disabled = true;
      try {
        const label = group.replace(/^\S+\s/, "");
        let sec = sections.find((s) => s.name.toLowerCase() === label.toLowerCase());
        if (!sec) { sec = await addItem("appsection", { name: label, emoji: group.split(" ")[0], color: COLORS[sections.length % COLORS.length], order: sections.length }); sections.push(sec); }
        await addItem("applink", { name, url, section: sec.id, icon: await fetchIcon(url), private: true, order: Date.now() % 100000 });
        toast(`Added ${name}`); done?.();
      } catch (err) { fail(err); e.currentTarget.disabled = false; }
    } }, name))))), h("button.btn.block.ghost", { type: "button", onclick: close }, "Done")));
}

async function exportJson() {
  const [links, sections] = await Promise.all([loadItems("applink"), loadItems("appsection")]);
  const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]).filter(([, v]) => v !== undefined));
  const data = { meowfee: "apps", version: 1, sections: sections.map((s) => pick(s, ["id", "name", "emoji", "color", "order"])),
    links: links.map((l) => pick(l, ["name", "url", "section", "emoji", "icon", "notes", "pinned", "order"])) };
  const a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })), download: "my-apps.json" });
  document.body.append(a); a.click(); a.remove();
}
async function importJson(done) {
  const input = h("input", { type: "file", accept: "application/json,.json" });
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f || f.size > 2_000_000) return toast("Pick a My apps .json file (under 2 MB)");
    let data;
    try { data = JSON.parse(await f.text()); } catch { return toast("That file isn't JSON"); }
    if (data?.meowfee !== "apps" || !Array.isArray(data.links)) return toast("That isn't a My apps export");
    const ids = new Map();
    let n = 0, skipped = 0;
    for (const s of (data.sections || []).slice(0, 100)) {
      try { const made = await addItem("appsection", { name: String(s.name || "Section").slice(0, 40), emoji: String(s.emoji || "").slice(0, 16), color: /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : "", order: Number(s.order) || 0 }); ids.set(s.id, made.id); } catch {}
    }
    for (const l of data.links.slice(0, 1000)) {
      const url = safeLink(l.url);
      if (!url || !l.name) { skipped++; continue; }
      try {
        await addItem("applink", { name: String(l.name).slice(0, 60), url, section: ids.get(l.section) ?? null, emoji: String(l.emoji || "").slice(0, 16),
          icon: typeof l.icon === "string" && /^data:image\/(png|x-icon|vnd\.microsoft\.icon|jpeg|gif|webp);base64,/.test(l.icon) ? l.icon : "", notes: String(l.notes || "").slice(0, 1000), pinned: !!l.pinned, private: true, order: Number(l.order) || 0 });
        n++;
      } catch { skipped++; }
    }
    toast(`Imported ${n} link${n === 1 ? "" : "s"}${skipped ? `, skipped ${skipped}` : ""}`); done?.();
  };
  input.click();
}

/** Pinned links as a row of tiles for Home (empty when there are none). */
export function pinnedApps() {
  const box = h("div.app-pins", { hidden: true });
  loadItems("applink").then((links) => {
    const pins = links.filter((l) => l.pinned).sort((a, b) => (a.order || 0) - (b.order || 0)).slice(0, 12);
    if (!pins.length) return;
    box.hidden = false;
    box.append(...pins.map((l) => h("button.app-tile.small", { type: "button", title: l.name, onclick: () => open(l) }, tileIcon(l), h("span", l.name))),
      h("a.app-tile.small.more", { href: "#/today/apps", title: "My apps" }, h("span.app-ico.txt", "⋯"), h("span", "All")));
  }).catch(() => {});
  return box;
}

export async function apps(params, state, redraw) {
  const [links, sections] = await Promise.all([loadItems("applink"), loadItems("appsection")]);
  sections.sort((a, b) => (a.order || 0) - (b.order || 0));
  const q = (state.q || "").toLowerCase();
  const match = (l) => !q || [l.name, l.url, l.notes].some((x) => String(x || "").toLowerCase().includes(q));
  const search = h("input.tool-search", { type: "search", placeholder: "Search your apps and links", value: state.q || "", "aria-label": "Search" });
  let tm = 0;
  search.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(() => { state.q = search.value; redraw(); setTimeout(() => document.querySelector(".apps-page .tool-search")?.focus(), 0); }, 300); });

  const tile = (l, color) => h("div.app-tile", { draggable: "false" },
    h("button.app-open", { type: "button", title: l.notes || l.url, onclick: () => open(l) }, tileIcon(l, color), h("span", l.name)),
    h("button.icon-btn.app-more", { type: "button", "aria-label": `Options for ${l.name}`, onclick: () => sheet(l.name, (close) => h("div.stack",
      l.notes ? h("p.muted", l.notes) : null, h("small.muted.no-i18n", l.url),
      button(l.pinned ? "Unpin from Home" : "Pin to Home", async () => { await saveItem("applink", l.id, { ...l, pinned: !l.pinned }).catch(fail); close(); redraw(); }, { icon: "star" }),
      button("Edit", () => { close(); linkForm(l, sections, redraw); }, { icon: "edit" }),
      button("Refresh icon", async () => { const icon = await fetchIcon(l.url); if (!icon) return toast("No icon found for that site"); await saveItem("applink", l.id, { ...l, icon, emoji: "" }).catch(fail); close(); redraw(); }, { icon: "refresh" }),
      button("Delete", async () => { if (await confirmBox(`Delete “${l.name}”?`, { ok: "Delete", danger: true })) { await removeItem("applink", l.id).catch(fail); close(); redraw(); } }, { icon: "trash" }))) }, "⋯"));

  // drag a section by its handle to reorder (pointer events: works with touch too)
  const list = h("div.app-sections");
  const startDrag = (e, el) => {
    e.preventDefault();
    el.classList.add("dragging");
    const move = (ev) => {
      const after = [...list.children].find((c) => c !== el && ev.clientY < c.getBoundingClientRect().top + c.offsetHeight / 2);
      list.insertBefore(el, after || null);
    };
    const up = async () => {
      document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up);
      el.classList.remove("dragging");
      const order = [...list.children].map((c) => Number(c.dataset.id)).filter(Boolean);
      for (const [i, id] of order.entries()) { const s = sections.find((x) => x.id === id); if (s && s.order !== i) await saveItem("appsection", id, { ...s, order: i }).catch(() => {}); }
    };
    document.addEventListener("pointermove", move); document.addEventListener("pointerup", up);
  };
  for (const s of sections) {
    const mine = links.filter((l) => l.section === s.id && match(l)).sort((a, b) => (a.order || 0) - (b.order || 0));
    if (q && !mine.length) continue;
    const el = h("section.card.app-sec", { "data-id": s.id, style: { borderTop: `4px solid ${s.color || "#64748b"}` } });
    const handle = h("button.icon-btn.app-drag", { type: "button", "aria-label": "Drag to reorder", title: "Drag to reorder" }, "⠿");
    handle.addEventListener("pointerdown", (e) => startDrag(e, el));
    el.append(h("div.row.between", h("div.row", handle, h("b", `${s.emoji || "📁"} ${s.name}`)),
      h("div.row",
        h("button.icon-btn", { type: "button", "aria-label": "Edit section", onclick: () => sectionForm(s, redraw) }, "✎"),
        h("button.icon-btn", { type: "button", "aria-label": "Delete section", onclick: async () => {
          if (!(await confirmBox(`Delete the section “${s.name}”? Its links are kept, without a section.`, { ok: "Delete", danger: true }))) return;
          for (const l of links.filter((x) => x.section === s.id)) await saveItem("applink", l.id, { ...l, section: null }).catch(() => {});
          await removeItem("appsection", s.id).catch(fail); redraw();
        } }, "🗑"))),
      mine.length ? h("div.app-grid", mine.map((l) => tile(l, s.color))) : h("p.muted", h("small", "No links here yet.")));
    list.append(el);
  }
  const loose = links.filter((l) => !sections.some((s) => s.id === l.section) && match(l));
  if (loose.length) list.append(h("section.card.app-sec", h("b", "📌 Other"), h("div.app-grid", loose.map((l) => tile(l)))));

  return h("div.apps-page",
    h("div.row.wrap", search),
    h("div.chips",
      h("button.chip", { type: "button", onclick: () => linkForm(null, sections, redraw) }, "➕ Link or app"),
      h("button.chip", { type: "button", onclick: () => sectionForm(null, redraw) }, "📁 Section"),
      h("button.chip", { type: "button", onclick: () => suggestSheet(sections, redraw) }, "✨ Quick add"),
      h("button.chip", { type: "button", onclick: () => exportJson().catch(fail) }, "⬇️ Export"),
      h("button.chip", { type: "button", onclick: () => importJson(redraw) }, "⬆️ Import")),
    links.length || sections.length ? list
      : empty({ icon: "grid", title: "Your apps, in one place", text: "Save links to your bank, telco, chat and work apps and favourite sites. Pin the ones you use most to Home.", action: { label: "Quick add", onclick: () => suggestSheet(sections, redraw) } }),
    h("p.muted", h("small", "Links open the app or site; Meowfee never sees your logins. Private to you unless you untick “Only me”.")));
}
