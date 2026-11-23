// life/alarms — detailed alarms. The server rings them as a push (even when Meowfee
// is closed); while Meowfee is open on screen they ring here instead: a full-screen
// alarm with your chosen tone (getting louder), vibration, Snooze and Stop, and an
// optional wake-up challenge so you don't switch it off half asleep. In the Android app each
// alarm's next rings are also scheduled on the phone (exact local notifications, app/localnotify),
// so they go off on the minute with the app closed and no network.
import { h, store, post, toast, fail, sheet, confirmBox, loadItems, addItem, saveItem, removeItem, dayKey, fromKey, dateLabel, bus } from "../core.js";
import { toolPage, sectionKey, card, list as klist, row, empty, fab, banner, disclosure, button, kicon } from "../ui/kit.js";

const SECTIONS = [
  { key: "all", label: "Alarms", icon: "alarms", cat: "day" },
  // The clock and stopwatch left the menu with the new layout (alarms are Calendar's
  // reminders now); their pages stay for old links.
  { key: "world", label: "World clock", icon: "globe", cat: "day", show: () => location.hash.includes("/world") },
  { key: "stopwatch", label: "Stopwatch", icon: "stopwatch", cat: "day", show: () => location.hash.includes("/stopwatch") },
  { key: "timer", label: "Timer", icon: "clock", cat: "day" },
];
import { worldClock, stopwatch, timersPage, watchTimers } from "./clock.js";
import { anyRingTone as ringTone, ALARM_TONES } from "../fx/sound.js";
import { isNative, plugin } from "../core/native.js";
import { syncLocal, noteId, debounce, ALARM_BASE, ALARM_SPAN } from "../app/localnotify.js";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const REPEATS = [["once", "Once", []], ["daily", "Every day", [0, 1, 2, 3, 4, 5, 6]], ["weekdays", "Weekdays", [0, 1, 2, 3, 4]], ["weekends", "Weekends", [5, 6]], ["custom", "Pick days", null]];
const CHALLENGES = [["none", "None: just Stop"], ["math", "Solve a sum"], ["hold", "Hold the button 3 s"]];
const plain = (l) => String(l).replace(/^[^A-Za-z0-9]+\s*/, "");
const mine = (x) => x.user_id === store.me.id;

// ── when does it ring next? ────────────────────────────────────────────────
export function nextRing(a, from = new Date()) {
  if (a.on === false || !a.time) return null;
  if (a.snooze && a.snooze * 1000 > from.getTime()) return new Date(a.snooze * 1000);
  const [hh, mm] = a.time.split(":").map(Number);
  for (let i = 0; i < 400; i++) {
    const d = new Date(from); d.setDate(d.getDate() + i); d.setHours(hh, mm, 0, 0);
    if (d <= from) continue;
    const key = dayKey(d), wd = (d.getDay() + 6) % 7;
    if (a.skip === key) continue;
    if (a.date) { if (key === a.date) return d; if (key > a.date) return null; continue; }
    if (!a.days?.length || a.days.includes(wd)) return d;
  }
  return null;
}
const inText = (d) => {
  const m = Math.round((d - Date.now()) / 60000);
  return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`;
};
const repeatText = (a) => a.date ? dateLabel(fromKey(a.date)) : !a.days?.length ? "Once" : a.days.length === 7 ? "Every day"
  : a.days.join() === "0,1,2,3,4" ? "Weekdays" : a.days.join() === "5,6" ? "Weekends" : a.days.map((d) => DAYS[d]).join(" ");

// ── on the phone (Android app) ─────────────────────────────────────────────
const LOCAL_RINGS = 7;   // a week of rings per alarm (2 ids each, ALARM_SPAN 16); re-planned whenever alarms change or the app opens

/** The local notifications for your alarms: the next rings, and their heads-ups. */
export function alarmNotes(list, from = new Date()) {
  const out = [];
  for (const a of list) {
    let t = from;
    // A one-off alarm (no days) rings once, then the server switches it off
    for (let k = 0; k < (a.days?.length ? LOCAL_RINGS : 1); k++) {
      const n = nextRing(k ? { ...a, snooze: null } : a, t);
      if (!n) break;
      const label = a.label || "Alarm", at = n.toTimeString().slice(0, 5), url = "/#/plans/calendar/alarms";
      out.push({ id: noteId(ALARM_BASE, ALARM_SPAN, a.id, k * 2), at: n, channelId: "alarms", actionTypeId: "alarm", ongoing: true,
        title: `⏰ ${label}`, body: a.note ? `${at} · ${a.note}` : `${at} · tap to stop`, extra: { alarm: a.id, url } });
      if (a.pre > 0 && !(k === 0 && a.snooze)) {
        out.push({ id: noteId(ALARM_BASE, ALARM_SPAN, a.id, k * 2 + 1), at: new Date(n - a.pre * 60000), channelId: "reminders",
          title: `🌅 ${label} in ${a.pre} min`, body: `Rings at ${at}`, extra: { url } });
      }
      t = new Date(n.getTime() + 60000);
    }
  }
  return out;
}

const syncAlarms = debounce(async (ask) => {
  if (!store.me || !store.items.alarm) return;
  try { await syncLocal(ALARM_BASE, alarmNotes(store.items.alarm.filter(mine)), { ask }); }
  catch (e) { console.warn("couldn't schedule alarms on the phone", e); }
});

// ── the editor ─────────────────────────────────────────────────────────────
function alarmSheet(a) {
  const isNew = !a?.id;
  const st = { time: a?.time || "07:00", label: a?.label || "", note: a?.note || "", days: [...(a?.days ?? [0, 1, 2, 3, 4])], date: a?.date || "",
    sound: a?.sound || "chimes", ramp: a?.ramp !== false, vibrate: a?.vibrate !== false, snooze_min: a?.snooze_min || 10, max_snooze: a?.max_snooze ?? 3,
    challenge: a?.challenge || "none", pre: a?.pre || 0 };
  let preview = null;
  sheet(isNew ? "New alarm" : "Edit alarm", (close) => {
    const body = h("div.stack.alarm-edit");
    const chips = (opts, get, set) => h("div.chips", opts.map(([k, l]) => h("button.chip" + (String(get()) === String(k) ? ".on" : ""), { type: "button", onclick: () => { set(k); draw(); } }, l)));
    const sw = (key, label, sub) => { const i = h("input", { type: "checkbox", checked: st[key] }); i.addEventListener("change", () => (st[key] = i.checked)); return h("li", h("div.grow", h("b", label), sub ? [h("br"), h("small.muted", sub)] : null), h("label.switch", i, h("span"))); };
    const draw = () => {
      const time = h("input.alarm-time", { type: "time", value: st.time }); time.addEventListener("input", () => { st.time = time.value; hint.textContent = ringsIn(); });
      const label = h("input", { type: "text", placeholder: "Label: Work, Gym, Flight…", value: st.label, maxlength: 80 }); label.addEventListener("input", () => (st.label = label.value));
      const note = h("input", { type: "text", placeholder: "Note when it rings: “Take your pills”, “Pack the gym bag”", value: st.note, maxlength: 300 }); note.addEventListener("input", () => (st.note = note.value));
      const date = h("input", { type: "date", value: st.date, min: dayKey() }); date.addEventListener("input", () => { st.date = date.value; hint.textContent = ringsIn(); });
      const rep = st.date ? "date" : !st.days.length ? "once" : REPEATS.find((r) => r[2] && r[2].join() === st.days.join())?.[0] || "custom";
      const hint = h("small.muted.alarm-hint", ringsIn());
      body.replaceChildren(
        time, hint, label,
        h("div.field", h("span", "Repeat"), chips([...REPEATS.map((r) => [r[0], r[1]]), ["date", "On a date"]], () => rep, (k) => {
          if (k === "date") { st.date ||= dayKey(new Date(Date.now() + 864e5)); st.days = []; }
          else { st.date = ""; if (k !== "custom") st.days = [...REPEATS.find((r) => r[0] === k)[2]]; else if (!st.days.length) st.days = [0, 1, 2, 3, 4]; }
        })),
        rep === "custom" ? h("div.chips.day-pick", DAYS.map((d, i) => h("button.chip" + (st.days.includes(i) ? ".on" : ""), { type: "button", onclick: () => { st.days = st.days.includes(i) ? st.days.filter((x) => x !== i) : [...st.days, i].sort(); draw(); } }, d))) : null,
        rep === "date" ? date : null,
        h("div.field", h("span", "Sound"), h("div.chips", [...ALARM_TONES, ...(store.items.sound || []).filter((x) => x.user_id === store.me.id).map((x) => [`custom:${x.file}`, x.name])].map(([k, l]) => h("button.chip" + (st.sound === k ? ".on" : ""), { type: "button", onclick: () => {
          st.sound = k; preview?.(); preview = ringTone(k, { ramp: false }); setTimeout(() => { preview?.(); preview = null; }, 2600); draw();
        } }, plain(l))))),
        h("ul.list",
          sw("ramp", "Start soft, get louder", "Fades up over about 45 seconds"),
          sw("vibrate", "Vibrate", null)),
        h("div.field", h("span", "Snooze"), chips([[5, "5 min"], [10, "10 min"], [15, "15 min"], [20, "20 min"]], () => st.snooze_min, (k) => (st.snooze_min = k))),
        h("div.field", h("span", "Snoozes allowed"), chips([[0, "None"], [1, "1"], [3, "3"], [5, "5"], [10, "10"]], () => st.max_snooze, (k) => (st.max_snooze = k))),
        h("div.field", h("span", "To turn it off"), chips(CHALLENGES, () => st.challenge, (k) => (st.challenge = k))),
        h("div.field", h("span", "Heads-up before it rings"), chips([[0, "Off"], [5, "5 min"], [10, "10 min"], [30, "30 min"], [60, "1 h"]], () => st.pre, (k) => (st.pre = k))),
        note,
        h("button.btn.block", { type: "button", onclick: save }, isNew ? "Save alarm" : "Save changes"),
        isNew ? null : h("div.grid2",
          a.days?.length ? h("button.btn.ghost", { type: "button", onclick: async () => {
            const n = nextRing({ ...a, skip: null }); if (!n) return;
            const k = dayKey(n);
            await saveItem("alarm", a.id, { skip: a.skip === k ? null : k }).catch(fail);
            toast(a.skip === k ? "Back on" : `Skipping ${dateLabel(n)}`); close();
          } }, a.skip ? "Don't skip" : "Skip next") : h("span"),
          h("button.btn.line", { type: "button", onclick: async () => { if (await confirmBox("Delete this alarm?", { danger: true, ok: "Delete" })) { await removeItem("alarm", a.id).catch(fail); close(); } } }, "Delete")));
    };
    function ringsIn() { const n = nextRing({ ...st, on: true, days: st.date ? [] : st.days }); return n ? `Rings in ${inText(n)} · ${n.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}` : "Won't ring: pick a day in the future"; }
    async function save() {
      if (!st.time) return toast("Pick a time");
      const data = { ...st, date: st.date || null, days: st.date ? [] : st.days, on: true, fired: null, snooze: null, snoozes: 0, pre_sent: null };
      try { isNew ? await addItem("alarm", data) : await saveItem("alarm", a.id, data); close(); toast(`Rings in ${inText(nextRing(data))}`); }
      catch (e) { fail(e); }
    }
    draw();
    return body;
  }, { onClose: () => preview?.() });
}

// ── ringing (while Meowfee is open) ────────────────────────────────────────────
let ringing = null;
const RUNG_KEY = "meowfee.alarm.rung";
const rung = () => { try { return JSON.parse(localStorage.getItem(RUNG_KEY) || "{}"); } catch { return {}; } };
function markRung(k) { const r = rung(); r[k] = Date.now(); for (const [x, t] of Object.entries(r)) if (Date.now() - t > 2 * 864e5) delete r[x]; try { localStorage.setItem(RUNG_KEY, JSON.stringify(r)); } catch {} }

function ringScreen(a, key) {
  if (ringing) return;
  const stop = ringTone(a.sound || "chimes", { ramp: a.ramp !== false });
  const vib = a.vibrate !== false ? setInterval(() => navigator.vibrate?.([700, 300, 700]), 2000) : 0;
  const clock = h("div.ring-time", a.time);
  const tick = setInterval(() => (clock.textContent = new Date().toTimeString().slice(0, 5)), 1000);
  const end = () => { stop(); clearInterval(vib); clearInterval(tick); navigator.vibrate?.(0); el.remove(); ringing = null; markRung(key); };
  const left = (a.max_snooze ?? 3) - (a.snoozes || 0);
  const snoozeBtn = left > 0 ? h("button.btn.ghost.block", { onclick: async () => {
    try { await post(`/api/alarms/${a.id}/snooze`); toast(`Snoozed ${a.snooze_min || 10} min`); } catch (e) { fail(e); }
    end(); loadItems("alarm", true).catch(() => {});
  } }, `Snooze ${a.snooze_min || 10} min (${left} left)`) : h("p.muted.center", h("small", "No snoozes left: time to get up!"));
  const stopArea = h("div.stack");
  const doStop = () => { end(); toast("Good morning!"); };
  if (a.challenge === "math") {
    const x = 12 + Math.floor(Math.random() * 40), y = 7 + Math.floor(Math.random() * 40);
    const inp = h("input.center", { type: "number", inputmode: "numeric", placeholder: "Answer" });
    stopArea.append(h("p.center", h("b.ring-sum", `${x} + ${y} = ?`)), inp, h("button.btn.block", { onclick: () => (Number(inp.value) === x + y ? doStop() : (inp.value = "", toast("Not quite. Try again!"))) }, "Stop alarm"));
  } else if (a.challenge === "hold") {
    let t = 0; const bar = h("i.hold-bar");
    const btn = h("button.btn.block.hold-btn", bar, h("span", "Hold to stop"));
    const down = () => { const s = Date.now(); t = setInterval(() => { const p = Math.min(1, (Date.now() - s) / 3000); bar.style.width = `${p * 100}%`; if (p >= 1) { clearInterval(t); doStop(); } }, 50); };
    const up = () => { clearInterval(t); bar.style.width = "0"; };
    btn.addEventListener("pointerdown", down); for (const e of ["pointerup", "pointerleave", "pointercancel"]) btn.addEventListener(e, up);
    stopArea.append(btn);
  } else stopArea.append(h("button.btn.block", { onclick: doStop }, "Stop alarm"));
  const el = h("div.ring-screen", h("div.ring-glow"), h("div.ring-bell", kicon("alarms")), clock, h("h2", a.label || "Alarm"), a.note ? h("p.ring-note", a.note) : null, stopArea, snoozeBtn);
  document.body.append(el);
  ringing = el;
}

/** Checks your alarms every few seconds while Meowfee is open. */
let watching = false;
export function watchAlarms() {
  if (watching) return; watching = true;
  watchTimers();
  const check = async () => {
    if (!store.me || document.visibilityState !== "visible" || ringing) return;
    let list = [];
    if (!store.items.alarm) { loadItems("alarm").catch(() => {}); return; }   // signed in only (store.me checked above)
    try { list = store.items.alarm.filter(mine); } catch { return; }
    const now = new Date(), today = dayKey(now), hm = now.toTimeString().slice(0, 5);
    for (const a of list) {
      const snoozeDue = a.snooze && a.snooze * 1000 <= now.getTime() && now.getTime() - a.snooze * 1000 < 120000;
      const days = a.days || [];
      const due = a.on !== false && a.time === hm && a.skip !== today && (!a.date || a.date === today) && (!days.length || days.includes((now.getDay() + 6) % 7));
      const key = snoozeDue ? `${a.id}@s${a.snooze}` : `${a.id}@${today}T${a.time}`;
      if ((due || snoozeDue) && !rung()[key]) { ringScreen(a, key); break; }
    }
  };
  setInterval(check, 5000);
  bus.on("ws:item", (m) => { if (m?.kind === "alarm") loadItems("alarm", true).catch(() => {}); });
  if (isNative) {
    // Alarms changed (here: may ask for permission; elsewhere: just follow), or the app opened
    bus.on("items", (e) => { if (e?.kind === "alarm") syncAlarms(!e.remote); });
    const replan = () => store.me && loadItems("alarm").then(() => syncAlarms(false)).catch(() => {});
    replan();
    plugin("App")?.addListener("resume", replan);   // a week ahead from now, every time it's opened
    // medicine reminders too (life/health), loaded only in the app
    import("./health.js").then((m) => m.watchMedicines()).catch(() => {});
  }
}

// ── the screen ─────────────────────────────────────────────────────────────
export async function alarms(params, state, draw) {
  const key = sectionKey(params, SECTIONS);
  if (key !== "all") {
    const page = { world: () => worldClock(draw), stopwatch: () => stopwatch(), timer: () => timersPage(draw) }[key]();
    return toolPage({ tool: "alarms", sections: SECTIONS, current: key, cls: "life-tool alarms clock-" + key }, page);
  }
  await loadItems("sound").catch(() => []);   // your own sounds can be alarm tones
  const list = (await loadItems("alarm")).filter(mine).sort((a, b) => a.time.localeCompare(b.time));
  // (the app schedules alarms on the phone and asks for notifications itself)
  const notif = isNative ? "granted" : "Notification" in window ? Notification.permission : "unsupported";
  const upcoming = list.map((a) => [a, nextRing(a)]).filter(([, n]) => n).sort((x, y) => x[1] - y[1]);
  const [na, nd] = upcoming[0] || [];
  const sleepGoal = Number(store.me.profile?.sleep || 8);
  const bedtime = nd ? new Date(nd.getTime() - (sleepGoal * 60 + 15) * 60000) : null;
  const ifNow = nd ? (nd - Date.now()) / 36e5 : 0;
  const nap = async (min) => {
    const t = new Date(Date.now() + min * 60000);
    try { await addItem("alarm", { time: t.toTimeString().slice(0, 5), date: dayKey(t), days: [], label: `${min}-minute nap`, sound: "sunrise", ramp: true, max_snooze: 1, snooze_min: 5 }); toast(`Wake-up set for ${t.toTimeString().slice(0, 5)}`); }
    catch (e) { fail(e); }
  };
  return toolPage({ tool: "alarms", sections: SECTIONS, current: key, cls: "life-tool alarms", action: fab({ label: "New alarm", onclick: () => alarmSheet(null) }),
    banners: notif !== "granted" ? banner({ icon: "bell", tone: "warn", text: "Turn on notifications so alarms ring even when Meowfee is closed. Settings, Sound & notifications. While Meowfee is open, alarms ring right here." }) : null },
    nd ? card({ cls: "next-alarm", title: "Next alarm", icon: "alarms" },
      h("div.row.between", h("b.alarm-big", na.time), h("div.right", h("b", `in ${inText(nd)}`), h("br"), h("small", nd.toLocaleDateString([], { weekday: "long" })))),
      h("small", `${na.label || "Alarm"}${na.note ? ` · ${na.note}` : ""}`),
      h("div.alarm-sleep",
        h("div", h("b", bedtime.toTimeString().slice(0, 5)), h("small", `bedtime for ${sleepGoal} h of sleep`)),
        h("div", h("b", `${ifNow.toFixed(1)} h`), h("small", "of sleep if you sleep now")))) : null,
    list.length ? card({ title: "Your alarms", icon: "clock" }, klist(list.map((a) => {
      const sw = h("input", { type: "checkbox", checked: a.on !== false, "aria-label": `Alarm ${a.time}` });
      sw.addEventListener("change", () => saveItem("alarm", a.id, { on: sw.checked, fired: null, snoozes: 0 }).catch(fail));
      const n = nextRing(a);
      return row({ cls: "alarm-row" + (a.on === false ? " off" : ""), icon: "alarms", cat: "day", title: `${a.time}${a.label ? ` ${a.label}` : ""}`, onclick: () => alarmSheet(a),
        sub: [repeatText(a), (plain(ALARM_TONES.find((t) => t[0] === (a.sound || "chimes"))?.[1] || "") || (String(a.sound).startsWith("custom:") ? "your sound" : "")), a.challenge && a.challenge !== "none" ? (a.challenge === "math" ? "sum to stop" : "hold to stop") : null,
          a.skip ? `skipping ${dateLabel(fromKey(a.skip))}` : null, n && a.on !== false ? `in ${inText(n)}` : null].filter(Boolean).join(" · "),
        trailing: h("label.switch", sw, h("span")) });
    })))
      : empty({ icon: "alarms", title: "No alarms yet", text: "Pick days, a sound, snooze rules and a wake-up challenge.", action: { label: "New alarm", onclick: () => alarmSheet(null) } }),
    disclosure("Quick nap", { icon: "sleep", sub: "A one-time wake-up in 10 to 90 minutes" }, h("div.chips", [10, 20, 30, 45, 90].map((m) => h("button.chip", { onclick: () => nap(m) }, `${m} min`)))));
}
