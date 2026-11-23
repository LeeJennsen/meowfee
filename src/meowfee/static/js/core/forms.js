// core/forms — labelled fields that show what's wrong right under the input.
//
//   const f = formKit();
//   const email = f.field("email", { label: "Email", type: "email", autocomplete: "email",
//                                    help: "We'll send a code to it", validate: (v) => v ? "" : "Enter your email" });
//   const pw = f.password("password", { label: "Password", autocomplete: "new-password", rules: true });
//   form.append(f.banner, email.el, pw.el, button);
//   onsubmit: if (!f.validate()) return;  …  catch (e) { f.fail(e); }
//
// Each field: a visible label, optional helper text, an error line. A field that's wrong
// gets a red border, the message under it, aria-invalid and aria-describedby. Fields are
// checked when you leave them and on submit (the first bad one gets the focus), and an
// error clears as soon as it's fixed. Server errors that name a field (`err.field`) land
// under that field; the rest show in the banner at the top of the form, not a toast.
import { h } from "./dom.js";
import { play } from "../fx/sound.js";

let seq = 0;
const nextId = (name) => `f-${name}-${++seq}`;
const reduced = () => matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const NOCAPS = { autocapitalize: "none", autocorrect: "off", spellcheck: false };

export function formKit() {
  const fields = new Map();
  const banner = h("div.f-banner", { role: "alert", hidden: true });
  const kit = { fields, banner };

  function showBanner(msg, kind = "error") {
    banner.className = "f-banner" + (kind === "info" ? " info" : "");
    banner.textContent = msg;
    banner.hidden = !msg;
  }
  kit.showBanner = showBanner;
  kit.clearBanner = () => showBanner("");

  // Wire a field: `control` is what gets the red border (the input, or its wrapper).
  function register(name, { el, input, control = input, validate, errEl, helpEl, check }) {
    const describe = () => {
      const ids = [!errEl.hidden && errEl.id, helpEl?.id].filter(Boolean);
      ids.length ? input.setAttribute("aria-describedby", ids.join(" ")) : input.removeAttribute("aria-describedby");
    };
    const f = {
      name, el, input, touched: false, bad: false,
      value: () => (input.type === "checkbox" ? input.checked : input.value),
      set(msg) {
        f.bad = !!msg;
        errEl.textContent = msg || "";
        errEl.hidden = !msg;
        el.classList.toggle("has-error", f.bad);
        control.classList.toggle("is-invalid", f.bad);
        f.bad ? input.setAttribute("aria-invalid", "true") : input.removeAttribute("aria-invalid");
        describe();
      },
      clear() { f.set(""); },
      // Run this field's own check; true when it's fine.
      check() { const msg = validate ? validate(f.value(), kit) || "" : ""; f.set(msg); return !msg; },
      focus() {
        input.focus({ preventScroll: true });
        el.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
      },
    };
    describe();
    // Check when they leave a field they've typed in; once it's wrong, re-check as they
    // type so the message goes away the moment it's right.
    const live = () => { f.touched = true; if (f.bad) f.check(); };
    input.addEventListener(input.type === "checkbox" ? "change" : "input", live);
    input.addEventListener("blur", () => { if (input.type !== "checkbox" && (f.touched || f.bad) && String(f.value()).length) f.check(); });
    if (check) check(f);
    fields.set(name, f);
    return f;
  }

  const parts = (name, label, help) => {
    const id = nextId(name);
    const errEl = h("p.f-err", { id: id + "-err", hidden: true });
    const helpEl = help ? h("p.f-help", { id: id + "-help" }, help) : null;
    return { id, errEl, helpEl, labelEl: label ? h("label.f-label", { for: id }, label) : null };
  };

  // A text input (type text/email/…) with a label above it.
  kit.field = (name, { label, help, validate, optional, ...attrs }) => {
    const { id, errEl, helpEl, labelEl } = parts(name, label, help);
    const input = h("input", { id, name, type: "text", ...(attrs.type === "text" || !attrs.type || attrs.type === "email" ? NOCAPS : {}), ...attrs });
    if (optional && labelEl) labelEl.append(" ", h("span.f-opt", "(optional)"));
    const el = h("div.f-field", labelEl, input, errEl, helpEl);
    return register(name, { el, input, validate, errEl, helpEl });
  };

  // A password with Show/Hide, a Caps Lock warning and (for new passwords) the rules,
  // ticked off as you type. `avoid()` returns words it shouldn't contain (username, email).
  kit.password = (name, { label = "Password", help, validate, rules = false, avoid = () => [], ...attrs }) => {
    const { id, errEl, labelEl } = parts(name, label, null);
    const input = h("input", { id, name, type: "password", ...NOCAPS, ...attrs });
    const toggle = h("button.f-reveal", { type: "button", "aria-controls": id, "aria-pressed": "false", onclick: () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      toggle.textContent = show ? "Hide" : "Show";
      toggle.setAttribute("aria-pressed", String(show));
      toggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
    } }, "Show");
    toggle.setAttribute("aria-label", "Show password");
    const wrap = h("div.f-pw", input, toggle);
    const caps = h("p.f-caps", { hidden: true }, "Caps Lock is on");
    const capsCheck = (e) => { caps.hidden = !e.getModifierState?.("CapsLock"); };
    input.addEventListener("keydown", capsCheck);
    input.addEventListener("keyup", capsCheck);
    input.addEventListener("blur", () => { caps.hidden = true; });

    let helpEl = help ? h("p.f-help", { id: id + "-help" }, help) : null;
    let checks = null;
    if (rules) {
      const list = [
        ["At least 8 characters", (v) => v.length >= 8],
        ["Doesn't include your username or email", (v) => { const low = v.toLowerCase(); return !avoid().some((w) => w && w.length >= 3 && low.includes(w.toLowerCase())); }],
        ["Not something easy to guess, like password123", (v) => new Set(v.toLowerCase()).size >= 4 && !/^(password|qwerty|12345|11111|abc123|iloveyou|letmein)/i.test(v)],
      ];
      const items = list.map(([text]) => h("li", text));
      helpEl = h("div.f-help.f-rules", { id: id + "-help" }, h("ul", items),
        h("p", "Tip: a short phrase you'll remember works well."));
      checks = () => {
        const v = input.value;
        list.forEach(([, ok], i) => { items[i].className = !v ? "" : ok(v) ? "ok" : "no"; });
      };
      input.addEventListener("input", checks);
    }
    const el = h("div.f-field", labelEl, wrap, caps, errEl, helpEl);
    const f = register(name, { el, input, control: wrap, validate, errEl, helpEl });
    f.refresh = () => checks?.();
    return f;
  };

  // A tick box (the label can hold links).
  kit.checkbox = (name, { label, validate, ...attrs }) => {
    const { id, errEl } = parts(name, null, null);
    const input = h("input", { id, name, type: "checkbox", ...attrs });
    const el = h("div.f-field.f-check", h("div.f-check-row", input, h("label", { for: id }, label)), errEl);
    return register(name, { el, input, control: el, validate, errEl });
  };

  // A 6-digit code: one input (paste "123 456" or let the phone fill it from the SMS/email),
  // keeps only digits, calls onComplete when all six are in.
  kit.code = (name, { label, help, validate, onComplete, length = 6 }) => {
    const { id, errEl, helpEl, labelEl } = parts(name, label, help);
    const input = h("input.code-input", { id, name, type: "text", inputmode: "numeric", autocomplete: "one-time-code",
      pattern: "[0-9]*", maxlength: length, placeholder: "•".repeat(length), ...NOCAPS });
    const tidy = () => {
      const digits = input.value.replace(/\D/g, "").slice(0, length);
      if (digits !== input.value) input.value = digits;
      if (digits.length === length) onComplete?.(digits);
    };
    input.addEventListener("input", tidy);
    // Pasted text can be longer than maxlength ("Your code is 123 456"): take its digits.
    input.addEventListener("paste", (e) => {
      const text = e.clipboardData?.getData("text") || "";
      const digits = text.replace(/\D/g, "");
      if (digits.length >= length) { e.preventDefault(); input.value = digits.slice(-length); input.dispatchEvent(new Event("input")); }
    });
    const el = h("div.f-field", labelEl, input, errEl, helpEl);
    return register(name, { el, input, validate: validate || ((v) => (/^\d{6}$/.test(v) ? "" : "Enter the 6-digit code")), errEl, helpEl });
  };

  // Check every field; the first wrong one gets the focus. True when all are fine.
  kit.validate = (names) => {
    kit.clearBanner();
    let first = null;
    for (const f of fields.values()) {
      if (names && !names.includes(f.name)) continue;
      if (!f.el.isConnected) continue;
      if (!f.check() && !first) first = f;
    }
    if (first) { play("error"); first.focus(); }
    return !first;
  };

  // A server error: under its field when it names one we show, else in the banner.
  // `alias` maps the server's names to ours ({ email_code: "code" }).
  kit.fail = (err, alias = {}) => {
    play("error");
    const msg = err?.message || String(err || "Something went wrong. Try again.");
    const name = err?.field && (alias[err.field] || err.field);
    const f = name && fields.get(name);
    if (f && f.el.isConnected) {
      f.set(msg.replace(new RegExp(`^${name}[\\w.]*: `), ""));   // "password: String should…" → "String should…"
      f.focus();
      return f;
    }
    if (err?.status === 0 || err?.offline || err instanceof TypeError) return showBanner("Can't reach the server. Check your connection and try again.");
    showBanner(msg);
    banner.scrollIntoView({ block: "nearest", behavior: reduced() ? "auto" : "smooth" });
    return null;
  };

  kit.values = () => Object.fromEntries([...fields].map(([k, f]) => [k, typeof f.value() === "string" ? f.value().trim() : f.value()]));
  return kit;
}

// A button that's working: disabled, a spinner and "Signing in…", then back as it was.
export function busy(btn, on, text) {
  if (on) {
    if (btn.dataset.busy) return;
    btn.dataset.busy = "1";
    btn._label = [...btn.childNodes];
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    btn.replaceChildren(h("span.f-spin", { "aria-hidden": "true" }), text || btn.textContent);
  } else if (btn.dataset.busy) {
    delete btn.dataset.busy;
    btn.disabled = false;
    btn.removeAttribute("aria-busy");
    btn.replaceChildren(...(btn._label || []));
  }
}
