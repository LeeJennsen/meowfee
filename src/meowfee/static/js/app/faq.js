// app/faq — Help & FAQ: every part of Meowfee explained in plain words, by category, with search.
import { h, clear } from "../core.js";
import { store } from "../core.js";

// [category, emoji, [[question, answer, link?]]]. Plain words; no jargon.
export const FAQ = [
  ["Getting started", "🌱", [
    ["What is Meowfee?", "A calm, private app for your everyday life, on your own or with one special person. It brings together chat and calls, plans, health, money, your family tree, rooms to watch together, games, a little pet and more, in one place. There are no ads and your data is never sold."],
    ["Where do I open it?", "Go to app.meowfee.com in any browser. meowfee.com is our website, with a button that takes you to the app.", "https://app.meowfee.com"],
    ["How do I sign up?", "Sign-up is by invite. Ask the person who shared Meowfee with you for the invite code, open app.meowfee.com, tap Sign up and enter the code. We email you a short code to confirm your email address."],
    ["How do I install it like a normal app?", "On Android (Chrome): open app.meowfee.com, tap ⋮ and choose “Install app”. On iPhone or iPad (Safari): tap Share, then “Add to Home Screen”. It then opens full screen with its own icon. If you installed it from meowfee.com before we moved, remove that icon and add it again from app.meowfee.com."],
    ["Can I use it on my own?", "Yes, everything works for one person. Chat becomes your private Notes, the Map shows your own places, games have bots, and every Life tool works the same. You can link a partner later from Settings."],
    ["How do I link with my partner?", "Settings → Partner. One of you taps “Create our space” and shares the 6-letter code; the other taps “I have a code” and types it in. You then share a space: a chat, shared plans and lists, and whatever else each of you chooses to share.", "#/settings/partner"],
    ["Where is everything?", "Open the menu (☰ at the top on phones, the left bar on wide screens). It lists every place: Home, Chat, Friends, Rooms, Community, Pet, Map, Life, Play, Updates and Feedback. The bottom tabs are shortcuts to the ones you use most. The magnifier at the top searches everything."],
    ["Which languages can I use?", "English, Chinese (简体中文) and Bahasa Melayu. Pick one in Settings → Appearance. A few new words may stay in English until they're translated."],
  ]],
  ["Menu & finding things", "🧭", [
    ["How does the menu work?", "Places with more inside (Life, Play, Pet) open and close when you tap their name, and the small arrow does the same. Your open and closed choices are remembered on this device."],
    ["What are the bottom tabs?", "With a partner: Home, Chat, Pet, Map and Life. On your own: Home, Notes, Pet and Life. Everything else is in the menu."],
    ["How do I search?", "Tap the magnifier at the top, or press / (or Ctrl/⌘ + K) on a computer. It finds tools, games and your own entries, like notes, lists and plans."],
    ["How are Life tools grouped?", "With a partner: Our life together, Shared plans & money, Health & body, Journal & mood, Daily helpers, and Learn & enjoy. On your own the first two become Plans & money. You can pin favourites so they sit at the top."],
    ["How do I go back?", "Tap ‹ at the top left, or use your phone's back gesture. Leaving a game always takes you back to Play."],
    ["What does the location button at the top do?", "It's the pin icon. Tap it to start sharing your location, stop, or resume if it's paused. Press and hold it (or right-click on a computer) to open all sharing options: location, battery, activity, last seen, and pause for a while."],
  ]],
  ["Chat", "💬", [
    ["What's the difference between Chat, Friends and Community?", "Chat is you and your partner (or your private Notes on your own). Friends are your one-to-one and group chats with other people. Community is for public posts and stories, separate from your private space."],
    ["What can I send?", "Text, photos and videos (edit them first if you like), camera shots, documents (PDF, Word, Excel, PowerPoint, ZIP, text), voice notes, video notes, doodles, stickers and GIFs, view-once photos, your location, polls, events, checklists and scheduled “send later” messages. Tap 📎 beside the message box for everything."],
    ["How do voice notes work?", "Tap the microphone to record. You can pause and resume, stop to listen back before sending, or delete. Music and app sounds pause while you record so they aren't in your note."],
    ["Can I reply, react, edit or unsend?", "Yes. Press and hold a message (or right-click) to reply, react with an emoji, star it, pin it, copy it, edit it or unsend it for everyone."],
    ["How do disappearing messages work?", "Open the chat, tap ⋮ at the top, then Disappearing messages. Choose 24 hours, 7 days or 90 days. New messages then vanish after that time; tap 🔖 “Keep in chat” on any message to save it. This is the only way messages are deleted automatically."],
    ["What are view-once photos?", "Photos or videos that can be opened one time by the other person, then they're gone. Choose “View once” in the 📎 menu."],
    ["Can friends do everything my partner can?", "Almost. Friend chats have calls, the full 📎 menu, voice notes, replies, reactions, edits and unsend. Group chats have all of that except calls. A few couple-only things (nudges, sharing your screen with your partner, pinned couple messages) stay in partner chat."],
    ["How do I add a friend?", "Open Friends from the menu, search by username, and send a request. Once they accept, you can chat, call, play games and share family trees."],
  ]],
  ["Calls & Rooms", "📞", [
    ["How do I call?", "Open a chat with your partner or a friend and tap the phone (voice) or camera (video) button at the top. In a call you can mute, turn the camera on or off, switch cameras and hang up."],
    ["What is Rooms?", "Rooms are where you watch videos and listen to music together, in sync, with friends or your partner, or on your own. Rooms have voice and camera, a chat and reactions. Watch & listen from before now lives here.", "#/rooms"],
    ["How do I play something in a room?", "Tap the search box in the room and search YouTube right there; tap a result to play it for everyone, or + to add it to the queue. Spotify and SoundCloud tabs appear when they're set up on the server. You can also paste a link."],
    ["How do I leave a room?", "Tap Leave in the room's header. If it's your room, it passes to someone still in it; if nobody else is there, it closes. Leaving your partner room just steps out, it stays ready for next time."],
    ["What is “Our room”?", "A private room for you and your partner. Opening it sends your partner a tap-to-join. Other people can never see or join it."],
    ["Why can't I share my screen from my phone?", "Phone browsers (Safari on iPhone and iPad, Chrome on Android) don't let websites capture the screen yet. The button appears wherever your browser supports it, usually on a computer; on phones it explains this instead."],
  ]],
  ["Map & sharing", "📍", [
    ["What exactly do I share?", "Only what you switch on: location, battery, activity or last seen. Use the pin button at the top: tap to share or stop, press and hold for all the options, including pausing everything for a while."],
    ["How long is my location kept?", "You choose in Settings → Privacy & data: none, or 1 to 90 days (7 days by default). Turning location sharing off deletes your location."],
    ["What is the Map for?", "It shows where you and your partner are (if you both share), your saved places, and directions with stops, avoid tolls/highways/ferries, lane arrows and search along your route.", "#/map"],
  ]],
  ["Family tree", "🌳", [
    ["How do I start my tree?", "Life → Family tree. Tap “Start with me” to add yourself, then add parents, partners, children and siblings from anyone's card. Or import a file.", "#/plans/family"],
    ["How do I mark myself?", "Open your own card and tap “This is me”. Everyone then shows how they're related to you, like “aunt” or “second cousin”, and “Centre on me” appears. Viewers can do this too."],
    ["How do I find someone in a big tree?", "Use the search box at the top: type a Chinese or English name, a place or a note. In the tree, tap a result to open that person's branch with them highlighted. In Everyone, the list filters as you type."],
    ["What is a branch?", "One person with their parents, partners, siblings, children and grandchildren, so a big tree stays readable. Open it from search or “Show their branch” on any card. “Whole tree” goes back."],
    ["How do I move around the tree?", "Drag to move, pinch or scroll to zoom, and use the buttons in the corner: + and − to zoom, ⤢ to show everyone, ◎ to centre on you. Generation buttons jump to a generation. Fold any branch from a person's card or the small toggle; a badge shows how many are hidden."],
    ["Blood relative or married in?", "When you add or edit someone, choose whether they're a child of a person or couple, or married into the family. Married-in relatives sit beside their partner and get labels like “daughter-in-law”."],
    ["What can I keep for each person?", "Name, photo, dates (exact or approximate like “<1910” or “c. 1950”), Living / Deceased / Unknown, place, phone (with call and WhatsApp), an About section for their story, voice recordings, videos, and a link to them in your friends list."],
    ["How do I share my tree?", "Open the tree's menu, then Share. Invite friends and pick a role: Admin (manage people and roles), Can edit (add and change people) or View only (see everything, change nothing). Your partner is a member too, and an admin chooses their role. Nobody can give a role higher than their own."],
    ["What can a viewer see?", "Everything: every card, photos, About, phone, dates, relationships, recordings, videos and history. They just can't change anything."],
    ["What if someone deletes things?", "Removed people go to the Trash, and anyone who can edit can restore them. Every change is in History and can be undone. Only an admin emptying the Trash deletes for good. Anyone, even a viewer, can also keep their own copy of a tree."],
    ["How do I merge two trees?", "If you're an admin of a tree, choose “Merge another tree”. Meowfee matches people who appear in both (by name and birth year), lets you review the matches, then joins them. The other tree stays untouched, and the merge can be undone from History."],
    ["What happens if relatives marry each other?", "Each person is drawn once. The marriage is shown as a curved dashed line across the tree, and their card shows every relationship, like “wife · also second cousin”."],
    ["Which files can I import?", "Word (.docx) family lists, GEDCOM (.ged, used by most family tree apps) and Meowfee JSON files. Every import shows a preview first: untick anyone you don't want, fix anyone marked “unsure”, then confirm. People already in your tree aren't added twice."],
    ["How should my file be laid out?", "Open Import and tap “File format”: it shows the JSON structure with an example, the GEDCOM parts we read, and the Word layout we understand (a name line, then lines like “Dob: <1910”, “Gender: male”, “Spouse: …”, “Children: 3”, with children listed under their parents). “Copy instructions for an AI” gives you a ready prompt so any AI assistant can write a file that imports cleanly. “Download template” gives an example file."],
    ["How do I export or back up?", "Tree menu → Export: GEDCOM (opens in other family tree apps) or JSON (a full backup with phones and notes). A JSON backup can be restored as a new tree."],
    ["Can I change the colours?", "Yes: Colours lets you colour people by gender, generation, family branch or living status, in pastel, warm or high-contrast palettes. You can also pick the background, including dark. Your choice is saved to your account."],
  ]],
  ["Health & Calm", "💗", [
    ["Where do I track my health?", "Under Health & body: Health (medicines and symptoms), Food, Exercise, Sleep, Water, Weight, Body plan and Period.", "#/wellbeing"],
    ["What is the Body plan?", "Set a goal (lose, keep or gain weight) with your height, weight, schedule, sleep and food preferences. It suggests calories, water, sleep and exercise, and can apply them to Food, Water and Sleep. It won't suggest weight loss if you're already underweight.", "#/wellbeing/plan"],
    ["How does period tracking work?", "Log your period, flow, symptoms, moods, temperature and tests. Meowfee predicts your next period and fertile window and flags irregular cycles.", "#/wellbeing/period"],
    ["What does my partner see if I share my period?", "Your full calendar and logs, read-only, with irregularity alerts, so they can understand and support you. They can never change anything. Intimacy logs are never shared. Turn sharing on or off any time in Period settings."],
    ["What is Calm?", "Help for anxiety, panic attacks, stress, low mood and sleep worries. It has a panic button with guided breathing and 5-4-3-2-1 grounding, muscle relaxation, a worry journal (situation, thought, evidence, kinder thought), mood and anxiety check-ins with trends, short guides, and helplines. Your Calm entries are always private.", "#/wellbeing/calm"],
    ["I'm having a panic attack right now.", "Open Life → Calm and tap the big panic button. Breathe in for 4, hold for 4, out for 6, following the circle. If you're in danger, call your local emergency number (999 in Malaysia), or Befrienders KL on 03-7627 2929. Calm isn't a replacement for professional help.", "#/wellbeing/calm"],
  ]],
  ["Finance", "💰", [
    ["Where do I track my finances?", "Finance (in the menu): spending, budgets, accounts, goals, pay and tax, investments and calculators. Amounts stay on Meowfee's server.", "#/finance"],
    ["Which banks and e-wallets are there?", "Hundreds, grouped by country: Malaysia, Indonesia, Singapore, Thailand, the Philippines, Vietnam and more, plus PayPal, Wise and Revolut. Search by name (like GXBank, Touch 'n Go, DANA, BPR Dana Nusantara or GCash). Not there? Choose Other and type its name."],
    ["Where do I track subscriptions?", "Finance → Bills & subscriptions. Add each subscription (Netflix, Spotify, iCloud, phone plans, insurance…) with its price and how often it repeats. You see what's due next and your monthly total, and Fees & charges points out forgotten subscriptions and free trials that roll into paid ones.", "#/finance/bills"],
    ["Can payments be added automatically?", "Yes. Finance can read bank and e-wallet alerts you forward or that arrive on your phone, and add them as entries. Chats are never read."],
    ["Can I scan receipts or import statements?", "Yes. Scan a receipt or import a bank statement; you review the entries before they're saved. The files themselves aren't kept."],
  ]],
  ["More Life tools", "🗓️", [
    ["Calendar, Countdowns and reminders?", "Calendar holds your plans, including repeating ones; give a plan “Remind me” to get a notification. Countdowns count the days to a date you're looking forward to. Dates from memos, lists, goals and letters also show under “Reminders & due dates”.", "#/plans/calendar"],
    ["Diary, Memos and Letters?", "Diary is for longer daily entries, private or shared. Memos are quick sticky notes. Letters open on a date you choose, like a time capsule.", "#/plans/notes/diary"],
    ["Lists and the Wishlist?", "Lists cover shopping (with quantities and prices you can add to Finance), to-dos with due dates, bucket lists and packing. The Wishlist keeps gift ideas for each other.", "#/plans/lists"],
    ["Photos, Story and Voice memos?", "Photos is your album, with favourites, a slideshow and “on this day”. Story is your timeline of moments and milestones. Voice memos records anything you like, privately.", "#/plans/memories/photos"],
    ["Moods, Habits and Insights?", "Moods is a quick daily check-in with charts. Habits builds streaks. Insights turns your moods, sleep, exercise, spending and more into simple charts.", "#/wellbeing/insights"],
    ["What is the Calculator?", "Basic and Scientific calculators, plus Solve, which shows step-by-step working for equations (linear, quadratic, simultaneous), percentages and discounts, simple and compound interest, loan repayments, unit conversions, BMI, areas and volumes, and fractions.", "#/play/calc"],
    ["What are the daily helpers?", "Weather, News for your country, Outfit (what to wear), Clock & alarms (alarms, world clock, stopwatch and timers) and the Media tool (download or convert files; files are removed about an hour later).", "#/tools"],
    ["Books, music, films and learning?", "“Books, music & films” has free books, audiobooks, films, music and radio. “Learn” has free courses and quizzes. Fun facts has a fact of the day, facts by topic and what happened on any day in history.", "#/play/library"],
    ["Why did my audiobook stop when I played a video?", "Only one thing plays at a time: starting a film, audiobook, radio, video or song pauses whatever was playing before. Background music and pet sounds also stay quiet while something plays."],
    ["Can I leave while something uploads?", "Yes. Uploads and imports show a progress card at the top and keep going while you move around the app. Tap × on the card to hide it; the upload carries on. Closing the app stops it."],
  ]],
  ["Pet & games", "🐾", [
    ["What is the pet?", "A little companion you choose and look after: eight animals, with coats, accessories and outfits. Feed it, play, bathe it, decorate its room and visit your partner's pet.", "#/pet"],
    ["What is Talking Meowfee?", "Your pet repeats what you say in a voice that suits its animal. It shows the pet you chose, with its name, and updates when you change your pet.", "#/pet/talk"],
    ["Which games are there?", "22 games: Board (chess, checkers, reversi, five in a row, dots and boxes, congkak, tic-tac-toe, Connect Four, ludo, snakes and ladders, sea battle), Word (word scramble, guess my word, trivia), Puzzle (sudoku, 2048, minesweeper, memory match) and Party & quick (rock paper scissors, would you rather, talk cards, draw together).", "#/play"],
    ["Who can I play with?", "Every two-player game can be played against a bot (easy, medium or hard), on one phone passing it between you, with your partner, or with any friend. Your friend gets a tap-to-join wherever they are in the app."],
    ["Do bots really get harder?", "Yes. Hard tic-tac-toe never loses, Connect Four looks up to 7 moves ahead, hard rock paper scissors learns your patterns, and chess thinks for about a second per move."],
  ]],
  ["Look & feel", "🎨", [
    ["How do I change the look?", "Settings → Appearance: theme colours, light or dark mode, icon style (Line, Soft colour or Classic emoji), fonts, text size and your own background photo. Changes apply everywhere straight away.", "#/settings/look"],
    ["What do button effects mean?", "Buttons react to what they do: opening a screen sends a soft ripple across it, saving shows a green tick, deleting shakes, closing shrinks, and toggles bounce. Turn effects off in Settings if you prefer stillness; they're also off when your phone asks for reduced motion."],
    ["What are the holiday themes?", "Meowfee dresses up for Christmas, Chinese New Year, Raya, Deepavali and more. You can turn them off in Settings."],
  ]],
  ["Privacy & account", "🔒", [
    ["Who can see my data?", "Only you, and your partner or friends for things you choose to share. Meowfee has no ads and never sells data."],
    ["Is my data ever deleted?", "No, not unless you choose to: deleting something, setting messages to disappear, keeping location history for a set time, or deleting your account. Even if Meowfee ever closed, your data would stay downloadable until you asked us to delete it."],
    ["How do I download my data?", "Settings → Privacy & data lets you download a copy of everything, or delete your account.", "#/settings/privacy"],
    ["How do I lock the app?", "Settings → Sign-in & security: set an app lock, change your password, see your devices, or add Google or Microsoft sign-in.", "#/settings/account"],
    ["I forgot my password.", "Tap “Forgot password” on the sign-in screen. We email you a code to set a new one."],
    ["Will Meowfee email me?", "Only a few times: a welcome, a few tips in your first days, and a “we miss you” note if you've been away for a while. Every email has an unsubscribe link, and you can switch them off in Settings."],
  ]],
  ["Help & feedback", "💌", [
    ["How do I report a problem or suggest something?", "Open Feedback from the menu, choose Bug, Idea or Question, and describe it. The screen you came from is attached automatically so we can find the problem. Follow your ticket and our replies there.", "#/feedback"],
    ["Where can I see what's new?", "Updates in the menu lists new features, changes and fixes. A number shows when there's something you haven't read.", "#/updates"],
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
