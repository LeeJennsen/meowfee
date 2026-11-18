// core/api
import { bus } from "./events.js";

// ── API ────────────────────────────────────────────────────────────────────
export async function api(path, opts = {}) {
  const init = { method: opts.method || "GET", headers: { "x-meowfee": "1" }, credentials: "same-origin" };
  if (opts.raw) { init.body = opts.raw; init.headers["content-type"] = opts.type; }
  else if (opts.body !== undefined) { init.body = JSON.stringify(opts.body); init.headers["content-type"] = "application/json"; }
  const res = await fetch(path, init);
  if (res.status === 401 && !opts.quiet) { bus.emit("signedout"); }
  if (!res.ok) {
    let msg = res.statusText, field = null;
    try { const b = await res.json(); msg = b.detail || msg; field = b.field || null; } catch {}
    const err = new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
    err.status = res.status;
    err.field = field;   // which input it's about ("username", "password"…), when the server says
    throw err;
  }
  return res.headers.get("content-type")?.includes("json") ? res.json() : res;
}
export const post = (p, body) => api(p, { method: "POST", body });
export const patch = (p, body) => api(p, { method: "PATCH", body });
export const del = (p) => api(p, { method: "DELETE" });
