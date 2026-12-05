// ui/shell/fablayer — the round "+" buttons live in their own layer on <body>.
// A position:fixed button inside a page that's animating in (transform) is placed
// relative to that page, so it showed up mid-screen and then jumped to the corner.
// Any .fab rendered into the app is moved here at once (before it's painted) and
// goes away when the page that made it does.
import { h } from "../../core.js";

let layer = null;
export function initFabLayer(root) {
  layer ||= document.body.appendChild(h("div", { id: "fab-layer" }));
  const sweep = () => {
    for (const f of root.querySelectorAll(".fab")) {
      const anchor = document.createComment("fab");
      f.replaceWith(anchor);
      f._anchor = anchor;
      layer.append(f);
    }
    for (const f of [...layer.children]) {
      if (!f._anchor || !root.contains(f._anchor)) { f.remove(); continue; }
      // A kept tab that's hidden (you switched tabs) keeps its button, out of sight.
      f.hidden = !!f._anchor.parentElement?.closest("main[hidden], .view-pending");
    }
  };
  // Look again when elements are added or removed, or a page is hidden or shown (not for text changes).
  new MutationObserver((muts) => {
    if (muts.some((m) => m.type === "attributes" || [...m.addedNodes, ...m.removedNodes].some((n) => n.nodeType === 1))) sweep();
  }).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "id"] });   // a page is shown by un-hiding it or making it #view
  sweep();
}
