// life/learn — Education: the best free places to learn anything (by subject, all free
// to use), quizzes in two dozen subjects (Open Trivia DB, through the server), your own
// flashcard decks with spaced review (like Anki: cards you know come back less often),
// and a focus timer for study sessions.
import { h, toast, fail, store, sheet, confirmBox, dayKey } from "../core.js";
import { toolPage, sectionKey, card, list as klist, row, empty, button, segmented, fab } from "../ui/kit.js";
import { startTimer } from "./clock.js";
import { addItem, loadItems, removeItem, saveItem } from "../ui/items.js";
import { api } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";
import { navigate } from "../ui/shell/history.js";

const SECTIONS = [
  { key: "learn", label: "Learn", icon: "school", cat: "mind" },
  { key: "quiz", label: "Quiz", icon: "bulb", cat: "mind" },
  { key: "cards", label: "Flashcards", icon: "cards", cat: "mind" },
  { key: "focus", label: "Focus", icon: "focus", cat: "mind" },
];

// Free resources, by subject: [name, what it is, url, tag]. Tags: free = completely free;
// audit = courses free to take (paid certificate); app = free app with optional extras.
const RESOURCES = [
  ["Everything", "🌍", [
    ["Khan Academy", "Free lessons and practice for maths, science, economics and more, from primary school to university.", "https://www.khanacademy.org", "free"],
    ["MIT OpenCourseWare", "Real MIT course materials: lecture notes, videos and exams, for over 2,500 courses.", "https://ocw.mit.edu", "free"],
    ["Coursera", "University courses from around the world. Most can be audited for free.", "https://www.coursera.org", "audit"],
    ["edX", "Courses from Harvard, MIT and others. Free to audit.", "https://www.edx.org", "audit"],
    ["OpenStax", "Free, peer-reviewed university textbooks you can read online or download.", "https://openstax.org", "free"],
    ["CK-12", "Free textbooks, videos and practice for school maths and science.", "https://www.ck12.org", "free"],
    ["Crash Course", "Fast, fun video courses on history, science, literature and more.", "https://thecrashcourse.com", "free"],
    ["TED-Ed", "Short animated lessons on almost anything.", "https://ed.ted.com", "free"],
    ["Wikipedia", "The free encyclopedia, in over 300 languages.", "https://www.wikipedia.org", "free"],
  ]],
  ["Coding & computers", "💻", [
    ["CS50 (Harvard)", "Harvard's famous intro to computer science: free lectures, problem sets and a certificate.", "https://cs50.harvard.edu/x/", "free"],
    ["freeCodeCamp", "Learn web development, Python, data science and more, with free certifications.", "https://www.freecodecamp.org", "free"],
    ["The Odin Project", "A complete, free path to becoming a web developer.", "https://www.theodinproject.com", "free"],
    ["MDN Web Docs", "The reference for HTML, CSS and JavaScript, with beginner guides.", "https://developer.mozilla.org", "free"],
    ["Exercism", "Practise coding in 70+ languages with free mentoring.", "https://exercism.org", "free"],
    ["Python tutorial", "The official tutorial from python.org.", "https://docs.python.org/3/tutorial/", "free"],
    ["Scratch", "Make games and animations with blocks: great for kids and beginners.", "https://scratch.mit.edu", "free"],
  ]],
  ["Maths", "➗", [
    ["Khan Academy Math", "Every topic from counting to calculus, with practice that adapts to you.", "https://www.khanacademy.org/math", "free"],
    ["Desmos", "A free graphing calculator and maths activities.", "https://www.desmos.com/calculator", "free"],
    ["GeoGebra", "Interactive geometry, algebra and graphing.", "https://www.geogebra.org", "free"],
    ["3Blue1Brown", "Beautifully animated videos that make maths click.", "https://www.3blue1brown.com", "free"],
    ["Project Euler", "Maths and programming puzzles, from easy to very hard.", "https://projecteuler.net", "free"],
    ["Wolfram Alpha", "Ask maths and science questions and get worked answers.", "https://www.wolframalpha.com", "app"],
  ]],
  ["Science", "🔬", [
    ["PhET simulations", "Free interactive physics, chemistry and biology simulations from the University of Colorado.", "https://phet.colorado.edu", "free"],
    ["NASA for students", "Space science, missions and activities.", "https://www.nasa.gov/learning-resources/", "free"],
    ["Smithsonian Learning Lab", "Millions of museum images, videos and lessons.", "https://learninglab.si.edu", "free"],
    ["HHMI BioInteractive", "Biology videos, animations and classroom activities.", "https://www.biointeractive.org", "free"],
    ["Periodic Videos", "A video about every element of the periodic table.", "https://www.youtube.com/@periodicvideos", "free"],
  ]],
  ["Languages", "🗣️", [
    ["Duolingo", "Bite-sized lessons in 40+ languages, including Indonesian, Chinese, Japanese and Korean.", "https://www.duolingo.com", "app"],
    ["Language Transfer", "Free audio courses that teach you to think in a language (Spanish, French, Greek, Arabic and more).", "https://www.languagetransfer.org", "free"],
    ["BBC Learning English", "Free English lessons, grammar and pronunciation.", "https://www.bbc.co.uk/learningenglish", "free"],
    ["Forvo", "Hear how any word is pronounced by native speakers.", "https://forvo.com", "free"],
    ["Wiktionary", "A free dictionary for every language, with translations and pronunciations.", "https://www.wiktionary.org", "free"],
  ]],
  ["School (Malaysia & Singapore)", "🏫", [
    ["DELIMa", "The Malaysian Ministry of Education's digital learning platform for students and teachers (school login).", "https://d2.delima.edu.my", "free"],
    ["Student Learning Space", "Singapore MOE's online learning platform for students (school login).", "https://vle.learning.moe.edu.sg", "free"],
    ["BBC Bitesize", "Clear, free revision for every school subject (UK syllabus, useful everywhere).", "https://www.bbc.co.uk/bitesize", "free"],
    ["Khan Academy SAT & exams", "Free practice for exams, maths and reading.", "https://www.khanacademy.org/test-prep", "free"],
  ]],
  ["Money & life skills", "💡", [
    ["Khan Academy personal finance", "Saving, budgeting, credit, taxes and investing explained.", "https://www.khanacademy.org/college-careers-more/personal-finance", "free"],
    ["MoneySense (Singapore)", "Singapore's national financial literacy programme.", "https://www.moneysense.gov.sg", "free"],
    ["GCFGlobal", "Free lessons on computers, reading, maths, work and life skills.", "https://edu.gcfglobal.org", "free"],
    ["First aid (Red Cross)", "First aid steps you can learn in minutes.", "https://www.redcross.org/take-a-class/first-aid", "free"],
  ]],
  ["Art, music & writing", "🎨", [
    ["Google Arts & Culture", "Explore museums, artworks and history from around the world.", "https://artsandculture.google.com", "free"],
    ["musictheory.net", "Free lessons and exercises for reading music and theory.", "https://www.musictheory.net", "free"],
    ["Drawabox", "A free, structured course in drawing fundamentals.", "https://drawabox.com", "free"],
    ["Purdue OWL", "The classic free guide to writing, grammar and citations.", "https://owl.purdue.edu", "free"],
  ]],
  ["History & ideas", "🏛️", [
    ["Smarthistory", "Free art and history lessons by experts.", "https://smarthistory.org", "free"],
    ["Open Yale Courses", "Full Yale lectures in history, philosophy, economics and more.", "https://oyc.yale.edu", "free"],
    ["World History Encyclopedia", "A free, illustrated encyclopedia of world history.", "https://www.worldhistory.org", "free"],
  ]],
];
const TAG = { free: "Free", audit: "Free to audit", app: "Free app" };

export async function learn(params, state, draw) {
  const key = sectionKey(params, SECTIONS);
  const page = { learn: learnPage, quiz: quizPage, cards: cardsPage, focus: focusPage }[key];
  return toolPage({ tool: "learn", sections: SECTIONS, current: key, cls: "life-tool learn",
    action: key === "cards" ? fab({ label: "New card", onclick: () => cardSheet(null, state.deck, draw) }) : null }, await page(state, draw));
}

function learnPage(state, draw) {
  const q = h("input", { type: "search", placeholder: "Search: python, physics, Korean…", "aria-label": "Search resources", value: state.q || "" });
  const box = h("div.stack");
  const paint = () => {
    const t = q.value.trim().toLowerCase(); state.q = q.value;
    box.replaceChildren(...RESOURCES.map(([subject, emoji, items]) => {
      const hits = items.filter(([n, d]) => !t || `${subject} ${n} ${d}`.toLowerCase().includes(t));
      return hits.length ? card({ title: `${emoji} ${subject}` }, klist(hits.map(([name, desc, url, tag]) => row({ href: url, title: h("span", name, " ", h("span.learn-tag." + tag, TAG[tag])), sub: desc, chevron: true, cls: "learn-res" })))) : null;
    }).filter(Boolean));
    box.querySelectorAll("a.k-row-main").forEach((a) => { a.target = "_blank"; a.rel = "noopener"; });
    if (!box.children.length) box.append(h("p.muted", "Nothing matches. Try the Quiz or Wikipedia."));
  };
  q.addEventListener("input", paint); paint();
  return h("div.stack", h("p.muted", "The best free places to learn, picked by subject. They open in a new tab."), q, box);
}

// ── Quiz ──────────────────────────────────────────────────────────────────────
const BEST = "meowfee.quiz.best";
const best = () => { try { return JSON.parse(devicePrefs.getItem(BEST)) || {}; } catch { return {}; } };
const CATS = [[0, "Anything"], [9, "General knowledge"], [17, "Science & nature"], [27, "Animals"], [22, "Geography"], [23, "History"], [19, "Mathematics"], [18, "Computers"], [10, "Books"], [11, "Film"], [12, "Music"], [25, "Art"], [20, "Mythology"], [21, "Sports"], [15, "Video games"], [31, "Anime & manga"], [32, "Cartoons"], [14, "Television"], [28, "Vehicles"], [30, "Gadgets"], [16, "Board games"]];

function quizPage(state, draw) {
  if (state.quiz) return quizRun(state, draw);
  const b = best();
  const diff = state.diff || "";
  return h("div.stack",
    card({ title: "Pick a subject", icon: "bulb" },
      segmented([["", "Any"], ["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"]], diff, (v) => { state.diff = v; draw(); }, { label: "Difficulty", small: true }),
      h("div.quiz-cats", CATS.map(([id, name]) => h("button.quiz-cat", { type: "button", onclick: () => startQuiz(id, name, state, draw) },
        h("b", name), b[`${id}:${diff}`] != null ? h("small", `Best ${b[`${id}:${diff}`]}/10`) : h("small.muted", "10 questions"))))),
    h("small.muted", "Questions from the Open Trivia Database (CC BY-SA 4.0)."));
}
async function startQuiz(id, name, state, draw) {
  toast("Getting questions…", { ms: 1500 });
  try {
    const r = await api(`/api/learn/quiz?category=${id}&difficulty=${state.diff || ""}&amount=10`);
    state.quiz = { id, name, qs: r.items, i: 0, score: 0, picked: null };
    draw();
  } catch (e) { fail(e); }
}
function quizRun(state, draw) {
  const z = state.quiz;
  if (z.i >= z.qs.length) {
    const key = `${z.id}:${state.diff || ""}`, b = best(), prev = b[key];
    if (prev == null || z.score > prev) { b[key] = z.score; try { devicePrefs.setItem(BEST, JSON.stringify(b)); } catch {} }
    const msg = z.score === 10 ? "Perfect! 🏆" : z.score >= 7 ? "Great job! 🎉" : z.score >= 4 ? "Not bad! 👍" : "Keep learning! 📚";
    return card({ cls: "center quiz-end", title: z.name },
      h("div.quiz-score", `${z.score}/${z.qs.length}`), h("p", msg), prev != null && z.score > prev ? h("p.muted", "New best!") : null,
      h("div.row.center", button("Play again", () => { state.quiz = null; startQuiz(z.id, z.name, state, draw); }, { kind: "" }), button("Other subjects", () => { state.quiz = null; draw(); })));
  }
  const q = z.qs[z.i];
  const answered = z.picked != null;
  return h("div.stack",
    h("div.row.between", h("small.muted", `${z.name} · question ${z.i + 1} of ${z.qs.length}`), h("b", `Score ${z.score}`)),
    h("div.tm-track", h("i.tm-bar", { style: { width: `${(z.i / z.qs.length) * 100}%` } })),
    card({ cls: "quiz-q" }, h("small.muted", `${q.category} · ${q.difficulty}`), h("h3.no-i18n", q.question),
      h("div.quiz-answers", q.answers.map((a) => h("button.quiz-a" + (answered ? (a === q.correct ? ".right" : a === z.picked ? ".wrong" : "") : ""), {
        type: "button", disabled: answered, onclick: () => { z.picked = a; if (a === q.correct) z.score++; navigator.vibrate?.(a === q.correct ? 20 : [40, 40, 40]); draw(); } }, h("span.no-i18n", a)))),
      answered ? h("div.quiz-next", h("b", z.picked === q.correct ? "Correct! 🎉" : h("span", "The answer: ", h("span.no-i18n", q.correct))),
        button(z.i + 1 < z.qs.length ? "Next question" : "See score", () => { z.i++; z.picked = null; draw(); }, { kind: "" })) : null),
    button("Quit quiz", () => { state.quiz = null; draw(); }));
}

// ── Flashcards (spaced review: a simple SM-2) ────────────────────────────────
const due = (c, today = dayKey()) => !c.due || c.due <= today;
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return dayKey(d); };
function schedule(c, grade) {   // grade: 0 again, 1 hard, 2 good, 3 easy
  let { interval = 0, ease = 2.5, reps = 0 } = c;
  if (grade === 0) { interval = 0; reps = 0; ease = Math.max(1.3, ease - 0.2); }
  else {
    reps += 1;
    interval = reps === 1 ? (grade === 3 ? 3 : 1) : reps === 2 ? (grade === 1 ? 3 : 6) : Math.round(interval * (grade === 1 ? 1.2 : grade === 3 ? ease * 1.3 : ease));
    ease = Math.min(3, Math.max(1.3, ease + (grade === 1 ? -0.15 : grade === 3 ? 0.15 : 0)));
  }
  return { interval, ease: Math.round(ease * 100) / 100, reps, due: addDays(interval) };
}

async function cardsPage(state, draw) {
  const all = (await loadItems("flashcard")).filter((c) => c.user_id === store.me.id);
  if (state.review) return reviewRun(all, state, draw);
  const decks = [...new Set(all.map((c) => c.deck))].sort();
  if (!all.length) return h("div.stack", empty({ icon: "cards", title: "No flashcards yet", text: "Make a deck for anything you want to remember: vocabulary, formulas, dates, names.", action: { label: "Make a card", onclick: () => cardSheet(null, "", draw) } }),
    button("Start with a sample deck (Malay words)", () => sampleDeck(draw), { kind: "" }));
  return h("div.stack",
    card({ title: "Your decks", icon: "cards" }, klist(decks.map((d) => {
      const cs = all.filter((c) => c.deck === d), n = cs.filter((c) => due(c)).length;
      return row({ title: h("span.no-i18n", d), sub: `${cs.length} cards · ${n ? `${n} to review` : "all done for today ✓"}`, value: n ? String(n) : null,
        onclick: () => { state.deck = d; state.review = n ? d : null; if (!n) toast("Nothing due: come back tomorrow"); draw(); },
        trailing: h("button.icon-btn", { type: "button", "aria-label": `Cards in ${d}`, onclick: (e) => { e.stopPropagation(); deckSheet(d, cs, draw); } }, "⋯") });
    }))),
    h("small.muted", "Cards you get right come back less and less often; ones you miss come back soon. A few minutes a day goes a long way."));
}
function reviewRun(all, state, draw) {
  const queue = all.filter((c) => c.deck === state.review && due(c));
  if (!queue.length) { state.review = null; return card({ cls: "center" }, h("div.quiz-score", "✓"), h("p", "Deck done for today!"), button("Back to decks", () => draw(), { kind: "" })); }
  const c = queue[0];
  let shown = false;
  const back = h("div.fc-back.hidden", h("p.no-i18n", c.back));
  const grades = h("div.fc-grades.hidden", [["Again", 0], ["Hard", 1], ["Good", 2], ["Easy", 3]].map(([l, g]) =>
    h("button.btn" + (g === 2 ? "" : ".ghost"), { type: "button", onclick: async () => { try { await saveItem("flashcard", c.id, schedule(c, g)); draw(); } catch (e) { fail(e); } } }, l)));
  const reveal = h("button.btn.block", { type: "button", onclick: () => { shown = true; back.classList.remove("hidden"); grades.classList.remove("hidden"); reveal.remove(); } }, "Show answer");
  void shown;
  return h("div.stack",
    h("div.row.between", h("small.muted.no-i18n", state.review), h("small.muted", `${queue.length} left`)),
    card({ cls: "fc-card center" }, h("h2.no-i18n", c.front), back), reveal, grades,
    button("Stop reviewing", () => { state.review = null; draw(); }));
}
function cardSheet(c, deck, draw) {
  sheet(c ? "Edit card" : "New card", (close) => {
    const d = h("input.no-i18n", { value: c?.deck || deck || "", placeholder: "Deck, e.g. Spanish, Biology", maxlength: 60, "aria-label": "Deck" });
    const f = h("textarea.no-i18n", { rows: 2, maxlength: 500, placeholder: "Front: the question or word", "aria-label": "Front" }); f.value = c?.front || "";
    const b = h("textarea.no-i18n", { rows: 3, maxlength: 1000, placeholder: "Back: the answer", "aria-label": "Back" }); b.value = c?.back || "";
    const save = async (more) => {
      if (!d.value.trim() || !f.value.trim() || !b.value.trim()) return toast("Fill in the deck, front and back");
      try {
        const data = { deck: d.value.trim(), front: f.value.trim(), back: b.value.trim() };
        c ? await saveItem("flashcard", c.id, data) : await addItem("flashcard", data);
        if (more) { f.value = ""; b.value = ""; f.focus(); toast("Added"); } else { close(); draw(); }
      } catch (e) { fail(e); }
    };
    return h("div.stack", d, f, b, h("div.row", c ? null : h("button.btn.ghost", { type: "button", onclick: () => save(true) }, "Save & add another"), h("button.btn", { type: "button", onclick: () => save(false) }, "Save")));
  }, { onClose: () => draw() });
}
function deckSheet(d, cs, draw) {
  sheet(d, (close) => h("div.stack",
    klist(cs.map((c) => row({ title: h("span.no-i18n", c.front), sub: h("span.no-i18n", c.back), onclick: () => { close(); cardSheet(c, d, draw); } }))),
    h("button.btn.line", { type: "button", onclick: async () => {
      if (!(await confirmBox(`Delete the deck “${d}” and its ${cs.length} cards?`, { danger: true, ok: "Delete" }))) return;
      for (const c of cs) await removeItem("flashcard", c.id).catch(() => {});
      close(); draw();
    } }, "Delete deck")));
}
async function sampleDeck(draw) {
  const words = [["Terima kasih", "Thank you"], ["Selamat pagi", "Good morning"], ["Apa khabar?", "How are you?"], ["Sedap", "Delicious"], ["Kucing", "Cat"], ["Air", "Water"], ["Rumah", "House"], ["Kawan", "Friend"], ["Cantik", "Beautiful"], ["Jom!", "Let's go!"]];
  try { for (const [f, b] of words) await addItem("flashcard", { deck: "Malay words", front: f, back: b }); draw(); toast("Sample deck added"); } catch (e) { fail(e); }
}

// ── Focus (Pomodoro) ─────────────────────────────────────────────────────────
const SESS = "meowfee.focus.sessions";
function focusPage(state, draw) {
  const today = dayKey();
  let s = {}; try { s = JSON.parse(devicePrefs.getItem(SESS)) || {}; } catch {}
  const n = s[today] || 0;
  const go = (min, label, count) => {
    startTimer(min * 60000, label);
    if (count) { s[today] = n + 1; try { devicePrefs.setItem(SESS, JSON.stringify(s)); } catch {} }
    toast(`${label}: ${min} minutes. It rings when time's up.`); navigate("#/life/calendar/alarms/timer");
  };
  return h("div.stack",
    card({ title: "Focus timer", icon: "focus", cls: "center" },
      h("p", "Study in short, focused bursts: 25 minutes of work, then a 5-minute break. After four, take a longer break."),
      h("div.quiz-score", `${n} 🍅`), h("small.muted", "focus sessions today"),
      h("div.stack", button("Focus 25 min", () => go(25, "Focus", true), { kind: "", block: true }), h("div.row.center", button("Short break 5 min", () => go(5, "Break")), button("Long break 15 min", () => go(15, "Long break"))),
        button("Deep work 50 min", () => go(50, "Deep work", true)))),
    h("small.muted", "Tip: put your phone face down and close other tabs until the timer rings."));
}
