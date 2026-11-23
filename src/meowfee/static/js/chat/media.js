// chat/media — images, uploads with progress, and the full-screen viewer.
import { checkSize, sizeError } from "../core/limits.js";
import { h, api, backLayer, backend, isNative } from "../core.js";

export async function compressImage(file, max = 1600, quality = 0.85) {
  if (file.type === "image/gif") return file;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob((b) => res(b || file), "image/jpeg", quality));
}

// Album photos (Photos tool). Chat attachments use uploadChatFile.
export async function uploadPhoto(file, { caption = "", album = "", toChat = false, priv = false } = {}) {
  const blob = file.type?.startsWith("video/") ? file : await compressImage(file);   // videos go as they are
  checkSize({ size: blob.size, type: blob.type || file.type });
  const qs = new URLSearchParams({ caption, album, to_chat: toChat ? 1 : 0, private: priv ? 1 : 0 });
  return api(`/api/photos?${qs}`, { method: "POST", raw: blob, type: blob.type || "image/jpeg", label: file.name || "Photo" });
}

// Phones often send no type (or an unusual one) for files like MP3s: fall back on
// the file's extension. The server checks the contents either way.
const EXT_TYPES = { mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", opus: "audio/ogg",
  weba: "audio/webm", mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", pdf: "application/pdf",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", zip: "application/zip", txt: "text/plain", csv: "text/csv" };
function typeFor(blob, name) {
  const t = (blob.type || "").split(";")[0].trim().toLowerCase();
  if (t && t !== "application/octet-stream") return t;
  const ext = String(name || blob.name || "").split(".").pop().toLowerCase();
  return EXT_TYPES[ext] || "application/octet-stream";
}
// Upload any chat attachment; reports progress 0–1. Resolves {file, mime, size, name}.
export function uploadChatFile(blob, name = "", onProgress, { private: priv = false } = {}) {
  const tooBig = sizeError({ size: blob.size, type: typeFor(blob, name) }, "file");
  if (tooBig) return Promise.reject(new Error(tooBig));
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", backend(priv ? "/api/chat/files?private=1" : "/api/chat/files"));
    xhr.withCredentials = isNative;
    xhr.setRequestHeader("x-meowfee", "1");
    xhr.setRequestHeader("content-type", typeFor(blob, name));
    xhr.setRequestHeader("x-file-name", encodeURIComponent(name || blob.name || ""));
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let body = {};
      try { body = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(body);
      else reject(Object.assign(new Error(body.detail || `Upload failed (${xhr.status})`), { status: xhr.status }));
    };
    xhr.onerror = () => reject(Object.assign(new Error("Upload failed: no connection"), { status: 0 }));
    xhr.send(blob);
  });
}

export function imageSize(blob) {
  return createImageBitmap(blob).then((b) => ({ w: b.width, h: b.height })).catch(() => ({}));
}
export function videoMeta(file) {
  return new Promise((res) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => { res({ duration: v.duration || 0, w: v.videoWidth, h: v.videoHeight }); URL.revokeObjectURL(v.src); };
    v.onerror = () => res({});
    v.src = URL.createObjectURL(file);
  });
}

export function viewPhoto(src, caption, extra, { video = false, noSave = false } = {}) {
  const media = video ? h("video", { src, controls: true, autoplay: true, playsinline: true, "data-chat": "1", "data-title": caption || "Video" }) : h("img", { src, alt: caption || "" });
  const v = h("div.viewer", { onclick: (e) => { if (e.target === v || (e.target.tagName === "IMG" && !noSave)) close(); } },
    media,
    h("div.bar", h("div.grow", caption || ""), extra || null,
      noSave ? null : h("a.btn.small.ghost", { href: src, download: "" }, "Save"),
      h("button.btn.small", { onclick: () => close() }, "Close")));
  const onKey = (e) => { if (e.key === "Escape") close(); };
  let closed = false;
  const release = backLayer(() => close(true));   // Back closes the photo, not the chat
  function close(fromBack) {
    if (closed) return; closed = true;
    v.remove(); document.removeEventListener("keydown", onKey); if (src.startsWith("blob:") && noSave) URL.revokeObjectURL(src);
    if (fromBack !== true) release();
  }
  document.addEventListener("keydown", onKey);
  document.body.append(v);
  return close;
}

// Swipe / arrow through several photos and videos (albums).
export function viewGallery(items, start = 0, extraFor) {
  let i = start, close = null, x0 = null;
  const open = () => {
    close?.();
    const it = items[i];
    const nav = items.length > 1 ? [
      h("button.btn.small.ghost", { "aria-label": "Previous", disabled: i === 0, onclick: (e) => { e.stopPropagation(); go(-1); } }, "‹"),
      h("small.g-count", `${i + 1} / ${items.length}`),
      h("button.btn.small.ghost", { "aria-label": "Next", disabled: i === items.length - 1, onclick: (e) => { e.stopPropagation(); go(1); } }, "›")] : [];
    close = viewPhoto(it.src, it.caption, [nav, extraFor?.(it)], { video: it.video });
    const v = document.querySelector(".viewer:last-of-type");
    v?.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    v?.addEventListener("touchend", (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1); });
  };
  const go = (d) => { const n = i + d; if (n < 0 || n >= items.length) return; i = n; open(); };
  const onKey = (e) => { if (!document.querySelector(".viewer")) return document.removeEventListener("keydown", onKey); if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); };
  document.addEventListener("keydown", onKey);
  open();
}
