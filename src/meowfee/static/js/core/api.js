// core/api
import { bus } from "./events.js";
import { trackTransfer } from "./transfer.js";

// Send a body with upload progress (fetch can't report it), shown in the top tray.
function sendWithProgress(path, init, body, label) {
  const t = trackTransfer(label);
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open(init.method, path);
    for (const [k, v] of Object.entries(init.headers)) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => { if (e.lengthComputable) t.progress((e.loaded / e.total) * 100, "Uploading"); };
    x.upload.onload = () => t.progress(null, "Reading it on the server…");
    x.onerror = () => { t.fail("No connection"); resolve({ ok: false, status: 0, statusText: "Can't reach the server. Check your connection and try again.", headers: new Headers(), text: x.responseText, t }); };
    x.onload = () => resolve({ ok: x.status >= 200 && x.status < 300, status: x.status, statusText: x.statusText, headers: new Headers({ "content-type": x.getResponseHeader("content-type") || "" }), text: x.responseText, t });
    x.send(body);
  });
}

// ── API ────────────────────────────────────────────────────────────────────
export async function api(path, opts = {}) {
  const init = { method: opts.method || "GET", headers: { "x-meowfee": "1" }, credentials: "same-origin" };
  if (opts.raw) { init.body = opts.raw; init.headers["content-type"] = opts.type; }
  else if (opts.body !== undefined) { init.body = JSON.stringify(opts.body); init.headers["content-type"] = "application/json"; }
  let res;
  if (opts.raw && opts.label) {
    const r = await sendWithProgress(path, init, init.body, opts.label);
    const body = r.text;
    res = { ok: r.ok, status: r.status, statusText: r.statusText, headers: r.headers, json: async () => JSON.parse(body) };
    if (r.status === 0) { r.t.fail("No connection"); } else if (r.ok) r.t.done(); else { let m = "Didn't work"; try { const b = JSON.parse(body); if (typeof b.detail === "string") m = b.detail; } catch {} r.t.fail(m); }
  } else res = await fetch(path, init);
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
