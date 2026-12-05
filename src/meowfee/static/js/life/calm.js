// life/calm — help for anxiety, panic, stress, low mood and sleep worries: an "I'm having a
// panic attack" button (guided breathing, 5-4-3-2-1 grounding, calming words), quick tools
// (breathing, muscle relaxation), a worry journal and CBT-style thought records, a mood &
// anxiety check-in with trends, short self-help guides and crisis lines by country.
// Entries are `calm` items: always private to their author (never shared with a partner).
// Not a substitute for professional help, and it says so.
import { h, store, toast, fail, sheet, confirmBox, dayKey, dateLabel } from "../core.js";
import { toolPage, sectionKey, card, list, row, stats, stat, empty, button, segmented, disclosure } from "../ui/kit.js";
import { addItem, loadItems, removeItem } from "../ui/items.js";
import { devicePrefs } from "../application/prefs.js";

const SECTIONS = [
  { key: "now", label: "Now", icon: "calm", cat: "words" },
  { key: "checkin", label: "Check-in", icon: "moods", cat: "words" },
  { key: "journal", label: "Journal", icon: "edit", cat: "words" },
  { key: "guides", label: "Guides", icon: "bulb", cat: "words" },
  { key: "help", label: "Get help", icon: "phone", cat: "words" },
];
const PREFS = "meowfee.calm";
const prefs = () => { try { return { haptics: true, sound: false, country: "", ...JSON.parse(devicePrefs.getItem(PREFS) || "{}") }; } catch { return { haptics: true, sound: false, country: "" }; } };
const setPref = (k, v) => { try { devicePrefs.setItem(PREFS, JSON.stringify({ ...prefs(), [k]: v })); } catch {} };

const DISCLAIMER = "Calm is for self-help. It isn't a diagnosis or a substitute for a doctor, counsellor or therapist. If you might hurt yourself or someone else, call your local emergency number now.";

// ── breathing ───────────────────────────────────────────────────────────────
// Each pattern: [cue, seconds, size] steps, repeated.
export const PATTERNS = {
  box: { name: "Box breathing", sub: "In 4 · hold 4 · out 4 · hold 4", steps: [["Breathe in", 4, 1], ["Hold", 4, 1], ["Breathe out", 4, 0], ["Hold", 4, 0]] },
  "478": { name: "4-7-8 breathing", sub: "In 4 · hold 7 · out 8", steps: [["Breathe in", 4, 1], ["Hold", 7, 1], ["Breathe out slowly", 8, 0]] },
  slow: { name: "Slow breathing", sub: "In 4 · out 6, a longer breath out", steps: [["Breathe in", 4, 1], ["Breathe out", 6, 0]] },
};
const CALMING = [
  "This feeling is uncomfortable, but it isn't dangerous.",
  "Panic always passes. It peaks and then it fades.",
  "I am safe right now. My body is reacting to a false alarm.",
  "I don't have to fight this. I can let it rise and fall.",
  "I've got through this before, and I'll get through it now.",
  "My heart is beating fast to protect me. It's okay.",
  "One breath at a time. That's all I need to do.",
  "Thoughts are not facts. I can notice them and let them go.",
  "I can feel anxious and still be okay.",
  "Right now, I only need to focus on my breathing.",
];

/** A breathing guide with an animated circle. Returns { el, stop }. */
function breather(patternKey = "box", { rounds = 0, onDone } = {}) {
  const P = PATTERNS[patternKey];
  const orb = h("div.wb-orb");
  const cue = h("div.wb-cue", "Get comfortable");
  const sub = h("div.wb-sub", P.sub);
  const count = h("small.muted");
  let timer = 0, tick = 0, stopped = false, i = -1, round = 0, ctx = null;
  const pr = prefs();
  const tone = (hi) => {
    if (!pr.sound) return;
    try {
      ctx ||= new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = hi ? 432 : 288; o.type = "sine";
      g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.1); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.9);
      o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 1);
    } catch {}
  };
  const step = () => {
    if (stopped) return;
    i = (i + 1) % P.steps.length;
    if (i === 0) round++;
    if (rounds && round > rounds) { cue.textContent = "Well done"; sub.textContent = "Notice how your body feels now."; onDone?.(); return; }
    const [text, secs, big] = P.steps[i];
    cue.textContent = text;
    orb.style.transitionDuration = `${secs}s`;
    orb.style.width = big ? "92%" : "40%";
    if (pr.haptics) navigator.vibrate?.(text.startsWith("Hold") ? 30 : [60]);
    if (!text.startsWith("Hold")) tone(big);
    let left = secs;
    orb.textContent = String(left);
    clearInterval(tick);
    tick = setInterval(() => { left--; if (left > 0) orb.textContent = String(left); }, 1000);
    count.textContent = rounds ? `Round ${Math.min(round, rounds)} of ${rounds}` : `Round ${round}`;
    timer = setTimeout(step, secs * 1000);
  };
  timer = setTimeout(step, 900);
  const el = h("div.wb-breathe", h("div.wb-orb-wrap", orb), cue, sub, count);
  return { el, stop: () => { stopped = true; clearTimeout(timer); clearInterval(tick); try { ctx?.close(); } catch {} } };
}

function breatheSheet(key = "box") {
  let b = null;
  sheet("Breathe", (close) => {
    const box = h("div");
    const start = (k) => { b?.stop(); b = breather(k); box.replaceChildren(b.el); };
    const seg = segmented(Object.entries(PATTERNS).map(([k, p]) => [k, p.name.replace(" breathing", "")]), key, (k) => start(k), { label: "Breathing pattern", small: true });
    start(key);
    return h("div.stack", seg, box, toggles(), button("Done", () => { addItem("calm", { type: "exercise", day: dayKey(), exercise: "breathing" }).catch(() => {}); close(); }, { kind: "", block: true }));
  }, { onClose: () => b?.stop() });
}
function toggles() {
  const p = prefs();
  const sw = (k, label) => { const i = h("input", { type: "checkbox", checked: !!p[k] }); i.addEventListener("change", () => setPref(k, i.checked)); return h("label.row", i, h("small", label)); };
  return h("div.row.wrap", { style: { gap: "14px", justifyContent: "center" } }, navigator.vibrate ? sw("haptics", "Vibrate") : null, sw("sound", "Soft sound"));
}

// ── 5-4-3-2-1 grounding ─────────────────────────────────────────────────────
const GROUND = [
  [5, "things you can see", "Look around slowly. Name five things you can see: a colour, a shape, something small you hadn't noticed."],
  [4, "things you can feel", "Notice four things you can feel: your feet on the floor, your clothes, the chair, the air on your skin."],
  [3, "things you can hear", "Listen for three sounds: near or far, loud or quiet."],
  [2, "things you can smell", "Find two smells. If you can't smell anything, think of two smells you like."],
  [1, "thing you can taste", "Notice one taste, or take a sip of water and notice it."],
];
function groundingFlow(onDone) {
  let i = 0;
  const box = h("div.wb-step");
  const draw = () => {
    if (i >= GROUND.length) {
      box.replaceChildren(h("div.wb-ground-n", "✓"), h("b", "You're here, in the present."), h("p", "Take one more slow breath. Notice that you are safe right now."),
        onDone ? button("Finish", onDone, { kind: "" }) : null);
      return;
    }
    const [n, what, how] = GROUND[i];
    box.replaceChildren(h("div.wb-dots", GROUND.map((_, k) => h("i" + (k <= i ? ".on" : "")))), h("div.wb-ground-n", String(n)), h("b", `${n} ${what}`), h("p", how),
      h("div.row", i ? button("Back", () => { i--; draw(); }) : null, button(i === GROUND.length - 1 ? "Done" : "Next", () => { i++; draw(); }, { kind: "" })));
  };
  draw();
  return box;
}
function groundingSheet() {
  sheet("5-4-3-2-1 grounding", (close) => groundingFlow(() => { addItem("calm", { type: "exercise", day: dayKey(), exercise: "grounding" }).catch(() => {}); close(); }));
}

// ── panic: breathe, then ground, with calming words ─────────────────────────
function panicSheet() {
  let b = null, q = 0, rot = 0;
  sheet(null, (close) => {
    const body = h("div.stack");
    const quote = h("div.wb-quote", CALMING[0]);
    rot = setInterval(() => { q = (q + 1) % CALMING.length; quote.textContent = CALMING[q]; }, 9000);
    const toGround = () => { b?.stop(); body.replaceChildren(h("h2.center", "Let's ground you"), groundingFlow(toWords)); };
    const toWords = () => body.replaceChildren(h("h2.center", "You did it"), h("p.center", "The worst has passed or is passing. Be gentle with yourself for a while."),
      list(CALMING.slice(0, 5).map((t) => row({ title: t }))),
      h("div.row.wrap", button("Breathe again", toBreathe), button("I'm okay now", () => { addItem("calm", { type: "exercise", day: dayKey(), exercise: "panic" }).catch(() => {}); close(); }, { kind: "" })),
      crisisMini());
    const toBreathe = () => {
      b?.stop(); b = breather("box");
      body.replaceChildren(h("h2.center", "You're safe. This will pass."), h("p.center.muted", "Follow the circle. Breathe in as it grows, out as it shrinks."),
        b.el, quote, toggles(),
        h("div.row.wrap", { style: { justifyContent: "center" } }, button("Next: grounding", toGround, { kind: "" }), button("Calming words", toWords)),
        crisisMini());
    };
    toBreathe();
    return body;
  }, { onClose: () => { b?.stop(); clearInterval(rot); } });
}
function crisisMini() {
  const c = country();
  const em = LINES[c]?.find((l) => l.emergency);
  return h("p.center.muted", h("small", "In danger or thinking of ending your life? ", em ? h("a", { href: `tel:${em.tel}` }, `Call ${em.number}`) : "Call your emergency number", " · ",
    h("a", { href: "#/wellbeing/calm/help" }, "more helplines")));
}

// ── progressive muscle relaxation ───────────────────────────────────────────
const PMR = [
  ["Hands", "Make tight fists."], ["Arms", "Bend your elbows and tense your upper arms."], ["Shoulders", "Lift your shoulders up towards your ears."],
  ["Face", "Scrunch your eyes and forehead, clench your jaw gently."], ["Neck", "Gently press your head back."], ["Chest & back", "Take a deep breath and hold it, squeezing your shoulder blades."],
  ["Stomach", "Tighten your stomach muscles."], ["Legs", "Straighten your legs and tense your thighs."], ["Feet", "Point your toes down and curl them."],
];
function pmrSheet() {
  let timer = 0, stopped = false;
  sheet("Muscle relaxation", (close) => {
    const box = h("div.wb-step");
    let i = 0;
    const phase = (tense) => {
      if (stopped) return;
      if (i >= PMR.length) {
        box.replaceChildren(h("div.wb-ground-n", "✓"), h("b", "Notice how relaxed your body feels."), h("p", "Stay here for a few breaths before you get up."),
          button("Done", () => { addItem("calm", { type: "exercise", day: dayKey(), exercise: "pmr" }).catch(() => {}); close(); }, { kind: "" }));
        return;
      }
      const [part, how] = PMR[i];
      if (prefs().haptics) navigator.vibrate?.(tense ? 80 : [30, 60, 30]);
      box.replaceChildren(h("div.wb-dots", PMR.map((_, k) => h("i" + (k <= i ? ".on" : "")))), h("b", part),
        h("div.wb-cue", tense ? "Tense… (5 s)" : "Let go… (10 s)"), h("p", tense ? how : "Release all at once. Feel the tension melt away. Notice the difference."));
      timer = setTimeout(() => { if (!tense) i++; phase(!tense); }, tense ? 5000 : 10000);
    };
    box.replaceChildren(h("p", "Tense each part of your body for about 5 seconds, then let go for 10. Don't tense anything that hurts. About 2½ minutes."),
      button("Start", () => phase(true), { kind: "" }));
    return box;
  }, { onClose: () => { stopped = true; clearTimeout(timer); } });
}

// ── check-in ────────────────────────────────────────────────────────────────
const MOODS = [[1, "😞", "Very low"], [2, "🙁", "Low"], [3, "😐", "Okay"], [4, "🙂", "Good"], [5, "😄", "Great"]];
function checkinSheet(after) {
  const st = { mood: null, anxiety: null, sleep: null, note: "" };
  sheet("How are you right now?", (close) => {
    const body = h("div.stack");
    const draw = () => body.replaceChildren(
      h("b", "Mood"),
      h("div.wb-scale", MOODS.map(([v, e, l]) => h("button.chip" + (st.mood === v ? ".on" : ""), { type: "button", "aria-label": l, onclick: () => { st.mood = v; draw(); } }, `${e} ${l}`))),
      h("b", "Anxiety (0 = none, 10 = worst)"),
      h("div.wb-scale", Array.from({ length: 11 }, (_, v) => h("button.chip" + (st.anxiety === v ? ".on" : ""), { type: "button", onclick: () => { st.anxiety = v; draw(); } }, String(v)))),
      h("b", "Last night's sleep (optional)"),
      h("div.wb-scale", [[1, "Awful"], [2, "Poor"], [3, "Okay"], [4, "Good"], [5, "Great"]].map(([v, l]) => h("button.chip" + (st.sleep === v ? ".on" : ""), { type: "button", onclick: () => { st.sleep = st.sleep === v ? null : v; draw(); } }, l))),
      h("label.field", h("span", "Anything on your mind? (optional)"), h("textarea", { rows: 2, maxlength: 2000, oninput: (e) => { st.note = e.target.value; } }, st.note)),
      button("Save check-in", async () => {
        if (st.mood == null && st.anxiety == null) return toast("Pick your mood or anxiety level");
        try { await addItem("calm", { type: "checkin", day: dayKey(), ...st }); close(); toast(st.anxiety >= 7 ? "Saved. Try a breathing exercise: it can help right now." : "Saved"); after(); } catch (e) { fail(e); }
      }, { kind: "", block: true }),
      h("small.muted", "Only you can see your check-ins."));
    draw();
    return body;
  });
}

// ── thought record / worry ──────────────────────────────────────────────────
const TR_FIELDS = [
  ["situation", "What happened?", "Where were you, who with, what were you doing?"],
  ["thought", "What went through your mind?", "The thought that upset you most, e.g. “I'm going to mess this up.”"],
  ["feeling", "What did you feel?", "e.g. anxious, sad, angry, ashamed"],
  ["evidence_for", "What supports the thought?", "Facts only, not feelings."],
  ["evidence_against", "What doesn't support it?", "What would you tell a friend who thought this? Has it happened before and turned out okay?"],
  ["balanced", "A more balanced thought", "e.g. “I'm nervous, but I've prepared and I've done this before.”"],
];
function thoughtSheet(after, quick = false) {
  const st = { situation: "", thought: "", feeling: "", evidence_for: "", evidence_against: "", balanced: "", note: "", before: 70, after: null };
  sheet(quick ? "Write a worry down" : "Thought record", (close) => {
    const area = (k, label, hint) => h("label.field", h("span", label), h("textarea", { rows: 2, maxlength: 2000, placeholder: hint, oninput: (e) => { st[k] = e.target.value; } }));
    const slider = (k, label) => {
      const out = h("b", st[k] == null ? "–" : `${st[k]}%`);
      const i = h("input", { type: "range", min: 0, max: 100, step: 5, value: st[k] ?? 50, oninput: () => { st[k] = Number(i.value); out.textContent = `${i.value}%`; } });
      return h("label.field", h("span", label, " ", out), i);
    };
    const fields = quick
      ? [area("thought", "What's the worry?", "Write it down to get it out of your head."), area("note", "Is it in your control? What's one small thing you could do?", "If nothing can be done now, let it wait for tomorrow.")]
      : [...TR_FIELDS.slice(0, 3).map((f) => area(...f)), slider("before", "How strong was the feeling?"), ...TR_FIELDS.slice(3).map((f) => area(...f)), slider("after", "How strong is it now?")];
    return h("div.stack", ...fields,
      button("Save", async () => {
        if (!st.thought.trim() && !st.situation.trim()) return toast("Write the thought or what happened");
        const data = { type: "thought", day: dayKey(), ...Object.fromEntries(Object.entries(st).filter(([, v]) => v !== "" && v != null)) };
        if (quick) { delete data.before; data.feeling = data.feeling || "worry"; }
        try { await addItem("calm", data); close(); toast("Saved: only you can see it"); after(); } catch (e) { fail(e); }
      }, { kind: "", block: true }));
  });
}
function entrySheet(x, after) {
  sheet(dateLabel(x.day), (close) => h("div.stack.wb-guide",
    ...TR_FIELDS.filter(([k]) => x[k]).map(([k, label]) => h("div", h("small.muted", label), h("p", x[k]))),
    x.note ? h("div", h("small.muted", x.feeling === "worry" ? "What I could do" : "Note"), h("p", x.note)) : null,
    x.before != null || x.after != null ? h("p", h("small.muted", `Feeling: ${x.before ?? "–"}% → ${x.after ?? "–"}%`)) : null,
    button("Delete", async () => { if (await confirmBox("Delete this entry?", { danger: true, ok: "Delete" })) { await removeItem("calm", x.id).catch(fail); close(); after(); } }, { icon: "delete" })));
}

// ── guides ──────────────────────────────────────────────────────────────────
const GUIDES = [
  ["During a panic attack", [
    "A panic attack is your body's alarm system going off when there's no real danger. The racing heart, tight chest, dizziness and tingling are adrenaline: unpleasant, but not harmful.",
    "Most panic attacks peak within about 10 minutes and then ease off.",
    "Don't fight it or run from it. Slow your breathing (breathe out longer than you breathe in), name what's happening (“this is panic, it will pass”) and ground yourself in your senses.",
    "If it's your first time, or the pain or symptoms feel different, get checked by a doctor to rule out other causes."]],
  ["Anxiety and worry", [
    "Worry time: set 15 minutes a day to worry on purpose. When a worry pops up at other times, write it down and save it for then.",
    "Sort worries into ones you can act on (make a small plan) and ones you can't (practise letting them go).",
    "Notice thinking traps: catastrophising, mind-reading, all-or-nothing thinking. Use a thought record to look for a more balanced view.",
    "Avoiding what scares you makes anxiety grow. Face it in small, manageable steps.",
    "Regular exercise, less caffeine and alcohol, and steady sleep all lower anxiety."]],
  ["Stress", [
    "Write down everything on your mind, then pick the next small step for just one thing.",
    "Break big tasks into pieces you can finish in 20–30 minutes.",
    "Move your body every day: even a 10-minute walk helps.",
    "Protect sleep and meals; say no to what isn't essential for now.",
    "Talk to someone you trust. Stress shared is lighter."]],
  ["Low mood", [
    "When we feel low we stop doing things, which makes us feel lower. Breaking that cycle starts with action, not motivation.",
    "Plan one small, doable activity a day: something enjoyable (music, a shower, a favourite snack) and something that gives a sense of achievement (a short tidy, a message replied).",
    "Keep a routine: get up at the same time, get daylight, eat regularly.",
    "Reach out to one person, even with a short message.",
    "If low mood lasts more than two weeks, or you've lost interest in most things, talk to a doctor: depression is common and treatable."]],
  ["Sleep worries", [
    "Wake up at the same time every day, even after a bad night. It sets your body clock.",
    "Wind down for 30–60 minutes before bed: dim lights, no work, put the phone away.",
    "If you can't sleep after about 20 minutes, get up, do something calm in dim light, and go back when sleepy.",
    "Write tomorrow's to-do list and any worries before bed, so your mind can let go.",
    "Avoid caffeine after early afternoon and heavy meals or alcohol close to bedtime.",
    "Resting quietly still helps your body. Trying hard to sleep keeps you awake: let it come."]],
  ["When to get professional help", [
    "Anxiety or low mood that lasts for weeks, keeps coming back, or gets in the way of work, study, relationships or daily life.",
    "Panic attacks that keep happening, or avoiding places because of them.",
    "Using alcohol or drugs to cope, or not eating or sleeping.",
    "Any thoughts of harming yourself: please reach out today. See Get help for numbers.",
    "Start with a GP / klinik kesihatan, a counsellor or a psychologist. Talking therapies such as CBT work well for anxiety and depression."]],
];

// ── crisis lines (commonly published numbers; check your local health service) ─
const LINES = {
  MY: [
    { name: "Emergency (police, ambulance)", number: "999", tel: "999", emergency: true, sub: "Or 112 from a mobile" },
    { name: "Befrienders Kuala Lumpur", number: "03-7627 2929", tel: "+60376272929", sub: "Emotional support, 24 hours" },
    { name: "Talian Kasih", number: "15999", tel: "15999", sub: "24 hours, or WhatsApp 019-261 5999" },
    { name: "Talian HEAL (KKM)", number: "15555", tel: "15555", sub: "Ministry of Health mental health line" },
    { name: "MIASA crisis helpline", number: "1-800-18-0066", tel: "1800180066", sub: "Mental Illness Awareness & Support Association" },
  ],
  SG: [
    { name: "Ambulance / fire", number: "995", tel: "995", emergency: true, sub: "Police: 999" },
    { name: "Samaritans of Singapore (SOS)", number: "1767", tel: "1767", sub: "24 hours. CareText (WhatsApp): 9151 1767" },
    { name: "IMH Mental Health Helpline", number: "6389 2222", tel: "+6563892222", sub: "Institute of Mental Health, 24 hours" },
  ],
  ID: [
    { name: "Emergency", number: "112", tel: "112", emergency: true },
    { name: "Kemenkes mental health (SEJIWA)", number: "119 ext 8", tel: "119", sub: "Call 119, then press 8" },
  ],
  PH: [
    { name: "Emergency", number: "911", tel: "911", emergency: true },
    { name: "NCMH Crisis Hotline", number: "1553", tel: "1553", sub: "National Center for Mental Health, 24 hours. Also 0917-899-8727" },
  ],
  TH: [
    { name: "Emergency medical", number: "1669", tel: "1669", emergency: true, sub: "Police: 191" },
    { name: "Department of Mental Health hotline", number: "1323", tel: "1323", sub: "24 hours" },
  ],
  BN: [{ name: "Ambulance", number: "991", tel: "991", emergency: true }, { name: "Talian Harapan", number: "145", tel: "145", sub: "Emotional support" }],
  IN: [{ name: "Emergency", number: "112", tel: "112", emergency: true }, { name: "Tele-MANAS", number: "14416", tel: "14416", sub: "Government mental health line, 24 hours" }],
  GB: [{ name: "Emergency", number: "999", tel: "999", emergency: true }, { name: "Samaritans", number: "116 123", tel: "116123", sub: "24 hours, free" }],
  US: [{ name: "Emergency", number: "911", tel: "911", emergency: true }, { name: "988 Suicide & Crisis Lifeline", number: "988", tel: "988", sub: "Call or text, 24 hours" }],
  AU: [{ name: "Emergency", number: "000", tel: "000", emergency: true }, { name: "Lifeline", number: "13 11 14", tel: "131114", sub: "24 hours" }],
};
const COUNTRIES = [["MY", "Malaysia"], ["SG", "Singapore"], ["ID", "Indonesia"], ["PH", "Philippines"], ["TH", "Thailand"], ["BN", "Brunei"], ["IN", "India"], ["GB", "United Kingdom"], ["US", "United States"], ["AU", "Australia"]];
const ZONES = { "Asia/Kuala_Lumpur": "MY", "Asia/Kuching": "MY", "Asia/Singapore": "SG", "Asia/Jakarta": "ID", "Asia/Makassar": "ID", "Asia/Jayapura": "ID", "Asia/Manila": "PH", "Asia/Bangkok": "TH", "Asia/Brunei": "BN", "Asia/Kolkata": "IN", "Asia/Calcutta": "IN", "Europe/London": "GB", "Australia/Sydney": "AU", "Australia/Melbourne": "AU", "America/New_York": "US", "America/Chicago": "US", "America/Los_Angeles": "US" };
function country() {
  const p = prefs().country;
  if (p && LINES[p]) return p;
  try { return ZONES[Intl.DateTimeFormat().resolvedOptions().timeZone] || "MY"; } catch { return "MY"; }
}

// ── the screen ──────────────────────────────────────────────────────────────
export async function calm(params, state, draw) {
  const key = sectionKey(params, SECTIONS);
  const page = (...content) => toolPage({ tool: "calm", sections: SECTIONS, current: key, cls: "life-tool wb" }, ...content,
    h("p.center.muted", h("small", DISCLAIMER)));
  const after = () => draw();
  const sos = h("button.wb-sos", { type: "button", onclick: panicSheet }, h("span", "🫶"), h("span", "I'm having a panic attack", h("small", "Breathe and ground yourself, step by step")));

  if (key === "help") {
    const c = country();
    const sel = h("select", { "aria-label": "Country", onchange: () => { setPref("country", sel.value); draw(); } }, COUNTRIES.map(([k, l]) => h("option", { value: k, selected: k === c }, l)));
    return page(
      card({ cls: "wb-crisis", title: "If you're in danger right now", icon: "alert" },
        h("p", "If you might hurt yourself or someone else, or you've taken something, call your emergency number or go to the nearest emergency department. You don't have to go through this alone."),
        h("label.field", h("span", "Country"), sel),
        h("ul.wb-lines", (LINES[c] || []).map((l) => h("li", h("div", h("b", l.name), l.sub ? [h("br"), h("small.muted", l.sub)] : null),
          h("a.btn.small" + (l.emergency ? "" : ".ghost"), { href: `tel:${l.tel}`, "aria-label": `Call ${l.name}, ${l.number}` }, `📞 ${l.number}`))))),
      card({ title: "Anywhere in the world", icon: "info" },
        h("p", "Find a free, confidential helpline in your country: ", h("a", { href: "https://findahelpline.com", target: "_blank", rel: "noopener noreferrer" }, "findahelpline.com")),
        h("small.muted", "Numbers change: if one doesn't connect, try findahelpline.com or your local emergency number.")),
      card({ title: "Talking to someone you trust", icon: "heart" },
        h("p", "Telling a friend, family member, teacher or doctor how you feel can be hard, but it helps. You could start with: “I've not been feeling like myself lately, can we talk?”")));
  }

  if (key === "guides") {
    return page(...GUIDES.map(([title, items], i) => disclosure(h("b", title), { open: i === 0 }, h("ul.wb-guide", items.map((t) => h("li", t))))),
      card({ title: "Calming words", icon: "heart" }, list(CALMING.map((t) => row({ title: t })))));
  }

  const items = (await loadItems("calm")).filter((x) => x.user_id === store.me?.id);
  const checkins = items.filter((x) => x.type === "checkin").sort((a, b) => b.day.localeCompare(a.day) || b.id - a.id);
  const thoughts = items.filter((x) => x.type === "thought").sort((a, b) => b.day.localeCompare(a.day) || b.id - a.id);

  if (key === "checkin") {
    const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 13 + i); return dayKey(d); });
    const byDay = new Map();
    for (const c of [...checkins].reverse()) { const o = byDay.get(c.day) || { m: [], a: [] }; if (c.mood != null) o.m.push(c.mood); if (c.anxiety != null) o.a.push(c.anxiety); byDay.set(c.day, o); }
    const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
    const win = (from, to, k) => avg(days.slice(from, to).flatMap((d) => byDay.get(d)?.[k] || []));
    const m7 = win(7, 14, "m"), a7 = win(7, 14, "a"), mPrev = win(0, 7, "m"), aPrev = win(0, 7, "a");
    const trend = (now, prev, better) => (now == null || prev == null ? "" : Math.abs(now - prev) < 0.3 ? "about the same as the week before" : (now > prev) === better ? "better than the week before" : "harder than the week before");
    const highAnx = checkins.slice(0, 5).filter((c) => c.anxiety >= 7).length >= 3;
    return page(
      button("Check in now", () => checkinSheet(after), { icon: "add", kind: "", small: false, block: true }),
      checkins.length ? [
        stats([stat("Mood (7 days)", m7 == null ? "–" : `${MOODS[Math.round(m7) - 1][1]} ${m7.toFixed(1)}/5`, { sub: trend(m7, mPrev, true) }),
          stat("Anxiety (7 days)", a7 == null ? "–" : `${a7.toFixed(1)}/10`, { sub: trend(a7, aPrev, false) })]),
        card({ title: "Last 14 days", icon: "report" },
          h("div.wb-bars", days.map((d) => { const o = byDay.get(d); const m = avg(o?.m || []), a = avg(o?.a || []);
            return h("div", { title: d }, h("div.row", { style: { gap: "2px", alignItems: "flex-end", height: "100%", width: "100%", justifyContent: "center" } },
              h("i", { style: { height: m == null ? "0" : `${(m / 5) * 100}%` } }), h("i.anx", { style: { height: a == null ? "0" : `${(a / 10) * 100}%` } })), h("small", String(Number(d.slice(8))))); })),
          h("div.wb-legend", h("span", "Mood"), h("span.anx", "Anxiety"))),
        highAnx ? card({ tone: "warn" }, h("small", "Your anxiety has been high in several recent check-ins. The tools in Now can help in the moment; if it keeps up, talking to a doctor or counsellor is a good step. "), h("a", { href: "#/wellbeing/calm/help" }, "Get help")) : null,
        card({ title: "Recent check-ins", icon: "clock" }, list(checkins.slice(0, 20).map((c) => row({ emoji: MOODS[(c.mood || 3) - 1][1], title: dateLabel(c.day),
          sub: [c.mood != null ? MOODS[c.mood - 1][2] : null, c.anxiety != null ? `anxiety ${c.anxiety}/10` : null, c.sleep ? `sleep ${["", "awful", "poor", "okay", "good", "great"][c.sleep]}` : null, c.note || null].filter(Boolean).join(" · "),
          trailing: h("button.icon-btn", { type: "button", "aria-label": "Delete check-in", onclick: async () => { if (await confirmBox("Delete this check-in?", { danger: true, ok: "Delete" })) { await removeItem("calm", c.id).catch(fail); after(); } } }, "✕") }))))]
        : empty({ icon: "moods", title: "No check-ins yet", text: "A quick check-in once or twice a day shows how your mood and anxiety change, and what helps." }));
  }

  if (key === "journal") {
    return page(
      h("div.grid2", button("Write a worry", () => thoughtSheet(after, true), { icon: "edit", kind: "", small: false }), button("Thought record", () => thoughtSheet(after), { icon: "bulb", small: false })),
      h("small.muted", "A thought record helps you step back from an upsetting thought and find a more balanced one (a technique from CBT). Only you can see these."),
      thoughts.length ? card({ title: "Your entries", icon: "doc" }, list(thoughts.map((x) => row({ emoji: x.feeling === "worry" ? "💭" : "🧠", title: x.thought || x.situation,
        sub: [dateLabel(x.day), x.balanced ? `→ ${x.balanced}` : null, x.before != null && x.after != null ? `${x.before}% → ${x.after}%` : null].filter(Boolean).join(" · "), chevron: true, onclick: () => entrySheet(x, after) }))))
        : empty({ icon: "edit", title: "Nothing written yet", text: "Writing a worry down gets it out of your head. Try one now." }));
  }

  // now
  const today = checkins.find((c) => c.day === dayKey());
  const tools = [
    ["🌬️", "Breathing", "Box, 4-7-8 or slow breathing with a guide", () => breatheSheet("box")],
    ["🖐️", "5-4-3-2-1 grounding", "Come back to the present through your senses", groundingSheet],
    ["💪", "Muscle relaxation", "Tense and release, 2½ minutes", pmrSheet],
    ["💭", "Write a worry", "Get it out of your head", () => thoughtSheet(after, true)],
    ["🧠", "Thought record", "Challenge an upsetting thought", () => thoughtSheet(after)],
    ["💬", "Calming words", "Things to tell yourself", () => sheet("Calming words", () => list(CALMING.map((t) => row({ title: t }))))],
  ];
  return page(sos,
    card({ title: "Quick tools", icon: "sparkle" }, h("div.wb-tools", tools.map(([e, t, s, fn]) => h("button.wb-tool", { type: "button", onclick: fn }, h("span", e), h("b", t), h("small", s))))),
    card({ title: "Today", icon: "moods", action: { label: today ? "Check in again" : "Check in", icon: "add", onclick: () => checkinSheet(after) } },
      today ? h("p", `${MOODS[(today.mood || 3) - 1][1]} ${today.mood ? MOODS[today.mood - 1][2] : ""}${today.anxiety != null ? ` · anxiety ${today.anxiety}/10` : ""}`)
        : h("p.muted", "How are you feeling? A 10-second check-in helps you notice patterns.")),
    card({ cls: "wb-crisis", title: "Need to talk to someone now?", icon: "phone" }, crisisMini()));
}
