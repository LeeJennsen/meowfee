// chat/pane — a conversation fills the screen between the top bar and the bottom bar
// (or the keyboard, while it's open), the same for your partner, your notes and a
// friend's chat. On a computer the list of chats sits on the left and the open
// conversation on the right.
//
// The body classes (in-chat, kb-open, chat-split) and the --chat-top / --chat-kb sizes
// are page-wide, so only one pinned chat may own them at a time: the newest one. A
// chat that was still loading when you moved on (to another chat, or another page)
// can neither take them over late nor take them away from the chat you're on now.
import { navigate } from "../ui/shell/history.js";
import { backButton } from "../ui/primitives/icons.js";
export const wide = () => matchMedia("(min-width: 900px)").matches;

const CLASSES = ["in-chat", "kb-open", "chat-split"];
let owner = null;   // the pin that owns the body classes right now

/** The router calls this on every page change: nothing stays pinned from the page you left. */
export function releaseChat() {
  owner?.detach();
  owner = null;
  document.body.classList.remove(...CLASSES);
}

/**
 * Pin a conversation to the screen. `el` is the chat's page area (or anything inside
 * it): if it's no longer on the page (you already moved on), nothing is pinned.
 * Returns { fit, stop }.
 */
export function pinChat({ split = false, onResize, el = null } = {}) {
  const pin = { fit() {}, stop() {}, detach() {} };
  if (el && !el.isConnected) return pin;   // a stale render: you've left this page
  releaseChat();
  owner = pin;
  const body = document.body;
  body.classList.add("in-chat");   // also keeps the walking cats off the message box
  body.classList.toggle("chat-split", split);
  // The page itself never scrolls in a chat; a scrolled page would move the top bar.
  if (scrollY) scrollTo(0, 0);
  const root = document.documentElement.style;
  let raf = 0;
  const fit = () => {
    if (owner !== pin) return;
    const vv = window.visualViewport;
    // The top bar's own height (not where it is drawn right now): it may still be sliding
    // back in after being hidden while you scrolled the page you came from.
    const bar = document.querySelector(".appbar");
    const barH = bar ? bar.offsetTop + bar.offsetHeight : 0;
    const visibleTop = vv ? Math.max(0, vv.offsetTop) : 0;
    const visibleBottom = vv ? vv.height + vv.offsetTop : innerHeight;
    const kb = Math.max(0, Math.round(innerHeight - visibleBottom));
    // With the keyboard open some phones pan the page up: keep the chat's header in view.
    root.setProperty("--chat-top", `${Math.round(Math.max(barH, visibleTop))}px`);
    root.setProperty("--chat-kb", `${kb}px`);
    body.classList.toggle("kb-open", kb > 80 || !!(vv && vv.height < innerHeight * 0.75));
  };
  const soon = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); };
  const resized = () => { fit(); onResize?.(); };
  fit();
  // the top bar settles after fonts load and the title is fitted: the ResizeObserver on it
  // and fonts.ready below measure again then
  soon();
  // Anything that changes the top bar's height (a long title shrinking, the sharing
  // pill, a translation) or the window (rotating, the keyboard) lays the chat out again.
  const bar = document.querySelector(".appbar");
  const ro = window.ResizeObserver && bar ? new ResizeObserver(soon) : null;
  ro?.observe(bar);
  window.visualViewport?.addEventListener("resize", resized);
  window.visualViewport?.addEventListener("scroll", fit);
  addEventListener("resize", resized);
  addEventListener("orientationchange", resized);
  document.fonts?.ready?.then(soon).catch?.(() => {});
  pin.fit = fit;
  pin.detach = () => {
    cancelAnimationFrame(raf);
    ro?.disconnect();
    window.visualViewport?.removeEventListener("resize", resized);
    window.visualViewport?.removeEventListener("scroll", fit);
    removeEventListener("resize", resized);
    removeEventListener("orientationchange", resized);
  };
  pin.stop = () => {
    pin.detach();
    if (owner === pin) releaseChat();   // only the chat on screen lets go of the page
  };
  return pin;
}

/** Phone only: back to the list of chats. */
export function backToChats() {
  // Back to Together's inbox (with its Chats · Rooms · Map · Community bar), not the bare list.
  return backButton({ cls: "icon-btn chat-back", aria: "All chats", onclick: () => navigate("#/together") });
}
