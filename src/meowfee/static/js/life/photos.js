// life/photos — your shared album: albums as cards with a cover and count;
// favourites, yours, theirs; newest, oldest or most loved; search captions;
// photos grouped by month; edit captions and albums; select several to move
// or delete; a slideshow; and "on this day".
import { h, store, bus, toast, fail, formSheet, confirmBox, dayKey, tsDay, dateLabel, sheet } from "../core.js";
import { uploadPhoto, viewPhoto } from "../chat/media.js";
import { mine, who } from "./common.js";
import { toolPage, card, stats, stat, empty, fab, segmented, button, glyph, incremental } from "../ui/kit.js";
import { loadItems, removeItem, saveItem } from "../ui/items.js";

const SECTIONS = [{ key: "all", label: "Album", icon: "photos", cat: "us" }];

const monthOf = (p) => tsDay(p.created_at).slice(0, 7);
const monthTitle = (mk) => { const [y, m] = mk.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString([], { month: "long", year: "numeric" }); };

export async function photos(_params, state, draw) {
  const all = await loadItems("photo");
  state.sort ||= "new"; state.filter ||= "all";
  const albums = [...new Set(all.map((p) => p.album).filter(Boolean))].map((a) => ({ name: a, list: all.filter((p) => p.album === a) })).sort((a, b) => b.list.length - a.list.length);
  const q = (state.q || "").trim().toLowerCase();
  let shown = all.filter((p) => (!state.album || p.album === state.album)
    && (state.filter === "all" || (state.filter === "fav" ? (p.likes || []).includes(store.me.id) : state.filter === "mine" ? mine(p) : !mine(p)))
    && (!q || `${p.caption || ""} ${p.album || ""}`.toLowerCase().includes(q)));
  shown = shown.sort(state.sort === "old" ? (a, b) => a.created_at - b.created_at : state.sort === "love" ? (a, b) => (b.likes || []).length - (a.likes || []).length || b.created_at - a.created_at : (a, b) => b.created_at - a.created_at);
  const memories = all.filter((p) => tsDay(p.created_at).slice(5) === dayKey().slice(5) && tsDay(p.created_at) !== dayKey());
  state.picked ||= new Set();
  const selecting = !!state.selecting;

  const fileIn = h("input", { type: "file", accept: "image/*,video/mp4,video/webm,video/quicktime", multiple: true, class: "hidden" });
  fileIn.addEventListener("change", () => {
    const files = [...fileIn.files];
    if (!files.length) return;
    formSheet(`Upload ${files.length} photo${files.length > 1 ? "s" : ""}`, [
      { name: "caption", label: "Caption", value: "" },
      { name: "album", label: "Album", value: state.album || "", datalist: albums.map((a) => a.name), placeholder: "e.g. Japan trip" },
      { name: "private", label: "Only for me", type: "checkbox" },
    ], async (d) => {
      let n = 0;
      for (const f of files) { try { await uploadPhoto(f, { caption: d.caption, album: d.album, priv: d.private }); n++; toast(`Uploaded ${n}/${files.length}`); } catch (e) { fail(e); } }
      await loadItems("photo", true); bus.emit("items", { kind: "photo" });
    }, { submit: "Upload" });
    fileIn.value = "";
  });

  const tileFor = (p) => {
    const picked = state.picked.has(p.id), loved = (p.likes || []).length;
    return h("button.ph" + (picked ? ".picked" : "") + (p.video ? ".vid" : ""), { style: p.video ? {} : { backgroundImage: `url(/media/${p.file})` }, title: p.caption || (p.video ? "Video" : ""),
      onclick: () => { if (selecting) { picked ? state.picked.delete(p.id) : state.picked.add(p.id); draw(); } else open(p, shown); } },
      p.video ? h("video.ph-vid", { src: `/media/${p.file}#t=0.1`, muted: true, playsinline: true, preload: "metadata", "aria-hidden": "true" }) : null,
      p.video ? h("span.ph-play", { "aria-hidden": "true" }, "▶") : null,
      loved ? h("span.ph-love", glyph("heart"), loved > 1 ? String(loved) : "") : null, selecting ? h("span.ph-check", picked ? glyph("check") : "") : null);
  };
  // Grouped by month when sorted by date.
  const groups = [];
  for (const p of shown) { const k = state.sort === "love" ? "all" : monthOf(p); if (!groups.length || groups[groups.length - 1][0] !== k) groups.push([k, []]); groups[groups.length - 1][1].push(p); }
  const filters = [["all", "All"], ["fav", "Favourites"], ...(store.partner ? [["mine", "Mine"], ["theirs", store.partner.display_name]] : [])];
  return toolPage({ tool: "photos", sections: SECTIONS, current: "all", cls: "life-tool photos", action: fab({ label: "Add photos", icon: "photos", onclick: () => fileIn.click() }) },
    stats([stat("Photos", all.length), stat("Albums", albums.length), stat("This year", all.filter((p) => tsDay(p.created_at).startsWith(dayKey().slice(0, 4))).length), stat("Loved by both", all.filter((p) => (p.likes || []).length >= 2).length)]),
    memories.length ? card({ title: "On this day", icon: "calendar" }, h("div.gallery", memories.filter((p) => !p.video).slice(0, 6).map((p) => h("button", { style: { backgroundImage: `url(/media/${p.file})` }, "aria-label": p.caption || "Photo", onclick: () => open(p, memories) })))) : null,
    albums.length ? h("div.albums", h("button.album" + (!state.album ? ".on" : ""), { onclick: () => { state.album = null; draw(); } }, h("span.album-cover.all", glyph("photos")), h("b", "All photos"), h("small", all.length)),
      albums.map((a) => h("button.album" + (state.album === a.name ? ".on" : ""), { onclick: () => { state.album = a.name; draw(); } },
        h("span.album-cover", { style: { backgroundImage: `url(/media/${(a.list.filter((x) => !x.video).length ? a.list.filter((x) => !x.video) : a.list).sort((x, y) => (y.likes || []).length - (x.likes || []).length || y.created_at - x.created_at)[0].file})` } }), h("b", a.name), h("small", a.list.length)))) : null,
    all.length ? [
      segmented(filters, state.filter, (v) => { state.filter = v; draw(); }, { label: "Show", small: true }),
      h("div.row", { style: { gap: "8px" } },
        h("input.tool-search.grow", { type: "search", placeholder: "Search captions and albums", value: state.q || "", "aria-label": "Search captions and albums", onchange: (e) => { state.q = e.target.value; draw(); } }),
        h("select", { "aria-label": "Sort", onchange: (e) => { state.sort = e.target.value; draw(); } }, [["new", "Newest"], ["old", "Oldest"], ["love", "Most loved"]].map(([v, l]) => h("option", { value: v, selected: state.sort === v }, l)))),
      h("div.row.photo-tools",
        shown.length > 1 ? button("Slideshow", () => slideshow(shown), { icon: "slideshow" }) : null,
        button(selecting ? "Done" : "Select", () => { state.selecting = !selecting; state.picked = new Set(); draw(); }, { icon: "check" }),
        selecting && state.picked.size ? button(`Move ${state.picked.size} to album`, () => moveSheet([...state.picked], albums, () => { state.selecting = false; state.picked = new Set(); }), { kind: "" }) : null,
        selecting && state.picked.size ? h("button.btn.small.danger", { onclick: async () => {
          const mineIds = [...state.picked].filter((id) => mine(all.find((p) => p.id === id)));
          if (!mineIds.length) return toast("You can only delete your own photos");
          if (await confirmBox(`Delete ${mineIds.length} photo${mineIds.length > 1 ? "s" : ""}?`, { danger: true, ok: "Delete" })) { for (const id of mineIds) await removeItem("photo", id, { undo: false }).catch(fail); state.picked = new Set(); state.selecting = false; draw(); }
        } }, glyph("delete"), "Delete") : null),
    ] : null,
    // months drawn a few at a time, and each month's photos 48 at a time, as you scroll
    shown.length ? incremental(groups, ([k, list]) => h("section.photo-month", k !== "all" ? h("h3.section-title", monthTitle(k)) : null,
      incremental(list, tileFor, { first: 48, step: 48, tag: "div.gallery" })), { first: 3, step: 3 })
      : empty({ icon: "photos", title: q || state.filter !== "all" ? "No photos match" : "No photos yet", text: q || state.filter !== "all" ? "Try another filter." : store.partner ? "Share your first photo together." : "Add your first photo.",
        action: all.length ? null : { label: "Add photos", icon: "photos", onclick: () => fileIn.click() } }),
    fileIn);
}

function open(p, list) {
  const liked = (p.likes || []).includes(store.me.id);
  viewPhoto(`/media/${p.file}`, `${p.caption || ""}${p.album ? ` · ${p.album}` : ""} · ${who(p)} · ${dateLabel(tsDay(p.created_at))}`,
    h("span.row",
      h("button.btn.small.ghost", { onclick: async (e) => { const likes = liked ? (p.likes || []).filter((x) => x !== store.me.id) : [...(p.likes || []), store.me.id]; await saveItem("photo", p.id, { likes }).catch(fail); e.target.closest(".viewer")?.remove(); } }, liked ? "Loved" : "Love"),
      h("button.btn.small.ghost", { onclick: (e) => { e.target.closest(".viewer")?.remove(); editSheet(p); } }, "Edit"),
      mine(p) ? h("button.btn.small.danger", { onclick: async (e) => { if (await confirmBox(p.video ? "Delete this video?" : "Delete this photo?", { danger: true, ok: "Delete" })) { await removeItem("photo", p.id).catch(fail); e.target.closest(".viewer")?.remove(); } } }, "Delete") : null),
    { video: !!p.video });
}

function editSheet(p) {
  formSheet("Edit photo", [
    { name: "caption", label: "Caption", value: p.caption || "" },
    { name: "album", label: "Album", value: p.album || "", datalist: [...new Set((store.items.photo || []).map((x) => x.album).filter(Boolean))] },
  ], async (d) => { await saveItem("photo", p.id, { caption: d.caption, album: d.album }); });
}

function moveSheet(ids, albums, done) {
  formSheet(`Move ${ids.length} photo${ids.length > 1 ? "s" : ""}`, [
    { name: "album", label: "To album (new or existing)", value: "", datalist: albums.map((a) => a.name), required: true },
  ], async (d) => {
    for (const id of ids) await saveItem("photo", id, { album: d.album }).catch(fail);
    toast(`Moved to ${d.album}`); done();
  }, { submit: "Move" });
}

// Full-screen slideshow: 4 seconds each, tap to pause, arrows to step.
function slideshow(all) {
  const list = all.filter((p) => !p.video);   // the slideshow is for photos
  if (!list.length) return;
  let i = 0, paused = false;
  const img = h("img.slide-img", { alt: "" }), cap = h("div.slide-cap");
  const show = () => { const p = list[i]; img.src = `/media/${p.file}`; cap.textContent = [p.caption, p.album, dateLabel(tsDay(p.created_at))].filter(Boolean).join(" · "); };
  const step = (n) => { i = (i + n + list.length) % list.length; show(); };
  const timer = setInterval(() => { if (!paused) step(1); }, 4000);
  const close = sheet(null, () => h("div.slideshow",
    img, cap,
    h("div.row", { style: { justifyContent: "center", gap: "8px" } },
      h("button.btn.small.ghost", { onclick: () => step(-1), "aria-label": "Previous" }, glyph("back")),
      h("button.btn.small", { onclick: (e) => { paused = !paused; e.target.textContent = paused ? "Play" : "Pause"; } }, "Pause"),
      h("button.btn.small.ghost", { onclick: () => step(1), "aria-label": "Next" }, glyph("chevron")))), { onClose: () => clearInterval(timer) });
  show();
  return close;
}
