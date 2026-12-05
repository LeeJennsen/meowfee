// chat/extras — the richer message types and tools: events with RSVP (and a
// calendar file), shared checklists, "remind me", round video notes, quick
// replies and chat insights.
import { h, store, toast, fail, sheet } from "../core.js";
import { clock } from "./format.js";
import { api, patch, post } from "../application/remote.js";

const pad = (n) => String(n).padStart(2, "0");
const localInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
// How an answer (vote, RSVP, tick) reaches the server: the partner chat by default; a
// friend chat passes its own.
const partnerAct = (m, body) => patch(`/api/messages/${m.id}`, body);
const nextHour = (plus = 1) => { const d = new Date(Date.now() + plus * 3600e3); d.setMinutes(0, 0, 0); return d; };

// ── events ────────────────────────────────────────────────────────────────
export function eventSheet(queue) {
  sheet("📅 New event", (close) => {
    const title = h("input", { placeholder: "What's happening? e.g. Dinner date", maxlength: 120 });
    const start = h("input", { type: "datetime-local", value: localInput(nextHour(24)) });
    const end = h("input", { type: "datetime-local" });
    const place = h("input", { placeholder: "Where? (optional)", maxlength: 200 });
    const note = h("textarea", { rows: 2, placeholder: "Details (optional)", maxlength: 1000 });
    const allDay = h("input", { type: "checkbox" });
    allDay.addEventListener("change", () => { start.type = end.type = allDay.checked ? "date" : "datetime-local"; });
    return h("div.stack", h("label.field", h("span", "Event"), title),
      h("div.grid2", h("label.field", h("span", "Starts"), start), h("label.field", h("span", "Ends"), end)),
      h("label.row", allDay, h("span", "All day")), h("label.field", h("span", "Place"), place), h("label.field", h("span", "Notes"), note),
      h("button.btn.block", { onclick: async () => {
        if (!title.value.trim()) return toast("Give the event a name");
        const at = new Date(start.value).getTime() / 1000;
        if (!at) return toast("Pick when it starts");
        const meta = { at, place: place.value.trim(), note: note.value.trim(), all_day: allDay.checked };
        if (end.value) meta.end = new Date(end.value).getTime() / 1000;
        close(); await queue({ kind: "event", body: title.value.trim(), meta });
      } }, "Send invite"));
  });
}

function icsDate(ts, allDay) {
  const d = new Date(ts * 1000);
  if (allDay) return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}
const icsText = (s = "") => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
export function downloadIcs(m) {
  const e = m.meta, allDay = !!e.all_day;
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//meowfee//chat//EN", "BEGIN:VEVENT", `UID:meowfee-${m.id}@meowfee`, `DTSTAMP:${icsDate(Date.now() / 1000)}`,
    allDay ? `DTSTART;VALUE=DATE:${icsDate(e.at, true)}` : `DTSTART:${icsDate(e.at)}`,
    e.end ? (allDay ? `DTEND;VALUE=DATE:${icsDate(e.end + 86400, true)}` : `DTEND:${icsDate(e.end)}`) : (allDay ? "" : `DTEND:${icsDate(e.at + 3600)}`),
    `SUMMARY:${icsText(m.body)}`, e.place ? `LOCATION:${icsText(e.place)}` : "", e.note ? `DESCRIPTION:${icsText(e.note)}` : "",
    "BEGIN:VALARM", "TRIGGER:-PT1H", "ACTION:DISPLAY", `DESCRIPTION:${icsText(m.body)}`, "END:VALARM", "END:VEVENT", "END:VCALENDAR"].filter(Boolean);
  const a = h("a", { href: URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar" })), download: `${m.body.slice(0, 40) || "event"}.ics` });
  document.body.append(a); a.click(); a.remove();
}

export function eventBlock(m, nameOf, act = partnerAct) {
  const e = m.meta || {}, start = new Date(e.at * 1000), rsvp = e.rsvp || {};
  const mineAns = rsvp[String(store.me.id)];
  const when = e.all_day ? start.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" })
    : start.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const endTxt = e.end ? ` – ${new Date(e.end * 1000).toLocaleString(undefined, e.all_day ? { day: "numeric", month: "short" } : { hour: "numeric", minute: "2-digit" })}` : "";
  const past = (e.end || e.at) * 1000 < Date.now();
  const days = Math.ceil((e.at * 1000 - Date.now()) / 86400e3);
  const answer = (v) => (ev) => { ev.stopPropagation(); act(m, { rsvp: mineAns === v ? "" : v }).catch(fail); };
  const labels = { yes: "✅ Going", maybe: "🤔 Maybe", no: "❌ Can't" };
  return h("div.event-card" + (past ? ".past" : ""),
    h("div.ev-date", h("small", start.toLocaleDateString(undefined, { month: "short" })), h("b", start.getDate())),
    h("div.grow",
      h("b.ev-title", m.body), h("small", `🕒 ${when}${endTxt}`),
      e.place ? h("a.ev-place", { href: `https://www.openstreetmap.org/search?query=${encodeURIComponent(e.place)}`, target: "_blank", rel: "noopener", onclick: (ev) => ev.stopPropagation() }, `📍 ${e.place}`) : null,
      e.note ? h("small.ev-note", e.note) : null,
      h("small.muted", past ? "This event has passed" : days > 1 ? `In ${days} days` : days === 1 ? "Tomorrow" : "Today"),
      h("div.ev-rsvp", Object.entries(labels).map(([v, l]) => h("button.chip" + (mineAns === v ? ".on" : ""), { onclick: answer(v), disabled: past }, l))),
      Object.keys(rsvp).length ? h("small.ev-who", Object.entries(rsvp).map(([uid, v]) => `${nameOf(Number(uid))}: ${labels[v]}`).join(" · ")) : null,
      h("button.btn.small.ghost", { onclick: (ev) => { ev.stopPropagation(); downloadIcs(m); } }, "🗓️ Add to calendar")));
}

// ── polls ──────────────────────────────────────────────────────────────────
export function pollSheet(queue) {
  sheet("Create poll", (close) => {
    const q = h("input", { placeholder: "Ask a question", maxlength: 300 });
    const opts = h("div.stack");
    const addOpt = (v = "") => { if (opts.children.length >= 12) return; const i = h("input", { placeholder: `Option ${opts.children.length + 1}`, maxlength: 100, value: v }); i.addEventListener("input", () => { if (i === opts.lastChild && i.value) addOpt(); }); opts.append(i); };
    addOpt(); addOpt();
    const multi = h("input", { type: "checkbox" });
    return h("div.stack", h("label.field", h("span", "Question"), q), h("span", "Options"), opts, h("label.row", multi, h("span", "Allow multiple answers")),
      h("button.btn.block", { onclick: async () => {
        const options = [...opts.querySelectorAll("input")].map((i) => i.value.trim()).filter(Boolean);
        if (!q.value.trim() || options.length < 2) return toast("Add a question and at least two options");
        close(); await queue({ kind: "poll", body: q.value.trim(), meta: { options, multi: multi.checked } });
      } }, "Send poll"));
  });
}

export function pollBlock(m, nameOf, act = partnerAct) {
  const meta = m.meta, votes = meta.votes || {}, voters = Object.keys(votes).length;
  const mineVotes = new Set(votes[String(store.me.id)] || []);
  const count = (i) => Object.values(votes).filter((v) => v.includes(i)).length;
  const vote = (i) => {
    let next;
    if (meta.multi) { next = new Set(mineVotes); next.has(i) ? next.delete(i) : next.add(i); next = [...next]; }
    else next = mineVotes.has(i) ? [] : [i];
    act(m, { vote: next }).catch(fail);
  };
  return h("div.poll",
    h("b.poll-q", "📊 ", m.body), h("small.muted", meta.multi ? "Choose one or more" : "Choose one"),
    (meta.options || []).map((o, i) => {
      const n = count(i), pctv = voters ? (100 * n) / voters : 0;
      const who = Object.entries(votes).filter(([, v]) => v.includes(i)).map(([uid]) => nameOf(Number(uid)));
      return h("button.poll-opt" + (mineVotes.has(i) ? ".on" : ""), { onclick: (e) => { e.stopPropagation(); vote(i); }, title: who.join(", ") },
        h("span.check", mineVotes.has(i) ? "✔" : ""), h("span.grow", o), h("small", n || ""),
        h("i.bar", { style: { width: `${pctv}%` } }));
    }),
    h("small.muted", `${voters} vote${voters === 1 ? "" : "s"}`));
}

// ── checklists ────────────────────────────────────────────────────────────
export function checklistSheet(queue) {
  sheet("📝 New list", (close) => {
    const title = h("input", { placeholder: "e.g. Groceries, Packing for Penang", maxlength: 120 });
    const items = h("div.stack");
    const addRow = (v = "") => {
      if (items.children.length >= 50) return;
      const i = h("input", { placeholder: `Item ${items.children.length + 1}`, maxlength: 120, value: v });
      i.addEventListener("input", () => { if (i === items.lastChild && i.value) addRow(); });
      i.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); (i.nextSibling || i).focus(); } });
      items.append(i);
    };
    addRow(); addRow();
    return h("div.stack", h("label.field", h("span", "List name"), title), h("span", "Items"), items,
      h("small.muted", "You can both tick items off and add more later."),
      h("button.btn.block", { onclick: async () => {
        const list = [...items.querySelectorAll("input")].map((i) => i.value.trim()).filter(Boolean);
        if (!title.value.trim() || !list.length) return toast("Add a name and at least one item");
        close(); await queue({ kind: "checklist", body: title.value.trim(), meta: { items: list } });
      } }, "Send list"));
  });
}

export function checklistBlock(m, nameOf, act = partnerAct) {
  const items = m.meta?.items || [], done = items.filter((i) => i.done).length;
  const add = h("input.cl-add", { placeholder: "＋ Add item", maxlength: 120, "aria-label": "Add an item", onclick: (e) => e.stopPropagation() });
  add.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter" && add.value.trim()) { act(m, { add_item: add.value.trim() }).catch(fail); add.value = ""; }
  });
  return h("div.checklist",
    h("b", "📝 ", m.body), h("div.cl-bar", h("i", { style: { width: `${items.length ? (100 * done) / items.length : 0}%` } })),
    h("small.muted", `${done} of ${items.length} done`),
    items.map((it, i) => h("button.cl-item" + (it.done ? ".done" : ""), { onclick: (e) => { e.stopPropagation(); act(m, { check: i }).catch(fail); }, title: it.done ? `Done by ${nameOf(it.done)}` : "" },
      h("span.check", it.done ? "✔" : ""), h("span.grow", it.t), it.done ? h("small", nameOf(it.done) === "You" ? "you" : nameOf(it.done)) : null)),
    items.length < 50 ? add : null);
}

// ── remind me ─────────────────────────────────────────────────────────────
export function remindSheet(m) {
  const opts = [["In 1 hour", 3600], ["In 3 hours", 3 * 3600], ["Tonight 8 PM", null, () => { const d = new Date(); d.setHours(20, 0, 0, 0); if (d < Date.now() + 60e3) d.setDate(d.getDate() + 1); return d; }],
    ["Tomorrow 9 AM", null, () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d; }], ["Next week", 7 * 86400]];
  sheet("⏰ Remind me", (close) => {
    const set = async (when) => {
      try { await post("/api/chat/reminders", { message_id: m.id, at: when.getTime() / 1000 }); toast(`I'll remind you ${when.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}`); close(); }
      catch (e) { fail(e); }
    };
    const custom = h("input", { type: "datetime-local", value: localInput(nextHour(2)) });
    return h("div.stack", h("small.muted", "Only you get the reminder (turn on notifications in chat info to get it when Meowfee is closed)."),
      ...opts.map(([l, secs, fn]) => h("button.btn.ghost.block", { onclick: () => set(fn ? fn() : new Date(Date.now() + secs * 1000)) }, l)),
      h("div.row", custom, h("button.btn", { onclick: () => set(new Date(custom.value)) }, "Set")));
  });
}

// ── round video notes ─────────────────────────────────────────────────────
const VTYPES = ["video/mp4;codecs=avc1,mp4a", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
export function recordVideoNote(onDone) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast("Video notes aren't supported in this browser");
  let stream, rec, chunks = [], started = 0, timer, facing = "user", finished = false;
  const video = h("video", { autoplay: true, muted: true, playsinline: true });
  const time = h("b.vn-time", "0:00");
  const ring = h("div.vn-ring", video);
  const recBtn = h("button.vn-rec", { "aria-label": "Start recording" });
  const flip = h("button.icon-btn", { "aria-label": "Switch camera", onclick: async () => { if (rec?.state === "recording") return; facing = facing === "user" ? "environment" : "user"; await open(); } }, "🔄");
  const closeSheet = sheet("Video note", (close) => h("div.vn", ring, time, h("div.row.center", flip, recBtn), h("small.muted.center", "Up to 60 seconds. Tap to start, tap again to send.")),
    { onClose: () => { clearInterval(timer); if (rec?.state === "recording") { finished = true; rec.stop(); } stream?.getTracks().forEach((t) => t.stop()); } });
  async function open() {
    stream?.getTracks().forEach((t) => t.stop());
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 480 }, height: { ideal: 480 } }, audio: { echoCancellation: true, noiseSuppression: true } });
      video.srcObject = stream; video.classList.toggle("mirror", facing === "user");
    } catch (e) { toast(e.name === "NotAllowedError" ? "Allow the camera and microphone to record" : "Couldn't open the camera"); closeSheet(); }
  }
  recBtn.addEventListener("click", () => {
    if (!stream) return;
    if (rec?.state === "recording") { rec.stop(); return; }
    const mimeType = VTYPES.find((t) => MediaRecorder.isTypeSupported(t)) || "";
    rec = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 900_000 } : {});
    chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      clearInterval(timer);
      const duration = (performance.now() - started) / 1000;
      stream.getTracks().forEach((t) => t.stop());
      if (finished) return; // closed without sending
      finished = true; closeSheet();
      if (duration < 1) return toast("Hold on a little longer");
      const type = (rec.mimeType || "video/webm").split(";")[0];
      onDone(new File([new Blob(chunks, { type })], `video-note.${type.includes("mp4") ? "mp4" : "webm"}`, { type }), Math.round(duration * 10) / 10);
    };
    rec.start(500); started = performance.now();
    recBtn.classList.add("on"); recBtn.setAttribute("aria-label", "Stop and send"); ring.classList.add("live");
    timer = setInterval(() => {
      const s = (performance.now() - started) / 1000;
      time.textContent = clock(s); ring.style.setProperty("--p", `${Math.min(100, (s / 60) * 100)}%`);
      if (s >= 60) rec.stop();
    }, 200);
  });
  open();
}

// ── quick replies ("/" in the message box) ─────────────────────────────────
export const DEFAULT_REPLIES = [["omw", "On my way! 🚗"], ["home", "Reached home safely 🏠"], ["eat", "Have you eaten? 🍚"], ["gn", "Good night, sweet dreams 🌙💕"], ["gm", "Good morning sunshine ☀️"], ["love", "I love you ❤️"], ["busy", "In a meeting, I'll text you after 🙏"]];
export const quickReplies = () => (Array.isArray(store.me?.profile?.quick_replies) ? store.me.profile.quick_replies : DEFAULT_REPLIES);

export function quickRepliesEditor() {
  sheet("⚡ Quick replies", (close) => {
    const rows = h("div.stack");
    const addRow = ([k, t] = ["", ""]) => {
      const key = h("input.qr-key", { value: k, placeholder: "shortcut", maxlength: 16, "aria-label": "Shortcut" });
      const text = h("input.grow", { value: t, placeholder: "Message", maxlength: 200, "aria-label": "Message" });
      const row = h("div.row", h("span", "/"), key, text, h("button.icon-btn", { "aria-label": "Remove", onclick: () => row.remove() }, "✕"));
      rows.append(row);
    };
    quickReplies().forEach(addRow);
    return h("div.stack", h("small.muted", "Type / in the message box to pick one, or /shortcut then space."), rows,
      h("button.btn.ghost.block", { onclick: () => addRow() }, "＋ Add"),
      h("button.btn.block", { onclick: async () => {
        const list = [...rows.children].map((r) => [r.querySelector(".qr-key").value.trim().replace(/^\//, "").toLowerCase(), r.querySelector(".grow").value.trim()]).filter(([k, t]) => k && t).slice(0, 20);
        try { const r = await patch("/api/me", { profile: { quick_replies: list } }); store.me = r.user; toast("Saved"); close(); } catch (e) { fail(e); }
      } }, "Save"));
  });
}

// ── insights ──────────────────────────────────────────────────────────────
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const dur = (s) => (s == null ? "—" : s < 60 ? `${Math.round(s)}s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);
export async function insightsSheet() {
  let st;
  try { st = await api(`/api/chat/stats?tz=${-new Date().getTimezoneOffset()}`); } catch (e) { return fail(e); }
  const total = Math.max(1, st.people.reduce((a, p) => a + p.messages, 0));
  const peak = Math.max(1, ...st.hours), peakDay = Math.max(1, ...st.weekdays);
  const busiest = st.hours.indexOf(Math.max(...st.hours));
  const bars = (vals, labels, max) => h("div.ins-bars", vals.map((v, i) => h("div.ins-bar", { title: `${labels[i]}: ${v}` }, h("i", { style: { height: `${(100 * v) / max}%` } }), h("small", labels[i]))));
  const me = st.people.find((p) => p.user_id === store.me.id) || st.people[0];
  sheet("📊 Chat insights", () => h("div.insights",
    h("div.ins-kpis",
      h("div", h("b", st.total.toLocaleString()), h("small", "messages")),
      h("div", h("b", `🔥 ${st.streak}`), h("small", "day streak"), h("small", `best ${st.best_streak}`)),
      h("div", h("b", st.active_days), h("small", "days chatting"))),
    st.first ? h("small.muted.center", `Since ${new Date(st.first * 1000).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}`) : null,
    h("h3", "Who texts more"),
    h("div.ins-split", st.people.map((p, i) => h("i", { class: i ? "you" : "me", style: { width: `${(100 * p.messages) / total}%` }, title: `${p.name}: ${p.messages}` }))),
    h("ul.list", st.people.map((p) => h("li", h("div.grow", h("b", p.user_id === store.me.id ? "You" : p.name), h("br"),
      h("small", `${p.messages.toLocaleString()} messages · ${p.words.toLocaleString()} words · ${p.kinds.photo || 0} photos · ${p.kinds.voice || 0} voice notes · ${p.kinds.sticker || 0} stickers`)),
      h("small", { title: "Typical time to reply" }, `↩︎ ${dur(p.median_reply_secs)}`)))),
    h("h3", "When you chat"),
    h("small.muted", `Busiest hour: ${busiest}:00–${busiest + 1}:00`),
    bars(st.hours, st.hours.map((_, i) => (i % 6 === 0 ? `${i}` : "")), peak),
    bars(st.weekdays, DAYS, peakDay),
    st.top_emoji.length ? [h("h3", "Favourite emoji"), h("div.ins-emoji", st.top_emoji.map(([e, n]) => h("span", { title: `${n}×` }, e, h("small", n))))] : null,
    st.top_reactions.length ? [h("h3", "Top reactions"), h("div.ins-emoji", st.top_reactions.map(([e, n]) => h("span", e, h("small", n))))] : null,
    me ? h("small.muted.center", { style: { display: "block", marginTop: "12px" } }, "Counted on your own server; nothing leaves it.") : null));
}
