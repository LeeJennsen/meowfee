// core/ui
import { h } from "./dom.js";
import { play } from "../fx/sound.js";

// ── UI primitives ──────────────────────────────────────────────────────────
// The sheet and toasts are the primitives in ui/primitives/ (one source for every screen).
import { sheet } from "../ui/primitives/sheet.js";
import { toast, undoToast } from "../ui/primitives/toast.js";
export { sheet, toast, undoToast };

export function fail(e) { if (e?.name === "AbortError") return;   // cancelled on purpose (you left the page)
  play("error"); toast(String(e?.message || e)); }

export function confirmBox(text, { ok = "Yes", danger = false } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const close = sheet(null, (close) => h("div.stack",
      h("h2", text),
      h("div.grid2",
        h("button.btn.ghost", { onclick: () => { answered = true; close(); resolve(false); } }, "Cancel"),
        h("button.btn" + (danger ? ".danger" : ""), { onclick: () => { answered = true; close(); resolve(true); } }, ok)),
    ), { onClose: () => { if (!answered) resolve(false); } });
  });
}

// A form inside a sheet. `fields`: [{name, label, type, value, options, ...}]
export function formSheet(title, fields, onSubmit, { submit = "Save", extra } = {}) {
  return sheet(title, (close) => {
    const inputs = {};
    const form = h("form", {
      onsubmit: async (e) => {
        e.preventDefault();
        const data = {};
        for (const f of fields) {
          if (f.type === "section") continue;
          const el = inputs[f.name];
          if (f.type === "checkbox") data[f.name] = el.checked;
          else if (f.type === "number" || f.type === "range") data[f.name] = el.value === "" ? null : Number(el.value);
          else if (f.type === "chips") data[f.name] = el.dataset.value || "";
          else if (f.type === "custom") data[f.name] = el.get?.() ?? "";
          else data[f.name] = el.value.trim();
          if (f.required && (data[f.name] === "" || data[f.name] == null)) { toast(`${f.label} is needed`); el.focus?.(); return; }
        }
        const btn = form.querySelector("button[type=submit]");
        btn.disabled = true;
        try { if ((await onSubmit(data)) !== false) close(); } catch (err) { fail(err); } finally { btn.disabled = false; }
      },
    });
    for (const f of fields) {
      if (f.type === "section") { form.append(h("h3", { style: { marginTop: "12px" } }, f.label)); continue; }
      let input;
      if (f.type === "select") {
        input = h("select", { name: f.name }, f.options.map((o) => {
          const [v, l] = Array.isArray(o) ? o : [o, o];
          return h("option", { value: v, selected: String(v) === String(f.value ?? "") }, l);
        }));
      } else if (f.type === "textarea") {
        input = h("textarea", { name: f.name, placeholder: f.placeholder || "", rows: f.rows || 4 });
        input.value = f.value ?? "";
      } else if (f.type === "checkbox") {
        input = h("input", { type: "checkbox", name: f.name, checked: !!f.value });
        form.append(h("label.row", { style: { margin: "6px 0 12px" } }, input, h("span", f.label)));
        inputs[f.name] = input;
        continue;
      } else if (f.type === "custom") {
        input = f.render(inputs); // a node with get() for its value
      } else if (f.type === "chips") {
        input = h("div.chips");
        input.dataset.value = f.value ?? "";
        for (const o of f.options) {
          const [v, l] = Array.isArray(o) ? o : [o, o];
          const c = h("button.chip" + (String(v) === String(f.value ?? "") ? ".on" : ""), {
            type: "button", "data-v": v,
            onclick: () => { input.dataset.value = v; input.querySelectorAll(".chip").forEach((x) => x.classList.remove("on")); c.classList.add("on"); f.onPick?.(v, inputs); },
          }, l);
          input.append(c);
        }
      } else {
        input = h("input", { type: f.type || "text", name: f.name, placeholder: f.placeholder || "", step: f.step || (f.type === "number" ? "any" : null), min: f.min, max: f.max, inputmode: f.inputmode, list: f.datalist ? f.name + "-dl" : null, autocomplete: "off" });
        input.value = f.value ?? "";
        if (f.datalist) form.append(h("datalist", { id: f.name + "-dl" }, f.datalist.map((d) => h("option", { value: d }))));
        if (f.onInput) input.addEventListener("input", () => f.onInput(input.value, inputs));
      }
      inputs[f.name] = input;
      form.append(h("label.field", h("span", f.label), input, f.hint ? h("small", f.hint) : null));
    }
    if (extra) form.append(extra(inputs, close));
    form.append(h("button.btn.block", { type: "submit" }, submit));
    return form;
  });
}
