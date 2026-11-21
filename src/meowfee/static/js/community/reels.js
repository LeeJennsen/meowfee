// community/reels — reels (short vertical videos: a swipe feed, autoplay muted, tap for
// sound, one playing at a time) and topics (hashtag-like pages and the topic picker).
import { h, toast, fail, sheet } from "../core.js";
import { empty, button, segmented } from "../ui/kit.js";
import { mediaPlaying } from "../fx/sound.js";
import { BASE, sapi, post, avatar, nameOf, handle, profileUrl, rich, pickFile, upload } from "./shared.js";
import { postCard } from "./posts.js";

export const topicHref = (t) => `${BASE}/topic/${encodeURIComponent(t)}`;
export const cleanTopic = (t) => { const c = String(t || "").trim().replace(/^#/, "").toLowerCase(); return /^[a-z0-9_]{2,30}$/.test(c) ? c : null; };

/** Topic chips under a post. */
export function topicChips(topics) {
  if (!topics?.length) return null;
  return h("div.c-topics", topics.map((t) => h("a.c-topic", { href: topicHref(t) }, `#${t}`)));
}

/** Pick up to 5 topics: popular ones, or type your own. `sel` is an array, changed in place. */
export function topicPicker(sel) {
  const box = h("div.c-topicpick");
  const input = h("input.no-i18n", { placeholder: "Add a topic, e.g. food", maxlength: 31, "aria-label": "Add a topic" });
  let popular = [];
  const draw = () => box.replaceChildren(
    h("small.muted", "Topics (up to 5)"),
    h("div.c-topics", ...sel.map((t) => h("button.c-topic.on", { type: "button", "aria-label": `Remove ${t}`, onclick: () => { sel.splice(sel.indexOf(t), 1); draw(); } }, `#${t} ✕`)),
      ...popular.filter((p) => !sel.includes(p.topic)).slice(0, 10).map((p) => h("button.c-topic", { type: "button", onclick: () => addT(p.topic) }, `#${p.topic}`))),
    h("div.row", input, button("Add", () => addT(input.value), { icon: "add" })));
  const addT = (t) => {
    const c = cleanTopic(t);
    if (!c) return toast("Topics are 2-30 letters, numbers or _");
    if (sel.length >= 5) return toast("Up to 5 topics");
    if (!sel.includes(c)) sel.push(c);
    input.value = ""; draw();
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addT(input.value); } });
  draw();
  sapi("/topics").then((r) => { popular = r; draw(); }).catch(() => {});
  return box;
}

/** #/community/topic/<tag>: posts and reels about a topic. */
export async function topicPage(tag) {
  const t = cleanTopic(decodeURIComponent(tag || ""));
  if (!t) return [empty({ icon: "search", title: "Unknown topic" })];
  const data = await sapi(`/explore?topic=${encodeURIComponent(t)}`);
  const box = h("div.c-feed", data.posts.map((p) => postCard(p)));
  let next = data.next;
  const more = h("div.center");
  const drawMore = () => more.replaceChildren(next ? button("Show more", async () => { try { const r = await sapi(`/explore?topic=${t}&before=${next}`); r.posts.forEach((p) => box.append(postCard(p))); next = r.next; drawMore(); } catch (e) { fail(e); } }) : "");
  drawMore();
  return [h("h2.c-topic-title", `#${t}`),
    data.posts.length ? box : empty({ icon: "sparkle", title: "Nothing here yet", text: "Be the first to post about this topic." }), more];
}

/** Popular topics as a card of chips (Explore). */
export async function topicsCloud() {
  const list = await sapi("/topics").catch(() => []);
  return list.length ? h("div.c-topics.c-cloud", list.map((x) => h("a.c-topic", { href: topicHref(x.topic) }, `#${x.topic}`, h("small", ` ${x.count}`)))) : null;
}

// ── reels ──
export function reelComposer({ onPosted } = {}) {
  (async () => {
    const f = await pickFile("video/mp4,video/webm,video/quicktime");
    if (!f) return;
    if (!f.type.startsWith("video/")) return toast("A reel is a video");
    let up;
    try { up = await upload(f, "post"); } catch (e) { return fail(e); }
    sheet("New reel", (close) => {
      const caption = h("textarea.no-i18n", { rows: 2, maxlength: 2200, placeholder: "Caption, #topics (optional)" });
      const topics = [];
      let vis = "public";
      return h("div.stack",
        h("div.c-reel-preview", h("video", { src: up.url, autoplay: true, muted: true, loop: true, playsinline: true })),
        caption, topicPicker(topics),
        segmented([["public", "🌐 Everyone"], ["followers", "👥 Followers"], ["friends", "🤝 Friends"]], vis, (k) => { vis = k; }, { label: "Who can see it", small: true }),
        h("button.btn.block", { type: "button", onclick: async (e) => {
          e.currentTarget.disabled = true;
          try { const r = await post("/posts", { kind: "reel", text: caption.value, files: [{ id: up.id }], visibility: vis, topics }); close(); toast("Reel posted"); onPosted?.(r); }
          catch (err) { fail(err); e.currentTarget.disabled = false; }
        } }, "Post reel"));
    });
  })();
}

/** The reels feed: full-height vertical videos, swipe (scroll-snap) between them. Returns [el, cleanup]. */
export async function reelsPage(redraw) {
  const data = await sapi("/reels");
  const feed = h("div.c-reels", { role: "feed", "aria-label": "Reels" });
  let next = data.next, soundOn = false, current = null, loadingMore = false;
  const play = (v) => {
    if (current && current !== v) { current.pause(); mediaPlaying("reels", false); }
    current = v; v.muted = !soundOn;
    v.play().then(() => { if (soundOn) mediaPlaying("reels", true, { el: v, pause: () => v.pause() }); }).catch(() => {});
  };
  const io = new IntersectionObserver((ents) => {
    for (const e of ents) {
      const v = e.target.querySelector("video");
      if (e.isIntersecting && e.intersectionRatio > 0.6) play(v);
      else if (v === current) { v.pause(); }
      if (e.isIntersecting && e.target === feed.lastElementChild && next && !loadingMore) loadMore();
    }
  }, { threshold: [0, 0.6, 1] });
  const add = (p) => {
    const f = p.files?.find((x) => x.type?.startsWith("video/") && String(x.url).startsWith("/social/media/"));
    if (!f) return;
    const v = h("video", { src: f.url, loop: true, muted: true, playsinline: true, preload: "metadata" });
    const hint = h("span.c-reel-sound", "🔇");
    v.addEventListener("click", () => {   // tap: sound on/off (for all reels)
      soundOn = !soundOn; v.muted = !soundOn; hint.textContent = soundOn ? "🔊" : "🔇";
      feed.querySelectorAll(".c-reel-sound").forEach((x) => (x.textContent = hint.textContent));
      if (soundOn) { v.play().catch(() => {}); mediaPlaying("reels", true, { el: v, pause: () => v.pause() }); } else mediaPlaying("reels", false);
    });
    v.addEventListener("pause", () => { if (v === current) mediaPlaying("reels", false); });
    const el = h("section.c-reel", v, hint,
      h("div.c-reel-info",
        h("a.c-who", { href: profileUrl(p.author) }, avatar(p.author, "xs"), h("b", nameOf(p.author)), " ", handle(p.author)),
        p.text ? rich(p.text) : null, topicChips(p.topics)),
      h("div.c-reel-acts",
        h("button.c-act" + (p.liked ? ".on" : ""), { type: "button", "aria-label": "Like", onclick: async (e) => {
          const b = e.currentTarget;
          try { const r = await (p.liked ? sapi(`/posts/${p.id}/like`, { method: "DELETE" }) : post(`/posts/${p.id}/like`)); p.liked = !p.liked; p.likes = r.likes; b.classList.toggle("on", p.liked); b.lastChild.textContent = String(p.likes || ""); } catch (err) { fail(err); }
        } }, "❤️", h("span", String(p.likes || ""))),
        h("a.c-act", { href: `${BASE}/post/${p.id}`, "aria-label": "Comments" }, "💬", h("span", String(p.comments || "")))));
    feed.append(el); io.observe(el);
  };
  async function loadMore() {
    loadingMore = true;
    try { const r = await sapi(`/reels?before=${next}`); r.posts.forEach(add); next = r.next; } catch {} finally { loadingMore = false; }
  }
  data.posts.forEach(add);
  const cleanup = () => { io.disconnect(); current?.pause(); mediaPlaying("reels", false); };
  const body = data.posts.length ? feed : empty({ icon: "video", title: "No reels yet", text: "Share a short vertical video: it plays here for your friends and followers.", action: { label: "Post a reel", onclick: () => reelComposer({ onPosted: redraw }) } });
  return [[h("div.row", button("New reel", () => reelComposer({ onPosted: redraw }), { icon: "add" })), body], cleanup];
}
