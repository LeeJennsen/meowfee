// chat/format — WhatsApp-style formatting, built as DOM nodes (never HTML strings):
//   *bold*  _italic_  ~strike~  `code`  ||spoiler||  ```block```  > quote  - list  1. list
// Links become safe external links. Text of one to three emoji is shown large.
import { h } from "../core.js";
import { plainIcon } from "../ui/primitives/icons.js";

// A call in the chat ("Video call · 2m 10s", "Missed voice call"): the phone or video
// camera icon follows the icon style in Settings; the stored text's own emoji is dropped.
export const callIcon = (meta = {}) => plainIcon(meta.video ? "video" : "phone", meta.video ? "🎥" : "📞");
export const callText = (body = "") => String(body || "").replace(/^\s*(?:📞|🎥|📹|☎️)\uFE0F?\s*/u, "");
export function callLine(m, tag = "span.call-line") {
  const meta = m.meta || {};
  return h(tag + (meta.missed ? ".missed" : ""), callIcon(meta), " ", callText(m.body) || (meta.video ? "Video call" : "Call"));
}

export const URL_RE = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/gi;
const INLINE = /(`[^`\n]+`)|((?<![\w*])\*(?!\s)[^*\n]+?(?<!\s)\*(?![\w*]))|((?<![\w_])_(?!\s)[^_\n]+?(?<!\s)_(?![\w_]))|((?<![\w~])~(?!\s)[^~\n]+?(?<!\s)~(?![\w~]))|(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])|(\|\|[^|\n]+?\|\|)/g;

function inline(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const [tok] = m;
    if (m[1]) out.push(h("code", tok.slice(1, -1)));
    else if (m[2]) out.push(h("b", inline(tok.slice(1, -1))));
    else if (m[3]) out.push(h("i", inline(tok.slice(1, -1))));
    else if (m[4]) out.push(h("s", inline(tok.slice(1, -1))));
    else if (m[6]) out.push(h("span.spoiler", { tabindex: 0, role: "button", "aria-label": "Hidden text, tap to reveal", onclick: (e) => { e.stopPropagation(); e.currentTarget.classList.add("shown"); } }, inline(tok.slice(2, -2))));
    else out.push(h("a", { href: tok, target: "_blank", rel: "noopener noreferrer nofollow" }, tok.length > 60 ? tok.slice(0, 57) + "…" : tok));
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function rich(text = "") {
  const blocks = [];
  const parts = text.split(/```/);
  parts.forEach((part, i) => {
    if (i % 2 === 1) { blocks.push(h("pre", part.replace(/^\n|\n$/g, ""))); return; }
    const lines = part.split("\n");
    let list = null, listTag = null;
    const flush = () => { if (list) { blocks.push(list); list = null; listTag = null; } };
    lines.forEach((line, j) => {
      const bullet = line.match(/^\s*[-*•]\s+(.*)/), num = line.match(/^\s*(\d+)\.\s+(.*)/), quote = line.match(/^>\s?(.*)/);
      if (bullet || num) {
        const tag = bullet ? "ul" : "ol";
        if (listTag !== tag) { flush(); list = h(tag); listTag = tag; }
        list.append(h("li", inline(bullet ? bullet[1] : num[2])));
        return;
      }
      flush();
      if (quote) blocks.push(h("blockquote", inline(quote[1])));
      else if (line || (j > 0 && j < lines.length - 1)) blocks.push(h("span.line", inline(line)));
    });
    flush();
  });
  return blocks;
}

const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier}|‍\p{Extended_Pictographic})*|\s)+$/u;
export function emojiCount(text = "") {
  if (!text || text.length > 40 || !EMOJI_ONLY.test(text)) return 0;
  return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text.trim())].filter((s) => s.segment.trim()).length;
}

export const firstUrl = (text = "") => (text.match(URL_RE) || [])[0] || null;

export function fileSize(n = 0) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}
export const clock = (s = 0) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function fileIcon(mime = "", name = "") {
  const ext = name.split(".").pop().toLowerCase();
  if (mime === "application/pdf" || ext === "pdf") return "📕";
  if (/word|doc/.test(mime + ext)) return "📘";
  if (/sheet|excel|xls|csv/.test(mime + ext)) return "📗";
  if (/presentation|powerpoint|ppt/.test(mime + ext)) return "📙";
  if (/zip/.test(mime + ext)) return "🗜️";
  if (mime.startsWith("audio/")) return "🎵";
  if (mime.startsWith("video/")) return "🎬";
  if (mime.startsWith("image/")) return "🖼️";
  return "📄";
}

// Text without formatting markers, for one-line quotes and notifications.
export const plain = (text = "") => text.replace(/```/g, "").replace(/\|\|[^|\n]+?\|\|/g, "▒▒▒").replace(/(^|\s)[*_~`]+(?=\S)|(?<=\S)[*_~`]+(?=\s|$|[.,!?])/g, "$1").replace(/\s+/g, " ").trim();
