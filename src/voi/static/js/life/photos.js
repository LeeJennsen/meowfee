// life/photos
import {
  h,
  store,
  bus,
  toast,
  fail,
  formSheet,
  confirmBox,
  loadItems,
  saveItem,
  removeItem,
  dayKey,
  tsDay,
  dateLabel,
} from "../core.js";
import { uploadPhoto, viewPhoto } from "../chat.js";
import { empty, fab, mine, who } from "./common.js";

// ── photos ─────────────────────────────────────────────────────────────────
export async function photos(_, state, draw) {
  const all = await loadItems("photo");
  const albums = [...new Set(all.map((p) => p.album).filter(Boolean))];
  const shown = state.album ? all.filter((p) => p.album === state.album) : all;
  const memories = all.filter((p) => tsDay(p.created_at).slice(5) === dayKey().slice(5) && tsDay(p.created_at) !== dayKey());
  const fileIn = h("input", { type: "file", accept: "image/*", multiple: true, class: "hidden" });
  fileIn.addEventListener("change", () => {
    const files = [...fileIn.files];
    if (!files.length) return;
    formSheet(`Upload ${files.length} photo${files.length > 1 ? "s" : ""}`, [
      { name: "caption", label: "Caption", value: "" },
      { name: "album", label: "Album", value: state.album || "", datalist: albums, placeholder: "e.g. Japan trip" },
      { name: "private", label: "Only for me", type: "checkbox" },
    ], async (d) => {
      let n = 0;
      for (const f of files) { try { await uploadPhoto(f, { caption: d.caption, album: d.album, priv: d.private }); n++; toast(`Uploaded ${n}/${files.length}`); } catch (e) { fail(e); } }
      await loadItems("photo", true); bus.emit("items", { kind: "photo" });
    }, { submit: "Upload" });
    fileIn.value = "";
  });
  const open = (p) => {
    const liked = (p.likes || []).includes(store.me.id);
    viewPhoto(`/media/${p.file}`, `${p.caption || ""}${p.album ? ` · ${p.album}` : ""} · ${who(p)} · ${dateLabel(tsDay(p.created_at))}`,
      h("span.row",
        h("button.btn.small.ghost", { onclick: async (e) => { const likes = liked ? (p.likes || []).filter((x) => x !== store.me.id) : [...(p.likes || []), store.me.id]; await saveItem("photo", p.id, { likes }).catch(fail); e.target.textContent = liked ? "🤍" : "❤️"; } }, liked ? "❤️" : "🤍", (p.likes || []).length ? ` ${(p.likes || []).length}` : ""),
        mine(p) ? h("button.btn.small.danger", { onclick: async (e) => { if (await confirmBox("Delete this photo?", { danger: true, ok: "Delete" })) { await removeItem("photo", p.id).catch(fail); e.target.closest(".viewer")?.remove(); } } }, "🗑") : null));
  };
  return h("div",
    memories.length ? h("div.card", h("h3", "✨ On this day"), h("div.gallery", memories.slice(0, 6).map((p) => h("button", { style: { backgroundImage: `url(/media/${p.file})` }, onclick: () => open(p) })))) : null,
    albums.length ? h("div.chips", { style: { marginBottom: "10px" } }, h("button.chip" + (!state.album ? ".on" : ""), { onclick: () => { state.album = null; draw(); } }, "All"),
      albums.map((a) => h("button.chip" + (state.album === a ? ".on" : ""), { onclick: () => { state.album = a; draw(); } }, a))) : null,
    shown.length ? h("div.gallery", shown.map((p) => h("button", { style: { backgroundImage: `url(/media/${p.file})` }, onclick: () => open(p), title: p.caption || "" }))) : empty("📸", "Your shared album is empty. Add your first photo!"),
    fileIn, fab(() => fileIn.click(), "📷"));
}
