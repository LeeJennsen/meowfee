# Meowfee 🐾☕

Meowfee is a private app you host yourself: for one person, or two people together. You can
share where you are and how you're doing, plan your life, track health and money, chat, call,
watch together and play games.
Everything stays on your own server. (It was called voi before; settings named `VOI_*`, old
sign-in cookies and saved settings from then still work and are upgraded automatically.) You install it on both phones from the browser, and it
then works like a normal app.

## Run it

### Option A — Docker (recommended: PostgreSQL + Redis + automatic HTTPS)

```bash
cp .env.example .env        # set POSTGRES_PASSWORD; MEOWFEE_DOMAIN = your LAN IP or domain
make up                     # = docker compose up -d --build
```

Open `https://<MEOWFEE_DOMAIN>` on both phones. For home use the certificate is Caddy's own, so
accept the one-time warning. If you set a real domain and an email in `CADDY_TLS`, you get a free
Let's Encrypt certificate instead.

| Command | What it does |
|---|---|
| `make logs` | Follow the app logs |
| `make scale n=3` | Run 3 app instances behind Caddy (they share Redis + Postgres) |
| `make down` | Stop everything (data stays in Docker volumes) |

### Option B — straight on this computer (SQLite, no Docker)

```bash
./run.sh                    # HTTPS with a self-made certificate, prints the address
```

### Option C — a small cloud server (1 GB RAM)

`compose.small.yaml` runs one app instance and Caddy, with SQLite or a managed PostgreSQL
(`MEOWFEE_DATABASE_URL`). The server can update itself: a timer pulls `master` once CI has
passed, rebuilds, and rolls back if the new version isn't healthy. See
[deploy/README.md](deploy/README.md).

### Android app

`android/` is a [Capacitor](https://capacitorjs.com) app (`com.meowfee.app`) with the web app in
`src/meowfee/static` packaged inside: no bundler, no build step, the same files the server serves.
In the app, `/api`, `/media` and the live socket go to `CONFIG.backend` in `static/js/core/native.js`
(keep it equal to `plugins.Meowfee.backend` in `capacitor.config.json`) with a `SameSite=None` session
cookie; the server allows the app's WebView origins (`MEOWFEE_NATIVE_ORIGINS`) through CORS.

Web changes reach phones without a new release: on start the app asks `GET /api/app-bundle`, downloads
the new `static/` as a zip (`/api/app-bundle/download.zip`) in the background and uses it from the next
start (`@capgo/capacitor-updater`, self-hosted). Release a new app when the native side changes; set
`MEOWFEE_MIN_NATIVE_VERSION` (and `MEOWFEE_NATIVE_DOWNLOAD_URL`) on the server and older apps ask
people to update.

The GitHub Action **Android app** builds a signed `.apk` (install directly) and `.aab` (Google Play):

1. Add the repo secrets `MEOWFEE_KEYSTORE_BASE64` (base64 of a PKCS#12 keystore, alias `meowfee`) and
   `MEOWFEE_KEYSTORE_PASSWORD`. Keep the keystore safe: updates must be signed with the same key.
2. Push a tag (`git tag v1.20 && git push --tags`) or run the workflow by hand.
3. `https://<meowfee>/.well-known/assetlinks.json` vouches for the app (`MEOWFEE_ANDROID_PACKAGE`,
   `MEOWFEE_ANDROID_CERT_SHA256`; the defaults are this app and its key), so meowfee links open in it.

Locally (needs Node and the Android SDK): `npm install && npx cap sync android && npx cap open android`.

### Who can sign up

`MEOWFEE_REGISTRATION=open` (default), `code` (sign-up needs `MEOWFEE_REGISTRATION_CODE`) or `closed`.
Use `code` or `closed` whenever meowfee can be reached from the internet.

### Sign in with Google or Microsoft (optional)

People can always sign in with their email, phone number or username plus a password.
To add "Continue with Google / Microsoft", set `MEOWFEE_PUBLIC_URL` (meowfee's public https address) and:

- **Google:** in Google Cloud Console → APIs & Services → Credentials, create an *OAuth client ID*
  (Web application) with the redirect URI `<MEOWFEE_PUBLIC_URL>/api/oauth/google/callback`. Set
  `MEOWFEE_GOOGLE_CLIENT_ID` and `MEOWFEE_GOOGLE_CLIENT_SECRET`.
- **Microsoft:** in Microsoft Entra → App registrations, register an app for "any organisational
  directory and personal Microsoft accounts" with the Web redirect URI
  `<MEOWFEE_PUBLIC_URL>/api/oauth/microsoft/callback`, then add a client secret. Set
  `MEOWFEE_MICROSOFT_CLIENT_ID` and `MEOWFEE_MICROSOFT_CLIENT_SECRET`.

The buttons appear on the sign-in screen and under Settings → Sign-in & security once configured.
Phone numbers sign in with a password; one-time SMS codes would need an SMS provider.

### First steps

1. Each of you creates an account.
2. One of you taps **Create our space** and shares the 6-letter code. The other taps **I have a code**.
3. Add it to your home screen: in Chrome tap ⋮ → *Install app*; in Safari tap Share → *Add to Home Screen*.

## Features

| Area | Features |
|---|---|
| **Home** | Days-together counter (tap for your story), "What's new" from your partner, partner card (online/last seen, battery, status, place, distance, mini map), nudges, your status, daily mood check-in, question of the day, upcoming plans, today at a glance. Every section can be hidden in Settings |
| **Our story** | Days together in years/months/days, upcoming milestones (day 100, 500, 1,000, anniversaries) you can add to the calendar, and a timeline of the moments you add, with photos |
| **Insights** | You and your partner side by side over a week, month, 3 months or a year: mood, sleep, activity, water, calories, spending, messages; mood heatmap; all-time totals; CSV download for any tracker |
| **Search & activity** | One search box (or press `/`) across plans, notes, letters, lists and messages; a bell with what your partner added or changed, live |
| **Sharing (opt-in)** | Location, battery, activity, online/last seen, each with its own switch; *pause everything*; location history kept 0–90 days; turning location off deletes it |
| **Chat & calls** | WhatsApp/Messenger/Telegram-style: ✓ sent, ✓✓ delivered, blue read ticks (read receipts can be turned off, both ways), message info; replies with jump-to-message, swipe to reply, any-emoji reactions with customisable quick reactions, edit for 15 min, delete for me / for everyone (48 h), star, up to 3 pins (24 h / 7 d / 30 d), “remind me” about a message, multi-select (star, copy, delete, save), save to Memos; *bold* _italic_ ~strike~ `code` \|\|spoiler\|\|, quotes and lists; link previews (server-side, SSRF-guarded); **stickers** (4 built-in original packs, text stickers in 8 styles, your own stickers made from photos, a shared sticker & GIF collection), **GIFs** (search via KLIPY or GIPHY through the server, or from your phone), **message effects** (confetti, hearts, fireworks, balloons, snow, kisses, stars, petals; also from words like “happy birthday”), animated big emoji; voice notes with waveform, pause/resume, review before sending, 1×/1.5×/2× speed, auto-play next and “listened”; round video notes; photo albums, HD photos, a doodle & photo editor (draw, text, stickers, crop, rotate); videos and documents (type-checked, up to 25 MB); view once; polls; **events** with RSVP and add-to-calendar (.ics); shared **checklists**; location; nudges; quick replies (type `/`); dictation; disappearing messages (24 h / 7 d / 90 d) with keep-in-chat; send later; drafts; offline outbox with safe retries; in-chat search with ▲▼, highlights, sender/type filters and go-to-date; unread divider and jump-to-latest; typing and recording indicators; media / GIF / docs / links / voice / events / lists / starred / pinned gallery; chat themes, wallpapers (or your own photo, with dimming), text size, enter-to-send; chat insights (who texts more, streaks, busiest hours, favourite emoji); export to .txt or .zip with media; push notifications when the app is closed (Web Push, optional previews); voice & video calls (WebRTC) with call history |
| **Community** | Optional and separate from the couple space (nothing from it is ever shown). Profiles with their own photo and bio; find people by name or exact username (you can hide from name search); friend requests, follows (private accounts approve followers), people you may know; a feed of posts from friends and who you follow, with up to 10 photos or videos, #hashtags and @mentions, each post visible to everyone, followers or friends; likes, comments with replies, reposts and quotes, sharing a post into a chat; stories for 24 hours with who watched; Explore with popular and new public posts and search; one-to-one and group chats with message requests from strangers, text, photos, videos, voice notes, replies, reactions, editing (15 min), unsend, read receipts and typing; notifications in the app, live and as push; block (hides you from each other everywhere), report anything, and an admin Reports page to remove content and suspend accounts; leaving deletes everything you shared there. Follows your theme, colours, light/dark, look, icon style and language |
| **Map** | Both of you live, today's trail, directions, saved places with arrive/leave alerts |
| **Money** | 13 sections reached from a grid (no sideways scrolling). **Official rules as data**: every tax band, contribution rate, wage ceiling and relief limit is a dated, sourced rule set (Malaysia YA2026 law + YA2027 Budget proposal, Singapore 2026, Indonesia 2026) that you can view and override in Settings, then reset to official. **Multi-country pay & tax** for each partner separately: Malaysia (EPF incl. foreign workers, SOCSO, EIS, LINDUNG 24 Jam, PCB with or without TP1, all YA2026 LHDN reliefs with shared limits and eligibility), Singapore (CPF 2026 rates & ceilings, IRAS scale, tax set-aside), Indonesia (BPJS incl. the March 2026 JP cap, PPh 21 with PTKP), or your own country's rules; **cross-border pay**: live in one country, work for a local company or one abroad (remote), and be paid in any currency: pay is converted to the tax country's currency at today's rate or a fixed rate you set, a foreign employer takes no local contributions or tax (meowfee sets the tax aside), and the payslip shows both currencies; pay history across countries. **Multi-currency** accounts, transactions, goals and investments with live ECB rates (or your own), totals in a household base currency. **Investments** tracked the way each one works: units × price for shares, ETFs, unit trusts, gold and crypto; or just its value for fixed deposits, EPF/CPF/ASB, broker, fund-manager and robo accounts and property (money in, money out, statement value, interest/dividend rate growing it, maturity, monthly contributions, EPF/CPF taken straight from Pay & tax). Money moved in or out can come from or go to an account, so bank balances, net worth, Plan, Overview, Transactions and Reports all move with it. Gains, money-weighted return, fund fees and projections. **Goals** with templates, linked accounts/investments and projections. **Fees & taxes**: fees paid, hidden FX and fund fees, yearly fee load, per-country hidden-fee checklist. **Debts**: loans and cards from their terms (reducing balance / legacy flat-rate Rule of 78), DSR, early settlement, minimum-payment cost, payoff strategy. **12 calculators**: compound growth, savings goal, loan/mortgage, old flat-rate loan → EIR, car loan (EIR, BNM caps), home buying costs (MY/SG/ID stamp duties), car cost of ownership, retirement & FIRE, debt payoff, fee impact, inflation, currency, job offers across countries. **Things you own**: home, car, motorbike, land, jewellery, gadgets: what you paid, a valuation when you have one, and a yearly appreciation or depreciation (defaults: home +3%, land +4%, car −15%, gadgets −25%) so their value moves over time; link one to its loan to see equity and loan-to-value (with a negative-equity warning); all counted in net worth, Who has what and Reports, and shareable like everything else. **Yours, ours, theirs**: every account, debt, investment and goal is 🔒 just yours, 👀 yours but visible to your partner, or 💞 shared (joint, either of you can update it); a “Whose money” switch (Everything · Mine · Ours · partner's) drives every section, Overview compares You / Ours / partner / Together, spending counts each person's real share (50/50, paid-for-partner), and records on shared accounts are always visible to both so balances match on both phones. **Everything connected**: Accounts is one hub for cash, investments and debts; a missing exchange rate is flagged on every page instead of counting as 0; Reports shows net worth over time, saved & invested, debt paid down, investing per month, goals and spending, recalculated on every change. **Bills & income** in separate lists grouped by whose they are (yours, your partner's, shared 50/50), with who carries how much; income can be recorded for your partner into their own account. **Paydays that move**: income can be set to “ask me first”, so on payday meowfee asks whether it arrived; record it on the day and amount it really came (early or late, the schedule stays on the payday), or tap “not yet” to wait until a date you pick, for automatic income too. **Auto-transfers**: on every payday (or on a set date), move a fixed amount or a percentage of the pay to another account, such as a joint account for the children's education, the home-loan account or savings. They post together with the salary, exactly once, show in Transactions as “🔁 Auto-transfer on Salary payday” (from → to, goal), count towards a goal (each goal lists the auto-transfers feeding it, uses them in its projection and has a history), and pay a loan down when sent to it. Any transaction's repeat can be changed or stopped when editing it. **Money coach**: *safe to spend* per day until your next payday (bills, set-asides and pay that's still to come all counted), with “can I afford it?”; a 60-day *cash-flow* forecast for every account that warns before one dips below zero; *envelopes* (give every ringgit a job: ready to assign, roll-over, cover overspending, age of money); a *tax-relief tracker* that tags spending against LHDN reliefs and works out the exact tax saved; a *weekly check-in* (in the app and as a Sunday notification: spending vs last week, budgets near their limit, unusual charges, price rises, possible double charges, bills due); a monthly *money date* for the two of you; a shared *money garden* with streaks and badges; *quick add* in plain words (“grab 12.50”, “lunch 18 shared yesterday”, “reload tng 50 from maybank”); and *receipt scanning* on your own server (Tesseract, English + Malay). **Statement import**: drop in a bank or e-wallet statement (Maybank2u, Ryt, Touch 'n Go or any bank; CSV, Excel or PDF) and meowfee reads the columns (English or Malay headings, debit/credit, DR/CR, signs, or the running balance), suggests a type and category for each line (common Malaysian merchants, transfers between your own accounts, and rules it learns from you), links lines you already typed in instead of adding them twice, never imports the same line twice, and checks the account against the statement's closing balance. **Live markets**: a board of live currencies against your base (with a converter), stock indices (KLCI, STI, JCI, S&P 500, Nasdaq…), gold per gram, oil and crypto, with sparklines, open/closed status, filters and sorting; search any stock, ETF, fund or coin, watch it, open a chart (1 day to 5 years) and set price alerts that notify your phone even with the app closed. Investments with a ticker update their price live, so net worth, goals and reports move with the market; exchange rates everywhere are live market rates (ECB as fallback). **Tax rules** are checked against a rules file you control: meowfee shows what would change and applies nothing until you tap Apply. Plus budgets, plans and CSV export of transactions, bills, accounts, investments and goals |
| **Life** | Searchable tool grid with pins and a live line per tool ("1,240 kcal today"); undo after every delete. Calendar · Budget (50/50 splits, who owes who) · **Body plan** (one goal for food, exercise, water, weight and sleep: calorie, protein, water and sleep targets from your body, goal and date, a safe pace, workouts fitted into your free time around work and bedtime, meal timing and diet-aware ideas, and a weekly check-in that reads what you logged and says what to change; apply it to Food, Water and Sleep in one tap; your routine stays private) · Food & calories · Exercise (live timer) · Sleep · Water · Weight · Diary · Memos · Lists · Photo album · Moods · Countdowns · "Open when…" letters · Habits · Wishlists |
| **Play** | Tic-tac-toe & Connect Four live against each other, draw together, memory match, would-you-rather, talk cards |
| **Settings** | Effects: 3D on / lighter / off (3D page and sheet transitions, 3D particles, a real 3D pet you can spin) and glow off / soft / neon, all in your theme's colours; themes × light/dark, profile & goals, currency, notifications, PIN app lock, signed-in devices (sign out one or all others; a new password signs out the rest), Home layout, export my data, unpair, delete account |

## Architecture

```
Phone (PWA) ──HTTPS/WSS──▶ Caddy ──▶ app × N (FastAPI) ──▶ PostgreSQL   (all data)
                                         │            └──▶ media volume (photos)
                                         └───────────────▶ Redis        (live events, presence, rate limits)
```

```
src/meowfee/
  config.py           settings from MEOWFEE_* environment variables / .env
  app.py              app factory: wiring, middleware (request ids, security headers, CSP), errors
  cli.py              `meowfee serve`, `meowfee migrate`
  db/                 SQLAlchemy 2 models + async engine; migrations/ holds Alembic versions
  schemas/            request bodies and per-tracker validation (Pydantic)
  services/           business logic — no HTTP in here, easy to test and reuse
  api/routes/         thin HTTP/WebSocket handlers that call services
  realtime/hub.py     WebSocket delivery + presence; in-memory or Redis pub/sub
  core/               security (scrypt, hashed session tokens), rate limiting, logging, errors
  storage.py          media storage interface (local disk; swap for S3 by implementing 3 methods)
  static/             the web app — plain ES modules, no build step
    js/core/ js/app/ js/life/   one small module per concern / screen / tracker
```

**Design choices:**

- **Data model:** accounts, couples, sessions, messages, locations and media are proper tables,
  with foreign keys, `ON DELETE CASCADE`, indexes and timezone-aware timestamps. The 20 tracker
  types share an `items` table (JSONB on Postgres). Each type is validated by its own schema in
  `schemas/items.py`, so adding a new tracker needs no migration.
- **Sessions:** session tokens are stored only as SHA-256 hashes, and sessions expire (90 days,
  sliding). Passwords use scrypt and are hashed off the event loop.
- **Scaling out:** each app instance is stateless. Redis carries live events between instances and
  tracks who is online across all of them. Without Redis, a single instance uses in-memory versions.
- **Database connections:** a WebSocket opens a database session per message rather than holding
  one, so idle phones don't tie up connections.
- **Health checks:** `/healthz` (liveness) and `/readyz` (database and Redis). The Docker
  healthcheck and Caddy both use them.

## Develop

```bash
make install     # dependencies + git pre-commit hook
make dev         # http://localhost:8000 with auto-reload (SQLite)
make check       # lint + tests (what CI runs)
make migration m="describe change"   # after editing db/models.py
```

| Setting | Default | Notes |
|---|---|---|
| `MEOWFEE_DATABASE_URL` | `sqlite+aiosqlite:///./data/meowfee.db` | `postgresql+asyncpg://user:pass@host/db` for Postgres |
| `MEOWFEE_REDIS_URL` | — | Required for more than one instance or worker |
| `MEOWFEE_MEDIA_DIR` | `data/media` | |
| `MEOWFEE_ENV` | `dev` | `prod` hides `/api/docs` |
| `MEOWFEE_LOG_JSON` | `false` | One JSON object per line, for log collectors |
| `MEOWFEE_SESSION_DAYS` | `90` | |
| `MEOWFEE_MAX_UPLOAD_MB` | `8` | |
| `MEOWFEE_FX_URL` | ECB via Frankfurter | Daily reference rates (fallback and sanity check for live rates); empty = off |
| `MEOWFEE_MARKET_URL` | `https://query1.finance.yahoo.com` | Live prices, live exchange rates, charts and price alerts; empty = off |
| `MEOWFEE_RULES_FEED_URL` | — | JSON file of tax-rule updates (format: `src/meowfee/finance/feed.json`); unset = the bundled copy |
| `MEOWFEE_TZ_OFFSET_HOURS` | `8` | Hours ahead of UTC, for the Sunday-evening check-in (Malaysia / Singapore) |
| `MEOWFEE_RULES_FEED_TOKEN` | — | Bearer token for a private rules file (e.g. a read-only GitHub token). Keep it in `.env` |

To run the tests on PostgreSQL, set `MEOWFEE_TEST_DATABASE_URL=postgresql+asyncpg://…` and run
`make test`. CI runs on both SQLite and Postgres, checks that the migrations match the models, and
builds the Docker image and boots it.

Moving data from the first prototype: `uv run python scripts/import_prototype.py <old.db>`.

## Honest limits

- **"What they're doing on their phone"** is the in-app status. No web app can see inside other apps.
- **Location and battery** update while meowfee is open or recently in the background. Constant
  tracking would need a native app. iPhones don't report battery level to web apps.
- **Calls** are peer-to-peer. On some mobile networks you need a TURN relay, set in `ICE` in
  `static/js/chat.js`.
- **Notifications** don't arrive while the app is fully closed. That would need Web Push, which
  isn't built yet.
