// life/media — download audio or video from a link, and convert files between formats.
// The server does the work (yt-dlp, ffmpeg, Pillow, poppler) one job at a time and keeps the
// results for an hour; this page starts jobs, shows their progress and hands the files back.
// Download · Convert · Unlock · My files. Polling (every 1.5 s) runs only while a job is running and stops
// when you leave the page; it updates the progress bars in place, so nothing you typed is lost.
import { h, api, confirmBox, toast, trackTransfer, backend, isNative } from "../core.js";
import { toolPage, sectionKey, card, list, row, empty, segmented, banner, button } from "../ui/kit.js";
import { formKit, busy } from "../core/forms.js";

const SECTIONS = [
  { key: "download", label: "Download", icon: "download", cat: "day" },
  { key: "convert", label: "Convert", icon: "repeat", cat: "day" },
  { key: "compress", label: "Compress", icon: "download", cat: "day" },
  { key: "unlock", label: "Unlock", icon: "unlock", cat: "day" },
  { key: "files", label: "My files", icon: "doc", cat: "day" },
];
const running = (j) => j.status === "queued" || j.status === "running";
const mb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const LAST = "meowfee.media";
const saved = () => { try { return JSON.parse(localStorage.getItem(LAST)) || {}; } catch { return {}; } };
const remember = (patch) => { try { localStorage.setItem(LAST, JSON.stringify({ ...saved(), ...patch })); } catch {} };

function expiresIn(iso) {
  const min = Math.round((Date.parse(iso) - Date.now()) / 60000);
  return min <= 1 ? "Expires in a minute" : min >= 90 ? `Expires in ${Math.round(min / 60)} h` : `Expires in ${min} min`;
}

// What kind of file is this, going by what the browser knows (the server checks again by looking inside).
function kindOf(file) {
  const t = file.type || "", ext = (file.name.split(".").pop() || "").toLowerCase();
  if (t.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "bmp", "gif", "tif", "tiff"].includes(ext)) return "image";
  if (t === "application/pdf" || ext === "pdf") return "document";
  if (t.startsWith("video/") || ["mp4", "mkv", "webm", "mov", "avi", "flv", "wmv", "m4v"].includes(ext)) return "video";
  if (t.startsWith("audio/") || ["mp3", "wav", "flac", "aac", "m4a", "ogg", "opus", "wma"].includes(ext)) return "audio";
  return null;
}

// Upload with progress (fetch can't report it). Rejects with an Error that carries .field like api() does.
function upload(file, format, onProgress, { url = "/api/media/convert", field = "format" } = {}) {
  return new Promise((resolve, reject) => {
    const fd = new FormData();
    fd.append(field, format);   // the target format (convert) or the password (unlock): sent in the body, never in the URL
    fd.append("file", file, file.name);
    const t = trackTransfer(file.name);   // shown at the top of the screen, even if you leave this page
    const x = new XMLHttpRequest();
    x.open("POST", backend(url));
    x.withCredentials = isNative;
    x.setRequestHeader("x-meowfee", "1");
    x.upload.onprogress = (e) => { if (!e.lengthComputable) return; const p = Math.round((e.loaded / e.total) * 100); onProgress(p); t.progress(p, `Uploading · ${mb(e.loaded)} of ${mb(e.total)}`); };
    x.upload.onload = () => t.progress(100, "Uploaded. Starting…");
    x.onerror = x.onabort = x.ontimeout = () => { t.fail("No connection"); const e = new Error("Can't reach the server. Check your connection and try again."); e.status = 0; reject(e); };
    x.onload = () => {
      let b = {};
      try { b = JSON.parse(x.responseText); } catch {}
      if (x.status >= 200 && x.status < 300) { t.done("Uploaded. Converting now: see My files"); return resolve(b); }
      t.fail(typeof b.detail === "string" ? b.detail : "That didn't work");
      const e = new Error(typeof b.detail === "string" ? b.detail : "That didn't work. Try again.");
      e.status = x.status; e.field = b.field || null;
      reject(e);
    };
    x.send(fd);
  });
}

// One job as a row: title, status line, progress bar while it runs, and Download / Delete.
function jobRow(j, { onDelete }) {
  const title = j.status === "done" ? j.name : j.kind === "download" ? `${j.mode === "audio" ? "Audio" : "Video"} from ${j.label}` : j.kind === "unlock" ? `Unlocking ${j.label}` : j.kind === "compress" ? `Compressing ${j.label} (${j.format})` : `${j.label} to ${j.format.toUpperCase()}`;
  let sub;
  if (j.status === "queued") sub = j.position > 1 ? `Waiting in line (${j.position} ahead)` : "Waiting for its turn";
  else if (j.status === "running") sub = j.progress ? `Working, ${Math.round(j.progress)}%` : "Starting";
  else if (j.status === "failed") sub = j.error || "That didn't work.";
  else sub = [j.note, mb(j.size || 0), j.expires_at ? expiresIn(j.expires_at) : ""].filter(Boolean).join(" · ");
  const bar = running(j) ? h("div.progress", { role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(j.progress || 0) }, h("i", { style: `width:${Math.max(4, Math.round(j.progress || 0))}%` })) : null;
  const act = [];
  if (j.status === "done") act.push(h("a.btn.small", { href: `/api/media/jobs/${j.id}/file`, download: j.name || "" }, "Download"));
  act.push(button("", () => onDelete(j), { icon: "delete", aria: running(j) ? "Cancel" : "Delete" }));
  return row({ icon: j.status === "failed" ? "alert" : j.kind === "download" ? "download" : j.kind === "unlock" ? "unlock" : "repeat", title, sub, extra: bar, trailing: h("span", { style: "display:flex;gap:6px;align-items:center" }, act), tone: j.status === "failed" ? "bad" : null });
}

export async function media(params, state, draw) {
  let info;
  try { info = await api("/api/media/info"); } catch {
    return toolPage({ tool: "media", sections: SECTIONS, current: "download", cls: "life-tool media" },
      banner({ icon: "alert", tone: "warn", text: "Couldn't load this tool. Check your connection.", action: { label: "Try again", onclick: draw } }));
  }
  if (!info.enabled) {
    return toolPage({ tool: "media", sections: [SECTIONS[0]], current: "download", cls: "life-tool media" },
      empty({ icon: "info", title: "Media is turned off", text: "The person who runs this server has turned this tool off." }));
  }
  const sections = SECTIONS.filter((s) => (s.key === "download" ? info.download : s.key === "convert" ? info.convert : s.key === "unlock" ? info.unlock : true));
  const key = sectionKey(params, sections);

  // ── live updates: panels register a sink; one timer fetches the jobs and feeds them ──
  const sinks = new Set();
  let timer = 0, dead = false;
  const poll = async () => {
    clearTimeout(timer);
    if (dead) return;
    let jobs;
    try { jobs = (await api("/api/media/jobs", { quiet: true })).jobs; } catch { jobs = null; }
    if (dead) return;
    if (jobs) sinks.forEach((f) => f(jobs));
    if (!jobs || jobs.some(running)) timer = setTimeout(poll, document.hidden ? 5000 : 1500);
  };
  state.cleanup = () => { dead = true; clearTimeout(timer); };
  const watch = (f) => { sinks.add(f); poll(); };

  const del = async (j) => {
    if (!(await confirmBox(running(j) ? "Cancel this job?" : `Delete “${j.name || j.label}”?`, { ok: running(j) ? "Cancel it" : "Delete", danger: true }))) return;
    try { await api(`/api/media/jobs/${j.id}`, { method: "DELETE" }); } catch (e) { if (e.status !== 404) return toast(e.message); }
    poll(); toast("Removed");
  };

  // The job you just started, shown under the form and kept up to date.
  const current = (initial) => {
    const box = h("div");
    let id = initial?.id;
    const show = (jobs) => {
      const j = jobs.find((x) => x.id === id);
      box.replaceChildren(...(j ? [card({ title: "Your job", cls: "media-job" }, list([jobRow(j, { onDelete: del })]))] : []));
      if (j && j.status === "done" && !box.dataset.done) { box.dataset.done = "1"; toast("Ready to download"); }
    };
    return { box, set: (j) => { id = j.id; delete box.dataset.done; sinks.add(show); show([j]); poll(); } };
  };

  const L = info.limits;
  let body;

  if (key === "download") {
    const f = formKit();
    const cur = current();
    const s = saved();
    let mode = s.mode === "video" && info.download_formats.video.length ? "video" : "audio";
    const url = f.field("url", { label: "Link", type: "url", inputmode: "url", placeholder: "https://soundcloud.com/…", maxlength: 2000, help: `Works best with ${info.sites.slice(0, 5).join(", ")} and similar sites. YouTube often blocks servers, so it may not work.`,
      validate: (v) => (/^https?:\/\/\S+$/i.test(v.trim()) ? "" : "Paste a web address that starts with http:// or https://") });
    const fmt = h("select", { id: "media-fmt", "aria-label": "Format" });
    const fillFormats = () => {
      const opts = info.download_formats[mode];
      const want = (saved()[mode + "Format"] || opts[0]);
      fmt.replaceChildren(...opts.map((o) => h("option", { value: o, selected: o === want }, o.toUpperCase())));
    };
    const seg = h("div");
    const drawSeg = () => seg.replaceChildren(segmented([["audio", "Audio"], ["video", "Video"]].filter(([v]) => info.download_formats[v].length), mode, (v) => { mode = v; remember({ mode }); fillFormats(); drawSeg(); }, { label: "Download as" }));
    fillFormats(); drawSeg();
    const go = h("button.btn", { type: "submit" }, "Start");
    const form = h("form", { novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      f.clearBanner();
      if (!f.validate()) return;
      busy(go, true, "Starting");
      try {
        remember({ [mode + "Format"]: fmt.value });
        const r = await api("/api/media/download", { method: "POST", body: { url: url.value().trim(), mode, format: fmt.value } });
        url.input.value = "";
        cur.set(r.job);
      } catch (err) { f.fail(err); } finally { busy(go, false); }
    } }, f.banner, url.el, seg,
      h("label.f-field", h("span.f-label", "Format"), fmt),
      h("p.muted", { style: "margin:10px 0" }, `Only download things you have the right to. Up to ${L.max_mb} MB, ${L.max_video_min} min of video or ${Math.round(L.max_audio_min / 60)} h of audio.`),
      go);
    body = [card({ title: "Download from a link" }, form), cur.box];
  } else if (key === "convert") {
    const f = formKit();
    const cur = current();
    let file = null, kind = null;
    const pick = h("input", { type: "file", id: "media-file", accept: "audio/*,video/*,image/*,application/pdf,.pdf,.mkv,.flac,.opus,.wma", "aria-label": "Choose a file" });
    const fileNote = h("p.muted", { style: "margin:6px 0" }, `Audio, video, images or PDF, up to ${L.max_mb} MB.`);
    const fmt = h("select", { id: "media-to", "aria-label": "Convert to", disabled: true });
    const up = h("div", { hidden: true });
    const go = h("button.btn", { type: "submit", disabled: true }, "Convert");
    const ext = () => (file?.name.split(".").pop() || "").toLowerCase().replace("jpeg", "jpg").replace("tif", "tiff");
    pick.addEventListener("change", () => {
      file = pick.files[0] || null;
      kind = file ? kindOf(file) : null;
      f.clearBanner();
      const opts = kind ? (info.targets[kind] || []).filter((t) => t !== ext()) : [];
      fmt.replaceChildren(...opts.map((o, i) => h("option", { value: o, selected: o === saved()["to_" + kind] || (!saved()["to_" + kind] && i === 0) }, o.toUpperCase())));
      fmt.disabled = go.disabled = !opts.length;
      fileNote.textContent = !file ? `Audio, video, images or PDF, up to ${L.max_mb} MB.`
        : !kind ? "That kind of file can't be converted here."
          : !opts.length ? "Nothing to convert this file to on this server."
            : `${file.name} · ${mb(file.size)}${file.size > L.max_mb * 1048576 ? `. That is over the ${L.max_mb} MB limit.` : ""}`;
    });
    const form = h("form", { novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      f.clearBanner();
      if (!file || !kind) return f.showBanner("Choose a file first.");
      if (file.size > L.max_mb * 1048576) return f.showBanner(`That file is over the ${L.max_mb} MB limit.`);
      busy(go, true, "Uploading");
      up.hidden = false;
      const bar = h("i", { style: "width:4%" });
      up.replaceChildren(h("p.muted", { style: "margin:0 0 6px" }, "Uploading…"), h("div.progress", bar));
      try {
        remember({ ["to_" + kind]: fmt.value });
        const r = await upload(file, fmt.value, (p) => { bar.style.width = Math.max(4, p) + "%"; });
        up.hidden = true;
        pick.value = ""; file = null; kind = null; fmt.replaceChildren(); fmt.disabled = go.disabled = true;
        fileNote.textContent = `Audio, video, images or PDF, up to ${L.max_mb} MB.`;
        cur.set(r.job);
      } catch (err) { up.hidden = true; f.fail(err); } finally { busy(go, false); go.disabled = !file || !kind; }
    } }, f.banner,
      h("label.f-field", h("span.f-label", "File"), pick), fileNote,
      h("label.f-field", h("span.f-label", "Convert to"), fmt),
      up, h("div", { style: "margin-top:12px" }, go));
    body = [card({ title: "Convert a file" }, form), cur.box];
  } else if (key === "compress") {
    // ── compress: a preset, before/after sizes and how much smaller it got ──
    const f = formKit();
    const cur = current();
    const LEVELS = [["low", "Low"], ["medium", "Medium"], ["high", "High"]];
    const HELP = { low: "Barely smaller; looks and sounds the same.", medium: "A good balance of size and quality.", high: "As small as possible; lower quality (videos get a smaller picture)." };
    let file = null, level = saved().level || "medium";
    const hint = `Videos, audio and photos are re-encoded; other files are zipped. Up to ${L.max_mb} MB.`;
    const pick = h("input", { type: "file", id: "media-squeeze-file", "aria-label": "Choose a file" });
    const fileNote = h("p.muted", { style: "margin:6px 0" }, hint);
    const levelHelp = h("small.muted", HELP[level]);
    const up = h("div", { hidden: true });
    const go = h("button.btn", { type: "submit", disabled: true }, "Compress");
    const result = h("div");
    pick.addEventListener("change", () => {
      file = pick.files[0] || null;
      f.clearBanner();
      go.disabled = !file;
      fileNote.textContent = !file ? hint : `${file.name} · ${mb(file.size)}${file.size > L.max_mb * 1048576 ? ` · File (${(file.size / 1048576).toFixed(1)} MB) exceeds ${L.max_mb} MB limit` : ""}`;
    });
    // When it's done: before → after, the % saved, and Download.
    const before = { size: 0, id: null };
    sinks.add((jobs) => {
      const j = jobs.find((x) => x.id === before.id);
      if (!j || j.status !== "done") return result.replaceChildren();
      const pct = before.size ? Math.round((1 - j.size / before.size) * 100) : 0;
      result.replaceChildren(card({ title: "Compressed", cls: "media-squeeze" },
        h("div.squeeze-stats", h("div", h("small.muted", "Before"), h("b", mb(before.size))), h("span.squeeze-arrow", "→"),
          h("div", h("small.muted", "After"), h("b", mb(j.size))), h("div.squeeze-pct" + (pct > 0 ? ".good" : ""), h("b", pct > 0 ? `−${pct}%` : "0%"), h("small.muted", pct > 0 ? "smaller" : "already small"))),
        h("a.btn.block", { href: `/api/media/jobs/${j.id}/file`, download: j.name || "" }, `Download ${j.name}`)));
    });
    const form = h("form", { novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      f.clearBanner();
      if (!file) return f.showBanner("Choose a file first.");
      if (file.size > L.max_mb * 1048576) return f.showBanner(`File (${(file.size / 1048576).toFixed(1)} MB) exceeds ${L.max_mb} MB limit`);
      busy(go, true, "Uploading");
      up.hidden = false;
      const bar = h("i", { style: "width:4%" });
      up.replaceChildren(h("p.muted", { style: "margin:0 0 6px" }, "Uploading…"), h("div.progress", bar));
      try {
        remember({ level });
        const size = file.size;
        const r = await upload(file, level, (p) => { bar.style.width = Math.max(4, p) + "%"; }, { url: "/api/media/compress", field: "level" });
        up.hidden = true;
        before.size = size; before.id = r.job.id;
        pick.value = ""; file = null; fileNote.textContent = hint;
        cur.set(r.job);
      } catch (err) { up.hidden = true; f.fail(err); } finally { busy(go, false); go.disabled = !file; }
    } }, f.banner,
      h("label.f-field", h("span.f-label", "File"), pick), fileNote,
      h("span.f-label", "Compression"),
      segmented(LEVELS, level, (k) => { level = k; levelHelp.textContent = HELP[k]; }, { label: "Compression" }), levelHelp,
      up, h("div", { style: "margin-top:12px" }, go));
    body = [card({ title: "Compress a file" }, form), cur.box, result];
  } else if (key === "unlock") {
    const f = formKit();
    const cur = current();
    const ACCEPT = new Set(["pdf", "docx", "xlsx", "pptx", "doc", "xls", "ppt", "zip"]);
    const hint = `PDF, Word, Excel, PowerPoint or ZIP, up to ${L.max_mb} MB.`;
    let file = null;
    const pick = h("input", { type: "file", id: "media-unlock-file", accept: ".pdf,.docx,.xlsx,.pptx,.doc,.xls,.ppt,.zip", "aria-label": "Choose a file" });
    const fileNote = h("p.muted", { style: "margin:6px 0" }, hint);
    const pw = f.password("password", { label: "File password", autocomplete: "off" });
    const up = h("div", { hidden: true });
    const go = h("button.btn", { type: "submit", disabled: true }, "Unlock");
    const okType = () => file && ACCEPT.has((file.name.split(".").pop() || "").toLowerCase());
    pick.addEventListener("change", () => {
      file = pick.files[0] || null;
      f.clearBanner();
      go.disabled = !okType();
      fileNote.textContent = !file ? hint : !okType() ? "That kind of file can't be unlocked here."
        : `${file.name} · ${mb(file.size)}${file.size > L.max_mb * 1048576 ? `. That is over the ${L.max_mb} MB limit.` : ""}`;
    });
    const form = h("form", { novalidate: true, autocomplete: "off", onsubmit: async (e) => {
      e.preventDefault();
      f.clearBanner();
      if (!okType()) return f.showBanner("Choose a file first.");
      if (file.size > L.max_mb * 1048576) return f.showBanner(`That file is over the ${L.max_mb} MB limit.`);
      busy(go, true, "Uploading");
      up.hidden = false;
      const bar = h("i", { style: "width:4%" });
      up.replaceChildren(h("p.muted", { style: "margin:0 0 6px" }, "Uploading…"), h("div.progress", bar));
      try {
        const r = await upload(file, pw.value(), (p) => { bar.style.width = Math.max(4, p) + "%"; }, { url: "/api/media/unlock", field: "password" });
        up.hidden = true;
        pick.value = ""; file = null; pw.input.value = ""; fileNote.textContent = hint;
        cur.set(r.job);
      } catch (err) { up.hidden = true; f.fail(err); } finally { busy(go, false); go.disabled = !okType(); }
    } }, f.banner,
      h("label.f-field", h("span.f-label", "File"), pick), fileNote,
      pw.el,
      h("p.muted", { style: "margin:10px 0" }, "Only unlock files you're allowed to open. Your password isn't saved."),
      up, h("div", { style: "margin-top:12px" }, go));
    body = [card({ title: "Unlock a file" }, form), cur.box];
  } else {
    const box = h("div");
    const show = (jobs) => {
      if (!jobs.length) box.replaceChildren(empty({ icon: "doc", title: "No files yet", text: `Anything you download or convert shows up here for ${L.keep_minutes} minutes, then it is deleted.` }));
      else box.replaceChildren(list(jobs.map((j) => jobRow(j, { onDelete: del }))), h("p.muted", { style: "margin-top:10px" }, `Files are deleted ${L.keep_minutes} minutes after they are ready.`));
    };
    try {
      const jobs = (await api("/api/media/jobs")).jobs;
      show(jobs);
      sinks.add(show);
      if (jobs.some(running)) poll();
    } catch { box.append(banner({ icon: "alert", tone: "warn", text: "Couldn't load your files." })); }
    body = [box];
  }
  return toolPage({ tool: "media", sections, current: key, cls: "life-tool media" }, ...body);
}
