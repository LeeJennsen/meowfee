// community/chat — your chats and message requests, starting a chat or a group, and
// a conversation: text, photos, videos, voice notes, shared posts, replies,
// reactions, editing, unsending, read receipts, typing, and group settings.
import { h, bus, store, toast, fail, sheet, confirmBox, dateLabel, dayKey } from "../core.js";
import { card, list, row, empty, button, choose, glyph, banner } from "../ui/kit.js";
import { S, BASE, CHATS, chatHref, openPerson, sapi, post, del, avatar, nameOf, rich, when, pickFile, upload, report, blockPerson, setUnread, refreshUnread } from "./shared.js";
import { startRecording, voicePlayer, waveform } from "../chat/voice.js";
import { clock, fileSize, fileIcon } from "../chat/format.js";
import { startCall } from "../chat/calls.js";
import { plainIcon } from "../app/icons.js";

const QUICK = ["❤️", "😂", "😮", "😢", "🙏", "👍"];
const chatAvatar = (c) => avatar({ name: c.title, avatar: c.avatar });
const preview = (c) => {
  const m = c.last;
  if (!m) return c.state === "request" ? "Wants to message you" : "Say hi 👋";
  if (m.deleted) return "Message unsent";
  const who = m.user === store.me.id ? "You: " : c.kind === "group" ? `${c.members.find((x) => x.id === m.user)?.name?.split(" ")[0] || "Someone"}: ` : "";
  return who + ({ photo: "📷 Photo", video: "🎬 Video", voice: "🎤 Voice message", file: `📎 ${m.meta?.name || "File"}`, call: m.body || "📞 Call", post: "↗ Shared a post", system: m.body }[m.kind] || m.body);
};

// ── the list ──
export async function chatList(redraw) {
  let r;
  try { r = await sapi("/chats"); } catch (e) { return [empty({ icon: "alert", title: "Couldn't load your chats", text: e.message })]; }
  const item = (c) => row({ lead: chatAvatar(c), title: h("span.no-i18n", c.title),
    sub: h("span.no-i18n" + (c.unread ? ".c-unread-t" : ""), preview(c)), value: when(c.at),
    badge: c.unread && !c.muted ? h("span.c-count", String(c.unread)) : c.muted ? "🔕" : null,
    onclick: () => (location.hash = chatHref(c.id)) });
  return [
    h("div.row.c-chat-tools", button("New chat", () => newChat(), { icon: "add", kind: "" }), button("New group", () => newGroup(), { icon: "users" })),
    r.requests.length ? card({ title: `Message requests (${r.requests.length})`, icon: "bell", cls: "c-requests" },
      h("small.muted", "From people who aren't your friends. They won't know you've seen it until you accept."), list(r.requests.map(item))) : null,
    r.chats.length ? card({}, list(r.chats.map(item)))
      : empty({ icon: "chat", title: "No chats yet", text: "Message a friend, or make a group.", action: { label: "New chat", onclick: () => newChat() } }),
  ];
}

async function friendsList() { return (await sapi("/friends")).friends; }

export async function newChat() {
  let friends = [];
  try { friends = await friendsList(); } catch (e) { return fail(e); }
  sheet("New chat", (close) => {
    const q = h("input", { type: "search", placeholder: "Search friends or anyone by name", "aria-label": "Search" });
    const box = h("div");
    const draw = async () => {
      const t = q.value.trim().toLowerCase();
      let people = friends.filter((f) => !t || f.name.toLowerCase().includes(t) || f.username.includes(t));
      if (t.length >= 2) { try { const more = await sapi(`/search?q=${encodeURIComponent(t)}`); people = [...people, ...more.filter((m) => !people.some((p) => p.id === m.id))]; } catch {} }
      box.replaceChildren(people.length ? list(people.map((p) => row({ lead: avatar(p), title: nameOf(p), sub: h("span.no-i18n", `@${p.username}${friends.some((f) => f.id === p.id) ? " · friend" : ""}`), chevron: true,
        onclick: async () => { try { const c = await post(`/chats/dm/${p.id}`); close(); location.hash = chatHref(c.id); } catch (e) { fail(e); } } })))
        : h("p.muted", t ? "No one found" : "Add friends first, or search for someone."));
    };
    let tm = 0;
    q.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(draw, 250); });
    draw();
    return h("div.stack", q, box);
  });
}

export async function newGroup(preset = []) {
  let friends = [];
  try { friends = await friendsList(); } catch (e) { return fail(e); }
  if (!friends.length) return toast("Groups are made with friends: add some first");
  sheet("New group", (close) => {
    const title = h("input.no-i18n", { maxlength: 60, placeholder: "Group name", "aria-label": "Group name" });
    const picked = new Set(preset);
    const go = h("button.btn.block", { type: "button" }, "Create group");
    const items = friends.map((f) => {
      const cb = h("input", { type: "checkbox", checked: picked.has(f.id), "aria-label": f.name });
      cb.addEventListener("change", () => { cb.checked ? picked.add(f.id) : picked.delete(f.id); go.textContent = picked.size ? `Create group (${picked.size + 1})` : "Create group"; });
      return h("label.c-pick", cb, avatar(f, "xs"), nameOf(f));
    });
    go.addEventListener("click", async () => {
      if (!title.value.trim()) return toast("Name the group");
      if (!picked.size) return toast("Pick at least one friend");
      go.disabled = true;
      try { const c = await post("/chats/group", { title: title.value, users: [...picked] }); close(); location.hash = chatHref(c.id); } catch (e) { fail(e); go.disabled = false; }
    });
    return h("div.stack", title, h("div.c-picks", items), go);
  });
}

// ── a conversation ──
export async function conversation(view, chatId, setTitle) {
  let data;
  try { data = await sapi(`/chats/${chatId}`); } catch (e) { view.append(empty({ icon: "alert", title: "This chat isn't available", text: e.message, action: { label: "All chats", onclick: () => (location.hash = CHATS) } })); return () => {}; }
  let chat = data.chat, msgs = data.messages, more = data.more, replyTo = null, editing = null, typingT = 0;
  const me = store.me.id;
  const byId = () => Object.fromEntries(chat.members.map((m) => [m.id, m]));
  setTitle?.(chat.title);

  const head = h("div.c-chead");
  const scroller = h("div.c-msgs", { role: "log", "aria-live": "polite" });
  const typing = h("small.c-typing.muted");
  const composer = h("div.c-composer");
  const root = h("div.c-chat", head, scroller, typing, composer);
  view.append(root);

  const drawHead = () => head.replaceChildren(
    h("button.icon-btn.chat-back", { type: "button", "aria-label": "All chats", onclick: () => (location.hash = CHATS) }, glyph("back")),
    chatAvatar(chat),
    h("div.grow", h("b.no-i18n", chat.title), h("small.muted.no-i18n", chat.kind === "group" ? chat.members.filter((m) => m.state === "active").map((m) => m.name.split(" ")[0]).join(", ") : `@${chat.members.find((m) => m.id !== me)?.username || ""}`)),
    canCall() ? h("button.icon-btn", { type: "button", "aria-label": "Voice call", onclick: () => call(false) }, plainIcon("phone")) : null,
    canCall() ? h("button.icon-btn", { type: "button", "aria-label": "Video call", onclick: () => call(true) }, plainIcon("video")) : null,
    chat.kind === "dm" ? h("button.icon-btn", { type: "button", "aria-label": "Watch together", title: "Watch together", onclick: async () => { const { openFriendRoom } = await import("../rooms.js"); openFriendRoom(chat.members.find((m) => m.id !== me)?.id); } }, plainIcon("watch", "🍿")) : null,
    h("button.icon-btn", { type: "button", "aria-label": "Chat settings", onclick: settings }, glyph("more")));
  const other = () => chat.members.find((m) => m.id !== me);
  // calls are between friends only (the server refuses the rest)
  const canCall = () => chat.kind === "dm" && chat.state === "active" && !chat.blocked && !!chat.friend && !!other();
  const call = (video) => {
    const o = other();
    if (o) startCall(video, { peer: { id: o.id, name: o.name, avatar: o.avatar || null }, chat: chatId });
  };

  // ── messages ──
  const atBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  const bottom = () => { scroller.scrollTop = scroller.scrollHeight; };
  function draw(keepPlace = false) {
    const prevH = scroller.scrollHeight, prevTop = scroller.scrollTop, stick = atBottom();
    const people = byId();
    const out = [];
    if (more) out.push(h("div.center", button("Earlier messages", loadOlder, { icon: "clock" })));
    let lastDay = "";
    msgs.forEach((m, i) => {
      const day = new Date(m.at * 1000).toDateString();
      if (day !== lastDay) { lastDay = day; out.push(h("div.c-day", dateLabel(dayKey(new Date(m.at * 1000))))); }
      out.push(m.kind === "system" ? h("div.c-sys.no-i18n", m.body) : bubble(m, people, msgs[i - 1]));
    });
    const seen = seenLine(people);
    if (seen) out.push(seen);
    scroller.replaceChildren(...out);
    if (keepPlace) scroller.scrollTop = scroller.scrollHeight - prevH + prevTop;
    else if (stick || !prevH) bottom();
  }
  function seenLine(people) {
    const mine = [...msgs].reverse().find((m) => m.user === me && !m.deleted && m.kind !== "system");
    if (!mine || msgs[msgs.length - 1]?.id !== mine.id) return null;
    const readers = chat.members.filter((m) => m.id !== me && m.last_read >= mine.id);
    if (!readers.length) return null;
    return h("div.c-seen.muted", chat.kind === "dm" ? "Seen" : `Seen by ${readers.map((r) => people[r.id]?.name?.split(" ")[0] || "").join(", ")}`);
  }
  function bubble(m, people, prev) {
    const mine = m.user === me, who = people[m.user];
    const first = !prev || prev.user !== m.user || prev.kind === "system" || m.at - prev.at > 300;
    const body = h("div.c-b-body");
    if (m.deleted) body.append(h("i.muted", mine ? "You unsent a message" : "Message unsent"));
    else {
      if (m.meta.reply_to) {
        const r = m.meta.reply_to;
        body.append(h("div.c-quote.no-i18n", h("b", r.user === me ? "You" : people[r.user]?.name || "Someone"), h("span", r.body || { photo: "📷 Photo", video: "🎬 Video", voice: "🎤 Voice message", file: "📎 File", post: "↗ Post" }[r.kind] || "Message")));
      }
      const url = typeof m.meta.url === "string" && m.meta.url.startsWith("/social/media/") ? m.meta.url : null;
      if (m.kind === "photo" && url) body.append(h("button.c-mshot", { type: "button", "aria-label": "Open photo", onclick: async () => (await import("../chat/media.js")).viewPhoto(url, "") }, h("img", { src: url, alt: "", loading: "lazy" })));
      else if (m.kind === "video" && url) body.append(h("video.c-mvid", { src: url, controls: true, playsinline: true, preload: "metadata" }));
      else if (m.kind === "voice" && url) body.append(voicePlayer({ id: m.id, meta: { duration: m.meta.duration, peaks: m.meta.peaks } }, { mine, getSrc: async () => url }));
      else if (m.kind === "file" && url) body.append(h("a.c-mfile.no-i18n", { href: url, download: m.meta.name || "file", target: "_blank", rel: "noopener" },
        h("span.c-mfile-ic", fileIcon(m.meta.type, m.meta.name || "")), h("span.c-mfile-t", h("b", m.meta.name || "File"), h("small.muted", fileSize(m.meta.size || 0)))));
      else if (m.kind === "call") body.append(h("div.c-mcall.no-i18n" + (m.meta.missed ? ".missed" : ""), m.body || "Call"));
      else if (m.kind === "post") body.append(sharedPost(m.meta.post));
      if (m.body && m.kind !== "call") body.append(rich(m.body, "div.c-mtext"));
    }
    const reacts = Object.entries(m.reactions || {}).filter(([, us]) => us.length);
    const el = h("div.c-b" + (mine ? ".mine" : "") + (first ? ".first" : ""), { "data-id": m.id },
      !mine && chat.kind === "group" && first ? h("small.c-b-who.no-i18n", who?.name || "Someone") : null,
      h("div.c-b-row",
        !mine && chat.kind === "group" ? (first ? h("button.c-av-btn", { type: "button", onclick: () => who && openPerson(who), "aria-label": who?.name || "" }, avatar(who || {}, "xs")) : h("span.c-av-gap")) : null,
        h("div.c-b-in", { tabindex: "0", role: "button", "aria-label": "Message options" }, body,
          h("small.c-b-time", when(m.at), m.edited ? " · edited" : ""))),
      reacts.length ? h("div.c-reacts", reacts.map(([e, us]) => h("button.c-react" + (us.includes(me) ? ".on" : ""), { type: "button", onclick: () => react(m, e), title: us.map((u) => people[u]?.name || "").join(", ") }, `${e}${us.length > 1 ? ` ${us.length}` : ""}`))) : null);
    if (!m.deleted) {
      const open = (e) => { e.preventDefault(); actions(m); };
      el.querySelector(".c-b-in").addEventListener("contextmenu", open);
      el.querySelector(".c-b-in").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") open(e); });
      let press = 0;
      el.querySelector(".c-b-in").addEventListener("pointerdown", (e) => { if (e.target.closest("button, a, video, .voice")) return; press = setTimeout(() => actions(m), 450); });
      for (const ev of ["pointerup", "pointerleave", "pointercancel", "pointermove"]) el.querySelector(".c-b-in").addEventListener(ev, () => clearTimeout(press));
      el.addEventListener("dblclick", () => react(m, "❤️"));
    }
    return el;
  }
  function sharedPost(id) {
    const box = h("a.c-spost", { href: `${BASE}/post/${id}` }, h("small.muted", "Loading post…"));
    sapi(`/posts/${id}`).then(({ post: p }) => {
      const img = p.files?.find((f) => f.type?.startsWith("image/"));
      box.replaceChildren(h("div.c-who.small", avatar(p.author, "xs"), h("b", nameOf(p.author))), p.text ? h("div.c-spost-t.no-i18n", p.text.slice(0, 160)) : null, img ? h("img", { src: img.url, alt: "" }) : null);
    }).catch(() => box.replaceChildren(h("small.muted", "This post isn't available")));
    return box;
  }
  function actions(m) {
    const mine = m.user === me;
    const items = [{ emoji: "😊", label: "React", onclick: () => choose("React", QUICK.map((e) => ({ emoji: e, label: e, onclick: () => react(m, e) }))) },
      { icon: "undo", label: "Reply", onclick: () => setReply(m) }];
    if (m.body) items.push({ icon: "doc", label: "Copy", onclick: async () => { try { await navigator.clipboard.writeText(m.body); toast("Copied"); } catch {} } });
    if (mine && m.kind === "text" && Date.now() / 1000 - m.at < 15 * 60) items.push({ icon: "edit", label: "Edit", onclick: () => startEdit(m) });
    if (mine) items.push({ icon: "delete", label: "Unsend", sub: "Removes it for everyone", onclick: async () => { if (await confirmBox("Unsend this message for everyone?", { ok: "Unsend", danger: true })) { try { upsert(await del(`/messages/${m.id}`)); } catch (e) { fail(e); } } } });
    else items.push({ icon: "alert", label: "Report", onclick: () => report("message", m.id, "this message") });
    choose("Message", items);
  }
  async function react(m, e) { try { upsert(await post(`/messages/${m.id}/react`, { emoji: e })); } catch (err) { fail(err); } }
  function upsert(m) { const i = msgs.findIndex((x) => x.id === m.id); if (i >= 0) msgs[i] = m; else msgs.push(m); draw(); }
  async function loadOlder() {
    try { const r = await sapi(`/chats/${chatId}?before=${msgs[0]?.id || 0}`); msgs = [...r.messages, ...msgs]; more = r.more; draw(true); } catch (e) { fail(e); }
  }

  // ── writing ──
  const input = h("textarea.c-input.no-i18n", { rows: 1, maxlength: 4000, placeholder: "Message", "aria-label": "Message" });
  const quoteBox = h("div.c-replying");
  const sendBtn = h("button.send-btn", { type: "button", "aria-label": "Send" });
  sendBtn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z"/></svg>';
  const micBtn = h("button.mic-btn", { type: "button", "aria-label": "Record voice message" });
  micBtn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg>';
  const attach = h("button.icon-btn", { type: "button", "aria-label": "Attach", onclick: () => choose("Send", [
    { emoji: "📷", label: "Take a photo", onclick: () => sendFile("image/*", "environment") },
    { emoji: "🎬", label: "Record a video", onclick: () => sendFile("video/*", "environment") },
    { emoji: "🖼️", label: "Photo or video from your device", onclick: () => sendFile() },
    { emoji: "📎", label: "File", sub: "PDF, Office documents, ZIP, text…", onclick: () => sendFile("*/*", "", true) },
  ]) }, glyph("add"));
  const camBtn = h("button.icon-btn.cam", { type: "button", "aria-label": "Camera", onclick: () => sendFile("image/*", "environment") }, plainIcon("camera"));
  const swap = () => { const has = !!input.value.trim(); sendBtn.classList.toggle("hidden", !has && !editing); micBtn.classList.toggle("hidden", has || !!editing); camBtn.classList.toggle("hidden", has || !!editing); };
  function setReply(m) {
    replyTo = m; editing = null;
    quoteBox.replaceChildren(m ? h("div.row", h("div.grow.no-i18n", h("small.muted", `Replying to ${m.user === me ? "yourself" : byId()[m.user]?.name || "them"}`), h("div.c-qt", m.body || "Attachment")),
      h("button.icon-btn", { type: "button", "aria-label": "Cancel reply", onclick: () => setReply(null) }, "✕")) : "");
    if (m) input.focus();
  }
  function startEdit(m) {
    editing = m; replyTo = null; input.value = m.body; swap();
    quoteBox.replaceChildren(h("div.row", h("small.grow.muted", "Editing message"), h("button.icon-btn", { type: "button", "aria-label": "Cancel editing", onclick: () => { editing = null; input.value = ""; quoteBox.replaceChildren(); swap(); } }, "✕")));
    input.focus();
  }
  async function sendText() {
    const t = input.value.trim();
    if (!t) return;
    sendBtn.disabled = true;
    try {
      if (editing) { upsert(await sapi(`/messages/${editing.id}`, { method: "PATCH", body: { body: t } })); editing = null; }
      else upsert(await post(`/chats/${chatId}/messages`, { body: t, reply_to: replyTo?.id ?? null }));
      input.value = ""; setReply(null); quoteBox.replaceChildren(); swap(); bottom();
    } catch (e) { fail(e); } finally { sendBtn.disabled = false; }
  }
  const EXT = { pdf: "application/pdf", zip: "application/zip", txt: "text/plain", csv: "text/csv", mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm",
    doc: "application/msword", xls: "application/vnd.ms-excel", ppt: "application/vnd.ms-powerpoint",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation" };
  async function sendFile(accept = "image/*,video/mp4,video/webm,video/quicktime", capture = "", any = false) {
    const f = await pickFile(accept, capture);
    if (!f) return;
    try {
      toast("Sending…");
      const type = f.type && f.type !== "application/octet-stream" ? f.type : EXT[f.name.split(".").pop().toLowerCase()] || f.type;
      const up = await upload(type && type !== f.type ? new File([f], f.name, { type }) : f, "chat");
      const kind = up.type.startsWith("video/") ? "video" : up.type.startsWith("image/") ? "photo" : up.type.startsWith("audio/") && !any ? "voice" : "file";
      upsert(await post(`/chats/${chatId}/messages`, { kind, file: { id: up.id }, name: f.name, size: f.size, reply_to: replyTo?.id ?? null }));
      setReply(null); bottom();
    } catch (e) { fail(e); }
  }
  async function recordVoice() {
    let rec;
    const time = h("b.rec-time", "0:00"), live = h("div.rec-wave");
    try { rec = await startRecording((secs, levels) => { time.textContent = clock(secs); live.replaceChildren(waveform(levels.slice(-40).map((v) => Math.max(6, v)), 1)); if (secs > 5 * 60) finish(true); }); }
    catch (e) { return fail(e.name === "NotAllowedError" ? new Error("Allow the microphone to record voice messages") : e); }
    const send = h("button.send-btn", { type: "button", "aria-label": "Send voice message" });
    send.innerHTML = sendBtn.innerHTML;
    send.addEventListener("click", () => finish(true));
    const bar = h("div.recording", h("button.icon-btn", { type: "button", "aria-label": "Delete recording", onclick: () => finish(false) }, "🗑"), h("span.rec-dot"), time, live, send);
    composer.replaceWith(bar);
    async function finish(keep) {
      if (!bar.isConnected) return;
      bar.replaceWith(composer);
      if (!keep) { rec.cancel(); return; }
      const { blob, duration, peaks } = await rec.stop();
      if (duration < 0.7) return toast("Hold on a little longer to record");
      try {
        const up = await sapi("/upload?kind=chat", { method: "POST", raw: blob, type: blob.type || "audio/webm" });
        upsert(await post(`/chats/${chatId}/messages`, { kind: "voice", file: { id: up.id }, duration, peaks, reply_to: replyTo?.id ?? null }));
        setReply(null); bottom();
      } catch (e) { fail(e); }
    }
  }
  input.addEventListener("input", () => {
    swap();
    input.style.height = "auto"; input.style.height = Math.min(140, input.scrollHeight) + "px";
    if (input.value && Date.now() - typingT > 2500 && chat.state === "active") { typingT = Date.now(); post(`/chats/${chatId}/typing`).catch(() => {}); }
  });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !matchMedia("(pointer: coarse)").matches) { e.preventDefault(); sendText(); } });
  sendBtn.addEventListener("click", sendText);
  micBtn.addEventListener("click", recordVoice);

  function drawComposer() {
    const other = chat.members.find((m) => m.id !== me);
    if (chat.blocked) return composer.replaceChildren(banner({ icon: "lock", text: "You can't message each other." }));
    if (chat.state === "request") {
      return composer.replaceChildren(h("div.c-reqbar",
        h("p.no-i18n", `${chat.title} wants to message you. They won't know you've seen this unless you accept.`),
        h("div.row", button("Accept", async () => { try { chat = (await post(`/chats/${chatId}`, { action: "accept" })).chat; drawComposer(); refreshUnread(); } catch (e) { fail(e); } }, { kind: "", icon: "check" }),
          button("Delete", async () => { await post(`/chats/${chatId}`, { action: "delete" }).catch(fail); location.hash = CHATS; }, { icon: "delete" }),
          other ? button("Block", () => blockPerson(other, () => (location.hash = CHATS)), { icon: "lock" }) : null)));
    }
    composer.replaceChildren(quoteBox, h("div.c-cin", attach, input, camBtn, sendBtn, micBtn));
    swap();
  }

  // ── chat settings ──
  function settings() {
    const items = [{ icon: "bell", label: chat.muted ? "Unmute" : "Mute", sub: chat.muted ? "" : "No notifications from this chat", onclick: async () => { chat = (await post(`/chats/${chatId}`, { action: "mute", on: !chat.muted }).catch(fail))?.chat || chat; } }];
    if (chat.kind === "dm") {
      const other = chat.members.find((m) => m.id !== me);
      if (other) items.push({ icon: "user", label: "View profile", onclick: () => (openPerson(other)) });
      items.push({ icon: "delete", label: "Delete chat", sub: "Only for you; it comes back if they message again", onclick: async () => { if (await confirmBox("Delete this chat for you?", { ok: "Delete", danger: true })) { await post(`/chats/${chatId}`, { action: "delete" }).catch(fail); location.hash = CHATS; } } });
      if (other) items.push({ icon: "lock", label: `Block ${other.name}`, onclick: () => blockPerson(other, () => (location.hash = CHATS)) });
    } else {
      items.push({ icon: "users", label: "Members", sub: `${chat.members.filter((m) => m.state === "active").length} people`, onclick: members });
      if (chat.role === "admin") {
        items.push({ icon: "edit", label: "Rename group", onclick: rename });
        items.push({ icon: "photos", label: "Group photo", onclick: groupPhoto });
      }
      items.push({ icon: "back", label: "Leave group", onclick: async () => { if (await confirmBox(`Leave “${chat.title}”?`, { ok: "Leave", danger: true })) { await post(`/chats/${chatId}`, { action: "leave" }).catch(fail); location.hash = CHATS; } } });
    }
    choose(chat.title, items);
  }
  function rename() {
    sheet("Rename group", (close) => {
      const t = h("input.no-i18n", { maxlength: 60, value: chat.title });
      return h("div.stack", t, h("button.btn.block", { type: "button", onclick: async () => { try { chat = (await post(`/chats/${chatId}`, { action: "rename", title: t.value })).chat; drawHead(); setTitle?.(chat.title); close(); } catch (e) { fail(e); } } }, "Save"));
    });
  }
  async function groupPhoto() {
    const f = await pickFile("image/*");
    if (!f) return;
    try { const up = await upload(f, "avatar"); chat = (await post(`/chats/${chatId}`, { action: "photo", photo: up.id })).chat; drawHead(); } catch (e) { fail(e); }
  }
  function members() {
    sheet("Members", (close) => {
      const admin = chat.role === "admin";
      const rows = chat.members.filter((m) => m.state === "active").map((m) => row({ lead: avatar(m), title: nameOf(m), sub: m.role === "admin" ? "Group admin" : `@${m.username}`,
        trailing: admin && m.id !== me ? h("button.icon-btn", { type: "button", "aria-label": `Options for ${m.name}`, onclick: () => choose(m.name, [
          { icon: "star", label: m.role === "admin" ? "Remove as admin" : "Make admin", onclick: async () => { chat = (await post(`/chats/${chatId}`, { action: "admin", user: m.id, on: m.role !== "admin" }).catch(fail))?.chat || chat; close(); } },
          { icon: "delete", label: "Remove from group", onclick: async () => { if (await confirmBox(`Remove ${m.name}?`)) { chat = (await post(`/chats/${chatId}`, { action: "remove", user: m.id }).catch(fail))?.chat || chat; close(); } } },
        ]) }, glyph("more")) : null, onclick: () => { close(); openPerson(m); } }));
      return h("div.stack", list(rows), admin ? button("Add friends", async () => {
        const friends = (await sapi("/friends")).friends.filter((f) => !chat.members.some((m) => m.id === f.id && m.state === "active"));
        if (!friends.length) return toast("All your friends are here");
        close();
        sheet("Add to group", (close2) => {
          const picked = new Set();
          return h("div.stack", h("div.c-picks", friends.map((f) => { const cb = h("input", { type: "checkbox" }); cb.addEventListener("change", () => (cb.checked ? picked.add(f.id) : picked.delete(f.id))); return h("label.c-pick", cb, avatar(f, "xs"), nameOf(f)); })),
            h("button.btn.block", { type: "button", onclick: async () => { if (!picked.size) return; try { chat = (await post(`/chats/${chatId}`, { action: "add", users: [...picked] })).chat; close2(); } catch (e) { fail(e); } } }, "Add"));
        });
      }, { icon: "add", block: true }) : null);
    });
  }

  // ── live ──
  const markRead = () => {
    const last = msgs[msgs.length - 1]?.id || 0;
    if (!last || document.hidden) return;
    post(`/chats/${chatId}/read?last=${last}`).then((r) => r?.unread && setUnread(r.unread)).catch(() => {});
  };
  let typingTimer = 0;
  const off = bus.on("ws:social", async (m) => {
    if (m.chat !== chatId) return;
    if (m.what === "message") { if (!msgs.some((x) => x.id === m.message.id)) msgs.push(m.message); typing.textContent = ""; draw(); markRead(); }
    else if (m.what === "update") upsert(m.message);
    else if (m.what === "read") { const mm = chat.members.find((x) => x.id === m.user); if (mm) mm.last_read = m.last_read; draw(); }
    else if (m.what === "typing") { typing.textContent = `${m.name} is typing…`; clearTimeout(typingTimer); typingTimer = setTimeout(() => (typing.textContent = ""), 4000); }
    else if (m.what === "chat") { try { const r = await sapi(`/chats/${chatId}`); chat = r.chat; drawHead(); drawComposer(); draw(); } catch {} }
    else if (m.what === "removed") { toast("You were removed from this group"); location.hash = CHATS; }
  });
  const onVis = () => { if (!document.hidden) markRead(); };
  document.addEventListener("visibilitychange", onVis);

  drawHead(); drawComposer(); draw(); markRead();
  return () => { off(); document.removeEventListener("visibilitychange", onVis); clearTimeout(typingTimer); };
}
