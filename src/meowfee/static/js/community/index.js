// community — find people, friends and followers, a feed with stories, explore,
// chats and groups, notifications, profiles, privacy settings and (for admins)
// reports. A space of its own: nothing from the couple space appears here.
//
//   #/community               Feed (stories + posts from friends and who you follow)
//   #/community/explore       Search people and posts, popular and new public posts
//   #/community/reels         Short vertical videos
//   #/community/topic/<tag>   Posts about a topic
//   (chats and groups live in Chat → Friends; old links go there)
//   #/community/chat/<id>     A conversation
//   #/community/alerts        Notifications, friend and follow requests
//   #/community/me            Your profile
//   #/community/friends       Friends, requests, suggestions
//   #/community/settings      Privacy, blocked people, leaving
//   #/community/reports       Reports (admins)
//   #/community/u/<username>  Someone's profile
//   #/community/post/<id>     A post and its comments
import { h, bus, store, toast, fail, sheet, confirmBox } from "../core.js";
import { toolPage, sectionKey, setToolBase, card, list, row, empty, button, stats, stat, segmented, banner, glyph, choose } from "../ui/kit.js";
import { S, BASE, CHATS, chatHref, sapi, post, del, patchSocial, loadMe, setUnread, refreshUnread, avatar, nameOf, handle, personRow, rich, when, upload, pickFile, personMenu, report } from "./shared.js";
import { postCard, composer, postPage, storiesRow } from "./posts.js";
import { reelsPage, reelComposer, topicPage, topicsCloud } from "./reels.js";

const TOOL = "community";
setToolBase(TOOL, BASE);
// Four tabs fit a phone (plus More): the ones you use most.
const SECTIONS = [
  { key: "feed", label: "Posts", icon: "home", cat: "together" },   // "Feed" is the pet's word in other languages
  { key: "reels", label: "Reels", icon: "video", cat: "together" },
  { key: "alerts", label: "Alerts", icon: "bell", cat: "together" },
  { key: "me", label: "Profile", icon: "user", cat: "together", desc: "Your posts, followers and friends" },
  { key: "explore", label: "Explore & search", tab: "Explore", icon: "search", cat: "together", desc: "Find people, search posts and #tags, see what's popular" },
  { key: "friends", label: "Friends", icon: "users", cat: "together", desc: "Friends, requests and people you may know" },
  { key: "settings", label: "Privacy & settings", tab: "Settings", icon: "lock", cat: "together", desc: "Who can find and message you, blocked people" },
  { key: "reports", label: "Reports", icon: "alert", cat: "together", desc: "Reported posts and people (admins)", show: () => !!S.me?.admin },
];
const EXTRA = new Set(["u", "post", "chat", "topic"]);   // pages inside the community that aren't tabs

export const communityRoutes = {
  community: { title: (p) => (p?.[0] === "u" ? "Profile" : p?.[0] === "post" ? "Post" : "Community"), render: renderCommunity },
};

// Unread counts on the Chats and Alerts tabs.
function paintBadges() {
  const u = S.unread || {};
  for (const [k, n] of [["alerts", u.notifications || 0]]) {
    const tab = document.getElementById(`k-tab-${TOOL}-${k}`);
    if (!tab) continue;
    let b = tab.querySelector(".c-tabbadge");
    if (!b) { b = h("span.c-tabbadge", { "aria-hidden": "true" }); tab.append(b); }
    b.textContent = n > 99 ? "99+" : String(n);
    b.hidden = !n;
  }
}
bus.on("community:unread", paintBadges);

// Badges and live updates while the app is open (on any screen).
export function initCommunity() {
  loadMe(true).catch(() => {});
  bus.on("ws:social", (m) => {
    if (m.what === "message" || m.what === "notif" || m.what === "read" || m.what === "graph") refreshUnread();
  });
  bus.on("ws:open", () => refreshUnread());
}

async function renderCommunity(view, params = []) {
  // Switched off (or an old link to a chat): friends and their chats are in Chat → Friends.
  const chatId = params[0] === "chat" && Number(params[1]) ? Number(params[1]) : 0;
  if (!store.features?.community || chatId) { location.replace(chatId ? chatHref(chatId) : CHATS); return; }
  let state = { params };
  let seq = 0, running = null, again = false, cleanup = null;
  // Same rules as the rest of the app: only the newest drawing is shown.
  const draw = async () => {
    if (running) { again = true; return running; }
    running = (async () => {
      do {
        again = false;
        const mine = ++seq;
        try {
          cleanup?.(); cleanup = null;
          const out = await page(state, draw, (c) => { cleanup = c; });
          if (mine === seq && out) view.replaceChildren(out);
        } catch (e) { console.error(e); if (mine === seq) view.replaceChildren(empty({ icon: "alert", title: "Couldn't load", text: e.message, action: { label: "Try again", onclick: draw } })); }
      } while (again);
    })();
    try { await running; } finally { running = null; }
  };
  await draw();
  // Live: new posts, comments, requests and notifications redraw the tab you're on (not chats: they update themselves).
  const off = bus.on("ws:social", (m) => {
    const key = String(params[0] || "feed").split("?")[0];
    if (m.chat && key === "chat") return;
    if ((m.what === "notif" && key === "alerts") || (m.what === "graph" && ["friends", "u", "me", "alerts"].includes(key)) || (m.chat && key === "chats")) draw();
  });
  return () => { off(); cleanup?.(); };
}

async function page(state, redraw, setCleanup) {
  const params = state.params.map((x) => String(x ?? "").split("?")[0]);   // "explore?q=#cats" -> "explore"
  await loadMe(true);
  if (!S.joined) return joinPage(redraw);
  const sub = EXTRA.has(params[0]) ? params[0] : null;
  // A profile or a post isn't a tab: no tab is lit (your own profile lights Profile).
  const ownProfile = sub === "u" && decodeURIComponent(params[1] || "") === S.me.username;
  const key = sub === "chat" ? "chats" : ownProfile ? "me" : sub ? sub : params[0] === "more" ? "more" : sectionKey(params, SECTIONS);
  let body, action = null;
  if (sub === "chat") {   // chats with friends open in Chat, with everything the partner chat has
    location.replace(chatHref(Number(params[1])));
    return h("div");
  }
  if (sub === "u") body = await profilePage(decodeURIComponent(params[1] || ""), redraw);
  else if (sub === "post") body = await postPage(Number(params[1]), redraw);
  else if (key === "feed") { body = await feedPage(redraw); action = { label: "Post", onclick: () => composer({ onPosted: redraw }) }; }
  else if (key === "explore") body = await explorePage(redraw);
  else if (sub === "topic") body = await topicPage(params[1]);
  else if (key === "reels") { const [b, c] = await reelsPage(redraw); body = b; setCleanup(c); action = { label: "Reel", onclick: () => reelComposer({ onPosted: redraw }) }; }
  else if (key === "chats") { location.replace(CHATS); return h("div"); }
  else if (key === "alerts") body = await alertsPage(redraw);
  else if (key === "me") body = await profilePage(S.me.username, redraw);
  else if (key === "friends") body = await friendsPage(redraw);
  else if (key === "settings") body = await settingsPage(redraw);
  else if (key === "reports") body = await reportsPage(redraw);
  const { fab } = await import("../ui/kit.js");
  queueMicrotask(paintBadges);
  return toolPage({ tool: TOOL, sections: SECTIONS, current: key, cls: "community", action: action ? fab(action) : null }, ...[body].flat().filter(Boolean));
}

// ── joining ──
function joinPage(redraw) {
  const bio = h("textarea.no-i18n", { rows: 2, maxlength: 300, placeholder: "A line about you (optional)" });
  const agree = h("input", { type: "checkbox" });
  return h("div.community.c-join",
    card({ title: "Join the Meowfee community", icon: "community" },
      h("p", "Share posts, pictures, videos, stories and reels, follow topics and people you like. (Chats with friends are in Chat → Friends.)"),
      h("ul.c-points",
        h("li", "Your couple space stays private: nothing from it is ever shown here."),
        h("li", "You choose who can find you, follow you and message you, and you can block anyone."),
        h("li", "You can leave any time, and everything you shared here is deleted.")),
      h("label.field", h("span", "About you"), bio),
      h("label.row.c-agree", agree, h("span", "I'll be kind: no harassment, hate, scams, spam, sexual content involving anyone without consent, or anything illegal. Posts that break these rules can be removed and accounts suspended.")),
      button("Join", async () => {
        if (!agree.checked) return toast("Agree to the community rules first");
        try { await post("/join", { accept: true, bio: bio.value }); toast("Welcome to the community!"); location.hash = `${BASE}/friends`; redraw(); } catch (e) { fail(e); }
      }, { kind: "", small: false, block: true, icon: "check" })));
}

// ── feed ──
async function feedPage(redraw) {
  const [stories, data] = await Promise.all([storiesRow(redraw), sapi("/feed")]);
  const box = h("div.c-feed");
  const add = (posts) => posts.forEach((p) => box.append(postCard(p)));
  add(data.posts);
  let next = data.next;
  const moreBtn = h("div.center");
  const drawMore = () => moreBtn.replaceChildren(next ? button("Show more", async () => { try { const r = await sapi(`/feed?before=${next}`); add(r.posts); next = r.next; drawMore(); } catch (e) { fail(e); } }, { icon: "clock" }) : "");
  drawMore();
  return [
    h("div.row.c-feedtools", button("Search", () => (location.hash = `${BASE}/explore`), { icon: "search" }), button("Friends", () => (location.hash = `${BASE}/friends`), { icon: "users" })),
    stories,
    h("button.c-compose-cta", { type: "button", onclick: () => composer({ onPosted: redraw }) }, avatar(S.me), h("span", "What's happening?"), glyph("photos")),
    data.posts.length ? box : empty({ icon: "community", title: "Your feed is quiet", text: "Posts from your friends and people you follow show up here.", action: { label: "Find people", onclick: () => (location.hash = `${BASE}/explore`) } }),
    moreBtn,
  ];
}

// ── explore ──
async function explorePage(redraw) {
  const q0 = new URLSearchParams(location.hash.split("?")[1] || "").get("q") || "";
  const input = h("input.tool-search", { type: "search", placeholder: "Search people, words or #tags", value: q0, "aria-label": "Search" });
  const results = h("div");
  let tab = q0.startsWith("#") ? "posts" : "people", sort = "top";
  const run = async () => {
    const q = input.value.trim();
    if (!q) {
      const [sugg, top] = await Promise.all([sapi("/suggestions").catch(() => []), sapi(`/explore?sort=${sort}`)]);
      results.replaceChildren(
        sugg.length ? card({ title: "People you may know", icon: "users" }, list(sugg.map((p) => personRow(p, { sub: h("span", handle(p), ` · ${p.mutual} mutual friend${p.mutual > 1 ? "s" : ""}`) })))) : null,
        await topicsCloud(),
        segmented([["top", "Popular this week"], ["new", "Newest"]], sort, (k) => { sort = k; run(); }, { label: "Posts", small: true }),
        ...(top.posts.length ? top.posts.map((p) => postCard(p)) : [empty({ icon: "sparkle", title: "Nothing public yet", text: "Be the first to post something for everyone." })]));
      return;
    }
    const tabs = segmented([["people", "People"], ["posts", "Posts"]], tab, (k) => { tab = k; run(); }, { label: "Results", small: true });
    if (tab === "people") {
      const people = await sapi(`/search?q=${encodeURIComponent(q)}`);
      results.replaceChildren(tabs, people.length ? list(people.map((p) => personRow(p, { sub: h("span", handle(p), p.friend ? " · friend" : p.following ? " · following" : "") })))
        : empty({ icon: "search", title: "No one found", text: "Try their exact username, or another spelling." }));
    } else {
      const r = await sapi(`/explore?q=${encodeURIComponent(q)}`);
      results.replaceChildren(tabs, ...(r.posts.length ? r.posts.map((p) => postCard(p)) : [empty({ icon: "search", title: "No posts found", text: "Only public posts show up in search." })]));
    }
  };
  let tm = 0;
  input.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(() => run().catch(fail), 350); });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { clearTimeout(tm); run().catch(fail); } });
  await run();
  return [input, results];
}

// ── alerts ──
const NOTE = {
  friend_request: "sent you a friend request", friend_accept: "accepted your friend request", follow: "started following you",
  follow_request: "asked to follow you", follow_accept: "accepted your follow request", like: "liked your post", like_comment: "liked your comment",
  comment: "commented on your post", reply: "replied to your comment", mention: "mentioned you", repost: "reposted your post",
};
async function alertsPage(redraw) {
  const [notes, fr, followReqs] = await Promise.all([sapi("/notifications"), sapi("/friends"), sapi(`/people/${S.me.id}/requests`)]);
  if (notes.some((n) => !n.read)) post("/notifications/read").then((r) => setUnread(r.unread)).catch(() => {});
  const answer = (path) => async () => { try { await post(path); redraw(); } catch (e) { fail(e); } };
  return [
    fr.incoming.length ? card({ title: `Friend requests (${fr.incoming.length})`, icon: "users" }, list(fr.incoming.map((p) => personRow(p, {
      trailing: h("span.row", button("Accept", answer(`/friends/${p.id}/accept`), { kind: "" }), button("Decline", answer(`/friends/${p.id}/decline`))) })))) : null,
    followReqs.length ? card({ title: `Follow requests (${followReqs.length})`, icon: "user" }, list(followReqs.map((p) => personRow(p, {
      trailing: h("span.row", button("Approve", answer(`/follow/${p.id}/approve`), { kind: "" }), button("Deny", answer(`/follow/${p.id}/deny`))) })))) : null,
    notes.length ? card({ title: "Notifications", icon: "bell" }, list(notes.map((n) => row({
      lead: avatar(n.actor), cls: n.read ? "" : "c-new",
      title: h("span", nameOf(n.actor), " ", NOTE[n.kind] || "did something"),
      sub: h("span", when(n.at), n.post?.text ? h("span.no-i18n", ` · “${n.post.text}”`) : ""),
      trailing: n.post?.thumb ? h("img.c-nthumb", { src: n.post.thumb, alt: "" }) : null,
      onclick: () => (location.hash = n.target === "post" ? `${BASE}/post/${n.target_id}` : `${BASE}/u/${n.actor.username}`),
    })))) : (fr.incoming.length || followReqs.length ? null : empty({ icon: "bell", title: "No notifications yet", text: "Likes, comments, follows and requests show up here." })),
  ];
}

// ── profiles ──
async function profilePage(username, redraw) {
  let pr;
  try { pr = await sapi(`/people/${encodeURIComponent(username)}`); } catch (e) { return [empty({ icon: "user", title: "This profile isn't available", text: e.message })]; }
  const p = pr.person, rel = pr.relation, c = pr.counts;
  const act = (path) => async () => { try { await post(path); redraw(); } catch (e) { fail(e); } };
  const buttons = pr.me
    ? [button("Edit profile", () => editProfile(redraw), { icon: "edit", kind: "" }), button("Share", () => shareProfile(p), { icon: "share" })]
    : rel.blocked ? [button("Unblock", async () => { await del(`/block/${p.id}`).catch(fail); redraw(); }, { icon: "unlock" })]
    : [
      rel.friend === "friends" ? button("Friends", () => personMenu(p, rel, redraw), { icon: "check" })
        : rel.friend === "sent" ? button("Requested", act(`/friends/${p.id}/cancel`), { icon: "clock" })
        : rel.friend === "received" ? button("Accept request", act(`/friends/${p.id}/accept`), { icon: "check", kind: "" })
        : button("Add friend", act(`/friends/${p.id}/request`), { icon: "add", kind: "" }),
      rel.following === "accepted" ? button("Following", act(`/follow/${p.id}/unfollow`), { icon: "check" })
        : rel.following === "pending" ? button("Requested", act(`/follow/${p.id}/unfollow`), { icon: "clock" })
        : button(rel.follows_you === "accepted" ? "Follow back" : "Follow", act(`/follow/${p.id}/follow`), { icon: "add" }),
      button("Message", async () => { try { const ch = await post(`/chats/dm/${p.id}`); location.hash = chatHref(ch.id); } catch (e) { fail(e); } }, { icon: "chat" }),
      h("button.icon-btn", { type: "button", "aria-label": "More", onclick: () => personMenu(p, rel, redraw) }, glyph("more")),
    ];
  const list_ = (which, title) => async () => {
    try {
      const people = await sapi(`/people/${p.id}/${which}`);
      sheet(title, () => (people.length ? list(people.map((x) => personRow(x))) : h("p.muted", "No one yet")));
    } catch (e) { fail(e); }
  };
  const head = card({ cls: "c-profile" },
    h("div.c-phead", avatar(p, "lg"), h("div.grow", h("h2.no-i18n", p.name, p.private ? h("span.c-lock", { "aria-label": "Private account" }, " 🔒") : ""), handle(p),
      rel?.follows_you === "accepted" ? h("small.c-pill", "Follows you") : null)),
    p.bio ? rich(p.bio, "p.c-bio") : null,
    stats([stat("Posts", String(c.posts)), stat("Followers", String(c.followers), { onclick: pr.can_see_posts ? list_("followers", "Followers") : undefined }),
      stat("Following", String(c.following), { onclick: pr.can_see_posts ? list_("following", "Following") : undefined }),
      stat("Friends", String(c.friends), { onclick: pr.can_see_posts ? list_("friends", "Friends") : undefined })]),
    h("div.c-pacts", buttons),
    !pr.me && pr.message_is_request && !rel.blocked ? h("small.muted", "Your message will arrive as a request.") : null);
  if (!pr.can_see_posts) return [head, empty({ icon: "lock", title: "This account is private", text: "Follow or become friends to see their posts." })];
  const r = await sapi(`/people/${p.id}/posts`);
  const box = h("div.c-feed", ...r.posts.map((x) => postCard(x)));
  let next = r.next;
  const more = h("div.center");
  const drawMore = () => more.replaceChildren(next ? button("Show more", async () => { const rr = await sapi(`/people/${p.id}/posts?before=${next}`); rr.posts.forEach((x) => box.append(postCard(x))); next = rr.next; drawMore(); }, { icon: "clock" }) : "");
  drawMore();
  return [head, pr.me ? h("button.c-compose-cta", { type: "button", onclick: () => composer({ onPosted: redraw }) }, avatar(S.me), h("span", "Share something"), glyph("photos")) : null,
    r.posts.length ? box : empty({ icon: "photos", title: "No posts yet", text: pr.me ? "Your posts show up here." : "" }), more];
}

function shareProfile(p) {
  const url = `${location.origin}/${BASE}/u/${p.username}`;
  if (navigator.share) navigator.share({ title: p.name, text: `Find me on Meowfee: @${p.username}`, url }).catch(() => {});
  else navigator.clipboard?.writeText(url).then(() => toast("Profile link copied"), () => toast(`@${p.username}`));
}

function editProfile(redraw) {
  sheet("Edit profile", (close) => {
    const bio = h("textarea.no-i18n", { rows: 3, maxlength: 300 });
    bio.value = S.me.bio || "";
    const pic = h("span.c-editav", avatar(S.me, "lg"));
    let picId;
    return h("div.stack",
      h("div.row", pic, h("div.stack",
        button("Change photo", async () => {
          const f = await pickFile("image/*");
          if (!f) return;
          try { const up = await upload(f, "avatar"); picId = up.id; pic.replaceChildren(avatar({ ...S.me, avatar: up.url }, "lg")); } catch (e) { fail(e); }
        }, { icon: "photos" }),
        S.me.avatar ? button("Remove photo", () => { picId = ""; pic.replaceChildren(avatar({ ...S.me, avatar: null }, "lg")); }, { icon: "delete" }) : null)),
      h("small.muted", "Your name is your Meowfee name; change it in Settings → Profile. This photo is only for the community."),
      h("label.field", h("span", "Bio"), bio),
      h("button.btn.block", { type: "button", onclick: async () => {
        try { await patchSocial("/me", { bio: bio.value, ...(picId !== undefined ? { avatar: picId || null } : {}) }); await loadMe(true); close(); toast("Profile saved"); redraw(); } catch (e) { fail(e); }
      } }, "Save"));
  });
}

// ── friends ──
async function friendsPage(redraw) {
  const [fr, sugg] = await Promise.all([sapi("/friends"), sapi("/suggestions").catch(() => [])]);
  const answer = (path) => async () => { try { await post(path); redraw(); } catch (e) { fail(e); } };
  return [
    h("button.c-compose-cta", { type: "button", onclick: () => (location.hash = `${BASE}/explore`) }, glyph("search"), h("span", "Find people by name or username")),
    fr.incoming.length ? card({ title: "Requests", icon: "bell" }, list(fr.incoming.map((p) => personRow(p, {
      trailing: h("span.row", button("Accept", answer(`/friends/${p.id}/accept`), { kind: "" }), button("Decline", answer(`/friends/${p.id}/decline`))) })))) : null,
    sugg.length ? card({ title: "People you may know", icon: "sparkle" }, list(sugg.map((p) => personRow(p, {
      sub: h("span", handle(p), ` · ${p.mutual} mutual`), trailing: button("Add", answer(`/friends/${p.id}/request`), { icon: "add" }) })))) : null,
    card({ title: `Friends (${fr.friends.length})`, icon: "users" }, fr.friends.length ? list(fr.friends.map((p) => personRow(p, {
      trailing: h("button.icon-btn", { type: "button", "aria-label": `Message ${p.name}`, onclick: async (e) => { e.stopPropagation(); try { const c = await post(`/chats/dm/${p.id}`); location.hash = chatHref(c.id); } catch (err) { fail(err); } } }, glyph("chat")) }))) : h("p.muted", "No friends yet. Search for people you know, or share your username: ", handle(S.me))),
    fr.outgoing.length ? card({ title: "Sent requests", icon: "clock" }, list(fr.outgoing.map((p) => personRow(p, { trailing: button("Cancel", answer(`/friends/${p.id}/cancel`)) })))) : null,
  ];
}

// ── settings ──
async function settingsPage(redraw) {
  const me = S.me;
  const blocked = await sapi("/blocks").catch(() => []);
  const toggle = (on, title, sub, change) => {
    const i = h("input", { type: "checkbox", checked: on, "aria-label": title });
    i.addEventListener("change", async () => { try { await patchSocial("/me", change(i.checked)); await loadMe(true); toast("Saved"); } catch (e) { i.checked = !i.checked; fail(e); } });
    return h("li", h("div.grow", h("b", title), h("br"), h("small.muted", sub)), h("label.switch", i, h("span")));
  };
  return [
    card({ title: "Privacy", icon: "lock" }, h("ul.list",
      toggle(me.private, "Private account", "People must ask to follow you, and only followers and friends see your posts.", (v) => ({ private: v })),
      toggle(me.searchable, "Let people find me by name", "Off: only someone who knows your exact username can find you.", (v) => ({ searchable: v }))),
      h("div.theme-group", "Who can message you directly"),
      segmented([["friends", "Friends"], ["everyone", "Everyone"]], me.dm, async (k) => { try { await patchSocial("/me", { dm: k }); await loadMe(true); toast("Saved"); } catch (e) { fail(e); } }, { label: "Who can message you", small: true }),
      h("small.muted", "Anyone else's messages arrive as requests you can accept, delete or block.")),
    card({ title: `Blocked (${blocked.length})`, icon: "lock" }, blocked.length ? list(blocked.map((b) => row({ title: h("span.no-i18n", b.name), sub: h("span.no-i18n", `@${b.username}`),
      trailing: button("Unblock", async () => { await del(`/block/${b.id}`).catch(fail); redraw(); }) }))) : h("p.muted", "No one. Blocking someone hides you from each other here.")),
    card({ title: "Leave the community", icon: "alert", tone: "warn" },
      h("p.muted", "Deletes your community profile, posts, stories, comments, likes, friends, follows, chats and messages. Your couple space isn't touched."),
      button("Leave and delete my community data", async () => {
        if (!(await confirmBox("Leave the community and delete everything you shared here? This can't be undone.", { ok: "Leave and delete", danger: true }))) return;
        try { await post("/leave"); await loadMe(true); setUnread({ notifications: 0, chats: 0, requests: 0 }); toast("You've left the community"); location.hash = BASE; redraw(); } catch (e) { fail(e); }
      }, { icon: "delete", kind: "danger" })),
  ];
}

// ── reports (admins) ──
async function reportsPage(redraw) {
  if (!S.me.admin) return [empty({ icon: "lock", title: "Admins only" })];
  let status = "open";
  const box = h("div");
  const run = async () => {
    const rows = await sapi(`/reports?status=${status}`);
    box.replaceChildren(segmented([["open", "Open"], ["removed", "Removed"], ["dismissed", "Dismissed"]], status, (k) => { status = k; run(); }, { label: "Reports", small: true }),
      ...(rows.length ? rows.map((r) => card({ title: `${r.reason.replace("_", " ")} · ${r.target}`, icon: "alert" },
        h("small.muted", `${when(r.at)} · reported by @${r.reporter?.username || "?"} · ${r.owner ? `owner @${r.owner.username} (${r.owner_reports} report${r.owner_reports > 1 ? "s" : ""})${r.owner.suspended ? " · suspended" : ""}` : ""}`),
        r.note ? h("p.no-i18n", `“${r.note}”`) : null,
        h("div.c-snap.no-i18n", r.snapshot.text || r.snapshot.body || r.snapshot.bio || r.snapshot.name || "",
          ...(r.snapshot.urls || []).map((u) => h("img", { src: u, alt: "" })), r.snapshot.url ? h("img", { src: r.snapshot.url, alt: "" }) : null),
        r.status === "open" ? h("div.row",
          button("Dismiss", () => act(r, "dismiss"), { icon: "close" }),
          r.target !== "user" ? button("Remove", () => act(r, "remove"), { icon: "delete" }) : null,
          button("Remove & suspend", () => act(r, "suspend"), { icon: "lock", kind: "danger" })) : null))
        : [empty({ icon: "check", title: status === "open" ? "Nothing to review" : "None" })]));
  };
  const act = async (r, a) => {
    if (a === "suspend" && !(await confirmBox(`Suspend @${r.owner?.username}? They're signed out and can't sign in until restored in Admin.`, { ok: "Suspend", danger: true }))) return;
    try { await post(`/reports/${r.id}/${a}`); toast("Done"); run(); } catch (e) { fail(e); }
  };
  await run();
  return [box];
}

