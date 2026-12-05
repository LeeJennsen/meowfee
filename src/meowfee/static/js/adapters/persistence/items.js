// adapters/persistence/items — ItemRepository over /api/items/<kind> and the shared in-memory
// cache (core/store.js), which the live socket also keeps up to date.
import { api, del, bus, store, loadItems, addItem, saveItem, send, backend, isNative } from "../../core.js";

const RESERVED = ["id", "user_id", "kind", "updated_at", "pending"];

/** @returns {import("../../application/ports.js").ItemRepository} */
export function restItems() {
  return {
    list: (kind, { force = false } = {}) => loadItems(kind, force),
    cached: (kind) => store.items[kind] || null,
    create: (kind, data) => addItem(kind, data),
    update: (kind, id, data) => saveItem(kind, id, data),
    async remove(kind, id) {
      const old = (store.items[kind] || []).find((x) => x.id === id) || null;
      await del(`/api/items/${kind}/${id}`);
      store.items[kind] = (store.items[kind] || []).filter((x) => x.id !== id);
      bus.emit("items", { kind });
      return old;
    },
    restore(kind, old) {
      const data = Object.fromEntries(Object.entries(old).filter(([k]) => !RESERVED.includes(k)));
      return addItem(kind, data);   // created_at is kept, so it lands back in its place
    },
  };
}

/** @returns {import("../../application/ports.js").RemotePort} */
export function restRemote() {
  return {
    request: (path, opts) => api(path, opts),
    live: (msg, opts) => send(msg, opts),
    async blob(path, { cache = "default" } = {}) {
      const r = await fetch(backend(path), { credentials: isNative ? "include" : "same-origin", cache });
      if (!r.ok) throw Object.assign(new Error(r.status === 410 ? "Already opened" : "Couldn't open it"), { status: r.status });
      return r.blob();
    },
    // A small POST that still goes out while the page is closing (usage counts).
    beacon(path, body) {
      try {
        fetch(backend(path), { method: "POST", keepalive: true, credentials: isNative ? "include" : "same-origin",
          headers: { "content-type": "application/json", "x-meowfee": "1" }, body: JSON.stringify(body) }).catch(() => {});
      } catch {}
    },
    // A form upload with progress (XMLHttpRequest: fetch can't report upload progress).
    upload(path, form, { onProgress, onUploaded, headers = {} } = {}) {
      return new Promise((resolve, reject) => {
        const x = new XMLHttpRequest();
        x.open("POST", backend(path));
        x.withCredentials = isNative;
        x.setRequestHeader("x-meowfee", "1");
        for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
        x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded, e.total); };
        x.upload.onload = () => onUploaded?.();
        x.onerror = x.onabort = x.ontimeout = () => { const e = new Error("Can't reach the server. Check your connection and try again."); e.status = 0; reject(e); };
        x.onload = () => {
          let b = {};
          try { b = JSON.parse(x.responseText); } catch {}
          if (x.status >= 200 && x.status < 300) return resolve(b);
          const e = new Error(typeof b.detail === "string" ? b.detail : `That didn't work (${x.status}). Try again.`);
          e.status = x.status; e.field = b.field || null;
          reject(e);
        };
        x.send(form);
      });
    },
  };
}
