// community — the public hub (Together › Community): one feed for every post, with
// search, trending tags, topic flairs and the media theater; notifications, profiles,
// settings and (for admins) reports. Everything here is public. Friends and their
// chats live in Together, not here. Nothing from the couple space appears here.
//
//   #/community               The hub, newest first (#/community/feed?tab=latest|trending|saved&flair=…&q=… for a filtered link)
//   #/community/alerts        Notifications and follow requests
//   #/community/me            Your profile
//   #/community/settings      Who can find and message you, blocked people, leaving
//   (old links: explore, topic/<tag> and reels open the hub; friends opens Together)
//   #/community/reports       Reports (admins)
//   #/community/u/<username>  Someone's profile
//   #/community/post/<id>     A post and its comments
import { h, bus, store, toast, fail, sheet, confirmBox } from "../core.js";
import { toolPage, sectionKey, setToolBase, card, list, row, empty, button, stats, stat, segmented, banner, glyph, choose } from "../ui/kit.js";
import { S, BASE, CHATS, chatHref, dmHref, sapi, post, del, patchSocial, loadMe, setUnread, refreshUnread, avatar, nameOf, handle, personRow, rich, when, upload, pickFile, personMenu, report } from "./shared.js";
import { postCard, composer, postPage, theater } from "./posts.js";
import { hubPage } from "./feed.js";
import { highlightsRow } from "./stories.js";
import { navigate } from "../ui/shell/history.js";

const TOOL = "community";
setToolBase(TOOL, BASE);
// Four tabs fit a phone (plus More): the ones you use most.
const SECTIONS = [
  { key: "feed", label: "Posts", icon: "home", cat: "together" },   // "Feed" is the pet's word in other languages
  { key: "alerts", label: "Alerts", icon: "bell", cat: "together" },
  { key: "me", label: "Profile", icon: "user", cat: "together", desc: "Your posts and followers" },
  { key: "settings", label: "Settings", icon: "lock", cat: "together", desc: "Who can find and message you, blocked people" },
  { key: "reports", label: "Reports", icon: "alert", cat: "together", desc: "Reported posts and people (admins)", show: () => !!S.me?.admin },
];
const EXTRA = new Set(["u", "post", "chat", "topic", "explore", "reels", "friends"]);   // pages inside the community that aren't tabs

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
  if (!store.features?.community || chatId) { navigate(chatId ? chatHref(chatId) : CHATS, { replace: true }); return; }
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
    if ((m.what === "notif" && key === "alerts") || (m.what === "graph" && ["u", "me", "alerts"].includes(key))) draw();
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
    navigate(chatHref(Number(params[1])), { replace: true });
    return h("div");
  }
  // Old pages: search and topics are in the hub; reels are posts now; friends live in Together.
  if (sub === "explore" || sub === "topic" || sub === "reels") {
    const q = sub === "topic" ? `#${decodeURIComponent(params[1] || "")}` : new URLSearchParams(location.hash.split("?")[1] || "").get("q") || "";
    navigate(q ? `${BASE}/feed?q=${encodeURIComponent(q)}` : BASE, { replace: true });
    return h("div");
  }
  if (sub === "friends" || key === "chats") { navigate(CHATS, { replace: true }); return h("div"); }
  if (sub === "u") body = await profilePage(decodeURIComponent(params[1] || ""), redraw);
  else if (sub === "post") body = await postPage(Number(params[1]));
  else if (key === "feed") { const [b, c] = hubPage(); body = b; setCleanup(c); action = { label: "Post", onclick: () => composer({ onPosted: redraw }) }; }
  else if (key === "alerts") body = await alertsPage(redraw);
  else if (key === "me") body = await profilePage(S.me.username, redraw);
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
      h("p", "A public space for everyone on Meowfee: share posts, photos, videos and polls, react and discuss, and find people and topics you like. (Friends and their chats are in Together.)"),
      h("ul.c-points",
        h("li", "Your couple space stays private: nothing from it is ever shown here."),
        h("li", "Everything you post here is public. You choose who can message you, and you can block anyone."),
        h("li", "You can leave any time, and everything you shared here is deleted.")),
      h("label.field", h("span", "About you"), bio),
      h("label.row.c-agree", agree, h("span", "I'll be kind: no harassment, hate, scams, spam, sexual content involving anyone without consent, or anything illegal. Posts that break these rules can be removed and accounts suspended.")),
      button("Join", async () => {
        if (!agree.checked) return toast("Agree to the community rules first");
        try { await post("/join", { accept: true, bio: bio.value }); toast("Welcome to the community!"); navigate(BASE); redraw(); } catch (e) { fail(e); }
      }, { kind: "", small: false, block: true, icon: "check" })));
}

// ── alerts ──
const NOTE = {
  friend_request: "sent you a friend request", friend_accept: "accepted your friend request", follow: "started following you",
  follow_request: "asked to follow you", follow_accept: "accepted your follow request", like: "liked your post", like_comment: "liked your comment",
  comment: "commented on your post", reply: "replied to your comment", mention: "mentioned you", repost: "reposted your post",
};
async function alertsPage(redraw) {
  const [notes, followReqs] = await Promise.all([sapi("/notifications"), sapi(`/people/${S.me.id}/requests`)]);
  if (notes.some((n) => !n.read)) post("/notifications/read").then((r) => setUnread(r.unread)).catch(() => {});
  const answer = (path) => async () => { try { await post(path); redraw(); } catch (e) { fail(e); } };
  return [
    followReqs.length ? card({ title: `Follow requests (${followReqs.length})`, icon: "user" }, list(followReqs.map((p) => personRow(p, {
      trailing: h("span.row", button("Approve", answer(`/follow/${p.id}/approve`), { kind: "" }), button("Deny", answer(`/follow/${p.id}/deny`))) })))) : null,
    notes.length ? card({ title: "Notifications", icon: "bell" }, list(notes.filter((n) => !n.kind.startsWith("friend_")).map((n) => row({
      lead: avatar(n.actor), cls: n.read ? "" : "c-new",
      title: h("span", nameOf(n.actor), " ", NOTE[n.kind] || "did something"),
      sub: h("span", when(n.at), n.post?.text ? h("span.no-i18n", ` · “${n.post.text}”`) : ""),
      trailing: n.post?.thumb ? h("img.c-nthumb", { src: n.post.thumb, alt: "" }) : null,
      onclick: () => (navigate(n.target === "post" ? `${BASE}/post/${n.target_id}` : `${BASE}/u/${n.actor.username}`)),
    })))) : (followReqs.length ? null : empty({ icon: "bell", title: "No notifications yet", text: "Likes, comments, follows and requests show up here." })),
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
      rel.following === "accepted" ? button("Following", act(`/follow/${p.id}/unfollow`), { icon: "check" })
        : rel.following === "pending" ? button("Requested", act(`/follow/${p.id}/unfollow`), { icon: "clock" })
        : button(rel.follows_you === "accepted" ? "Follow back" : "Follow", act(`/follow/${p.id}/follow`), { icon: "add" }),
      button("Message", async () => { try { const ch = await post(`/chats/dm/${p.id}`); navigate(dmHref(ch)); } catch (e) { fail(e); } }, { icon: "chat" }),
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
      stat("Following", String(c.following), { onclick: pr.can_see_posts ? list_("following", "Following") : undefined })]),
    h("div.c-pacts", buttons),
    !pr.me && pr.message_is_request && !rel.blocked ? h("small.muted", "Your message will arrive as a request.") : null);
  if (!pr.can_see_posts) return [head, empty({ icon: "lock", title: "This account is private", text: "Follow them to see their posts." })];
  const highlights = await highlightsRow(p, pr.me, redraw);
  // Your own profile has an Archive: posts you hid from everyone.
  let tab = "posts";
  const box = h("div.c-feed"), more = h("div.center"), holder = h("div");
  const show = async () => {
    const arch = tab === "archive" ? "&archived=true" : "";
    const r = await sapi(`/people/${p.id}/posts?${arch.slice(1)}`);
    const posts = [...r.posts];
    const card_ = (x) => postCard(x, { onOpenMedia: (pp, i) => theater(posts, posts.indexOf(pp), i), onChange: (np) => { if (!np) posts.splice(posts.indexOf(x), 1); } });
    box.replaceChildren(...posts.map(card_));
    let next = r.next;
    const drawMore = () => more.replaceChildren(next ? button("Show more", async () => { const rr = await sapi(`/people/${p.id}/posts?before=${next}${arch}`); posts.push(...rr.posts); rr.posts.forEach((x) => box.append(card_(x))); next = rr.next; drawMore(); }, { icon: "clock" }) : "");
    drawMore();
    holder.replaceChildren(posts.length ? box : tab === "archive"
      ? empty({ icon: "download", title: "Nothing archived", text: "Archive a post from its ⋯ menu to hide it from everyone. It waits here, and you can bring it back." })
      : empty({ icon: "photos", title: "No posts yet", text: pr.me ? "Your posts show up here." : "" }));
  };
  await show();
  return [head, highlights,
    pr.me ? h("button.c-compose-cta", { type: "button", onclick: () => composer({ onPosted: redraw }) }, avatar(S.me), h("span", "Share something"), glyph("photos")) : null,
    pr.me ? segmented([["posts", "Posts"], ["archive", "Archive"]], tab, (k) => { tab = k; show().catch(fail); }, { label: "Your posts", small: true }) : null,
    holder, more];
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
      toggle(me.private, "Private account", "People must ask to follow you, and only your followers see your posts, stories and highlights. Off: each post's own setting (Everyone or Followers) decides.", (v) => ({ private: v })),
      toggle(me.searchable, "Let people find me by name", "Off: only someone who knows your exact username can find you.", (v) => ({ searchable: v }))),
      h("div.theme-group", "Who can message you directly"),
      segmented([["friends", "Friends"], ["everyone", "Everyone"]], me.dm, async (k) => { try { await patchSocial("/me", { dm: k }); await loadMe(true); toast("Saved"); } catch (e) { fail(e); } }, { label: "Who can message you", small: true }),
      h("small.muted", "Anyone else's messages arrive as requests you can accept, delete or block.")),
    card({ title: `Blocked (${blocked.length})`, icon: "lock" }, blocked.length ? list(blocked.map((b) => row({ title: h("span.no-i18n", b.name), sub: h("span.no-i18n", `@${b.username}`),
      trailing: button("Unblock", async () => { await del(`/block/${b.id}`).catch(fail); redraw(); }) }))) : h("p.muted", "No one. Blocking someone hides you from each other here.")),
    card({ title: "Leave the community", icon: "alert", tone: "warn" },
      h("p.muted", "Deletes your community profile, posts, comments, reactions, saved posts and follows. Your couple space isn't touched."),
      button("Leave and delete my community data", async () => {
        if (!(await confirmBox("Leave the community and delete everything you shared here? This can't be undone.", { ok: "Leave and delete", danger: true }))) return;
        try { await post("/leave"); await loadMe(true); setUnread({ notifications: 0, chats: 0, requests: 0 }); toast("You've left the community"); navigate(BASE); redraw(); } catch (e) { fail(e); }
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

