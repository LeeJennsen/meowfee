# voi — just the two of you

voi is a private app for couples that you host yourself. You can share where you are and how
you're doing, plan your life together, track health and money, chat, call and play games.
Everything stays on your own server. You install it on both phones from the browser, and it
then works like a normal app.

## Run it

### Option A — Docker (recommended: PostgreSQL + Redis + automatic HTTPS)

```bash
cp .env.example .env        # set POSTGRES_PASSWORD; VOI_DOMAIN = your LAN IP or domain
make up                     # = docker compose up -d --build
```

Open `https://<VOI_DOMAIN>` on both phones. For home use the certificate is Caddy's own, so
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

### First steps

1. Each of you creates an account.
2. One of you taps **Create our space** and shares the 6-letter code. The other taps **I have a code**.
3. Add it to your home screen: in Chrome tap ⋮ → *Install app*; in Safari tap Share → *Add to Home Screen*.

## Features

| Area | Features |
|---|---|
| **Home** | Days-together counter with milestones, partner card (online/last seen, battery, status, place, distance, mini map), nudges, your status, daily mood check-in, question of the day, upcoming plans, today at a glance |
| **Sharing (opt-in)** | Location, battery, activity, online/last seen, each with its own switch; *pause everything*; location history kept 0–90 days; turning location off deletes it |
| **Chat & calls** | Text, photos, stickers, nudges, location, replies, reactions, edit/unsend, typing, read receipts, search; voice & video calls (WebRTC) |
| **Map** | Both of you live, today's trail, directions, saved places with arrive/leave alerts |
| **Life** | Calendar · Budget (50/50 splits, who owes who) · Food & calories · Exercise (live timer) · Sleep · Water · Weight · Diary · Memos · Lists · Photo album · Moods · Countdowns · "Open when…" letters · Habits · Wishlists |
| **Play** | Tic-tac-toe & Connect Four live against each other, draw together, memory match, would-you-rather, talk cards |
| **Settings** | 8 themes × light/dark/auto, profile & goals, currency, notifications, export my data, unpair, delete account |

## Architecture

```
Phone (PWA) ──HTTPS/WSS──▶ Caddy ──▶ app × N (FastAPI) ──▶ PostgreSQL   (all data)
                                         │            └──▶ media volume (photos)
                                         └───────────────▶ Redis        (live events, presence, rate limits)
```

```
src/voi/
  config.py           settings from VOI_* environment variables / .env
  app.py              app factory: wiring, middleware (request ids, security headers, CSP), errors
  cli.py              `voi serve`, `voi migrate`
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
| `VOI_DATABASE_URL` | `sqlite+aiosqlite:///./data/voi.db` | `postgresql+asyncpg://user:pass@host/db` for Postgres |
| `VOI_REDIS_URL` | — | Required for more than one instance or worker |
| `VOI_MEDIA_DIR` | `data/media` | |
| `VOI_ENV` | `dev` | `prod` hides `/api/docs` |
| `VOI_LOG_JSON` | `false` | One JSON object per line, for log collectors |
| `VOI_SESSION_DAYS` | `90` | |
| `VOI_MAX_UPLOAD_MB` | `8` | |

To run the tests on PostgreSQL, set `VOI_TEST_DATABASE_URL=postgresql+asyncpg://…` and run
`make test`. CI runs on both SQLite and Postgres, checks that the migrations match the models, and
builds the Docker image and boots it.

Moving data from the first prototype: `uv run python scripts/import_prototype.py <old.db>`.

## Honest limits

- **"What they're doing on their phone"** is the in-app status. No web app can see inside other apps.
- **Location and battery** update while voi is open or recently in the background. Constant
  tracking would need a native app. iPhones don't report battery level to web apps.
- **Calls** are peer-to-peer. On some mobile networks you need a TURN relay, set in `ICE` in
  `static/js/chat.js`.
- **Notifications** don't arrive while the app is fully closed. That would need Web Push, which
  isn't built yet.
