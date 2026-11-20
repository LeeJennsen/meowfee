// app/faq — Help & FAQ: every part of Meowfee explained in plain words, by category, with search.
import { h, clear } from "../core.js";
import { store } from "../core.js";

// [category, emoji, [[question, answer, link?]]]. Plain words; no jargon.
export const FAQ = [
  ["Getting started", "🌱", [
    ["What is Meowfee?", "A private app you host yourself, for one person or two. Share where you are, plan your life, track health and money, chat, call, watch together and play games. Everything stays on your own server."],
    ["How do I use it on my own?", "Just use it. Chat becomes your private notes, the Map shows your places, and the Life tools work the same. You can link someone later from Settings."],
    ["How do I link with my partner?", "One of you taps “Create our space” and shares the 6-letter code. The other taps “I have a code”. Both of you can then see shared things.", "#/settings"],
    ["How do I install it like a normal app?", "Open Meowfee in your phone's browser and choose “Add to Home screen” (or “Install app”). It then opens full screen."],
    ["Where is everything?", "The menu (☰ on phones, the left bar on wide screens) lists every place. Tap a place to open it. Tap the search icon at the top to find anything by name."],
  ]],
  ["Menu & finding things", "🧭", [
    ["How does the menu work?", "Places with more inside (Life, Play, Pet) open and close when you tap their name, and take you to their overview. The small arrow does the same. Your choice is remembered on this device."],
    ["What are the bottom tabs?", "Shortcuts to the places you use most. With a partner: Home, Chat, Pet, Map and Life. On your own: Home, Notes, Pet and Life (My places and Play are in the menu). Everything else is in the menu."],
    ["How do I search?", "Tap the magnifier at the top, or press / (or Ctrl/⌘ + K) on a computer. It searches tools, games and your own entries."],
    ["Where did the tools go?", "Life groups its tools by purpose: Our life together, Shared plans & money, Health & body, Journal & mood, Daily helpers, Learn & enjoy. On your own the first two become Plans & money and Memories. Use the search box in Life to find one by name.", "#/life"],
  ]],
  ["Chat, friends & calls", "💬", [
    ["What's the difference between Chat, Friends and Community?", "Chat is you and your partner (or your private notes when you're on your own). Friends are one-to-one chats with other people. Community is for public posts and group rooms.", "#/chat"],
    ["Can I send photos, voice notes and stickers?", "Yes. Use the buttons beside the message box. Photos can be edited before sending, and “view once” photos vanish after being opened."],
    ["How do calls work?", "Open a chat and tap the phone or camera icon. Calls go directly between your devices where possible."],
    ["What is Rooms?", "Rooms let you watch videos and listen to music together in sync, with friends or your partner (or on your own), with voice, camera, chat and reactions. Search YouTube (and Spotify or SoundCloud, if your server has them set up) right inside the room, or paste a link.", "#/rooms"],
    ["How do I leave a room?", "Tap Leave at the top of the room. If it's your room, someone else in it takes it over; if nobody else is in it, it closes. Leaving your partner room just steps out of it: it's still there for the two of you.", "#/rooms"],
    ["Why can't I share my screen from my phone?", "Screen sharing needs the browser's screen-capture feature, which phone browsers (Safari on iPhone and iPad, Chrome on Android) don't offer to websites yet. The Share screen button appears wherever your browser supports it, usually on a computer. On a phone you can still watch someone else's share.", "#/rooms"],
  ]],
  ["Map & sharing", "📍", [
    ["What exactly do I share?", "Only what you switch on: location, battery, activity or last seen. Tap the pill at the top (“Sharing…”) to change it or pause everything for a while."],
    ["What is the Map for?", "It shows where you and your partner are, and (on your own) your saved places, with directions.", "#/map"],
  ]],
  ["Life tools", "🗓️", [
    ["Calendar vs Countdowns vs Reminders?", "Calendar holds your plans, including repeating ones. Countdowns count the days to one date you're looking forward to. Reminders aren't a separate tool: give a plan “Remind me” (at the time, 15 min up to 1 week before) and a notification arrives even with the app closed, for both of you if the plan is for both. Dates set elsewhere (memos with a date, list items due, goal deadlines, letters that unlock) show in Calendar under “Reminders & due dates”, next to your countdowns.", "#/life/calendar"],
    ["Where do I track money?", "Life → Money: spending, budgets, accounts, goals, pay & tax, investments and calculators. Money amounts are kept on your server only.", "#/life/budget"],
    ["Where do I track my health?", "Under Health & body: Health (medicine and symptoms), Food, Exercise, Sleep, Water, Weight and Period (shown only if you track a cycle or your partner shares theirs).", "#/life"],
    ["Diary, Memos, Letters: which one?", "Diary is for longer daily entries (private or shared). Memos are quick sticky notes. Letters are notes that open on a date you choose.", "#/life/diary"],
    ["What are Lists and the Wishlist for?", "Lists are for shopping (with quantities and prices you can add to Money), to-dos with due dates, bucket lists, packing and more. Ticking a bucket-list item offers to add it to your story. The Wishlist holds things you'd love; on your partner's you can quietly reserve a gift, and they never see it.", "#/life/lists"],
    ["Photos, Story and Family tree?", "Photos is your album: albums, favourites, a slideshow and “on this day”. Story is your timeline of moments and milestones (Our story as a couple, My story on your own). Family tree lists your relatives with photos and dates, shown as a tree or a list.", "#/life/story"],
    ["What are Moods and Voice memos?", "Moods is a quick daily check-in (also on Home) with charts of how you've been feeling and what affects it. Voice memos records anything you like; recordings are private to you and saved to your account.", "#/life/moods"],
    ["What is Fun facts?", "A fact of the day, hundreds of facts by topic, what happened on any day in history and random discoveries. Save the ones you like.", "#/life/facts"],
    ["What are Habits and Insights?", "Habits builds streaks one day at a time. Insights turns your moods, sleep, exercise, spending and more into simple charts.", "#/life/habits"],
    ["How do I pin tools?", "In Life, pin the ones you use most so they sit at the top. Pins are saved on this device.", "#/life"],
    ["What do the daily helpers do?", "Weather, News, Outfit (what to wear), Clock & alarms (alarms, world clock, timers) and Media converter (download or convert audio and video from a link).", "#/life"],
    ["Where are books, music and courses?", "“Books, music & films” has free books, audiobooks, films, music and radio. “Learn” has free courses, quizzes and flashcards.", "#/life"],
    ["Can I leave the screen while something uploads?", "Yes. Uploads and imports (photos, media files, bank statements, post and chat attachments) show their progress in a card at the top of the screen and keep going while you move around the app. Tap × to hide the card; the upload carries on. Closing the app or tab stops it, so Meowfee asks first."],
  ]],
  ["Pet & games", "🐾", [
    ["What is the pet?", "A little companion you look after. It reacts to how you're doing and has its own area with games and care.", "#/pet"],
    ["What games are there?", "Play any time: Memory match, Would you rather and Talk cards. Live with someone you've linked with: Tic-tac-toe, Connect Four, Draw together, Rock paper scissors and Guess my word.", "#/play"],
    ["Which games need two people?", "The live ones, played with someone you've linked with, each on their own phone. On your own they're marked “For two” and show how to invite someone. Everything else can be played any time."],
  ]],
  ["Look & feel", "🎨", [
    ["How do I change the look?", "Settings → Appearance: theme, dark mode, icon style, fonts and your own background photo.", "#/settings"],
    ["Can I use another language?", "Yes, pick one in Settings. Some newer words may stay in English until translated."],
    ["What are the holiday themes?", "Meowfee dresses up for Christmas, Chinese New Year, Raya, Deepavali and more. You can turn it off in Settings."],
  ]],
  ["Privacy & account", "🔒", [
    ["Who can see my data?", "Only you, and your partner for things you choose to share. Everything is stored on the server you host."],
    ["How do I lock the app?", "Settings → Sign-in & security lets you set a lock, change your password or add Google/Microsoft sign-in.", "#/settings"],
    ["I forgot my password.", "Use “Forgot password” on the sign-in screen. It sends a reset link to your email."],
  ]],
  ["Help & feedback", "💌", [
    ["How do I report a problem or suggest something?", "Open Feedback from the menu, choose Bug, Idea or Question, and describe it. You can follow your ticket there.", "#/feedback"],
    ["Where can I see what's new?", "Updates in the menu lists new features and fixes. A number shows when there's something you haven't read.", "#/updates"],
  ]],
];

export const faqRoutes = { faq: { title: () => "Help & FAQ", render: renderFaq } };

/** Entries matching a search text (all words must appear in the question, answer or category). */
export function filterFaq(q) {
  const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return FAQ;
  return FAQ.map(([c, e, qs]) => [c, e, qs.filter(([a, b]) => { const t = `${c} ${a} ${b}`.toLowerCase(); return words.every((w) => t.includes(w)); })]).filter(([, , qs]) => qs.length);
}

function renderFaq(view) {
  const out = h("div.faq-list");
  const find = h("input", { type: "search", placeholder: "Search the help…", "aria-label": "Search the help", oninput: () => draw() });
  const draw = () => {
    const rows = filterFaq(find.value);
    const searching = !!find.value.trim();
    clear(out).append(...(rows.length ? rows.map(([c, e, qs]) => h("section.card.faq-cat",
      h("h3", `${e} ${c}`),
      qs.map(([a, b, link]) => h("details.faq-q", { open: searching },
        h("summary", a),
        h("p", b),
        link ? h("a.faq-go", { href: link }, "Open it →") : null)))) : [h("p.muted.center", "Nothing matches. Try other words, or ask us in Feedback.")]));
  };
  draw();
  view.append(
    h("div.card", h("p.muted", store.partner ? "Everything Meowfee can do, in plain words." : "Everything Meowfee can do, in plain words. Works the same on your own."), find),
    out,
    h("div.card.center", h("p", "Can't find your answer?"), h("a.btn", { href: "#/feedback" }, "Ask in Feedback")));
}
