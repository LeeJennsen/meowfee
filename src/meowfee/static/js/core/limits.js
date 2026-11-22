// core/limits — upload size limits, the same numbers the server checks (sent in /api/me
// features.limits), so a too-big file is caught before it's uploaded, with both sizes.
import { store } from "./store.js";

const MB = 1024 * 1024;
const DEFAULTS = { photo_mb: 8, video_mb: 100, file_mb: 25 };
export const limits = () => ({ ...DEFAULTS, ...(store.features?.limits || {}) });

/** The limit (MB) for a file: videos have their own; `kind` "file" is a chat attachment. */
export function limitFor(file, kind = "photo") {
  const l = limits();
  if (String(file?.type || "").startsWith("video/")) return Math.max(l.video_mb, l.photo_mb);
  return kind === "file" ? l.file_mb : l.photo_mb;
}
const what = (file) => (String(file?.type || "").startsWith("video/") ? "Video" : String(file?.type || "").startsWith("image/") ? "Photo" : "File");

/** null if the file fits, else the message: "Video (34.2 MB) exceeds 40 MB limit". */
export function sizeError(file, kind = "photo") {
  const limit = limitFor(file, kind);
  return file && file.size > limit * MB ? `${what(file)} (${(file.size / MB).toFixed(1)} MB) exceeds ${limit} MB limit` : null;
}
/** Throws the message above when the file is too big. */
export function checkSize(file, kind = "photo") {
  const err = sizeError(file, kind);
  if (err) throw new Error(err);
}
