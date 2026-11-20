// chat/pane — a conversation fills the screen between the top bar and the bottom bar
// (or the keyboard, while it's open), the same for your partner, your notes and a
// friend's chat. On a computer the list of chats sits on the left and the open
// conversation on the right.
export const wide = () => matchMedia("(min-width: 900px)").matches;

/** Pin a conversation to the screen. Returns { fit, stop }. */
export function pinChat({ split = false, onResize } = {}) {
  document.body.classList.add("in-chat");   // also keeps the walking cats off the message box
  document.body.classList.toggle("chat-split", split);
  const fit = () => {
    const vv = window.visualViewport;
    const top = document.querySelector(".topbar")?.getBoundingClientRect().bottom || 0;
    const visibleBottom = vv ? vv.height + vv.offsetTop : innerHeight;
    const kb = Math.max(0, innerHeight - visibleBottom);
    const root = document.documentElement.style;
    root.setProperty("--chat-top", `${Math.max(0, top)}px`);
    root.setProperty("--chat-kb", `${kb}px`);
    document.body.classList.toggle("kb-open", kb > 80 || (vv && vv.height < innerHeight * 0.75));
  };
  const resized = () => { fit(); onResize?.(); };
  fit();
  // the top bar settles after fonts load and the title is fitted: measure again then
  requestAnimationFrame(fit);
  const late = setTimeout(fit, 400);
  window.visualViewport?.addEventListener("resize", resized);
  window.visualViewport?.addEventListener("scroll", fit);
  addEventListener("resize", resized);
  return {
    fit,
    stop() {
      clearTimeout(late);
      window.visualViewport?.removeEventListener("resize", resized);
      window.visualViewport?.removeEventListener("scroll", fit);
      removeEventListener("resize", resized);
      document.body.classList.remove("in-chat", "kb-open", "chat-split");
    },
  };
}

/** Phone only: back to the list of chats. */
export function backToChats() {
  const b = document.createElement("button");
  b.type = "button"; b.className = "icon-btn chat-back"; b.setAttribute("aria-label", "All chats"); b.textContent = "‹";
  b.addEventListener("click", () => { location.hash = "#/chat"; });
  return b;
}
