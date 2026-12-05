// adapters/system/logger — LoggerPort to the browser console, with anything that could be
// personal taken out: amounts, balances, notes, titles, names, tokens, emails and numbers.

const SECRET = /amount|balance|cents|note|title|name|token|secret|password|email|phone|pin|body|text/i;
export function redact(v, depth = 0) {
  if (v == null || depth > 3) return v;
  if (typeof v === "number") return "[n]";
  if (typeof v === "string") return v.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]").replace(/\d{3,}/g, "[n]");
  if (Array.isArray(v)) return v.slice(0, 10).map((x) => redact(x, depth + 1));
  if (typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET.test(k) ? "[hidden]" : redact(x, depth + 1)]));
  return v;
}
// Counts (steps, from/to versions) are fine to log: allow-list them by key.
const SAFE_NUMBERS = new Set(["from", "to", "steps", "count", "status"]);
const clean = (data) => data && Object.fromEntries(Object.entries(data).map(([k, v]) => [k, SAFE_NUMBERS.has(k) && typeof v === "number" ? v : redact({ [k]: v })[k]]));

/** @returns {import("../../application/ports.js").LoggerPort} */
export function redactedLogger(sink = console) {
  return {
    info: (event, data) => sink.info?.(`[meowfee] ${event}`, clean(data) ?? ""),
    error: (event, err) => sink.warn?.(`[meowfee] ${event}`, err?.name || "Error", redact(String(err?.message || ""))),
  };
}
