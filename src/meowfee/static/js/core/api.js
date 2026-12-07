// core/api
import { bus } from "./events.js";
import { trackTransfer } from "./transfer.js";
import { backend, isNative, CREDENTIALS } from "./native.js";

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
    x.open(init.method, backend(path));
    x.withCredentials = isNative;   // the app calls meowfee from another origin (core/native)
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
async function send(path, init, opts) {
  let res;
  try { res = opts.raw && opts.label ? await sendWithProgress(path, init, opts.label) : await fetch(backend(path), init); }
  catch (e) {
    if (e?.name === "AbortError") throw e;
    bus.emit("net", false);   // couldn't reach the server (ui/offline shows its bar)
    // in words, not the browser's "Failed to fetch"
    const err = new Error("Can't reach the server. Check your connection and try again.");
    err.offline = true;
    throw err;
  }
  bus.emit("net", res.status !== 0);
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

const aborted = () => new DOMException("Aborted", "AbortError");
// The same GET asked for again while it's still on its way shares that one request (a page and
// its badge both loading /api/x). Each caller gets its own copy of the answer, so one changing
// it can't change another's. The request is cancelled once everyone waiting on it has left.
const inflight = new Map();
// opts.ttl (ms): reuse an answer this fresh instead of asking again. Anything that changes data
// (POST, PATCH, DELETE…) empties it, so a page never shows what you just changed back.
const cache = new Map();
let changes = 0;   // an answer that left before a change landed isn't kept
// The live connection said something changed (an item, a message, a profile…): forget it all.
bus.on("api:stale", () => { changes++; cache.clear(); });

/** Call the server. opts: method, body | raw+type(+label), quiet, signal (cancels: rejects with
 * an AbortError, which fail() ignores), ttl (GET only, see above), fresh (skip sharing/cache),
 * headers (extra request headers), swr (GET only): answer at once with the last answer if there is one, ask again in the
 * background, and if the new answer differs call onFresh(data) (a main tab drawing in 0 ms). */
export async function api(path, opts = {}) {
  if (opts.swr && !opts.method) {
    const key = (opts.quiet ? "q:" : "") + path, hit = cache.get(key);
    if (hit) {
      const before = JSON.stringify(hit.data);
      api(path, { ...opts, swr: false, keep: true }).then((d) => {
        if (JSON.stringify(d) !== before) { opts.onFresh?.(d); bus.emit("api:fresh", { path }); }
      }).catch(() => {});
      return structuredClone(hit.data);
    }
    opts = { ...opts, keep: true };
  }
  const init = { method: opts.method || "GET", headers: { ...(opts.headers || {}), "x-meowfee": "1" }, credentials: CREDENTIALS };
  if (opts.raw) { init.body = opts.raw; init.headers["content-type"] = opts.type; }
  else if (opts.body !== undefined) { init.body = JSON.stringify(opts.body); init.headers["content-type"] = "application/json"; }
  const mine = opts.signal;
  if (mine?.aborted) throw aborted();
  if (init.method !== "GET" || opts.raw || opts.fresh) {
    if (mine) init.signal = mine;
    try { return await send(path, init, opts); }
    finally { if (init.method !== "GET") { changes++; cache.clear(); } }
  }
  const key = (opts.quiet ? "q:" : "") + path;
  const hit = opts.ttl && cache.get(key);
  if (hit && Date.now() - hit.at < opts.ttl) return structuredClone(hit.data);
  let job = inflight.get(key);
  if (job?.at !== changes) job = null;   // it left before something changed: ask again
  if (!job) {
    const ctl = new AbortController();
    const at = changes;
    job = { ctl, at, users: 0, done: false, copies: [] };
    init.signal = ctl.signal;
    job.promise = send(path, init, opts).then((d) => {
      job.done = true;
      if (inflight.get(key) === job) inflight.delete(key);
      // copies made now, before anyone can change the original
      if (!(d instanceof Response)) {
        for (let n = 1; n < job.users; n++) job.copies.push(structuredClone(d));
        if ((opts.ttl || opts.keep) && at === changes) cache.set(key, { at: Date.now(), data: structuredClone(d) });
      }
      return d;
    }, (e) => { job.done = true; if (inflight.get(key) === job) inflight.delete(key); throw e; });
    job.promise.catch(() => {});   // everyone left: nobody to hear the cancel
    inflight.set(key, job);
  }
  job.users++;
  const leave = () => { if (--job.users === 0 && !job.done) { if (inflight.get(key) === job) inflight.delete(key); job.ctl.abort(); } };
  const data = await new Promise((resolve, reject) => {
    const quit = () => { leave(); reject(aborted()); };
    mine?.addEventListener("abort", quit, { once: true });
    job.promise.then((d) => { mine?.removeEventListener("abort", quit); resolve(d); },
      (e) => { mine?.removeEventListener("abort", quit); reject(e); });
  });
  if (!job.taken) { job.taken = true; return data; }
  // a file's body can be read only once: the others ask for their own
  if (data instanceof Response) return api(path, { ...opts, fresh: true });
  return job.copies.pop() ?? structuredClone(data);
}
export const post = (p, body) => api(p, { method: "POST", body });
export const patch = (p, body) => api(p, { method: "PATCH", body });
export const del = (p) => api(p, { method: "DELETE" });
