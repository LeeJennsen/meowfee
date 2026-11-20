// core/api
import { bus } from "./events.js";
import { trackTransfer } from "./transfer.js";

const mb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// Send a body with upload progress (fetch can't report it), shown in the top tray. Resolves a
// fetch-like response; the tray card always ends (done or failed), whatever happens.
function sendWithProgress(path, init, label) {
  const t = trackTransfer(label);
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    const lost = () => {
      t.fail("No connection");
      resolve({ ok: false, status: 0, statusText: "Can't reach the server. Check your connection and try again.", headers: new Headers(), json: async () => ({}) });
    };
    x.open(init.method, path);
    for (const [k, v] of Object.entries(init.headers)) if (v) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => { if (e.lengthComputable) t.progress((e.loaded / e.total) * 100, `Uploading · ${mb(e.loaded)} of ${mb(e.total)}`); };
    x.upload.onload = () => t.progress(null, "Reading it on the server…");
    x.onerror = x.onabort = x.ontimeout = lost;
    x.onload = () => {
      const text = x.responseText, ok = x.status >= 200 && x.status < 300;
      let b = null;
      try { b = JSON.parse(text); } catch {}
      if (ok) t.done(); else t.fail(typeof b?.detail === "string" ? b.detail : "Didn't work");
      resolve({ ok, status: x.status, statusText: x.statusText, headers: new Headers({ "content-type": x.getResponseHeader("content-type") || "" }), json: async () => JSON.parse(text) });
    };
    x.send(init.body);
  });
}

// ── API ────────────────────────────────────────────────────────────────────
export async function api(path, opts = {}) {
  const init = { method: opts.method || "GET", headers: { "x-meowfee": "1" }, credentials: "same-origin" };
  if (opts.raw) { init.body = opts.raw; init.headers["content-type"] = opts.type; }
  else if (opts.body !== undefined) { init.body = JSON.stringify(opts.body); init.headers["content-type"] = "application/json"; }
  const res = opts.raw && opts.label ? await sendWithProgress(path, init, opts.label) : await fetch(path, init);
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
