// community/stories — today's stories (rings at the top of the hub, a full-screen viewer,
// adding one with who can see it) and highlights: stories you keep on your profile after
// their 24 hours, picked from your story archive.
import { h, toast, fail, sheet, confirmBox } from "../core.js";
import { list, button, segmented, glyph, choose } from "../ui/kit.js";
import { cameraCapture } from "../ui/camera.js";
import { likersSheet } from "./posts.js";
import { backLayer } from "../ui/shell/history.js";
import { S, sapi, post, del, patchSocial, avatar, nameOf, profileUrl, when, pickFile, upload } from "./shared.js";
import { api } from "../application/remote.js";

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

/** Add to your story: take a photo or video with the camera, or pick a file. */
export function newStory(redraw) {
  choose("Add to your story", [
    { icon: "camera", label: "Camera", sub: "Take a photo or record a video now", onclick: async () => { const f = await cameraCapture({ video: true, maxSeconds: 60 }); if (f) storySheet(f, redraw); } },
    { icon: "photos", label: "Upload", sub: "A photo or video from your device", onclick: async () => { const f = await pickFile("image/*,video/mp4,video/webm,video/quicktime"); if (f) storySheet(f, redraw); } },
  ]);
}

export async function storySheet(f, redraw) {
  let up;
  try { up = await upload(f, "story"); } catch (e) { return fail(e); }
  sheet("Your story", (close) => {
    const caption = h("input.no-i18n", { maxlength: 300, placeholder: "Add a caption (optional)" });
    let vis = "followers";
    return h("div.stack",
      h("div.c-story-preview", up.type.startsWith("video/") ? h("video", { src: up.url, autoplay: true, muted: true, loop: true, playsinline: true }) : h("img", { src: up.url, alt: "" })),
      caption,
      segmented([["followers", "👥 Followers"], ["public", "🌐 Everyone"]], vis, (k) => { vis = k; }, { label: "Who can see it", small: true }),
      h("small.muted", "Stories disappear after 24 hours (keep them on your profile with Highlights). You'll see who watched."),
      h("button.btn.block.c-storygo", { type: "button", onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true;
        try { await post("/posts", { kind: "story", text: caption.value, files: [{ id: up.id }], visibility: vis }); close(); toast("Added to your story"); redraw?.(); } catch (err) { fail(err); } finally { b.disabled = false; }
      } }, glyph("add"), h("span", "Share to story")));
  });
}

/** Full-screen stories: tap right for next, left for back, hold to pause; swipe down or ✕ to close. */
export function viewStories(groups, gi = 0, onClose, { highlight = null } = {}) {
  let g = gi, s = Math.max(0, groups[gi].stories.findIndex((x) => !x.seen)), timer = 0, started = 0, left = 0, paused = false;
  const DUR = 6000;
  const bars = h("div.c-sbars"), stage = h("div.c-sstage"), cap = h("div.c-scap.no-i18n"), head = h("div.c-shead"), foot = h("div.c-sfoot");
  const box = h("div.c-sview", { role: "dialog", "aria-label": "Stories" }, bars, head, stage, cap, foot);
  const release = backLayer(() => close(true));
  const close = (fromBack) => { clearTimeout(timer); box.remove(); document.removeEventListener("keydown", onKey); removeEventListener("hashchange", onNav); if (fromBack !== true) release(); onClose?.(); };
  const onNav = () => close();   // opened someone's profile from a list: leave the stories
  addEventListener("hashchange", onNav);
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
    foot.replaceChildren(highlight && st.mine
      ? h("div.row", button("Edit highlight", () => { close(); highlightEditor(highlight, onClose); }, { icon: "edit" }))
      : highlight ? null
      : st.mine
      ? h("div.row", button("Seen by", () => { pause(true); viewers(st, () => pause(false)); }, { icon: "users" }), button(`Liked by${st.likes ? ` · ${st.likes}` : ""}`, () => { pause(true); likersSheet(st.id, "Liked by", { onClose: () => pause(false) }); }, { icon: "heart" }), button("Delete", async () => { pause(true); const yes = await confirmBox("Delete this story?", { ok: "Delete", danger: true }); pause(false); if (yes) { await del(`/posts/${st.id}`).catch(fail); gr.stories.splice(s, 1); if (!gr.stories.length) { groups.splice(g, 1); if (!groups.length) return close(); g = Math.min(g, groups.length - 1); s = 0; } else s = Math.min(s, gr.stories.length - 1); show(); } }, { icon: "delete" }))
      : h("div.row", likeBtn(st), replyBox(gr.person, st)));
  }
  const animate = (fill, ms) => { if (!fill) return; fill.style.transition = "none"; fill.style.width = "0%"; void fill.offsetWidth; fill.style.transition = `width ${ms}ms linear`; fill.style.width = "100%"; };
  const pause = (on) => {
    if (on === paused) return; paused = on;
    const fill = bars.children[s]?.firstChild, v = stage.querySelector("video");
    if (on) { clearTimeout(timer); left -= performance.now() - started; if (fill) { fill.style.width = getComputedStyle(fill).width; fill.style.transition = "none"; } v?.pause(); }
    else { if (fill) { fill.style.transition = `width ${left}ms linear`; fill.style.width = "100%"; } v?.play().catch(() => {}); run(left); }
  };
  // a ❤️ on someone's story (tap again to take it back)
  function likeBtn(st) {
    const b = h("button.c-slike" + (st.reaction ? ".on" : ""), { type: "button", "aria-pressed": String(!!st.reaction), "aria-label": st.reaction ? "Unlike story" : "Like story" }, st.reaction ? "❤️" : "🤍");
    b.onclick = async () => {
      const on = !st.reaction;
      st.reaction = on ? "❤️" : null; b.textContent = on ? "❤️" : "🤍"; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
      try { await post(`/posts/${st.id}/react`, { emoji: on ? "❤️" : null }); } catch (e) { st.reaction = on ? null : "❤️"; b.textContent = on ? "🤍" : "❤️"; b.classList.toggle("on", !on); fail(e); }
    };
    return b;
  }
  function replyBox(person, st) {
    const inp = h("input.no-i18n", { placeholder: `Reply to ${person.name}…`, maxlength: 500, onfocus: () => pause(true), onblur: () => pause(false) });
    const send = async () => {
      const t = inp.value.trim(); if (!t) return;
      try {
        const c = await post(`/chats/dm/${person.id}`), body = `Replied to your story: ${t}`;
        if (c.partner) await api("/api/messages", { method: "POST", body: { kind: "text", body } });   // your partner: the partner chat
        else await post(`/chats/${c.id}/messages`, { body });
        inp.value = ""; toast("Sent");
      } catch (e) { fail(e); }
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
async function viewers(st, onClose) {
  try {
    const people = await sapi(`/stories/${st.id}/viewers`);
    const { personRow } = await import("./shared.js");
    sheet(`Seen by (${people.length})`, () => (people.length ? list(people.map((p) => personRow(p, { sub: when(p.at) }))) : h("p.muted", "No one yet")), { onClose });
  } catch (e) { onClose?.(); fail(e); }
}

// ── highlights ──
const safeMedia = (u) => (typeof u === "string" && u.startsWith("/social/media/") ? u : null);

/** The highlight circles on a profile (yours end with “New”). */
export async function highlightsRow(person, mine, redraw) {
  let rows = [];
  try { rows = await sapi(`/people/${person.id}/highlights`); } catch { return null; }
  if (!rows.length && !mine) return null;
  const open = (hl) => {
    if (!hl.stories.length) return mine ? highlightEditor(hl, redraw) : null;
    viewStories([{ person, stories: hl.stories, unseen: 0, mine }], 0, redraw, { highlight: hl });
  };
  return h("div.c-stories.c-highlights", { role: "list", "aria-label": "Highlights" },
    ...rows.map((hl) => h("button.c-story", { type: "button", role: "listitem", onclick: () => open(hl), "aria-label": `Highlight: ${hl.title}` },
      h("span.c-ring.c-hlring", safeMedia(hl.cover) ? (hl.cover_type?.startsWith("video/") ? h("video", { src: hl.cover, muted: true, playsinline: true, preload: "metadata" }) : h("img", { src: hl.cover, alt: "", loading: "lazy", decoding: "async" })) : glyph("star")),
      h("small.no-i18n", hl.title))),
    mine ? h("button.c-story", { type: "button", role: "listitem", onclick: () => highlightEditor(null, redraw), "aria-label": "New highlight" },
      h("span.c-ring.c-hlring.c-hlnew", glyph("add")), h("small", "New")) : null);
}

/** Make or change a highlight: a name, and stories picked from your archive (the first is the cover). */
export async function highlightEditor(hl, done) {
  let archive;
  try { archive = await sapi("/stories/archive"); } catch (e) { return fail(e); }
  if (!archive.length) return toast("Share a story first, then keep it in a highlight");
  sheet(hl ? "Edit highlight" : "New highlight", (close) => {
    const title = h("input.no-i18n", { maxlength: 30, placeholder: "Name, e.g. Travel", value: hl?.title || "", "aria-label": "Highlight name" });
    const picked = (hl?.stories || []).map((s) => s.id);
    const grid = h("div.c-hlpick");
    const draw = () => grid.replaceChildren(...archive.map((st) => {
      const f = st.files?.[0], url = safeMedia(f?.url), n = picked.indexOf(st.id);
      return h("button.c-hlthumb" + (n >= 0 ? ".on" : ""), { type: "button", "aria-pressed": String(n >= 0), "aria-label": `Story from ${new Date(st.at * 1000).toLocaleDateString()}`,
        onclick: () => { n >= 0 ? picked.splice(n, 1) : picked.push(st.id); draw(); } },
        url ? (f.type?.startsWith("video/") ? h("video", { src: url, muted: true, playsinline: true, preload: "metadata" }) : h("img", { src: url, alt: "", loading: "lazy", decoding: "async" })) : null,
        n >= 0 ? h("b.c-hlnum", String(n + 1)) : null,
        h("small", new Date(st.at * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })));
    }));
    draw();
    const save = async () => {
      if (!title.value.trim()) return toast("Give the highlight a name");
      if (!picked.length) return toast("Pick at least one story");
      const body = { title: title.value, stories: picked, cover: picked[0] };
      try { await (hl ? patchSocial(`/highlights/${hl.id}`, body) : post("/highlights", body)); close(); toast("Highlight saved"); done?.(); } catch (e) { fail(e); }
    };
    return h("div.stack", title, h("small.muted", "Tap stories to add them, in order. The first one is the cover."), grid,
      h("button.btn.block", { type: "button", onclick: save }, "Save highlight"),
      hl ? button("Delete highlight", async () => {
        if (!(await confirmBox(`Delete the highlight “${hl.title}”? The stories stay in your archive.`, { ok: "Delete", danger: true }))) return;
        try { await del(`/highlights/${hl.id}`); close(); toast("Highlight deleted"); done?.(); } catch (e) { fail(e); }
      }, { icon: "delete", kind: "danger" }) : null);
  });
}
