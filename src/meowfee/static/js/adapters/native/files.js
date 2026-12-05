// adapters/native/files — FilePort: save a JSON or CSV download and pick a file to read.
// Works the same in the browser and the Android app's WebView (a download link / a file input).
import { CREDENTIALS } from "../../core/native.js";

const clickLink = (href, name) => {
  const a = document.createElement("a");
  a.href = href; a.download = name; a.rel = "noopener";
  document.body.append(a); a.click(); a.remove();
};

/** @returns {import("../../application/ports.js").FilePort} */
export function browserFiles() {
  return {
    async saveJson(name, data) {
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
      clickLink(url, name);
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    async download(url, name) {
      // Fetched with the session cookie (the app's backend is another origin), then saved.
      const res = await fetch(url, { credentials: CREDENTIALS, headers: { "x-meowfee": "1" } });
      if (!res.ok) throw new Error("Couldn't download that just now. Try again in a moment.");
      const blobUrl = URL.createObjectURL(await res.blob());
      clickLink(blobUrl, name);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
    },
    pickText(accept) {
      return new Promise((resolve, reject) => {
        const input = Object.assign(document.createElement("input"), { type: "file", accept, hidden: true });
        let done = false;
        input.addEventListener("change", () => {
          done = true;
          const f = input.files?.[0];
          input.remove();
          if (!f) return resolve(null);
          if (f.size > 50 * 1024 * 1024) return reject(new Error("That file is too big (over 50 MB)"));
          f.text().then(resolve, reject);
        });
        input.addEventListener("cancel", () => { if (!done) { input.remove(); resolve(null); } });
        document.body.append(input);
        input.click();
      });
    },
  };
}
