# Meowfee — Architecture, Design System & Engineering Rules

## 1. Tech Stack & Release Guardrails
- **Frontend:** Plain ES Modules (`src/meowfee/static/js/`) with JSDoc typing (`// @ts-check`). **NO bundler / build step** — Android updates OTA via `appbundle.py` by downloading the static web files as a zip.
- **Backend:** Python FastAPI + SQLAlchemy + Alembic (`src/meowfee/api/`, `src/meowfee/services/`, `src/meowfee/db/`, `src/meowfee/migrations/versions/`).
- **Data Storage & Auth:** Most user entities live as polymorphic JSON items (`src/meowfee/schemas/items.py`, `src/meowfee/services/items.py`). Inside the Android WebView (`AppWebViewClient.java`), only `/api/`, `/media/`, and `/social/media/` proxy to the server, and cookies may not carry auth on plain `<a href>` downloads — always use authenticated adapter fetches. Service Worker (`sw.js`) must never cache private or byte-range media requests.
- **Git & Release Safety:**
  - **NEVER commit directly to or push `master`** without explicit user approval (`master` auto-deploys). Work on feature/fix branches.
  - **Never include `Co-Authored-By: Claude` in commit messages.**

## 2. Hexagonal Architecture & Folder Boundaries
All frontend code under `src/meowfee/static/js/` follows Hexagonal Architecture:
- `domain/`: Pure JS business rules, integer-sen money math (`money.js`, `finance/budget.js`, `finance/reconcile.js`), dates, calcmath, habits/exercise. **ZERO external imports** and zero `window`/`document`/`localStorage`/`fetch` calls.
- `application/`: Ports (`ports.js`), service registry (`services.js`), and use cases (`finance/` including `monthOverview.js` & `balanceSync.js`, `life/`, `today/`, `data/`, `settings/`).
- `adapters/`: Anti-corruption layer (`persistence/`, `native/`, `system/`). `persistence/mapping.js` converts server JSON decimals to integer sen on ingest and back to decimal on save.
- `bootstrap/`: App startup & dependency wiring (`main.js`, `start.js`, `theme-boot.js`).
- `ui/`: Shared UI layer (`shell/` for router, `history.js`, `tabs.js`, sub-nav, FAB layer; `primitives/` for BottomSheet, CalculatorNumpad, SegmentedControl, Pills, UndoToast, Skeletons, EmptyState; `kit.js` for `toolPage`, `monthSwitch` + 2-tap `monthPicker`, single SVG back buttons).
- `app/`, `finance/`, `chat/`, `community/`, `rooms/`, `play/`, `life/`: Feature screens. **Must never import from `adapters/` or call `fetch`/storage/Capacitor plugins directly** — always use `application/services.js`.
- `fx/`: 3D pet renderer (`pet3d.js`, `pet3d-model.js`), species vocal synthesis (`petcalls.js`), screen pet (`shimeji.js`), and holiday particles (`particles.js`).
- `core/`: Low-level utilities (`api.js`, `dom.js`, `format.js`, `i18n*.js`, `socket.js`, `store.js`).

### Mandatory Boundary Rules (Enforced by `tests/js/architecture.test.mjs`)
1. `domain/` has zero external imports and zero DOM/storage/network access.
2. Screens never import from `adapters/` or call `fetch`/storage/Capacitor directly.
3. Never do floating-point money math in screens.
4. Only `ui/shell/history.js` (and native adapters) may mutate `window.history` or `location.hash`.

## 3. UI / UX Design System (MUJI "Ma" & Kissaten Café)
- **Themes & Holidays:** `Kinari` (light `#F6F3EC`) and `Evening Kissaten` (dark `#181512`), plus full-app Holiday themes (`ambient.css` — seasonal palettes, appbar hanging motifs, nav ribbons, continuous particles, and seasonal pet sets; respects `prefers-reduced-motion`).
- **Finance 5-Tab Structure (`life/money/`):** `Overview` (`command.js`), `Activity` (`ledger.js`), `Plan` (`hubs.js` + budgets/bills/paydays/pots/goals/debts/forecast), `Wealth` (`accounts.js` + institutions/invest/assets/fees/insights/reports), `Auto-Sync` (`sync.js` + `syncpill.js` + calculators/coach/moneydate/garden). Every sub-route keeps its `#/finance/<key>` URL and lights its parent tab.
- **CSS (`src/meowfee/static/css/`):** `tokens.css` (semantic tokens, `16px` card radius, z-index ladder), `primitives.css` (`.btn`, `.card`, `.chip`, `.sheet`, `.fab`, segmented controls, toasts), `shell.css` (5-pillar bottom bar `Today · Together · Finance · Life · Play`, desktop rail, sub-nav pills), `ambient.css`, `features.css` (keep `.pet3d` sizing rules intact), `games.css`. Never duplicate primitive selectors, hardcode hex colors, add `!important`, or add raw z-indexes.
- **Z-Index Ladder:** Base `1` → Sticky Header `20` → Bottom Nav `30` → FAB `35` → Holiday/Screen Pet `40` (`pointer-events: none` except direct sprite tap) → Sheet Backdrop `50` → Sheet `60` → Modal `70` → Toast `80` → Lock Screen `100`.
- **Ergonomics:** Minimum `44px × 44px` tap targets; `font-variant-numeric: tabular-nums` on all numbers/balances/dates; single SVG back button (never duplicate `< <`); keep mini-game board colors intact inside `games.css`.

## 4. Mandatory Verification Before Finishing Any Task
1. `node tests/js/run.mjs` AND `node --test tests/js/*.test.mjs` (unit + architecture boundary checks)
2. Static undefined-reference check (`no-undef` / missing exports across modified JS modules)
3. `.venv/bin/ruff check src tests` AND `.venv/bin/ruff format --check src tests`
4. `.venv/bin/pytest`
5. `.venv/bin/pytest tests/e2e --e2e` with **populated data** (mobile `390×844` + desktop `1440×900`, Kinari Light + Kissaten Dark + Holiday, zero console errors, zero `"Couldn't load"` banners, zero horizontal overflow).
