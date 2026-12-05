// app/feedback — send feedback (bug, idea, question) and follow your tickets.
// Admins also get every ticket from everyone, with status and a reply.
import { h, fill, store, toast, fail, ago } from "../core.js";
import { api, patch, post } from "../application/remote.js";

const CATS = [["bug", "🐞", "Bug"], ["idea", "💡", "Idea"], ["question", "❓", "Question"], ["other", "💬", "Other"]];
const STATUS = { open: "Open", in_progress: "In progress", done: "Done", closed: "Closed" };
const catOf = (k) => CATS.find((c) => c[0] === k) || CATS[3];
const isAdmin = () => store.account?.role === "admin";
const pill = (s) => h(`span.mpill.fb-${s}`, STATUS[s] || s);
// The screen you came from, so a bug report says where it happened.
let cameFrom = "";
addEventListener("hashchange", (e) => {
  const from = (() => { try { return new URL(e.oldURL).hash; } catch { return ""; } })();
  if (location.hash.startsWith("#/feedback") && !from.startsWith("#/feedback")) cameFrom = from.slice(0, 200);
});

export const feedbackRoutes = {
  feedback: { title: () => "Feedback", render: renderFeedback },
  "feedback/all": { title: () => "All feedback", back: "#/feedback", render: renderAll },
};

async function renderFeedback(view) {
  let cat = "bug";
  const subject = h("input", { maxLength: 120, placeholder: "In a few words" });
  const body = h("textarea", { rows: 5, maxLength: 4000, placeholder: "What happened, or what would make Meowfee better? Steps help a lot." });
  const chips = h("div.chips", CATS.map(([k, e, l]) => h("button.chip" + (k === cat ? ".on" : ""), {
    "aria-pressed": String(k === cat),
    onclick: (ev) => { cat = k; chips.querySelectorAll(".chip").forEach((c) => { c.classList.remove("on"); c.setAttribute("aria-pressed", "false"); }); ev.currentTarget.classList.add("on"); ev.currentTarget.setAttribute("aria-pressed", "true"); },
  }, `${e} ${l}`)));
  const list = h("ul.list.fb-list");
  const send = h("button.btn.block", { onclick: async () => {
    if (!subject.value.trim() || !body.value.trim()) return toast("Add a title and a few words");
    send.disabled = true;
    try {
      await post("/api/feedback", { category: cat, subject: subject.value, body: body.value,
        context: { screen: cameFrom, device: navigator.userAgent.slice(0, 200), lang: document.documentElement.lang } });
      subject.value = ""; body.value = "";
      toast("Thanks! Your feedback was sent 💌");
      load();
    } catch (e) { fail(e); } finally { send.disabled = false; }
  } }, "Send feedback");
  async function load() {
    try {
      const rows = await api("/api/feedback");
      list.replaceChildren(...(rows.length ? rows.map(ticketRow) : [h("li", h("small.muted", "Nothing sent yet."))]));
    } catch (e) { list.replaceChildren(h("li", h("small.muted", e.message))); }
  }
  fill(view,
    isAdmin() ? h("a.card.row", { href: "#/feedback/all", style: { textDecoration: "none", color: "inherit" } },
      h("span", { style: { fontSize: "1.4rem" } }, "📥"), h("div.grow", h("b", "All feedback"), h("br"), h("small.muted", "Every ticket from everyone (admins only)")), h("span.chev", "›")) : null,
    h("div.card", h("h3", "Send feedback"),
      h("p.muted", h("small", "Found a bug or have an idea? Tell us here. Only the people who run this Meowfee can read it.")),
      chips, h("div.spacer"),
      h("label.field", h("span", "Title"), subject),
      h("label.field", h("span", "Details"), body),
      send),
    h("h3", "Your feedback"), list);
  load();
}

function ticketRow(t) {
  const [, e, l] = catOf(t.category);
  return h("li.fb-ticket",
    h("span.fb-cat", { title: l }, e),
    h("div.grow",
      h("div.row.between", h("b", t.subject), pill(t.status)),
      h("small.muted", `${l} · ${ago(t.created_at)}`),
      h("p.fb-body", t.body),
      t.reply ? h("div.fb-reply", h("small", h("b", "Reply: ")), t.reply) : null));
}

async function renderAll(view) {
  if (!isAdmin()) { fill(view, h("p.muted", "Admins only.")); return; }
  let status = "open";
  const chips = h("div.chips");
  const list = h("ul.list.fb-list");
  async function load() {
    try {
      const { tickets, counts } = await api(`/api/admin/feedback?status=${status}`);
      chips.replaceChildren(...[["", "All"], ...Object.entries(STATUS)].map(([k, l]) =>
        h("button.chip" + (k === status ? ".on" : ""), { "aria-pressed": String(k === status), onclick: () => { status = k; load(); } },
          k ? `${l} (${counts[k] ?? 0})` : l)));
      list.replaceChildren(...(tickets.length ? tickets.map(adminRow) : [h("li", h("small.muted", "No tickets here."))]));
    } catch (e) { list.replaceChildren(h("li", h("small.muted", e.message))); }
  }
  function adminRow(t) {
    const [, e, l] = catOf(t.category);
    const sel = h("select", { "aria-label": "Status" }, Object.entries(STATUS).map(([k, v]) => h("option", { value: k, selected: k === t.status }, v)));
    const reply = h("textarea", { rows: 2, maxLength: 4000, placeholder: "Reply (the sender sees this)" });
    reply.value = t.reply || "";
    const save = h("button.btn.small", { onclick: async () => {
      try { await patch(`/api/admin/feedback/${t.id}`, { status: sel.value, reply: reply.value }); toast("Saved"); load(); } catch (err) { fail(err); }
    } }, "Save");
    const ctx = t.context || {};
    // Approve this ticket for Claude: it becomes a GitHub issue, and Claude opens a pull request to review.
    const claude = h("button.btn.small.ghost", { title: "Claude drafts a fix as a pull request for you to review", onclick: async () => {
      if (!confirm("Send this ticket to Claude? It becomes a GitHub issue and Claude opens a pull request for you to review.")) return;
      claude.disabled = true;
      try { await post(`/api/admin/feedback/${t.id}/claude`, {}); toast("Sent to Claude 🤖"); load(); } catch (err) { fail(err); claude.disabled = false; }
    } }, "🤖 Send to Claude");
    return h("li.fb-ticket",
      h("span.fb-cat", { title: l }, e),
      h("div.grow",
        h("div.row.between", h("b", t.subject), pill(t.status)),
        h("small.muted", `${l} · ${t.user.display_name} (@${t.user.username}) · ${ago(t.created_at)}`),
        h("p.fb-body", t.body),
        ctx.screen || ctx.device ? h("small.muted.fb-ctx", [ctx.screen && `from ${ctx.screen}`, ctx.lang, ctx.device].filter(Boolean).join(" · ")) : null,
        ctx.issue ? h("a.fb-issue", { href: ctx.issue, target: "_blank", rel: "noopener" }, "🤖 Claude is on it: view the GitHub issue") : null,
        h("div.fb-admin", sel, reply, h("div.row", save, ctx.issue ? null : claude))));
  }
  // Every open ticket not sent yet goes to Claude: one GitHub issue and pull request each.
  const sendAll = h("button.btn.small.ghost", { onclick: async () => {
    if (!confirm("Send all open tickets to Claude? Each becomes a GitHub issue, and Claude opens a pull request for each one (up to 10 per tap).")) return;
    sendAll.disabled = true;
    try {
      const r = await post("/api/admin/feedback/claude", {});
      toast(r.sent ? `Sent ${r.sent} to Claude 🤖${r.failed ? `, ${r.failed} failed` : ""}${r.left ? ` · ${r.left} more: tap again` : ""}` : "No open tickets left to send");
      load();
    } catch (err) { fail(err); } finally { sendAll.disabled = false; }
  } }, "🤖 Send all open to Claude");
  fill(view, h("div.row.between", h("small.muted", "Approve tickets for Claude one by one, or all open ones at once."), sendAll), chips, h("div.spacer"), list);
  load();
}
