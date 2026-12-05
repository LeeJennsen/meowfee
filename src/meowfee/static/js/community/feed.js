// community/feed — the public hub: one feed for every kind of post, with a search bar
// (words, #hashtags, @people, topics), this week's #trending tags, Trending / Latest /
// Saved tabs, topic flairs, endless scrolling by cursor with skeletons, and the media
// theater for photos and videos.
//
//   #/community/feed?tab=latest&flair=food&q=%23ramen   (all optional; links can set them)
import { h, fail, pageScope } from "../core.js";
import { empty, glyph, segmented } from "../ui/kit.js";
import { S, BASE, FLAIRS, sapi, avatar } from "./shared.js";
import { postCard, composer, theater, feedHref } from "./posts.js";
import { storiesRow } from "./stories.js";
import { setAddress } from "../ui/shell/history.js";

const TABS = [["latest", "Latest"], ["trending", "Trending"], ["saved", "Saved"]];   // newest first by default

function readQuery() {
  const q = new URLSearchParams(location.hash.split("?")[1] || "");
  const tab = TABS.some(([k]) => k === q.get("tab")) ? q.get("tab") : "latest";
  const flair = FLAIRS[q.get("flair")] ? q.get("flair") : "";
  return { tab, flair, q: (q.get("q") || "").slice(0, 80) };
}

const skeleton = () => h("div.c-post.c-skel", { "aria-hidden": "true" },
  h("div.row", h("i.c-sk.av"), h("div.grow", h("i.c-sk.l1"), h("i.c-sk.l2"))), h("i.c-sk.l3"), h("i.c-sk.l4"), h("i.c-sk.media"));

/** The hub page. Returns [nodes, cleanup]. */
export function hubPage() {
  const st = readQuery();
  const posts = [];
  let next = null, loading = false, done = false, gen = 0;

  // search: debounced, and kept in the address so it can be shared
  const input = h("input.bare.c-search.no-i18n", { type: "search", value: st.q, placeholder: "Search posts, #tags, @people, topics", "aria-label": "Search the community", enterkeyhint: "search", autocomplete: "off" });
  const clear = h("button.c-sclear", { type: "button", "aria-label": "Clear search", hidden: !st.q, onclick: () => { input.value = ""; setQ(""); input.focus(); } }, glyph("close"));
  let tm = 0;
  const setQ = (v) => { st.q = v.trim(); clear.hidden = !st.q; syncUrl(); reload(); };
  input.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(() => setQ(input.value), 300); });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { clearTimeout(tm); setQ(input.value); input.blur(); } });

  const tags = h("div.c-hscroll.c-tags", { "aria-label": "Trending tags" });
  const flairs = h("div.c-hscroll.c-flairs", { role: "group", "aria-label": "Topics" });
  const tabsBox = h("div.c-tabs");
  const list = h("div.c-feed", { "aria-live": "polite", "aria-busy": "true" });
  const sentinel = h("div.c-sentinel", { "aria-hidden": "true" });
  const status = h("div.c-status");

  const syncUrl = () => {
    const url = feedHref({ tab: st.tab === "latest" ? "" : st.tab, flair: st.flair, q: st.q });
    if (location.hash !== url) setAddress(url, null);
  };
  const drawTabs = () => tabsBox.replaceChildren(segmented(TABS, st.tab, (k) => { st.tab = k; syncUrl(); drawTabs(); reload(); }, { label: "Feed" }));
  const drawFlairs = () => flairs.replaceChildren(
    h("button.c-chip" + (!st.flair ? ".on" : ""), { type: "button", "aria-pressed": String(!st.flair), onclick: () => { st.flair = ""; syncUrl(); drawFlairs(); reload(); } }, "All"),
    ...Object.entries(FLAIRS).map(([k, label]) => h("button.c-chip" + (st.flair === k ? ".on" : ""), { type: "button", "aria-pressed": String(st.flair === k),
      onclick: () => { st.flair = st.flair === k ? "" : k; syncUrl(); drawFlairs(); reload(); } }, label)));
  sapi("/community/tags").then((r) => {
    tags.replaceChildren(...(r.tags || []).map((t) => h("button.c-tagchip", { type: "button", onclick: () => { input.value = `#${t.topic}`; setQ(input.value); } }, `#${t.topic}`, h("small", String(t.count)))));
    tags.hidden = !r.tags?.length;
  }).catch(() => { tags.hidden = true; });

  const openMedia = (p, i) => theater(posts, posts.indexOf(p), i);
  const add = (arr) => arr.forEach((p) => { posts.push(p); list.append(postCard(p, { onOpenMedia: openMedia, onChange: (np) => { if (!np) posts.splice(posts.indexOf(p), 1); } })); });

  async function load() {
    if (loading || done) return;
    loading = true;
    const mine = gen;
    const skels = [skeleton(), skeleton()];
    list.append(...skels);
    list.setAttribute("aria-busy", "true");
    try {
      const qs = new URLSearchParams({ tab: st.tab, ...(st.flair ? { flair: st.flair } : {}), ...(st.q ? { q: st.q } : {}), ...(next !== null ? { cursor: next } : {}) });
      const r = await sapi(`/community?${qs}`, { signal: pageScope()?.signal });   // left the page: stop loading
      if (mine !== gen) return;
      skels.forEach((s) => s.remove());
      add(r.posts);
      next = r.next ?? null;
      done = next === null;
      if (!posts.length) list.replaceChildren(emptyState());
      status.replaceChildren(done && posts.length ? h("small.muted", "You're all caught up") : "");
    } catch (e) {
      if (mine !== gen) return;
      skels.forEach((s) => s.remove());
      status.replaceChildren(h("button.btn.ghost.small", { type: "button", onclick: () => { status.replaceChildren(); load(); } }, "Couldn't load. Try again"));
      fail(e);
    } finally {
      if (mine === gen) { loading = false; list.setAttribute("aria-busy", "false"); }
    }
    // a tall screen may need another page straight away
    if (!done && mine === gen && sentinel.getBoundingClientRect().top < innerHeight + 600) load();
  }
  function reload() { gen++; posts.length = 0; next = null; done = false; loading = false; list.replaceChildren(); status.replaceChildren(); load(); }
  const emptyState = () => (st.tab === "saved"
    ? empty({ icon: "star", title: "Nothing saved yet", text: "Tap the bookmark on any post to keep it here." })
    : st.q || st.flair
      ? empty({ icon: "search", title: "No posts found", text: "Try other words, a #tag or another topic." })
      : empty({ icon: "community", title: "Nothing here yet", text: "Be the first to share something with everyone.", action: { label: "Write a post", onclick: () => composer({ onPosted: reload }) } }));

  const io = new IntersectionObserver((es) => { if (es[0].isIntersecting) load(); }, { rootMargin: "800px 0px" });
  pageScope()?.observe(io);   // ends with the page (the cleanup below also disconnects it)
  io.observe(sentinel);
  drawTabs(); drawFlairs(); load();

  const stories = h("div.c-storyslot");
  const drawStories = () => storiesRow(drawStories).then((row) => stories.replaceChildren(row || "")).catch(() => {});
  drawStories();
  const nodes = [
    stories,
    h("div.c-hubtop",
      h("div.c-searchbar", glyph("search"), input, clear),
      tags),
    tabsBox,
    flairs,
    h("button.c-compose-cta", { type: "button", onclick: () => composer({ onPosted: reload }) }, avatar(S.me), h("span", "Share something…"), glyph("photos")),
    list, status, sentinel,
  ];
  return [nodes, () => { io.disconnect(); clearTimeout(tm); gen++; }];
}
