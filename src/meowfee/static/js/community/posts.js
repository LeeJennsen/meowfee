// community/posts — a post (with its repost, photos/videos, likes, comments and
// menu), writing one, a post's own page with its comments, and stories.
import { h, toast, fail, sheet, confirmBox } from "../core.js";
import { card, list, empty, button, choose, glyph, segmented } from "../ui/kit.js";
import { backLayer } from "../core/back.js";
import { S, BASE, sapi, post, del, patchSocial, avatar, nameOf, handle, profileUrl, rich, when, VIS, pickFile, upload, report, blockPerson } from "./shared.js";
import { topicChips, topicPicker } from "./reels.js";

// ── a post ──
function media(files) {
  if (!files?.length) return null;
  const grid = h("div.c-media" + (files.length > 1 ? ".many" : ""));
  files.slice(0, 10).forEach((f, i) => {
    const url = typeof f.url === "string" && f.url.startsWith("/social/media/") ? f.url : null;
    if (!url) return;
    if (f.type?.startsWith("video/")) grid.append(h("video", { src: url, controls: true, playsinline: true, preload: "metadata" }));
    else grid.append(h("button.c-shot", { type: "button", "aria-label": `Photo ${i + 1} of ${files.length}`, onclick: () => viewImage(url) },
      h("img", { src: url, alt: "", loading: "lazy", decoding: "async" })));
  });
  return grid;
}
async function viewImage(url) { (await import("../chat/media.js")).viewPhoto(url, "", null, { noSave: false }); }

/** One post as a card. `onChange(updated|null)` when it's edited or removed. */
export function postCard(p, { onChange, open = true } = {}) {
  const el = h("article.c-post");
  const draw = () => {
    const orig = p.original;
    const head = h("div.c-post-head",
      h("a.c-who", { href: profileUrl(p.author) }, avatar(p.author), h("span.c-who-t", h("b", nameOf(p.author)), h("small.muted", handle(p.author), " · ", when(p.at), p.edited ? " · edited" : ""))),
      h("span.c-vis", { title: `Seen by: ${VIS[p.visibility]?.[1]}`, "aria-label": `Seen by: ${VIS[p.visibility]?.[1]}` }, VIS[p.visibility]?.[0] || ""),
      h("button.icon-btn.c-more", { type: "button", "aria-label": "More", onclick: menu }, glyph("more")));
    const repost = p.original !== undefined ? h("div.c-repost",
      orig ? postInner(orig) : h("p.muted.small", "This post isn't available any more.")) : null;
    const like = h("button.c-act" + (p.liked ? ".on" : ""), { type: "button", "aria-pressed": String(!!p.liked), "aria-label": p.liked ? "Unlike" : "Like", onclick: toggleLike },
      glyph("heart"), h("span", p.likes ? String(p.likes) : ""));
    el.replaceChildren(head,
      p.text ? rich(p.text) : null, media(p.files), topicChips(p.topics), repost,
      h("div.c-acts",
        like,
        h("button.c-act", { type: "button", "aria-label": "Comments", onclick: () => (location.hash = `${BASE}/post/${p.id}`) }, glyph("chat"), h("span", p.comments ? String(p.comments) : "")),
        h("button.c-act" + (p.reposted ? ".on" : ""), { type: "button", "aria-label": "Repost", onclick: repostIt }, glyph("repeat"), h("span", p.reposts ? String(p.reposts) : "")),
        h("button.c-act", { type: "button", "aria-label": "Send in a chat", onclick: () => shareInChat(p) }, glyph("share")),
        p.likes ? h("button.c-act.c-likers", { type: "button", onclick: () => likers(p) }, `${p.likes} like${p.likes > 1 ? "s" : ""}`) : null));
  };
  const postInner = (o) => h("div.c-inner",
    h("a.c-who.small", { href: profileUrl(o.author) }, avatar(o.author, "xs"), h("b", nameOf(o.author)), h("small.muted", " ", handle(o.author))),
    o.text ? rich(o.text) : null, media(o.files),
    open ? h("a.small", { href: `${BASE}/post/${o.id}` }, "Open post") : null);
  async function toggleLike() {
    const on = !p.liked;
    p.liked = on; p.likes += on ? 1 : -1; draw();   // straight away; put back if it fails
    try { const r = await (on ? post(`/posts/${p.id}/like`) : del(`/posts/${p.id}/like`)); p.likes = r.likes; draw(); }
    catch (e) { p.liked = !on; p.likes += on ? -1 : 1; draw(); fail(e); }
  }
  async function repostIt() {
    const target = p.original || p;
    if (target.visibility !== "public" || target.author.private) return toast("Only public posts can be reposted");
    choose("Repost", [
      { icon: "repeat", label: "Repost", sub: "Share it with your followers as it is", onclick: async () => { try { await post("/posts", { repost_of: target.id, text: "" }); toast("Reposted"); p.reposted = true; p.reposts++; draw(); } catch (e) { fail(e); } } },
      { icon: "edit", label: "Quote", sub: "Add your own words", onclick: () => composer({ quote: target }) },
    ]);
  }
  function menu() {
    const items = [];
    if (p.mine) {
      items.push({ icon: "edit", label: "Edit", onclick: () => editPost(p, (np) => { Object.assign(p, np); draw(); }) });
      items.push({ icon: "delete", label: "Delete", onclick: async () => { if (await confirmBox("Delete this post?", { ok: "Delete", danger: true })) { try { await del(`/posts/${p.id}`); el.remove(); onChange?.(null); toast("Deleted"); } catch (e) { fail(e); } } } });
    } else {
      items.push({ icon: "alert", label: "Report post", onclick: () => report("post", p.id, "this post") });
      items.push({ icon: "lock", label: `Block ${p.author.name}`, onclick: () => blockPerson(p.author, () => { el.remove(); onChange?.(null); }) });
    }
    items.push({ icon: "share", label: "Copy link", onclick: async () => { try { await navigator.clipboard.writeText(`${location.origin}/${BASE}/post/${p.id}`); toast("Link copied"); } catch { toast("Couldn't copy"); } } });
    choose("Post", items);
  }
  draw();
  return el;
}

async function likers(p) {
  try {
    const people = await sapi(`/posts/${p.id}/likes`);
    const { personRow } = await import("./shared.js");
    sheet("Liked by", () => (people.length ? list(people.map((x) => personRow(x))) : h("p.muted", "No likes yet")));
  } catch (e) { fail(e); }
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

function editPost(p, done) {
  sheet("Edit post", (close) => {
    const text = h("textarea.no-i18n", { rows: 5, maxlength: 3000 });
    text.value = p.text || "";
    let vis = p.visibility;
    return h("div.stack", text,
      segmented([["public", "🌐 Everyone"], ["followers", "👥 Followers"], ["friends", "🤝 Friends"]], vis, (k) => { vis = k; }, { label: "Who can see it", small: true }),
      h("button.btn.block", { type: "button", onclick: async () => {
        try { const np = await patchSocial(`/posts/${p.id}`, { text: text.value, visibility: vis }); done(np); close(); } catch (e) { fail(e); }
      } }, "Save"));
  });
}

// ── writing a post ──
/** The composer: words, up to 10 photos or videos, who can see it; or a quote of a post. */
export function composer({ quote = null, onPosted } = {}) {
  sheet(quote ? "Quote post" : "New post", (close) => {
    const text = h("textarea.no-i18n", { rows: 5, maxlength: 3000, placeholder: quote ? "Add your thoughts" : "What's happening?" });
    const files = [], topics = [];
    const thumbs = h("div.c-thumbs");
    let vis = "public", busy = false;
    const drawThumbs = () => thumbs.replaceChildren(...files.map((f, i) => h("div.c-thumb",
      f.type.startsWith("video/") ? h("video", { src: f.url, muted: true, playsinline: true }) : h("img", { src: f.url, alt: "" }),
      h("button", { type: "button", "aria-label": "Remove", onclick: () => { files.splice(i, 1); drawThumbs(); } }, "✕"))));
    const add = async () => {
      if (files.length >= 10) return toast("Up to 10 photos or videos");
      const f = await pickFile("image/*,video/mp4,video/webm,video/quicktime");
      if (!f) return;
      try { const r = await upload(f, "post"); files.push(r); drawThumbs(); } catch (e) { fail(e); }
    };
    const go = h("button.btn.block", { type: "button" }, "Post");
    go.addEventListener("click", async () => {
      if (busy) return;
      if (!text.value.trim() && !files.length && !quote) return toast("Write something or add a photo");
      busy = true; go.disabled = true;
      try {
        const r = await post("/posts", { text: text.value, files: files.map((f) => ({ id: f.id })), visibility: quote ? "public" : vis, repost_of: quote?.id ?? null, topics: quote ? [] : topics });
        close(); toast("Posted"); onPosted?.(r);
      } catch (e) { fail(e); } finally { busy = false; go.disabled = false; }
    });
    return h("div.stack",
      h("div.c-compose-who", avatar(S.me), h("b", nameOf(S.me))),
      text,
      quote ? h("div.c-repost", h("div.c-inner", h("b", nameOf(quote.author)), quote.text ? rich(quote.text) : null)) : null,
      quote ? null : thumbs,
      quote ? null : h("div.row", button("Photo or video", add, { icon: "photos" })),
      quote ? null : topicPicker(topics),
      quote ? h("small.muted", "Quotes are public, like the post you quote.")
        : segmented([["public", "🌐 Everyone"], ["followers", "👥 Followers"], ["friends", "🤝 Friends"]], vis, (k) => { vis = k; }, { label: "Who can see it", small: true }),
      h("small.muted", "Be kind. Posts that break the community rules can be reported and removed."),
      go);
  });
}

// ── a post's page, with comments ──
export async function postPage(id, redraw) {
  let data;
  try { data = await sapi(`/posts/${id}`); } catch (e) { return [empty({ icon: "alert", title: "This post isn't available", text: e.message })]; }
  let replyTo = null;
  const comments = h("div.c-comments");
  const input = h("textarea.no-i18n", { rows: 2, maxlength: 1000, placeholder: "Add a comment…", "aria-label": "Comment" });
  const replying = h("small.muted.c-replying");
  const send = h("button.btn.small", { type: "button" }, "Send");
  const setReply = (c) => { replyTo = c; replying.replaceChildren(c ? h("span", "Replying to ", nameOf(c.author), " ", h("button.linkish", { type: "button", onclick: () => setReply(null) }, "Cancel")) : ""); if (c) input.focus(); };
  const drawComments = () => {
    const top = data.comments.filter((c) => !c.parent), kids = (id2) => data.comments.filter((c) => c.parent === id2);
    comments.replaceChildren(...(top.length ? top.map((c) => h("div.c-thread", commentEl(c), ...kids(c.id).map((k) => commentEl(k, true))))
      : [h("p.muted.center", "No comments yet. Say something nice.")]));
  };
  const commentEl = (c, reply = false) => h("div.c-comment" + (reply ? ".reply" : ""),
    h("a", { href: profileUrl(c.author), "aria-label": c.author.name }, avatar(c.author, "xs")),
    h("div.grow",
      h("div.c-bubble", h("a.c-cname", { href: profileUrl(c.author) }, nameOf(c.author)), c.deleted ? h("i.muted", "Comment removed") : rich(c.text, "span.c-ctext")),
      c.deleted ? null : h("div.c-cacts", h("small.muted", when(c.at)),
        h("button.linkish" + (c.liked ? ".on" : ""), { type: "button", onclick: async () => {
          try { const r = await (c.liked ? del(`/comments/${c.id}/like`) : post(`/comments/${c.id}/like`)); c.liked = r.liked; c.likes = r.likes; drawComments(); } catch (e) { fail(e); }
        } }, c.liked ? `Liked${c.likes ? ` · ${c.likes}` : ""}` : `Like${c.likes ? ` · ${c.likes}` : ""}`),
        h("button.linkish", { type: "button", onclick: () => setReply(c) }, "Reply"),
        c.can_delete ? h("button.linkish", { type: "button", onclick: async () => { if (await confirmBox("Delete this comment?", { ok: "Delete", danger: true })) { await del(`/comments/${c.id}`).catch(fail); redraw(); } } }, "Delete")
          : h("button.linkish", { type: "button", onclick: () => report("comment", c.id, "this comment") }, "Report"))));
  send.addEventListener("click", async () => {
    const t = input.value.trim();
    if (!t) return;
    send.disabled = true;
    try { const r = await post(`/posts/${id}/comments`, { text: t, parent: replyTo?.id ?? null }); data.comments = r.comments; data.post.comments = r.count; input.value = ""; setReply(null); drawComments(); }
    catch (e) { fail(e); } finally { send.disabled = false; }
  });
  drawComments();
  return [postCard(data.post, { onChange: (np) => { if (!np) location.hash = BASE; } }),
    card({ title: "Comments", icon: "chat" }, comments, h("div.c-cbox", replying, h("div.row", input, send)))];
}

// ── stories ──
/** The row of story rings at the top of the feed (yours first, with a + to add one). */
export async function storiesRow(redraw) {
  let groups = [];
  try { groups = await sapi("/stories"); } catch { return null; }
  const mineGroup = groups.find((g) => g.mine);
  const ring = (g) => h("button.c-story" + (g.unseen ? ".new" : ""), { type: "button", onclick: () => viewStories(groups, groups.indexOf(g), redraw), "aria-label": `${g.person.name}'s story` },
    h("span.c-ring", avatar(g.person)), h("small.no-i18n", g.mine ? "Your story" : g.person.name.split(" ")[0]));
  return h("div.c-stories", { role: "list", "aria-label": "Stories" },
    mineGroup ? null : h("button.c-story.add", { type: "button", onclick: () => newStory(redraw), "aria-label": "Add to your story" },
      h("span.c-ring", avatar(S.me), h("span.c-plus", "+")), h("small", "Your story")),
    ...groups.map(ring));
}

export async function newStory(redraw) {
  const f = await pickFile("image/*,video/mp4,video/webm,video/quicktime");
  if (!f) return;
  let up;
  try { up = await upload(f, "story"); } catch (e) { return fail(e); }
  sheet("Your story", (close) => {
    const caption = h("input.no-i18n", { maxlength: 300, placeholder: "Add a caption (optional)" });
    let vis = "friends";
    return h("div.stack",
      h("div.c-story-preview", up.type.startsWith("video/") ? h("video", { src: up.url, autoplay: true, muted: true, loop: true, playsinline: true }) : h("img", { src: up.url, alt: "" })),
      caption,
      segmented([["friends", "🤝 Friends"], ["followers", "👥 Followers"], ["public", "🌐 Everyone"]], vis, (k) => { vis = k; }, { label: "Who can see it", small: true }),
      h("small.muted", "Stories disappear after 24 hours. You'll see who watched."),
      h("button.btn.block", { type: "button", onclick: async () => {
        try { await post("/posts", { kind: "story", text: caption.value, files: [{ id: up.id }], visibility: vis }); close(); toast("Added to your story"); redraw?.(); } catch (e) { fail(e); }
      } }, "Share to story"));
  });
}

/** Full-screen stories: tap right for next, left for back, hold to pause; swipe down or ✕ to close. */
export function viewStories(groups, gi = 0, onClose) {
  let g = gi, s = Math.max(0, groups[gi].stories.findIndex((x) => !x.seen)), timer = 0, started = 0, left = 0, paused = false;
  const DUR = 6000;
  const bars = h("div.c-sbars"), stage = h("div.c-sstage"), cap = h("div.c-scap.no-i18n"), head = h("div.c-shead"), foot = h("div.c-sfoot");
  const box = h("div.c-sview", { role: "dialog", "aria-label": "Stories" }, bars, head, stage, cap, foot);
  const release = backLayer(() => close(true));
  const close = (fromBack) => { clearTimeout(timer); box.remove(); document.removeEventListener("keydown", onKey); if (fromBack !== true) release(); onClose?.(); };
  const onKey = (e) => { if (e.key === "Escape") close(); else if (e.key === "ArrowRight") next(); else if (e.key === "ArrowLeft") prev(); };
  const next = () => { const gr = groups[g]; if (s < gr.stories.length - 1) s++; else if (g < groups.length - 1) { g++; s = 0; } else return close(); show(); };
  const prev = () => { if (s > 0) s--; else if (g > 0) { g--; s = groups[g].stories.length - 1; } show(); };
  const run = (ms) => { clearTimeout(timer); started = performance.now(); left = ms; timer = setTimeout(next, ms); };
  function show() {
    const gr = groups[g], st = gr.stories[s], f = st.files[0];
    bars.replaceChildren(...gr.stories.map((x, i) => h("i", h("b", { style: { width: i < s ? "100%" : "0%" } }))));
    const fill = bars.children[s]?.firstChild;
    head.replaceChildren(h("a.c-who", { href: profileUrl(gr.person), onclick: () => close() }, avatar(gr.person, "xs"), h("b", nameOf(gr.person)), h("small", " ", when(st.at))),
      h("button.c-sx", { type: "button", "aria-label": "Close", onclick: () => close() }, "✕"));
    cap.replaceChildren(st.text || "");
    const url = f?.url?.startsWith("/social/media/") ? f.url : "";
    if (f?.type?.startsWith("video/")) {
      const v = h("video", { src: url, autoplay: true, playsinline: true });
      v.addEventListener("loadedmetadata", () => { const ms = Math.min(60000, (v.duration || 6) * 1000); animate(fill, ms); run(ms); });
      stage.replaceChildren(v);
    } else {
      stage.replaceChildren(h("img", { src: url, alt: "" }));
      animate(fill, DUR); run(DUR);
    }
    if (!st.mine && !st.seen) { st.seen = true; gr.unseen = Math.max(0, gr.unseen - 1); post(`/stories/${st.id}/view`).catch(() => {}); }
    foot.replaceChildren(st.mine
      ? h("div.row", button("Seen by", () => viewers(st), { icon: "users" }), button("Delete", async () => { if (await confirmBox("Delete this story?", { ok: "Delete", danger: true })) { await del(`/posts/${st.id}`).catch(fail); gr.stories.splice(s, 1); if (!gr.stories.length) { groups.splice(g, 1); if (!groups.length) return close(); g = Math.min(g, groups.length - 1); s = 0; } else s = Math.min(s, gr.stories.length - 1); show(); } }, { icon: "delete" }))
      : replyBox(gr.person, st));
  }
  const animate = (fill, ms) => { if (!fill) return; fill.style.transition = "none"; fill.style.width = "0%"; void fill.offsetWidth; fill.style.transition = `width ${ms}ms linear`; fill.style.width = "100%"; };
  const pause = (on) => {
    if (on === paused) return; paused = on;
    const fill = bars.children[s]?.firstChild, v = stage.querySelector("video");
    if (on) { clearTimeout(timer); left -= performance.now() - started; if (fill) { fill.style.width = getComputedStyle(fill).width; fill.style.transition = "none"; } v?.pause(); }
    else { if (fill) { fill.style.transition = `width ${left}ms linear`; fill.style.width = "100%"; } v?.play().catch(() => {}); run(left); }
  };
  function replyBox(person, st) {
    const inp = h("input.no-i18n", { placeholder: `Reply to ${person.name}…`, maxlength: 500, onfocus: () => pause(true), onblur: () => pause(false) });
    const send = async () => {
      const t = inp.value.trim(); if (!t) return;
      try { const c = await post(`/chats/dm/${person.id}`); await post(`/chats/${c.id}/messages`, { body: `Replied to your story: ${t}` }); inp.value = ""; toast("Sent"); } catch (e) { fail(e); }
    };
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") send(); });
    return h("div.row", inp, h("button.btn.small", { type: "button", onclick: send }, "Send"));
  }
  // A quick tap moves on (left third: back); holding pauses until you let go.
  let downAt = 0;
  stage.addEventListener("pointerdown", () => { downAt = performance.now(); pause(true); });
  stage.addEventListener("pointerup", (e) => {
    const tap = performance.now() - downAt < 280;
    pause(false);
    if (tap) { const r = stage.getBoundingClientRect(); (e.clientX - r.left < r.width / 3 ? prev : next)(); }
  });
  stage.addEventListener("pointercancel", () => pause(false));
  document.addEventListener("keydown", onKey);
  document.body.append(box);
  show();
}
async function viewers(st) {
  try {
    const people = await sapi(`/stories/${st.id}/viewers`);
    const { personRow } = await import("./shared.js");
    sheet("Seen by", () => (people.length ? list(people.map((p) => personRow(p, { sub: when(p.at) }))) : h("p.muted", "No one yet")));
  } catch (e) { fail(e); }
}

