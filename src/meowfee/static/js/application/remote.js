// application/remote — the server, for screens that ask it things no use case covers yet
// (weather, news, receipts, tax rules…). Goes through the RemotePort, so where the server is and
// how requests are made is decided in adapters/ and bootstrap/ only.
import { services } from "./services.js";

export const api = (path, opts = {}) => services.remote.request(path, opts);
export const post = (path, body) => api(path, { method: "POST", body });
export const patch = (path, body) => api(path, { method: "PATCH", body });
export const del = (path) => api(path, { method: "DELETE" });
/** A file upload with progress: onProgress(loaded, total), onUploaded() once the bytes are sent. */
export const upload = (path, form, opts) => services.remote.upload(path, form, opts);
/** A message on the live connection (location, typing, presence…). */
export const sendLive = (msg, opts) => services.remote.live(msg, opts);
/** A file from the server as a Blob (view-once photos and voice notes). */
export const blob = (path, opts) => services.remote.blob(path, opts);
