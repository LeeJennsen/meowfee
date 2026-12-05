// adapters/native/clipboard — ClipboardPort via the async Clipboard API. Reading needs the page to
// be focused (and on the web a permission); any refusal reads as an empty clipboard.

/** @returns {import("../../application/ports.js").ClipboardPort} */
export function browserClipboard() {
  return {
    async readText() { try { return (await navigator.clipboard?.readText?.()) || ""; } catch { return ""; } },
    async writeText(text) { await navigator.clipboard?.writeText?.(text); },
  };
}
