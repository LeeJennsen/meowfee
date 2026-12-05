// community/posts — the one post engine: text, photo/video carousels, polls, link cards,
// quote-reposts, emoji reactions, saving, sharing, threaded comments, the composer, a
// post's own page and the full-screen media theater. Every change shows straight away
// (optimistic) and is put back if the server says no.
import { h, toast, fail, sheet, confirmBox } from "../core.js";
import { empty, button, choose, glyph, segmented } from "../ui/kit.js";
import { backLayer } from "../ui/shell/history.js";
import { S, BASE, FLAIRS, REACTIONS, sapi, post, del, patchSocial, avatar, nameOf, handle, profileUrl, rich, when, pickFile, upload, report, blockPerson } from "./shared.js";
import { navigate } from "../ui/shell/history.js";

const mediaUrl = (f) => (typeof f?.url === "string" && f.url.startsWith("/social/media/") ? f.url : null);
const isVideo = (f) => !!f?.type?.startsWith("video/");
export const postHref = (id) => `${BASE}/post/${id}`;
export const feedHref = (q = {}) => { const s = new URLSearchParams(Object.entries(q).filter(([, v]) => v)).toString(); return s ? `${BASE}/feed?${s}` : BASE; };
export const AUDIENCE = [["public", "🌐 Everyone"], ["followers", "👥 Followers"]];
const count = (n) => (n > 999 ? `${(n / 1000).toFixed(n > 9999 ? 0 : 1)}k` : n ? String(n) : "");

// Videos in the feed play muted while you look at them, and pause when they scroll away.
const playing = "IntersectionObserver" in window ? new IntersectionObserver((es) => es.forEach((e) => {
  const v = e.target;
  if (e.isIntersecting && e.intersectionRatio > 0.6 && !matchMedia("(prefers-reduced-motion: reduce)").matches) v.play().catch(() => {});
  else v.pause();
}), { threshold: [0, 0.6, 1] }) : null;

/** Photos and videos as a swipeable carousel (each slide opens the theater). */
function carousel(files, onOpen) {
  const ok = (files || []).filter(mediaUrl).slice(0, 10);
  if (!ok.length) return null;
  const n = ok.length;
  const track = h("div.c-car-track", ...ok.map((f, i) => h("button.c-slide", { type: "button", "aria-label": `Open ${isVideo(f) ? "video" : "photo"} ${i + 1} of ${n} full screen`, onclick: () => onOpen(i) },
    isVideo(f) ? (() => { const v = h("video", { src: mediaUrl(f), muted: true, loop: true, playsinline: true, preload: "metadata", "aria-hidden": "true" }); playing?.observe(v); return v; })()
      : h("img", { src: mediaUrl(f), alt: `Photo ${i + 1} of ${n}`, loading: "lazy", decoding: "async" }),
    isVideo(f) ? h("span.c-playbadge", { "aria-hidden": "true" }, "▶") : null)));
  if (n === 1) return h("div.c-car", track);
  const dots = h("div.c-dots", { "aria-hidden": "true" }, ...ok.map((_, i) => h("i" + (i ? "" : ".on"))));
  const num = h("span.c-carnum", `1/${n}`);
  track.addEventListener("scroll", () => {
    const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
    [...dots.children].forEach((d, j) => d.classList.toggle("on", j === i)); num.textContent = `${i + 1}/${n}`;
  }, { passive: true });
  return h("div.c-car", track, num, dots);
}

export function topicChips(topics) {
  if (!topics?.length) return null;
  return h("div.c-topics", topics.map((t) => h("a.c-topic", { href: feedHref({ q: `#${t}` }) }, `#${t}`)));
}

function linkCard(link) {
  if (!link?.url || !/^https?:\/\//i.test(link.url)) return null;
  return h("a.c-linkcard.no-i18n", { href: link.url, target: "_blank", rel: "noopener noreferrer nofollow ugc" },
    glyph("link"), h("span.grow", h("b", link.host), link.path ? h("small", link.path) : null), glyph("chevron"));
}

/** A poll: tap an answer to vote (tap it again to take it back); results once you've voted. */
function pollEl(p, redraw) {
  const poll = p.poll;
  if (!poll) return null;
  const voted = poll.mine !== null && poll.mine !== undefined;
  const total = poll.votes || 0;
  const vote = async (i) => {
    const before = structuredClone(poll);
    const next = voted && poll.mine === i ? null : i;
    if (voted) poll.options[poll.mine].n = Math.max(0, poll.options[poll.mine].n - 1);
    if (next !== null) poll.options[next].n++;
    poll.mine = next; poll.votes = poll.options.reduce((a, o) => a + o.n, 0); redraw();
    try { const r = await post(`/posts/${p.id}/vote`, { option: next }); p.poll = r.poll; redraw(); }
    catch (e) { p.poll = before; redraw(); fail(e); }
  };
  return h("div.c-poll", { role: "group", "aria-label": "Poll" },
    ...poll.options.map((o, i) => {
      const pct = total ? Math.round((o.n / total) * 100) : 0;
      return h("button.c-popt" + (voted ? ".shown" : "") + (poll.mine === i ? ".mine" : ""), { type: "button", "aria-pressed": String(poll.mine === i), onclick: () => vote(i), style: { "--pct": `${voted ? pct : 0}%` } },
        h("span.no-i18n", o.t), voted ? h("b", `${pct}%`) : null);
    }),
    h("small.muted", `${total} vote${total === 1 ? "" : "s"}${voted ? " · tap your answer to undo" : ""}`));
}

/** The reaction summary (top three) and the picker. */
function reactionSummary(p) {
  const list = Object.entries(p.reactions || {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const total = list.reduce((a, [, n]) => a + n, 0);
  if (!total) return null;
  return h("button.c-rsum", { type: "button", "aria-label": `${total} reaction${total === 1 ? "" : "s"}: see who`, onclick: () => likersSheet(p.id) },
    h("span.c-remo", { "aria-hidden": "true" }, list.slice(0, 3).map(([e]) => e).join("")), h("span", count(total)));
}

/** Who liked (reacted to) a post or story: picture, name and their reaction, newest first. */
export async function likersSheet(id, title = "Liked by", { onClose } = {}) {
  let people;
  try { people = await sapi(`/posts/${id}/likes`); } catch (e) { onClose?.(); return fail(e); }
  sheet(`${title} (${people.length})`, (close) => (people.length
    ? h("ul.list.c-likers", people.map((x) => h("li", { style: { cursor: "pointer" }, onclick: () => { close(); navigate(profileUrl(x)); } },
      avatar(x), h("div.grow", h("b.no-i18n", x.name), h("br"), h("small.muted.no-i18n", `@${x.username}`)), h("span.c-likemoji", { "aria-label": REACTION_NAMES[x.emoji] || "Like" }, x.emoji))))
    : h("p.muted", "No likes yet")), { onClose });
}
function pickReaction(anchor, current, onPick) {
  document.querySelector(".c-rpick")?.remove();
  const pick = h("div.c-rpick", { role: "menu", "aria-label": "Reactions" },
    ...REACTIONS.map((e) => h("button" + (e === current ? ".on" : ""), { type: "button", role: "menuitemradio", "aria-checked": String(e === current), "aria-label": REACTION_NAMES[e], onclick: () => { close(); onPick(e === current ? null : e); } }, e)));
  const close = () => { pick.remove(); document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", esc); };
  const outside = (ev) => { if (!pick.contains(ev.target) && ev.target !== anchor && !anchor.contains(ev.target)) close(); };
  const esc = (ev) => { if (ev.key === "Escape") { close(); anchor.focus(); } };
  anchor.closest(".c-acts, .c-trail")?.append(pick);
  setTimeout(() => { document.addEventListener("pointerdown", outside, true); document.addEventListener("keydown", esc); pick.querySelector("button")?.focus(); });
}
const REACTION_NAMES = { "❤️": "Love", "👏": "Applause", "😂": "Haha", "🔥": "Fire", "🫂": "Hug" };

/** React (optimistic): `emoji` null takes yours back. */
export async function react(p, emoji, redraw) {
  const before = { reaction: p.reaction, reactions: { ...(p.reactions || {}) }, likes: p.likes };
  const r = { ...(p.reactions || {}) };
  if (p.reaction) r[p.reaction] = Math.max(0, (r[p.reaction] || 0) - 1);
  if (emoji) r[emoji] = (r[emoji] || 0) + 1;
  p.likes += (emoji ? 1 : 0) - (p.reaction ? 1 : 0);
  p.reaction = emoji; p.liked = !!emoji; p.reactions = r; redraw();
  try { const res = await post(`/posts/${p.id}/react`, { emoji }); Object.assign(p, { reactions: res.reactions, likes: res.likes, reaction: res.reaction }); redraw(); }
  catch (e) { Object.assign(p, before, { liked: !!before.reaction }); redraw(); fail(e); }
}
export async function toggleSave(p, redraw) {
  const on = !p.saved;
  p.saved = on; redraw();
  try { await (on ? post(`/posts/${p.id}/save`) : del(`/posts/${p.id}/save`)); toast(on ? "Saved" : "Removed from Saved"); }
  catch (e) { p.saved = !on; redraw(); fail(e); }
}
export async function sharePost(p) {
  const url = `${location.origin}/${postHref(p.id)}`;
  if (navigator.share) return navigator.share({ title: `${p.author.name} on Meowfee`, text: (p.text || "").slice(0, 120), url }).catch(() => {});
  try { await navigator.clipboard.writeText(url); toast("Link copied"); } catch { toast(url); }
}

/** One post as a card. `onOpenMedia(post, index)` opens the theater; `onChange(null)` when it's removed. */
export function postCard(p, { onChange, onOpenMedia, open = true } = {}) {
  const el = h("article.c-post", { "aria-label": `Post by ${p.author?.name || "someone"}` });
  const openMedia = (post_, i) => (onOpenMedia ? onOpenMedia(post_, i) : theater([post_], 0, i));
  const draw = () => {
    const orig = p.original;
    const reactBtn = h("button.c-act.c-reactbtn" + (p.reaction ? ".on" : ""), { type: "button", "aria-haspopup": "menu", "aria-label": p.reaction ? `Your reaction: ${REACTION_NAMES[p.reaction]}. Change` : "React",
      onclick: (e) => pickReaction(e.currentTarget, p.reaction, (emo) => react(p, emo, draw)) },
      p.reaction ? h("span.c-myr", { "aria-hidden": "true" }, p.reaction) : glyph("heart"), h("span", p.reaction ? REACTION_NAMES[p.reaction] : "React"));
    el.replaceChildren(
      h("header.c-post-head",
        h("a.c-who", { href: profileUrl(p.author) }, avatar(p.author), h("span.c-who-t", h("b", nameOf(p.author)), h("small.muted", handle(p.author), " · ", when(p.at), p.edited ? " · edited" : ""))),
        p.archived ? h("span.c-flair.c-arch", "Archived") : p.visibility !== "public" ? h("span.c-aud", { title: "Followers only", "aria-label": "Followers only" }, "👥") : null,
        p.flair && FLAIRS[p.flair] ? h("a.c-flair", { href: feedHref({ flair: p.flair }) }, FLAIRS[p.flair]) : null,
        h("button.icon-btn.c-more", { type: "button", "aria-label": "Post options", onclick: menu }, glyph("more"))),
      p.text ? rich(p.text) : null,
      carousel(p.files, (i) => openMedia(p, i)),
      pollEl(p, draw),
      linkCard(p.link),
      p.original !== undefined ? h("div.c-repost", orig ? inner(orig) : h("p.muted.small", "This post isn't available any more.")) : null,
      topicChips(p.topics),
      h("div.c-meta", reactionSummary(p), p.comments ? h("a.c-mlink", { href: postHref(p.id) }, `${count(p.comments)} comment${p.comments === 1 ? "" : "s"}`) : null,
        p.reposts ? h("span.muted", `${count(p.reposts)} repost${p.reposts === 1 ? "" : "s"}`) : null),
      h("div.c-acts",
        reactBtn,
        h("a.c-act", { href: postHref(p.id), "aria-label": `Comments (${p.comments || 0})` }, glyph("chat"), h("span", "Comment")),
        h("button.c-act" + (p.reposted ? ".on" : ""), { type: "button", "aria-label": "Repost or quote", onclick: repostIt }, glyph("repeat"), h("span", "Repost")),
        h("button.c-act.c-ico" + (p.saved ? ".on" : ""), { type: "button", "aria-pressed": String(!!p.saved), "aria-label": p.saved ? "Remove from Saved" : "Save post", onclick: () => toggleSave(p, draw) }, glyph("bookmark")),
        h("button.c-act.c-ico", { type: "button", "aria-label": "Share link", onclick: () => sharePost(p) }, glyph("share"))));
  };
  const inner = (o) => h("div.c-inner",
    h("a.c-who.small", { href: profileUrl(o.author) }, avatar(o.author, "xs"), h("b", nameOf(o.author)), h("small.muted", " ", handle(o.author))),
    o.text ? rich(o.text) : null, carousel(o.files, (i) => openMedia(o, i)), o.poll ? h("small.muted", "Poll") : null,
    open ? h("a.small", { href: postHref(o.id) }, "Open the original post") : null);
  function repostIt() {
    const target = p.original || p;
    choose("Repost", [
      { icon: "repeat", label: "Repost", sub: "Share it to the community as it is", onclick: async () => {
        p.reposted = true; p.reposts++; draw();
        try { await post("/posts", { repost_of: target.id, text: "" }); toast("Reposted"); } catch (e) { p.reposted = false; p.reposts--; draw(); fail(e); }
      } },
      { icon: "edit", label: "Quote", sub: "Add your own words above it", onclick: () => composer({ quote: target, onPosted: () => { p.reposts++; draw(); } }) },
    ]);
  }
  function menu() {
    const items = [];
    if (p.mine) {
      items.push({ icon: "edit", label: "Edit (words, topic, who can see it)", onclick: () => editPost(p, (np) => { Object.assign(p, np); draw(); }) });
      items.push({ icon: "download", label: p.archived ? "Show on profile again" : "Archive", sub: p.archived ? "Back where people can see it" : "Hide it from everyone; only you see it in your Archive",
        onclick: async () => { try { const np = await patchSocial(`/posts/${p.id}`, { archived: !p.archived }); toast(np.archived ? "Archived" : "Back on your profile"); if (onChange && np.archived !== p.archived) { el.remove(); onChange(null); } else { Object.assign(p, np); draw(); } } catch (e) { fail(e); } } });
      items.push({ icon: "delete", label: "Delete", onclick: async () => { if (await confirmBox("Delete this post?", { ok: "Delete", danger: true })) { try { await del(`/posts/${p.id}`); el.remove(); onChange?.(null); toast("Deleted"); } catch (e) { fail(e); } } } });
    } else {
      items.push({ icon: "alert", label: "Report post", onclick: () => report("post", p.id, "this post") });
      items.push({ icon: "lock", label: `Block ${p.author.name}`, onclick: () => blockPerson(p.author, () => { el.remove(); onChange?.(null); }) });
    }
    items.push({ icon: "chat", label: "Send in a chat", onclick: () => shareInChat(p) });
    items.push({ icon: "link", label: "Copy link", onclick: async () => { try { await navigator.clipboard.writeText(`${location.origin}/${postHref(p.id)}`); toast("Link copied"); } catch { toast("Couldn't copy"); } } });
    choose("Post", items);
  }
  draw();
  return el;
}

async function shareInChat(p) {
  try {
    const r = await sapi("/chats");
    const chats = r.chats.filter((c) => !c.blocked);
    if (!chats.length) return toast("Start a chat first, then send posts to it");
    choose("Send to", chats.slice(0, 30).map((c) => ({ label: c.title, sub: c.kind === "group" ? `${c.members.length} people` : "", icon: c.kind === "group" ? "users" : "user",
      onclick: async () => { try { await post(`/chats/${c.id}/messages`, { kind: "post", post: p.id }); toast(`Sent to ${c.title}`); } catch (e) { fail(e); } } })));
  } catch (e) { fail(e); }
}

function flairPicker(get, set) {
  const box = h("div.c-flairs", { role: "radiogroup", "aria-label": "Topic" });
  const draw = () => box.replaceChildren(...Object.entries(FLAIRS).map(([k, label]) =>
    h("button.c-chip" + (get() === k ? ".on" : ""), { type: "button", role: "radio", "aria-checked": String(get() === k), onclick: () => { set(get() === k ? null : k); draw(); } }, label)));
  draw();
  return box;
}

function editPost(p, done) {
  sheet("Edit post", (close) => {
    const text = h("textarea.no-i18n", { rows: 5, maxlength: 3000, "aria-label": "Post text" });
    text.value = p.text || "";
    let flair = p.flair || null, vis = p.visibility === "public" ? "public" : "followers";
    const arch = h("input", { type: "checkbox", checked: !!p.archived });
    return h("div.stack", text, h("small.muted", "Topic"), flairPicker(() => flair, (k) => { flair = k; }),
      h("small.muted", "Who can see it"), segmented(AUDIENCE, vis, (k) => { vis = k; }, { label: "Who can see it", small: true }),
      h("label.row.c-archrow", arch, h("span", h("b", "Archive"), h("br"), h("small.muted", "Hide it from everyone. Only you see it, in your profile's Archive."))),
      h("button.btn.block", { type: "button", onclick: async () => {
        try { const np = await patchSocial(`/posts/${p.id}`, { text: text.value, flair: flair || "", visibility: vis, archived: arch.checked }); done(np); close(); } catch (e) { fail(e); }
      } }, "Save"));
  });
}

// ── writing a post ──
/** The composer: words, up to 10 photos or videos, a topic, an optional poll; or a quote of a post. Everything is public. */
export function composer({ quote = null, onPosted } = {}) {
  sheet(quote ? "Quote post" : "New post", (close) => {
    const text = h("textarea.no-i18n", { rows: 4, maxlength: 3000, placeholder: quote ? "Add your thoughts" : "Share something with the community… #hashtags work too", "aria-label": "Post text" });
    const files = [];
    let flair = null, busy = false, poll = null, vis = "public";
    const thumbs = h("div.c-thumbs");
    const drawThumbs = () => thumbs.replaceChildren(...files.map((f, i) => h("div.c-thumb",
      isVideo(f) ? h("video", { src: f.url, muted: true, playsinline: true }) : h("img", { src: f.url, alt: `Attachment ${i + 1}` }),
      h("button", { type: "button", "aria-label": `Remove attachment ${i + 1}`, onclick: () => { files.splice(i, 1); drawThumbs(); } }, "✕"))));
    const add = async () => {
      if (files.length >= 10) return toast("Up to 10 photos or videos");
      const f = await pickFile("image/*,video/mp4,video/webm,video/quicktime");
      if (!f) return;
      try { const r = await upload(f, "post"); files.push(r); drawThumbs(); } catch (e) { fail(e); }
    };
    const pollBox = h("div.c-polledit");
    const drawPoll = () => pollBox.replaceChildren(...(poll ? [
      h("small.muted", "Poll answers (2 to 4)"),
      ...poll.map((v, i) => h("div.row", h("input.no-i18n", { value: v, maxlength: 80, placeholder: `Answer ${i + 1}`, "aria-label": `Poll answer ${i + 1}`, oninput: (e) => { poll[i] = e.target.value; } }),
        poll.length > 2 ? h("button.icon-btn", { type: "button", "aria-label": `Remove answer ${i + 1}`, onclick: () => { poll.splice(i, 1); drawPoll(); } }, glyph("close")) : null)),
      h("div.row", poll.length < 4 ? button("Add answer", () => { poll.push(""); drawPoll(); }, { icon: "add" }) : null, button("Remove poll", () => { poll = null; drawPoll(); }, { icon: "delete" })),
    ] : []));
    const go = h("button.btn.block", { type: "button" }, quote ? "Post quote" : "Post");
    go.addEventListener("click", async () => {
      if (busy) return;
      const answers = poll?.map((x) => x.trim()).filter(Boolean);
      if (poll && (answers.length < 2)) return toast("A poll needs at least 2 answers");
      if (!text.value.trim() && !files.length && !quote) return toast("Write something or add a photo");
      busy = true; go.disabled = true;
      try {
        const r = await post("/posts", { text: text.value, files: files.map((f) => ({ id: f.id })), repost_of: quote?.id ?? null, flair, poll: answers ? { options: answers } : null, visibility: vis });
        close(); toast("Posted"); onPosted?.(r);
      } catch (e) { fail(e); } finally { busy = false; go.disabled = false; }
    });
    return h("div.stack.c-composer",
      h("div.c-compose-who", avatar(S.me), h("b", nameOf(S.me))),
      text,
      quote ? h("div.c-repost", h("div.c-inner", h("b", nameOf(quote.author)), quote.text ? rich(quote.text) : null)) : thumbs,
      quote ? null : pollBox,
      quote ? null : h("div.row.c-ctools", button("Photo or video", add, { icon: "photos" }), button("Poll", () => { if (!poll) { poll = ["", ""]; drawPoll(); } }, { icon: "poll" })),
      h("small.muted", "Topic"), flairPicker(() => flair, (k) => { flair = k; }),
      h("small.muted", "Who can see it"),
      segmented(AUDIENCE, vis, (k) => { vis = k; }, { label: "Who can see it", small: true }),
      h("small.muted", "Everyone: anyone in the community. Followers: only people who follow you. You can change this or archive the post later. Be kind: posts that break the rules can be reported and removed."),
      go);
  });
}

// ── threaded comments ──
/** Comments as threads you can fold, sorted Top or Newest, with replies to any comment. */
function commentsBox(id, data, { onCount } = {}) {
  let sort = "top", replyTo = null;
  const folded = new Set();
  const list = h("div.c-comments");
  const input = h("textarea.no-i18n", { rows: 1, maxlength: 1000, placeholder: "Add a comment…", "aria-label": "Write a comment" });
  const replying = h("small.muted.c-replying");
  const send = h("button.btn.small", { type: "button" }, "Send");
  const setReply = (c) => { replyTo = c; replying.replaceChildren(c ? h("span", "Replying to ", nameOf(c.author), " · ", h("button.linkish", { type: "button", onclick: () => setReply(null) }, "Cancel")) : ""); if (c) input.focus(); };
  const kids = (pid) => data.comments.filter((c) => (c.parent || null) === pid);
  const order = (arr) => [...arr].sort(sort === "top" ? (a, b) => (b.likes - a.likes) || (a.id - b.id) : (a, b) => b.id - a.id);
  const size = (c) => kids(c.id).reduce((n, k) => n + 1 + size(k), 0);
  const draw = () => {
    const top = order(kids(null));
    list.replaceChildren(...(top.length ? top.map((c) => thread(c, 0)) : [h("p.muted.center", "No comments yet. Start the conversation.")]));
  };
  const thread = (c, depth) => {
    const replies = order(kids(c.id)), n = size(c), closed = folded.has(c.id);
    return h("div.c-thread" + (depth ? ".nested" : ""),
      commentEl(c),
      n ? h("button.linkish.c-fold", { type: "button", "aria-expanded": String(!closed), onclick: () => { closed ? folded.delete(c.id) : folded.add(c.id); draw(); } },
        closed ? `Show ${n} repl${n === 1 ? "y" : "ies"}` : "Hide replies") : null,
      closed ? null : replies.map((r) => thread(r, depth + 1)));
  };
  const commentEl = (c) => h("div.c-comment" + (c.pending ? ".pending" : ""),
    h("a", { href: profileUrl(c.author), "aria-label": c.author.name }, avatar(c.author, "xs")),
    h("div.grow",
      h("div.c-bubble", h("a.c-cname", { href: profileUrl(c.author) }, nameOf(c.author)), c.deleted ? h("i.muted", "Comment removed") : rich(c.text, "span.c-ctext")),
      c.deleted || c.pending ? null : h("div.c-cacts", h("small.muted", when(c.at)),
        h("button.linkish" + (c.liked ? ".on" : ""), { type: "button", "aria-pressed": String(!!c.liked), onclick: async () => {
          const on = !c.liked; c.liked = on; c.likes += on ? 1 : -1; draw();
          try { const r = await (on ? post(`/comments/${c.id}/like`) : del(`/comments/${c.id}/like`)); c.likes = r.likes; } catch (e) { c.liked = !on; c.likes += on ? -1 : 1; draw(); fail(e); }
        } }, `${c.liked ? "♥ Liked" : "♡ Like"}${c.likes ? ` · ${c.likes}` : ""}`),
        h("button.linkish", { type: "button", onclick: () => setReply(c) }, "Reply"),
        c.can_delete ? h("button.linkish", { type: "button", onclick: async () => {
          if (!(await confirmBox("Delete this comment?", { ok: "Delete", danger: true }))) return;
          try { await del(`/comments/${c.id}`); c.deleted = true; c.text = ""; draw(); } catch (e) { fail(e); }
        } }, "Delete") : h("button.linkish", { type: "button", onclick: () => report("comment", c.id, "this comment") }, "Report"))));
  const submit = async () => {
    const t = input.value.trim();
    if (!t) return;
    const temp = { id: -Date.now(), parent: replyTo?.id ?? null, author: S.me, at: Date.now() / 1000, text: t, likes: 0, liked: false, pending: true };
    data.comments.push(temp); if (temp.parent) folded.delete(temp.parent);
    const parent = replyTo; input.value = ""; setReply(null); draw(); onCount?.(1);
    try { const r = await post(`/posts/${id}/comments`, { text: t, parent: parent?.id ?? null }); data.comments = r.comments; draw(); onCount?.(0, r.count); }
    catch (e) { data.comments = data.comments.filter((c) => c !== temp); input.value = t; setReply(parent); draw(); onCount?.(-1); fail(e); }
  };
  send.addEventListener("click", submit);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } });
  draw();
  return h("section.c-cwrap", { "aria-label": "Comments" },
    h("div.c-chead", h("h3", "Comments"), segmented([["top", "Top"], ["new", "Newest"]], sort, (k) => { sort = k; draw(); }, { label: "Sort comments", small: true })),
    list, h("div.c-cbox", replying, h("div.row", input, send)));
}

// ── a post's page, with comments ──
export async function postPage(id) {
  let data;
  try { data = await sapi(`/posts/${id}`); } catch (e) { return [empty({ icon: "alert", title: "This post isn't available", text: e.message })]; }
  const card_ = postCard(data.post, { onChange: (np) => { if (!np) navigate(BASE); } });
  return [h("a.c-back", { href: BASE }, glyph("back"), "Community"), card_,
    commentsBox(id, data, { onCount: (d, exact) => { data.post.comments = exact ?? data.post.comments + d; } })];
}

// ── the media theater ──
/** Full screen, one post per screen: swipe up/down between posts, left/right through a
 *  post's photos and videos. React, save, share and read comments without leaving. */
export function theater(posts, start = 0, startMedia = 0) {
  const items = posts.filter((p) => p.files?.some(mediaUrl));
  if (!items.length) return;
  let at = Math.max(0, items.indexOf(posts[start]));
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const box = h("div.c-theater", { role: "dialog", "aria-modal": "true", "aria-label": "Media viewer" });
  const feed = h("div.c-tfeed");
  const xBtn = h("button.c-tx", { type: "button", "aria-label": "Close viewer" }, "✕");
  const release = backLayer(() => close(true));
  const prevFocus = document.activeElement;
  const close = (fromBack) => { io.disconnect(); box.remove(); document.removeEventListener("keydown", onKey); document.documentElement.classList.remove("c-noscroll"); if (fromBack !== true) release(); prevFocus?.focus?.(); };
  xBtn.addEventListener("click", () => close());
  const onKey = (e) => {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowDown" || e.key === "PageDown") { e.preventDefault(); go(at + 1); }
    else if (e.key === "ArrowUp" || e.key === "PageUp") { e.preventDefault(); go(at - 1); }
  };
  const go = (i) => { const el = feed.children[Math.max(0, Math.min(items.length - 1, i))]; el?.scrollIntoView({ behavior: reduce ? "auto" : "smooth" }); };
  const slide = (p, idx) => {
    const files = p.files.filter(mediaUrl);
    const strip = h("div.c-tstrip", ...files.map((f, i) => h("div.c-tmedia",
      isVideo(f) ? h("video", { src: mediaUrl(f), playsinline: true, loop: true, controls: true, preload: idx === at ? "auto" : "metadata", "aria-label": `Video ${i + 1} of ${files.length}` })
        : h("img", { src: mediaUrl(f), alt: `Photo ${i + 1} of ${files.length} by ${p.author.name}`, decoding: "async", loading: Math.abs(idx - at) > 1 ? "lazy" : "eager" }))));
    const num = files.length > 1 ? h("span.c-tnum", `1/${files.length}`) : null;
    strip.addEventListener("scroll", () => { if (num) num.textContent = `${Math.round(strip.scrollLeft / Math.max(1, strip.clientWidth)) + 1}/${files.length}`; strip.querySelectorAll("video").forEach((v) => v.pause()); }, { passive: true });
    const trail = h("div.c-trail");
    const drawTrail = () => trail.replaceChildren(
      h("button.c-tbtn" + (p.reaction ? ".on" : ""), { type: "button", "aria-haspopup": "menu", "aria-label": p.reaction ? `Your reaction: ${REACTION_NAMES[p.reaction]}` : "React", onclick: (e) => pickReaction(e.currentTarget, p.reaction, (emo) => react(p, emo, drawTrail)) },
        p.reaction ? h("span", { "aria-hidden": "true" }, p.reaction) : glyph("heart"), h("small", count(p.likes) || "React")),
      h("button.c-tbtn", { type: "button", "aria-label": `Comments (${p.comments || 0})`, onclick: () => commentsSheet(p, drawTrail) }, glyph("chat"), h("small", count(p.comments) || "Comment")),
      h("button.c-tbtn" + (p.saved ? ".on" : ""), { type: "button", "aria-pressed": String(!!p.saved), "aria-label": p.saved ? "Remove from Saved" : "Save post", onclick: () => toggleSave(p, drawTrail) }, glyph("bookmark"), h("small", p.saved ? "Saved" : "Save")),
      h("button.c-tbtn", { type: "button", "aria-label": "Share link", onclick: () => sharePost(p) }, glyph("share"), h("small", "Share")));
    drawTrail();
    const el = h("section.c-tslide", { "data-i": idx, "aria-label": `Post ${idx + 1} of ${items.length} by ${p.author.name}` }, strip, num,
      h("div.c-tcap", h("a.c-who", { href: profileUrl(p.author), onclick: () => close() }, avatar(p.author, "xs"), h("b", nameOf(p.author)), h("small", " · ", when(p.at))),
        p.text ? rich(p.text, "div.c-ttext") : null), trail);
    if (idx === at && startMedia) requestAnimationFrame(() => { strip.scrollLeft = strip.clientWidth * startMedia; });
    return el;
  };
  feed.append(...items.map(slide));
  // Only the post on screen plays.
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    const vids = e.target.querySelectorAll("video");
    if (e.isIntersecting && e.intersectionRatio > 0.6) { at = Number(e.target.dataset.i); if (!reduce) vids[0]?.play().catch(() => {}); }
    else vids.forEach((v) => v.pause());
  }), { root: feed, threshold: [0, 0.6] });
  [...feed.children].forEach((c) => io.observe(c));
  box.append(feed, xBtn);
  document.documentElement.classList.add("c-noscroll");
  document.body.append(box);
  document.addEventListener("keydown", onKey);
  feed.children[at]?.scrollIntoView();
  xBtn.focus();
}

async function commentsSheet(p, after) {
  let data;
  try { data = await sapi(`/posts/${p.id}`); } catch (e) { return fail(e); }
  sheet(null, () => commentsBox(p.id, data, { onCount: (d, exact) => { p.comments = exact ?? p.comments + d; after?.(); } }));
}
