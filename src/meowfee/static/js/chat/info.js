// chat/info — everything about the conversation: shared media, docs, links,
// starred and pinned messages, disappearing timer, wallpaper, receipts,
// notifications, scheduled messages, call history and export.
import { h, store, toast, fail, sheet, timeOf, bus } from "../core.js";
import { fileSize, fileIcon, firstUrl, clock, callIcon, callText } from "./format.js";
import { viewPhoto, uploadChatFile, compressImage } from "./media.js";
import { services } from "../application/services.js";
const pushSupported = () => services.device.push.supported(), pushOn = () => services.device.push.on();
const enablePush = () => services.device.push.enable(), disablePush = () => services.device.push.disable();
import { emojiPicker } from "./emoji.js";
import { avatarFill } from "../app/layout.js";
import { tapProfile } from "../app/profile.js";
import { quickRepliesEditor, insightsSheet } from "./extras.js";
import { notesMode, threadQs } from "./thread.js";
import { api, del, patch } from "../application/remote.js";

// [key, label, bubble colour] — Messenger-style chat themes
export const THEMES = [["", "Strawberry", "#f0679a"], ["berry", "Berry", "#b0306a"], ["ocean", "Ocean", "#2f7fd8"], ["matcha", "Matcha", "#3f9e6c"],
  ["lavender", "Lavender", "#8a6ad8"], ["sunset", "Sunset", "#f08a3c"], ["mono", "Mono", "#4a4a4a"], ["midnight", "Midnight", "#3b3f8f"]];
const FONTS = [["s", "Small"], ["m", "Medium"], ["l", "Large"], ["xl", "Extra large"]];

// [key, label, css class]
export const WALLPAPERS = [["", "Café", ""], ["hearts", "Hearts", "wp-hearts"], ["dots", "Polka", "wp-dots"], ["sakura", "Sakura", "wp-sakura"],
  ["matcha", "Matcha", "wp-matcha"], ["night", "Night", "wp-night"], ["plain", "Plain", "wp-plain"]];
const TIMERS = [[0, "Off"], [86400, "24 hours"], [604800, "7 days"], [7776000, "90 days"]];
const TABS = [["media", "Media"], ["gif", "GIFs"], ["file", "Docs"], ["link", "Links"], ["voice", "Voice"], ["event", "Events"], ["checklist", "Lists"], ["starred", "Starred"], ["pinned", "Pinned"]];

export function chatInfo(ctx) {
  const p = notesMode() ? null : store.partner;
  sheet(null, (close) => {
    const body = h("div.info-tab");
    const tabs = h("div.chips", TABS.map(([k, l]) => h("button.chip", { onclick: (e) => { tabs.querySelectorAll(".chip").forEach((c) => c.classList.remove("on")); e.target.classList.add("on"); load(k); } }, l)));
    const go = (id) => { close(); ctx.jump(id); };
    async function load(k) {
      body.replaceChildren(h("small.muted", "Loading…"));
      const qs = k === "starred" ? "starred=true" : `kind=${k}`;
      const rows = (await api(`/api/messages?limit=200&${qs}${threadQs()}`).catch(() => [])).reverse();
      if (!rows.length) return body.replaceChildren(h("p.muted.center", { media: "No photos or videos yet.", file: "No documents yet.", link: "No links yet.", voice: "No voice messages yet.", starred: "Long-press a message and tap ⭐ Star to keep it here.", pinned: "Nothing pinned right now.", gif: "No GIFs yet.", event: "No events yet. Tap 📎 → Event to plan one.", checklist: "No lists yet. Tap 📎 → Checklist." }[k]));
      if (k === "gif") return body.replaceChildren(h("div.media-grid", rows.map((m) => h("button", { style: { backgroundImage: `url(/media/${m.meta.file})` }, onclick: () => go(m.id), "aria-label": "GIF" }))));
      if (k === "media") {
        return body.replaceChildren(h("div.media-grid", rows.map((m) => m.meta.once ? h("button.once-tile", { onclick: () => go(m.id) }, "①")
          : h("button", { style: m.kind === "photo" ? { backgroundImage: `url(/media/${m.meta.file})` } : {}, onclick: () => viewPhoto(`/media/${m.meta.file}`, m.body, h("button.btn.small.ghost", { onclick: () => go(m.id) }, "Show in chat"), { video: m.kind === "video" }) },
            m.kind === "video" ? "🎥" : ""))));
      }
      body.replaceChildren(h("ul.list", rows.map((m) => {
        const who = m.user_id === store.me.id ? "You" : p.display_name;
        const when = new Date(m.created_at * 1000).toLocaleDateString();
        if (k === "file") return h("li.hit", { onclick: () => go(m.id) }, h("span.fi", fileIcon(m.meta.mime, m.meta.name)), h("div.grow", h("b", m.meta.name || "Document"), h("br"), h("small", `${fileSize(m.meta.size)} · ${who} · ${when}`)),
          h("a.btn.small.ghost", { href: `/media/${m.meta.file}`, download: m.meta.name || "", onclick: (e) => e.stopPropagation() }, "⬇"));
        if (k === "link") { const url = m.meta.preview?.url || firstUrl(m.body); return h("li.hit", { onclick: () => go(m.id) }, h("span.fi", "🔗"), h("div.grow", h("b", m.meta.preview?.title || url), h("br"), h("small", `${url} · ${when}`))); }
        if (k === "event") return h("li.hit", { onclick: () => go(m.id) }, h("span.fi", "📅"), h("div.grow", h("b", m.body), h("br"), h("small", `${new Date(m.meta.at * 1000).toLocaleString()}${m.meta.place ? " · " + m.meta.place : ""}`)));
        if (k === "checklist") { const it = m.meta.items || []; return h("li.hit", { onclick: () => go(m.id) }, h("span.fi", "📝"), h("div.grow", h("b", m.body), h("br"), h("small", `${it.filter((i) => i.done).length}/${it.length} done · ${when}`))); }
        if (k === "voice") return h("li.hit", { onclick: () => go(m.id) }, h("span.fi", "🎤"), h("div.grow", h("b", `${who} · ${clock(m.meta.duration || 0)}`), h("br"), h("small", when)));
        return h("li.hit", { onclick: () => go(m.id) }, h("div.grow", h("small", `${who} · ${when} ${timeOf(m.created_at)}`), h("br"), m.body || { photo: "📷 Photo", video: "🎥 Video", voice: "🎤 Voice message", file: "📄 Document", poll: "📊 Poll" }[m.kind] || ""));
      })));
    }

    const s = ctx.settings();
    const timerChips = h("div.chips", TIMERS.map(([v, l]) => h("button.chip" + (s.disappear === v ? ".on" : ""), { onclick: async () => {
      try { await patch("/api/chat/settings", { disappear: v }); toast(v ? `New messages disappear after ${l}` : "Disappearing messages off"); close(); } catch (e) { fail(e); }
    } }, l)));
    const wallIn = h("input", { type: "file", accept: "image/*", class: "hidden" });
    wallIn.addEventListener("change", async () => {
      const f = wallIn.files[0]; wallIn.value = "";
      if (!f) return;
      try { toast("Uploading wallpaper…"); const blob = await compressImage(f, 1600, 0.85); const up = await uploadChatFile(blob, "wallpaper.jpg"); await patch("/api/chat/settings", { wallpaper: `img:${up.file}` }); toast(store.partner ? "Wallpaper set for both of you" : "Wallpaper set"); }
      catch (e) { fail(e); }
    });
    const wallChips = h("div.wall-row", WALLPAPERS.map(([k, l, cls]) => h("button.wall" + (s.wallpaper === k ? ".on" : ""), { class: cls, "aria-label": `Wallpaper: ${l}`, onclick: async (e) => {
      try { await patch("/api/chat/settings", { wallpaper: k }); wallChips.querySelectorAll(".wall").forEach((w) => w.classList.remove("on")); e.currentTarget?.classList.add("on"); } catch (err) { fail(err); }
    } }, h("small", l))), h("button.wall.wall-photo" + (s.wallpaper?.startsWith("img:") ? ".on" : ""), { "aria-label": "Use your own photo", style: s.wallpaper?.startsWith("img:") ? { backgroundImage: `url(/media/${s.wallpaper.slice(4)})` } : {}, onclick: () => wallIn.click() }, h("small", "Photo")), wallIn);
    const dim = h("input", { type: "range", min: 0, max: 80, step: 5, value: s.dim || 0, "aria-label": "Dim wallpaper" });
    dim.addEventListener("change", () => patch("/api/chat/settings", { dim: Number(dim.value) }).catch(fail));
    const themeRow = h("div.theme-row", THEMES.map(([k, l, c]) => h("button.theme-dot" + ((s.theme || "") === k ? ".on" : ""), { style: { "--c": c }, "aria-label": `Theme: ${l}`, title: l, onclick: async (e) => {
      try { await patch("/api/chat/settings", { theme: k }); themeRow.querySelectorAll(".theme-dot").forEach((d) => d.classList.toggle("on", d === e.currentTarget)); } catch (err) { fail(err); }
    } }, h("small", l))));
    const prof = store.me.profile || {};
    const toggle = (checked, onChange) => { const i = h("input", { type: "checkbox", checked }); i.addEventListener("change", () => onChange(i)); return h("label.switch", i, h("span")); };
    const saveProfile = async (patchData) => { const r = await patch("/api/me", { profile: patchData }); store.me = r.user; bus.emit("chat:prefs"); };
    const fontChips = h("div.chips", FONTS.map(([k, l]) => h("button.chip" + ((prof.chat_font || "m") === k ? ".on" : ""), { onclick: async (e) => {
      fontChips.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c === e.currentTarget)); await saveProfile({ chat_font: k }).catch(fail);
    } }, l)));
    const reactRow = h("div.react-edit");
    const paintReacts = () => {
      const cur = Array.isArray(prof.quick_reactions) && prof.quick_reactions.length === 6 ? [...prof.quick_reactions] : ["❤️", "😂", "😮", "😢", "🙏", "👍"];
      reactRow.replaceChildren(...cur.map((r, i) => h("button", { "aria-label": `Change reaction ${i + 1}`, onclick: () => sheet("Pick a reaction", (c2) => emojiPicker(async (e) => {
        cur[i] = e; c2(); await saveProfile({ quick_reactions: cur }).catch(fail); prof.quick_reactions = cur; paintReacts();
      })) }, r)), h("button.btn.small.ghost", { onclick: async () => { await saveProfile({ quick_reactions: null }).catch(fail); prof.quick_reactions = null; paintReacts(); } }, "Reset"));
    };
    paintReacts();
    const schedBox = h("ul.list");
    api("/api/chat/scheduled").then((rows) => schedBox.replaceChildren(...(rows.length ? rows.map((r) => h("li", h("div.grow", h("b", (r.kind === "reminder" ? "⏰ Reminder: " : "") + r.body.slice(0, 80)), h("br"), h("small", `🕓 ${new Date(r.send_at * 1000).toLocaleString()}`)),
      h("button.btn.small.line", { onclick: async () => { await del(`/api/chat/scheduled/${r.id}`).catch(fail); toast("Cancelled"); close(); } }, "Cancel"))) : [h("li.muted", "Nothing scheduled. Hold the send button (or right-click it) to send later.")]))).catch(() => {});
    const callsBox = h("ul.list");
    api("/api/messages?limit=200").then((rows) => {
      const calls = rows.filter((m) => m.kind === "call").reverse().slice(0, 15);
      callsBox.replaceChildren(...(calls.length ? calls.map((m) => h("li", h("span.fi", callIcon(m.meta || {})), h("div.grow", h("b", { class: m.meta?.missed ? "bad-text" : "" }, callText(m.body)), h("br"), h("small", new Date(m.created_at * 1000).toLocaleString())))) : [h("li.muted", "No calls yet.")]));
    }).catch(() => {});

    const box = h("div.chat-info",
      p ? h("div.center", tapProfile(h("div.avatar.lg.you", { style: { margin: "0 auto" } }, avatarFill(p)), "partner"), h("h2", p.display_name), h("small.muted", `@${p.username}`))
        : h("div.center", h("div.avatar.lg", { style: { margin: "0 auto" } }, "🔖"), h("h2", "Notes to self"), h("small.muted", "Only you can see these")),
      tabs, body,
      h("h3", "Disappearing messages"), h("small.muted", p ? "New messages vanish for both of you after this time. Tap 🔖 Keep in chat on any message to save it." : "New notes vanish after this time. Tap 🔖 Keep in chat on any note to save it."), timerChips,
      h("h3", "Insights"),
      h("button.btn.ghost.block", { onclick: () => insightsSheet() }, "See your chat stats, streaks and favourite emoji"),
      h("h3", "Theme"), p ? h("small.muted", "Bubble colours for both of you.") : null, themeRow,
      h("h3", "Wallpaper"), wallChips,
      h("label.field", h("span", "Dim wallpaper"), dim),
      h("h3", "Chat preferences"),
      h("label.field", h("span", "Text size"), fontChips),
      h("ul.list",
        h("li", h("div.grow", h("b", "Enter key sends"), h("br"), h("small.muted", "Off: Enter adds a new line (Shift+Enter always does).")),
          toggle(prof.enter_send ?? !matchMedia("(pointer: coarse)").matches, (i) => saveProfile({ enter_send: i.checked }).catch(fail))),
        h("li", h("div.grow", h("b", "Message effects"), h("br"), h("small.muted", "Confetti, hearts and others, including from words like “happy birthday”.")),
          toggle(prof.chat_effects !== false, (i) => saveProfile({ chat_effects: i.checked }).catch(fail))),
        h("li", h("div.grow", h("b", "Send photos in HD"), h("br"), h("small.muted", "Sharper photos, bigger files. You can change it per send.")),
          toggle(!!prof.hd_photos, (i) => saveProfile({ hd_photos: i.checked }).catch(fail)))),
      h("label.field", h("span", "Quick reactions (double-tap uses the first)"), reactRow),
      h("button.btn.ghost.block", { onclick: () => quickRepliesEditor() }, "Quick replies (type / to use)"),
      p ? h("h3", "Privacy") : null,
      !p ? null : h("ul.list",
        h("li", h("div.grow", h("b", "Read receipts"), h("br"), h("small.muted", "If off, neither of you sees when messages are read; delivered ticks still show.")),
          toggle(prof.read_receipts !== false, (i) => saveProfile({ read_receipts: i.checked }).then(() => toast("Saved")).catch(fail)))),
      h("h3", "Notifications"),
      h("ul.list",
        h("li", h("div.grow", h("b", "When Meowfee is closed"), h("br"), h("small.muted", pushSupported() ? "Get a notification for new messages, even with the app closed." : "Not supported here. On iPhone, add Meowfee to your Home Screen first.")),
          pushSupported() ? toggle(pushOn(), async (i) => { try { if (i.checked) { await enablePush(); toast("Notifications on 🔔"); } else { await disablePush(); toast("Notifications off"); } } catch (e) { i.checked = !i.checked; fail(e); } }) : null),
        h("li", h("div.grow", h("b", "Show message text"), h("br"), h("small.muted", "Off shows just “New message” on your lock screen.")),
          toggle(prof.push_preview !== false, (i) => saveProfile({ push_preview: i.checked }).then(() => toast("Saved")).catch(fail)))),
      h("h3", "Scheduled messages & reminders"), schedBox,
      p ? [h("h3", "Calls"), callsBox] : null,
      h("h3", "Export"),
      h("a.btn.ghost.block", { href: "/api/chat/export", download: "meowfee-chat.txt" }, "Download the whole chat (.txt)"),
      h("a.btn.ghost.block", { href: "/api/chat/export.zip", download: "meowfee-chat.zip", style: { marginTop: "8px" } }, "Download chat with photos & files (.zip)"),
      h("small.muted.center", { style: { display: "block", marginTop: "10px" } }, "Messages are sent over HTTPS and stored only on your own Meowfee server."));
    tabs.firstChild.click();
    return box;
  });
}
