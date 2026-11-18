// ui/brand — Meowfee's identity in one place: the logo (mark + two-tone wordmark),
// the paw, and the little cat drawings used on empty states. Drawn with theme
// variables (--ink, --raised, --me), so they follow Muji light/dark and every palette.
//   logo({ compact })       → <div class="logo"> mark + "Meowfee"
//   catArt("sleep"|"peek"|"cup") → <span class="cat-art"> inline SVG
//   paw()                   → a single cat paw (loading indicator, bullets)
import { h } from "../core.js";

function svg(markup) {
  const t = document.createElement("template");
  t.innerHTML = markup.trim();
  return t.content.firstChild;
}

/** "Meowfee" with a quieter second half: Meow + fee. */
export const wordmark = (cls = "") => h("span.wordmark" + (cls ? "." + cls : ""), "Meow", h("em", "fee"));

/** Mark + wordmark, used on sign-in, loading, the menu and offline screens. */
export const logo = ({ compact = false } = {}) =>
  h("div.logo" + (compact ? ".logo-compact" : ""), h("img.logo-icon", { src: "/static/icon.svg", alt: "" }), wordmark());

const PAW = `<svg class="paw" viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><ellipse cx="6.2" cy="10.2" rx="2.2" ry="2.9"/><ellipse cx="10.4" cy="5.8" rx="2.2" ry="2.9"/><ellipse cx="15.6" cy="5.8" rx="2.2" ry="2.9"/><ellipse cx="19.8" cy="10.2" rx="2.2" ry="2.9" /><path d="M12.9 11c-3 0-6.1 3.4-6.1 6.2 0 2 1.7 2.8 3.3 2.5 1-.2 1.8-.6 2.8-.6s1.8.4 2.8.6c1.6.3 3.3-.5 3.3-2.5 0-2.8-3.1-6.2-6.1-6.2z"/></g></svg>`;
export const paw = () => svg(PAW);

const ART = {
  // a cat napping in a loaf, with a few z's
  sleep: `<svg viewBox="0 0 120 92" aria-hidden="true"><g class="ln">
    <path class="fl" d="M16 80c-6-26 12-40 40-40 30 0 50 14 46 40z"/>
    <path class="fl" d="M80 80c14 0 24-8 22-18-1-7-8-9-12-5"/>
    <path class="fl" d="M18 58c-2-14 8-24 22-24s24 10 22 24c-2 12-12 18-22 18s-20-6-22-18z"/>
    <path class="fl" d="M21 40 22 24 35 33zM59 40 58 24 45 33z"/>
    <path d="M28 54q4 4 8 0M44 54q4 4 8 0" /><path d="M38 61q2 2.4 4 0" />
    </g><path class="ac" d="M24 36 25 28 31 33zM56 36 55 28 49 33z"/>
    <g class="zz"><path d="M84 28h10l-10 11h10" class="ln ac2"/><path d="M98 14h7l-7 8h7" class="ln ac2"/></g></svg>`,
  // a cat peeking over a shelf, paws on the edge
  peek: `<svg viewBox="0 0 120 92" aria-hidden="true"><g class="ln">
    <path class="fl" d="M26 66c-4-22 6-38 34-38s38 16 34 38z"/>
    <path class="fl" d="M29 44 27 22 44 34zM91 44 93 22 76 34z"/>
    <path d="M44 48v.1M76 48v.1" stroke-width="6"/><path d="M56 56h8l-4 4z" class="ac" /><path d="M54 62q6 5 12 0" />
    <path d="M30 55l-12-3M30 60l-12 3M90 55l12-3M90 60l12 3" class="whisk"/>
    </g><path class="ac" d="M31 40 30 29 39 35zM89 40 90 29 81 35z"/>
    <rect class="fl ln" x="8" y="68" width="104" height="12" rx="6"/>
    <g class="ln"><ellipse class="fl" cx="46" cy="68" rx="9" ry="6.5"/><ellipse class="fl" cx="74" cy="68" rx="9" ry="6.5"/></g></svg>`,
  // the cat-eared mug, steaming
  cup: `<svg viewBox="0 0 120 92" aria-hidden="true"><g class="ln">
    <ellipse class="fl" cx="60" cy="82" rx="38" ry="7"/>
    <path d="M84 54c14-1 16 14 2 17" stroke-width="6"/>
    <path class="fl" d="M30 44 33 26 46 40zM90 44 87 26 74 40z"/>
    <path class="fl" d="M28 42h64v18c0 12-9 20-21 20H49c-12 0-21-8-21-20z"/>
    <ellipse class="coffee" cx="60" cy="42" rx="32" ry="6"/>
    <path d="M45 58q4 4 8 0M67 58q4 4 8 0M57 66q3 3 6 0" />
    <path class="steam" d="M60 30c-6-5 5-9-1-15" />
    </g><path class="heart" d="M60 4c-2-3-8-1-7 3 .3 3 4 5 7 8 3-3 6-5 7-8 1-4-5-6-7-3z"/></svg>`,
};
const KINDS = Object.keys(ART);

/** A small cat drawing: kind is "sleep" | "peek" | "cup"; or a string to pick one steadily. */
export function catArt(kind = "sleep", seed = "") {
  const k = ART[kind] ? kind : KINDS[[...String(seed || kind)].reduce((a, c) => a + c.charCodeAt(0), 0) % KINDS.length];
  const el = h("span.cat-art.cat-" + k, { "aria-hidden": "true" });
  el.append(svg(ART[k]));
  return el;
}
