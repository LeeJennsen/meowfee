// life/period — period & cycle tracker. Log flow, symptoms, mood, discharge,
// basal temperature, intimacy, ovulation tests and the pill; see your cycle day,
// phase, next period, fertile window and ovulation; a calendar; statistics; and
// reminders. Logs are always private; you can share a summary with your partner.
// Predictions come from your own history and aren't contraception.
import { h, store, patch, toast, fail, sheet, loadItems, addItem, saveItem, dayKey, fromKey, dateLabel } from "../core.js";

const FLOWS = [["spotting", "💧", "Spotting"], ["light", "🩸", "Light"], ["medium", "🩸🩸", "Medium"], ["heavy", "🩸🩸🩸", "Heavy"]];
const SYMPTOMS = ["Cramps", "Headache", "Backache", "Bloating", "Tender breasts", "Acne", "Tiredness", "Nausea", "Cravings", "Insomnia",
  "Diarrhoea", "Constipation", "Dizziness", "Hot flushes", "Joint pain", "Spotting"];
const MOODS = ["😊 Happy", "😌 Calm", "😢 Sad", "😠 Irritable", "😰 Anxious", "🥱 Low energy", "😍 Loving", "🤯 Moody"];
const DISCHARGE = [["", "None"], ["dry", "Dry"], ["sticky", "Sticky"], ["creamy", "Creamy"], ["watery", "Watery"], ["egg-white", "Egg white"], ["unusual", "Unusual"]];
const FLOW_SET = new Set(["light", "medium", "heavy"]);
const PHASE = {
  period: ["🌸", "Period", "Rest, warmth and iron-rich food help. Light exercise like walking or yoga can ease cramps."],
  follicular: ["🌱", "Follicular", "Energy usually rises. A good time for harder workouts and new things."],
  fertile: ["🌼", "Fertile window", "Pregnancy is most likely around now."],
  ovulation: ["🥚", "Ovulation (estimated)", "The most fertile day of the cycle."],
  luteal: ["🌙", "Luteal", "Some feel bloated or moody before a period (PMS). Sleep, magnesium-rich food and less salt can help."],
  late: ["⏰", "Period late", "Stress, travel, illness or pregnancy can delay a period. If you might be pregnant, a test is reliable from the first missed day."],
};

// ── the maths (same as services/cycle.py) ───────────────────────────────────
const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return dayKey(d); };
const diff = (a, b) => Math.round((fromKey(b) - fromKey(a)) / 864e5);
export function cyclePeriods(days) {
  const flow = [...new Set(days.filter((d) => FLOW_SET.has(d.flow)).map((d) => d.day))].sort();
  const out = [];
  for (const d of flow) { const last = out[out.length - 1]; if (last && diff(last[1], d) <= 2) last[1] = d; else out.push([d, d]); }
  return out;
}
export function cycleInfo(days, prof = {}, today = dayKey()) {
  const ps = cyclePeriods(days), starts = ps.map((p) => p[0]);
  const cycles = starts.slice(1).map((s, i) => diff(starts[i], s)).filter((n) => n >= 15 && n <= 60);
  const lens = ps.map(([a, b]) => diff(a, b) + 1).filter((n) => n < 15);
  const avg = (xs) => Math.round(xs.reduce((s, x) => s + x, 0) / xs.length);
  const cycle = cycles.length ? avg(cycles.slice(-6)) : Number(prof.cycle_len || 28);
  const period = lens.length ? avg(lens.slice(-6)) : Number(prof.period_len || 5);
  const luteal = Number(prof.luteal_len || 14);
  if (!starts.length) return { cycles, lens, cycle, period, luteal, periods: ps };
  const last = starts[starts.length - 1];
  const next = addDays(last, cycle);
  const late = today > next ? diff(next, today) : 0;
  const ovulation = addDays(next, -luteal);
  const fertileFrom = addDays(ovulation, -5), fertileTo = addDays(ovulation, 1);
  const cycleDay = diff(last, today) + 1;
  const inLogged = ps.some(([a, b]) => today >= a && today <= b);
  const endedEarly = days.some((d) => d.ended && d.day >= last && d.day <= today);
  const phase = late ? "late" : inLogged || (!endedEarly && cycleDay <= period && cycleDay >= 1) ? "period"
    : today === ovulation ? "ovulation" : today >= fertileFrom && today <= fertileTo ? "fertile" : today < fertileFrom ? "follicular" : "luteal";
  const spread = cycles.length >= 3 ? Math.max(...cycles.slice(-6)) - Math.min(...cycles.slice(-6)) : null;
  return { cycles, lens, cycle, period, luteal, periods: ps, last, next, late, ovulation, fertileFrom, fertileTo, cycleDay, phase, spread };
}
/** Predicted period / fertile / ovulation days for the calendar (next 3 cycles). */
function predicted(info) {
  const out = new Map();
  if (!info.next) return out;
  for (let c = 0; c < 3; c++) {
    const start = addDays(info.next, c * info.cycle), ov = addDays(start, -info.luteal);
    for (let i = -5; i <= 1; i++) out.set(addDays(ov, i), i === 0 ? "ovulation" : "fertile");
    for (let i = 0; i < info.period; i++) out.set(addDays(start, i), "pred");
  }
  return out;
}
const chance = (phase) => ({ fertile: "High", ovulation: "Highest", period: "Low", follicular: "Low", luteal: "Low", late: "—" })[phase] || "—";

// ── logging a day ───────────────────────────────────────────────────────────
function daySheet(key, existing, after) {
  const st = { flow: "", symptoms: [], moods: [], discharge: "", temp: null, sex: "", test: "", pill: null, notes: "", ...(existing || {}) };
  sheet(key === dayKey() ? "Today" : dateLabel(fromKey(key)), (close) => {
    const body = h("div.stack.cycle-log");
    const toggle = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
    const draw = () => {
      const temp = h("input", { type: "number", step: "0.01", min: "34", max: "40", inputmode: "decimal", placeholder: "e.g. 36.45", value: st.temp ?? "" });
      temp.addEventListener("input", () => (st.temp = temp.value === "" ? null : Number(temp.value)));
      const notes = h("textarea", { rows: 2, placeholder: "Anything else" }, st.notes || ""); notes.addEventListener("input", () => (st.notes = notes.value));
      const chips = (opts, isOn, onTap) => h("div.chips", opts.map(([v, l]) => h("button.chip" + (isOn(v) ? ".on" : ""), { type: "button", onclick: () => { onTap(v); draw(); } }, l)));
      body.replaceChildren(
        h("div.field", h("span", "Flow"), chips([["", "None"], ...FLOWS.map(([v, e, l]) => [v, `${e} ${l}`])], (v) => st.flow === v, (v) => (st.flow = v))),
        h("div.field", h("span", "Symptoms"), chips(SYMPTOMS.map((x) => [x, x]), (v) => st.symptoms.includes(v), (v) => (st.symptoms = toggle(st.symptoms, v)))),
        h("div.field", h("span", "Mood"), chips(MOODS.map((x) => [x, x]), (v) => st.moods.includes(v), (v) => (st.moods = toggle(st.moods, v)))),
        h("div.field", h("span", "Discharge"), chips(DISCHARGE, (v) => st.discharge === v, (v) => (st.discharge = v))),
        h("div.field", h("span", "Intimacy"), chips([["", "—"], ["none", "None"], ["protected", "🛡️ Protected"], ["unprotected", "Unprotected"]], (v) => st.sex === v, (v) => (st.sex = v))),
        h("div.field", h("span", "Ovulation test"), chips([["", "—"], ["negative", "➖ Negative"], ["positive", "➕ Positive"]], (v) => st.test === v, (v) => (st.test = v))),
        h("div.field", h("span", "Pill"), chips([[null, "—"], [true, "💊 Taken"], [false, "Missed"]], (v) => st.pill === v, (v) => (st.pill = v))),
        h("label.field", h("span", "Basal body temperature (°C, on waking)"), temp),
        h("label.field", h("span", "Notes"), notes),
        h("button.btn.block", { type: "button", onclick: save }, "Save"));
    };
    async function save() {
      const data = { day: key, ...st };
      try { existing?.id ? await saveItem("cycle", existing.id, data) : await addItem("cycle", data); close(); after(); }
      catch (e) { fail(e); }
    }
    draw();
    return body;
  });
}

// ── settings ────────────────────────────────────────────────────────────────
function settingsSheet(after) {
  const p = store.me.profile || {};
  const st = { cycle_goal: p.cycle_goal || "track", cycle_len: p.cycle_len || 28, period_len: p.period_len || 5, luteal_len: p.luteal_len || 14,
    cycle_remind_period: p.cycle_remind_period !== false, cycle_remind_fertile: !!p.cycle_remind_fertile, cycle_remind_log: !!p.cycle_remind_log, cycle_share: !!p.cycle_share };
  sheet("Period tracker settings", (close) => {
    const body = h("div.stack");
    const num = (k, label, min, max) => { const i = h("input", { type: "number", min, max, value: st[k] }); i.addEventListener("input", () => (st[k] = Number(i.value))); return h("label.field", h("span", label), i); };
    const sw = (k, label, sub) => { const i = h("input", { type: "checkbox", checked: st[k] }); i.addEventListener("change", () => (st[k] = i.checked)); return h("li", h("div.grow", h("b", label), sub ? [h("br"), h("small.muted", sub)] : null), h("label.switch", i, h("span"))); };
    const draw = () => body.replaceChildren(
      h("div.field", h("span", "Goal"), h("div.chips", [["track", "📅 Just track"], ["avoid", "🛡️ Avoid pregnancy"], ["conceive", "👶 Trying to conceive"]].map(([k, l]) =>
        h("button.chip" + (st.cycle_goal === k ? ".on" : ""), { type: "button", onclick: () => { st.cycle_goal = k; draw(); } }, l)))),
      h("small.muted", "Used until you've logged a few cycles: then your own history takes over."),
      num("cycle_len", "Usual cycle length (days)", 18, 50), num("period_len", "Usual period length (days)", 1, 12), num("luteal_len", "Luteal phase (days, usually 12–16)", 9, 18),
      h("ul.list",
        sw("cycle_remind_period", "🔔 Period coming", "A notification 2 days before"),
        sw("cycle_remind_fertile", "🔔 Fertile window", "When your fertile days start"),
        sw("cycle_remind_log", "🔔 Daily log reminder", "At 8 pm"),
        store.partner ? sw("cycle_share", `💞 Share with ${store.partner.display_name}`, "Only the phase and dates, never your logs") : null),
      h("button.btn.block", { type: "button", onclick: async () => {
        try {
          const r = await patch("/api/me", { profile: st }); store.me = r.user;
          await syncShare(); close(); after();
        } catch (e) { fail(e); }
      } }, "Save"));
    draw();
    return body;
  });
}

// What a partner sees, when sharing is on (kept up to date whenever you open the tracker).
async function syncShare(info) {
  const p = store.me.profile || {};
  const shares = (await loadItems("cycle_share")).filter((x) => x.user_id === store.me.id);
  if (!p.cycle_share || !store.partner) { for (const x of shares) if (x.next_period) await saveItem("cycle_share", x.id, { phase: "", next_period: null, fertile_from: null, fertile_to: null, late: 0 }).catch(() => {}); return; }
  info ||= cycleInfo((await loadItems("cycle")).filter((x) => x.user_id === store.me.id), p);
  if (!info.next) return;
  const data = { phase: info.phase, next_period: info.next, late: info.late, fertile_from: info.fertileFrom, fertile_to: info.fertileTo, updated: dayKey() };
  const cur = shares[0];
  if (cur && cur.updated === data.updated && cur.next_period === data.next_period && cur.phase === data.phase) return;
  cur ? await saveItem("cycle_share", cur.id, data).catch(() => {}) : await addItem("cycle_share", data).catch(() => {});
}

/** Your partner's shared summary (for their card on your screen). */
export function partnerCycleCard(shares) {
  const s = shares.find((x) => x.user_id !== store.me.id && x.next_period);
  if (!s) return null;
  const days = diff(dayKey(), s.next_period);
  const name = store.partner?.display_name || "Your partner";
  const [icon, label] = PHASE[s.phase] || ["🌸", "Cycle"];
  const tip = s.phase === "period" ? "Warm drinks, a hot-water bottle and patience go a long way 💕"
    : s.phase === "luteal" && days <= 5 ? "PMS may show up these days: extra kindness and snacks help." : s.late ? "Their period is late. Check in gently." : "";
  return h("section.card.cycle-partner", h("b", `${icon} ${name}: ${label}`), h("br"),
    h("small", s.phase === "period" ? "Period now" : s.late ? `Late by ${s.late} day${s.late > 1 ? "s" : ""}` : days >= 0 ? `Next period in about ${days} day${days === 1 ? "" : "s"}` : ""),
    tip ? h("p.muted", h("small", tip)) : null);
}

// ── the screen ──────────────────────────────────────────────────────────────
export async function period(_, state, draw) {
  const all = await loadItems("cycle");
  const shares = await loadItems("cycle_share").catch(() => []);
  const days = all.filter((x) => x.user_id === store.me.id);
  const byDay = new Map(days.map((d) => [d.day, d]));
  const prof = store.me.profile || {};
  const today = dayKey();
  const info = cycleInfo(days, prof, today);
  syncShare(info).catch(() => {});
  state.tab ||= "today";
  state.month ||= today.slice(0, 7);
  const tabs = h("div.seg", [["today", "Today"], ["calendar", "Calendar"], ["stats", "Stats"]].map(([k, l]) => h("button" + (state.tab === k ? ".on" : ""), { onclick: () => { state.tab = k; draw(); } }, l)));
  const note = h("div.card.health-note", h("small", "Predictions are estimates from your own logs. They aren't a form of contraception and can't rule out pregnancy. Talk to a doctor about very painful, very heavy or irregular periods."));
  const partner = store.partner ? partnerCycleCard(shares) : null;
  const header = h("div.row.between", { style: { margin: "4px 0 10px" } }, h("small.muted", { "aria-hidden": "true" }, "Private to you"), h("button.btn.small.ghost", { onclick: () => settingsSheet(draw) }, "⚙️ Settings"));
  const after = () => draw();

  if (!info.periods.length && state.tab === "today") {
    return h("div.life-tool", partner, header,
      h("section.card.center", h("div", { style: { fontSize: "2.4rem" } }, "🌸"), h("h3", "Start tracking your cycle"),
        h("p.muted", "Log the first day of your last period. The more you log, the better the predictions."),
        h("button.btn", { onclick: () => daySheet(today, byDay.get(today), after) }, "Log today"),
        h("input", { type: "date", max: today, "aria-label": "First day of your last period", style: { marginTop: "10px" },
          onchange: async (e) => { const d = e.target.value; if (!d) return; try { for (let i = 0; i < Number(prof.period_len || 5); i++) { const k = addDays(d, i); if (k > today) break; if (!byDay.has(k)) await addItem("cycle", { day: k, flow: i === 0 ? "medium" : "light" }); } toast("Saved 🌸"); draw(); } catch (err) { fail(err); } } })),
      note);
  }

  if (state.tab === "calendar") {
    const pred = predicted(info), [y, m] = state.month.split("-").map(Number);
    const first = new Date(y, m - 1, 1), offset = (first.getDay() + 6) % 7, n = new Date(y, m, 0).getDate();
    const logged = new Set(info.periods.flatMap(([a, b]) => { const out = []; for (let k = a; k <= b; k = addDays(k, 1)) out.push(k); return out; }));
    const cells = [...Array(offset).fill(null), ...Array.from({ length: n }, (_, i) => dayKey(new Date(y, m - 1, i + 1)))];
    const shift = (d) => { const t = new Date(y, m - 1 + d, 1); state.month = dayKey(t).slice(0, 7); draw(); };
    return h("div.life-tool", tabs,
      h("div.row.between", h("button.icon-btn", { onclick: () => shift(-1) }, "‹"), h("b", first.toLocaleDateString([], { month: "long", year: "numeric" })), h("button.icon-btn", { onclick: () => shift(1) }, "›")),
      h("div.cycle-cal", ["M", "T", "W", "T", "F", "S", "S"].map((d) => h("small.cc-h", d)), cells.map((k) => {
        if (!k) return h("span");
        const cls = logged.has(k) ? "period" : pred.get(k) || "";
        const d = byDay.get(k);
        return h("button.cc-d" + (cls ? `.${cls}` : "") + (k === today ? ".today" : ""), { onclick: () => (k <= today ? daySheet(k, d, after) : toast("You can log days up to today")) },
          String(Number(k.slice(8))), d && (d.symptoms?.length || d.sex || d.temp) ? h("i.cc-dot") : null);
      })),
      h("div.cycle-legend", h("span.period", "Period"), h("span.pred", "Predicted"), h("span.fertile", "Fertile"), h("span.ovulation", "Ovulation")),
      note);
  }

  if (state.tab === "stats") {
    const counts = {};
    for (const d of days) for (const s of d.symptoms || []) counts[s] = (counts[s] || 0) + 1;
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const recent = info.cycles.slice(-8), maxC = Math.max(35, ...recent);
    const regular = info.spread == null ? "Log 3+ cycles to see" : info.spread <= 7 ? `Regular (varies ${info.spread} days)` : `Irregular (varies ${info.spread} days)`;
    return h("div.life-tool", tabs,
      h("section.card", h("div.map-stats",
        h("div.map-stat", h("b", `${info.cycle} d`), h("small", "average cycle")),
        h("div.map-stat", h("b", `${info.period} d`), h("small", "average period")),
        h("div.map-stat", h("b", String(info.periods.length)), h("small", "periods logged"))),
        h("p", h("small", regular))),
      recent.length ? h("section.card", h("h3", "Recent cycles"), h("div.cycle-bars", recent.map((c) => h("div", h("i", { style: { height: `${(c / maxC) * 100}%` } }), h("small", String(c)))))) : null,
      top.length ? h("section.card", h("h3", "Most common symptoms"), h("ul.list", top.map(([s, c]) => h("li", h("span.grow", s), h("b", `${c}×`))))) : null,
      info.spread != null && info.spread > 9 ? h("section.card.fever-warn", h("small", "Cycles that vary a lot can be normal, but if it's new or comes with pain or heavy bleeding, a check-up is a good idea.")) : null,
      note);
  }

  // today
  const [icon, label, tip] = PHASE[info.phase] || PHASE.follicular;
  const t = byDay.get(today);
  const ring = Math.min(1, (info.cycleDay || 0) / info.cycle);
  const goal = prof.cycle_goal || "track";
  const untilNext = diff(today, info.next);
  const inPeriodNow = info.phase === "period" || (t && FLOW_SET.has(t.flow));
  return h("div.life-tool", partner, header, tabs,
    h("section.card.cycle-hero",
      h("div.cycle-ring", { style: { "--p": `${ring * 360}deg` } }, h("div", h("small", "Day"), h("b", String(info.cycleDay)), h("small", `of ~${info.cycle}`))),
      h("div.grow",
        h("b", `${icon} ${label}`), h("br"),
        h("small", info.late ? `Late by ${info.late} day${info.late > 1 ? "s" : ""}` : untilNext === 0 ? "Period expected today" : `Next period in ${untilNext} day${untilNext === 1 ? "" : "s"} · ${fromKey(info.next).toLocaleDateString([], { day: "numeric", month: "short" })}`),
        h("br"),
        info.late ? h("small.muted", `Expected ${fromKey(info.next).toLocaleDateString([], { day: "numeric", month: "short" })}`)
          : goal !== "track" ? h("small", `Chance of pregnancy today: ${chance(info.phase)}`)
            : h("small.muted", `Fertile ${fromKey(info.fertileFrom).toLocaleDateString([], { day: "numeric", month: "short" })} – ${fromKey(info.fertileTo).toLocaleDateString([], { day: "numeric", month: "short" })}`))),
    h("p.muted", h("small", tip)),
    h("div.grid2",
      inPeriodNow && !(t && t.ended) ? h("button.btn.ghost", { onclick: async () => {
        try { t?.id ? await saveItem("cycle", t.id, { ended: true }) : await addItem("cycle", { day: today, ended: true }); toast("Period marked as ended ✔️"); draw(); } catch (e) { fail(e); }
      } }, "✔️ Period ended")
        : h("button.btn", { onclick: async () => { try { t?.id ? await saveItem("cycle", t.id, { flow: "medium" }) : await addItem("cycle", { day: today, flow: "medium" }); toast("Period started 🌸"); draw(); } catch (e) { fail(e); } } }, "🌸 Period started"),
      h("button.btn.ghost", { onclick: () => daySheet(today, t, after) }, t ? "✏️ Edit today" : "📝 Log today")),
    t ? h("section.card", h("small.muted", "Today"), h("p", [t.flow ? FLOWS.find((f) => f[0] === t.flow)?.[2] + " flow" : null, ...(t.symptoms || []), ...(t.moods || []), t.temp ? `${t.temp} °C` : null].filter(Boolean).join(" · ") || "Nothing logged yet")) : null,
    goal === "conceive" ? h("section.card", h("b", "👶 Trying to conceive"), h("p", h("small", `Best days: ${fromKey(info.fertileFrom).toLocaleDateString([], { day: "numeric", month: "short" })} – ${fromKey(info.ovulation).toLocaleDateString([], { day: "numeric", month: "short" })}. Ovulation tests and basal temperature (a rise of ~0.3 °C after ovulation) make it more precise.`))) : null,
    goal === "avoid" ? h("section.card.fever-warn", h("small", "Calendar predictions alone aren't reliable birth control. Use a contraceptive method; this tracker can remind you about the pill and show your riskier days.")) : null,
    note);
}
