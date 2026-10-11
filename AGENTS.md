# Arrivio

Cross-platform queue / event-booking / attendance app. One codebase (Expo
Router: iOS + Android + Web + installable PWA). International from day one
(i18n, multi-region).

## Stack

- **App**: Expo Router (React Native + React Native Web), TypeScript strict.
  SDK 57, React 19, RN 0.86, New Architecture.
- **Styling**: NativeWind (Tailwind classes via `className`). Config:
  `tailwind.config.js`, `babel.config.js`, `metro.config.js`. Content glob
  covers `src/**/*.{js,jsx,ts,tsx}`.
- **Backend**: Supabase (Postgres + Auth + Realtime + Storage + Edge
  Functions). Local structure under `supabase/` (migrations, functions).
  Client wrapper: `src/lib/supabase.ts`. Env vars: `EXPO_PUBLIC_SUPABASE_URL`,
  `EXPO_PUBLIC_SUPABASE_ANON_KEY` (copy `.env.example` -> `.env`).
- **i18n**: i18next + react-i18next + expo-localization. Locale files:
  `src/i18n/locales/*.json`. Add a new language by adding a JSON file and
  registering it in `src/i18n/index.ts`'s `resources`.
- **Testing**: Jest + jest-expo + @testing-library/react-native for
  unit/component tests (`npm test`). Playwright for web e2e (`npm run
  test:e2e`), config in `playwright.config.ts`, specs in `e2e/`.
  **Note**: `@testing-library/react-native` v14 `render()` returns a
  Promise (React 19 concurrent) — always `await render(...)`.
- **Lint/format**: eslint-config-expo (flat config) + Prettier
  (prettier-plugin-tailwindcss sorts className strings). `npm run lint`.
- **Checks before pushing (mandatory, for humans and AI alike)**: run
  `npm run test:all` — `typecheck` (tsc) → `lint` → client jest → backend
  vitest. Never push a red tree, never `--no-verify`. Git hooks are committed
  in `.githooks/` and installed via `core.hooksPath` (automatically by
  `npm install` through the `prepare` script, or manually with
  `node scripts/install-hooks.mjs`): `pre-commit` runs `npm run check`
  (typecheck + lint + jest), `pre-push` runs `npm run test:all`.
  The backend suite needs `backend/.env` (live DB), so it only runs where that
  env exists.
- **Per-task regression rule (mandatory, for humans and AI alike):** every
  task/commit slice ends with the smallest sufficient proof **before committing**,
  not just before pushing. Run the tests covering what you touched (client jest,
  backend vitest, `tsc`, `eslint`) and add or extend tests in the same task as
  the change — a task is not done until its regression check is green.
  `npm run test:all` remains the full gate before push.
- **Scratch artifacts** (screenshots, one-off scripts, temp files) go in
  `.tmp/`, which is gitignored — never commit them to the repo root.

## Local database (dev / tests)

Backend tests and manual testing should run against the **local Docker
Postgres**, not the hosted Supabase project (which is slow and rate-limited).

- `supabase start` boots the stack (Postgres 17, GoTrue, PostgREST, Storage,
  Realtime, Studio :54323, Mailpit :54324). DB at
  `postgresql://postgres:postgres@127.0.0.1:54322/postgres`.
- **`supabase db reset` works** — it applies a single **baseline migration**
  (`supabase/migrations/20260101000000_baseline.sql`). The pre-2026-10 migrations
  were **not** a linear-replayable history (hand-authored against the live DB;
  `queue_monitors`, `account_subscriptions`, and the `ticket_status` label rename
  to `waiting` existed only on live with no migration), so they were moved to
  `supabase/migrations_archive/` (kept for history, not executed). The baseline
  is a `pg_dump` snapshot of the live schema (source of truth) + cross-schema
  bits + reference data. **New changes append as later migrations as normal.**
- Rarely re-baseline from live with **`node scripts/local-db-snapshot.mjs`**
  (reads `backend/.env` `DATABASE_URL`; regenerates the baseline; then
  `supabase db reset`). Cross-schema bits live in `supabase/local/extras.sql`
  (the `on_auth_user_created` trigger on `auth.users` and the `queue-covers`
  storage bucket/policies — what a `public` dump can't carry).
- To get **realistic data** instead of an empty DB, run
  **`node scripts/local-db-pull-data.mjs`** (after `db reset`): copies live
  `auth.users` + the whole `public` schema into local. It preserves bcrypt
  hashes, so live accounts keep their passwords; the documented dev/test persona
  (`tester.vasya.pupkin@gmail.com`, `is_admin`) is reset to `testpass123` (see
  `DEV_TEST_EMAILS` in the script) so AGENTS.md and the e2e sign-in stay valid.
- Point the backend at it with a gitignored **`backend/.env.local`**
  (`DATABASE_URL` → :54322, `SUPABASE_URL` → :54321, local service-role key, and
  `SUPABASE_JWT_SECRET` = the local GoTrue secret so the backend's HS256 tokens
  are accepted by local PostgREST). `backend/src/config.ts` loads `.env` then
  `.env.local` (override). Delete it to fall back to the hosted project. The
  local JWT secret is `super-secret-jwt-token-with-at-least-32-characters-long`;
  the local service key is `sb_secret_N7UND0UgjKTVK-Uodkm0Hg_xSvEMPvz`.
- **Remote caveat:** the live project's migration history still lists the old
  versions and does not yet know the baseline. Before any `supabase db push`,
  run `supabase migration repair --status applied 20260101000000` so the baseline
  is not re-applied to production.

## Domain model (see chat history / product doc for full detail)

One flexible primitive, three modes, shared backend concepts (org,
categories, operators, verification, notifications, analytics):

1. **Walk-in Queue** — FIFO/priority, live position, no fixed schedule.
2. **Scheduled Booking** — calendar + time slots, capacity per slot.
3. **Attendance/Check-in** — roster/RSVP, QR check-in, no position tracking.

Owner creation flow is a short wizard: pick mode first, then only show
fields relevant to that mode (progressive disclosure) — never expose the
full shared schema to the user directly.

## Conventions

- Path aliases: `@/*` -> `src/*`, `@/assets/*` -> `assets/*` (see
  `tsconfig.json`).
- Component file names: kebab-case (`themed-text.tsx`, not `ThemedText.tsx`).
- `.web.tsx` suffix for web-specific implementations (platform split),
  matching existing pattern (`animated-icon.web.tsx`, `use-color-scheme.web.ts`).
- Expo's API surface moves fast — when in doubt about a current Expo/RN API,
  use the Context7 MCP (see below) rather than assuming from memory.
- **Layout under a native header:** screens that render inside the stack header
  must use `<SafeAreaView edges={['left','right','bottom']}>` from
  `react-native-safe-area-context`. The full inset double-pads on device (the
  header already applies the top inset) — it looks fine on web because web has
  no inset, which is exactly why this is easy to miss. Screens with
  `headerShown: false` (owner/operator/monitor) keep the default full inset.
- **All exported screens are `(app)`-scoped.** There is no anonymous route yet,
  so "not signed in" currently means "signed-out app user".

## Build / native config

- `app.config.js` (dynamic) wraps `app.json` so env vars resolve at build time.
  **Static `app.json` does NOT interpolate `${VAR}`** — putting one there made
  EAS try to open a literal `"${GOOGLE_SERVICES_JSON}"` path and the Android
  build failed in prebuild.
- Android push (FCM) needs two *different* files:
  1. `google-services.json` — app build config. Gitignored; supplied to EAS as a
     **file** env var named `GOOGLE_SERVICES_JSON` (`eas env:set --type file`),
     which `app.config.js` reads as either a path or contents.
  2. the **FCM V1 service-account key** — uploaded to Expo via
     `eas credentials` → Android → Google Service Account. Expo's push service
     will not relay until this exists ("Unable to retrieve the FCM server key").
- `eas.json` and `app.config.js` are build-critical and must stay committed.

## Web SEO export, runtime UI localization & hosting

The public web build is a **static export** (`expo export --platform web`) plus a
post-export SEO step — **no SSR**. `npm run build:web` runs
`node scripts/generate-web-seo.mjs --check && expo export -p web &&
node scripts/generate-web-seo.mjs`. Output in `dist/`:

- per-locale HTML (`dist/<locale>/...`), prerendered with that locale's isolated
  i18n instance so the chrome is actually localized (not English fallback);
- `dist/sitemaps/<code>.xml` — one per locale, with `xhtml:link` hreflang
  alternates for paths that exist in each locale;
- `dist/sitemap.xml` (sitemap index) + `dist/robots.txt`.

Invariants (do not regress):
- **Export locales are build-resolved, not hardcoded**: enabled DB languages ∩
  (bundled `en`/`es` ∪ published UI locales) — `resolveBuildLanguages()` in
  `src/lib/i18n/build.ts`. The build **fails** if the language list or a required
  locale resource cannot be loaded; `SEO_ALLOW_FALLBACK=1` is the only opt-out
  (offline local builds).
- **hreflang/canonical and sitemaps only reference exported pages.** The HTML
  uses the same set via `src/lib/seo/available-locales.ts` (serialized as
  `__seo_langs__` so the client matches the prerendered HTML); sitemaps are
  derived by scanning `dist/` and filtered by `is_indexable`.
- The export is **hosting-independent** and runs locally today. Weekly/manual
  regeneration is a future scheduling option — **no CI/deploy is configured**.
- **The site origin is guarded.** `EXPO_PUBLIC_SITE_URL` is baked into
  canonical/og:url/hreflang, the sitemaps and `robots.txt`, so `build:web` runs
  `generate-web-seo.mjs --check` **before** `expo export` and **fails** on a
  localhost/missing value — a deployable build must never publish canonicals
  pointing at a dev server (and GSC would reject the sitemap). A local preview
  export opts out with `SEO_ALLOW_DEV_SITE_URL=1` (mirrors `SEO_ALLOW_FALLBACK`).

**Runtime UI localization (kept independent of SEO).** Generated locale JSON is
stored in PG (`language_resources`, source) and published by the backend
(`/api/admin/language-resources/...`) to the public `locales` Storage bucket as
`manifest.json` + versioned `<code>.<version>.json` (immutable cache). The app
loads them at runtime (`src/lib/i18n/runtime.ts`, AsyncStorage-cached, bundled
`en`/`es` fallback); the static export fetches the same files at build time. A
language can be published for the app before its SEO pages are regenerated.

**Future static hosting: Cloudflare Pages Free (preferred).** Not configured yet.
Benefits: atomic deploys (each deploy replaces the previous, instant rollback),
global CDN, unlimited requests/bandwidth, free TLS + custom domains, static-only.
Limitations to watch:
- **20,000 files per deployment on Free** (100k on Pro). 40 locales × entities
  approaches this — check the `dist/` file count before enabling more SEO
  languages (per-locale HTML multiplies fast).
- 25 MiB max file size, ~500 builds/month, no server runtime.
- Deployment (when chosen): `npx wrangler pages deploy dist --project-name
  arrivio` (or the Git integration). Regeneration = `npm run build:web` then
  deploy; weekly cron / manual trigger is the intended cadence.
Alternatives: Netlify or Vercel (static). Do **not** host the site on Supabase
Storage (non-atomic, no purge) — Storage is only for UI locale files + covers.

## MCP tools available in this project (`opencode.json`)

- **context7** — fetch current, version-accurate docs for a library (Expo,
  Supabase, RN packages) directly into context. Use before writing code
  against an API you're not 100% sure of.
- **playwright** — browser automation. Use to actually load the web build
  and verify a flow/screenshot instead of assuming.
- **serena** — semantic code navigation/editing (symbol-level, via language
  server). Prefer this over reading whole files once the codebase grows
  past a handful of files — jump to/edit a symbol directly instead of
  dumping full file contents.
- **supabase** — direct DB/schema access. **Enabled** in `opencode.json` with
  `--project-ref=rovtsngskplyehdcfarr` + `SUPABASE_ACCESS_TOKEN`. Migrations marked
  "applied live" were run through this MCP (`execute_sql`); use it for schema
  inspection, ad-hoc SQL, and `generate_typescript_types`.

## Session work

### Organization review — reviewer role, richer org profile, geocoding (current session)

Confirming an org is the **publish gate**: browse/search filter on `organizations.status='confirmed'`,
so the reviewer decides whether an owner's queues become publicly discoverable. Made the submit
carry enough identity + accountability + content for that call.

- **DB** (`20261014000000_org_review.sql`, applied live): `organizations` gained `category`,
  structured location (`country`, `country_code`, `city`, `state_region`, `postcode`, `latitude`,
  `longitude`), `contact_email`, `contact_phone`, `website`, `registration_id` (optional, future);
  `profiles.is_reviewer`; the role-flag trigger now also protects `is_admin`/`is_reviewer`.
- **Category model:** org `category` is the default; queue `category` stays and can be overridden
  per queue (no second org — would break the 1:1 account↔org model).
- **Backend:** `canReview` = `is_admin || is_reviewer` (`lib/orgs.ts`); `/api/admin/orgs` (list with
  `queue_count`, plus `status`/`category`/`q` filters and `limit`/`offset` pagination returning
  `total`) and `PATCH /api/admin/orgs/:id/status` now allow reviewers; new
  `GET /api/admin/orgs/:id` returns the review bundle (org + queues + `nearby` orgs within 1 km by
  haversine). `POST /api/orgs/:id/submit` now validates required fields, rejects placeholder names
  (the trigger's `<first name> organization`), and requires **≥1 queue** — 400 `{error:'org_incomplete',missing}`.
  `POST /api/geo/geocode` proxies **Nominatim** (free, no key; serialized to ≤1 req/s, backend-only).
- **Client:** `UserRole 'reviewer'` (available when `is_admin||is_reviewer`; dashboard
  `/(app)/admin/orgs`); shared `src/components/org-form.tsx` (structured fields, category chips,
  "Find coordinates" via the geocoder) used by create-org and the org detail edit; submit surfaces
  the missing-field list; reviewer screen has **Pending / Approved** tabs, a name search (300 ms
  debounce), a category chip row, and pagination (10/page), shows org fields, queue preview
  (cover/mode/category/city), nearby-org duplicates, and note + Confirm/Reject on pending rows
  only. `ApiError` now carries `details` (full error body).
- **Tests:** `backend/tests/org-review.test.ts` (7, incl. filters/pagination) + `backend/tests/geo.test.ts`
  (5, fetch stubbed); client 35 green. Live-verified: submit gate → reviewer queue → confirm →
  queue appears in browse; approved tab + search + category filter verified live.
- **Follow-ups (same session):** queue create wizard pre-fills `category` from the org's category
  (owner can still override); cover picker placeholder is now 220×124 (was full-width 16:9) and
  the **web** picker is a platform split (`queue-cover-picker.web.tsx`) with a real
  `<input type=file>` plus drag & drop, sharing `uploadCoverData` with the native path in
  `src/lib/upload-image.ts`. Live-verified: prefill (org `food` → Food & Drink chip active),
  file chooser upload, and a synthetic DataTransfer drop.

### Home discovery, events & covers (previous session)

Categories unified in `src/lib/constants/categories.ts` (stored values stable; labels
relabeled; new `sports`/`hobbies`/`business`/`community`). `USE_CASES.md` is the outreach
catalog; `DISCOVERY_PLAN.md` is the implementation plan.

- Backend: public `GET /api/attendance/occurrences` feed (category/city/from/to/limit,
  featured-first ordering placeholder) + `GET /api/attendance/my-registrations`
  (`backend/src/lib/attendance.ts`).
- Home Browse (`src/app/(app)/user.tsx`): category chips + "Happening soon"
  (Today/This weekend/Upcoming, auto-falls back to the first non-empty range) + "Book nearby"
  services (`getDiscoverServices`). `EventCard`/`ServiceCard`/`SegmentedControl` components.
- Category page has `[Bookings | Events]` segments (hidden when one side is empty). Event page
  `/attendance/[id]` redesigned (cover hero, info card, RSVP/confirmation) — same route/params.
  My tab merges tickets + registrations (Upcoming/Past; partition computed at load because
  React Compiler purity forbids `Date.now()` in render).
- Covers: `queues.cover_image_url` (+ `featured_until` placeholder, migration 20261009000000);
  public `queue-covers` bucket with owner-folder write policies (20261009000100);
  `QueueCoverPicker` + `pickAndUploadCover` (picker → 1600px JPEG → Storage REST with the
  backend token). `src/types/database.ts` hand-edited for the two columns (calendar_horizon
  precedent). Featured placement stays prepared-only: column + ordering + comments, no UI.

**Important transport fix:** supabase-js auth session seeding was silently broken — GoTrue
returns 500 on `/auth/v1/user` for backend-signed JWTs, `auth.setSession` discards the session,
and every PostgREST write ran as anon (owner saves failed with 406). `src/lib/supabase.ts` now
wraps `global.fetch` and injects `arrivio.auth-token` as the Authorization header on every
supabase-js request; `seedSupabaseSession` was removed from `contexts/auth.tsx`. Do not
reintroduce `supabase.auth.setSession` for auth.

Tests: `backend/tests/discovery.test.ts` (6), `src/__tests__/categories.test.ts`,
`src/__tests__/feed-ranges.test.ts`; full suites green (client 31, backend 80 / 3 skipped).
Also fixed a stale activation-guard test in `backend/tests/session-fixes.test.ts` (pause the
queue before activating — the 20261008 migration guards only the →`active` transition).

Post-review hardening: feed segment switches ignore stale responses; cancel handlers surface
errors; the attendance public page uses `SafeAreaView` edges; **attendance occurrence queries
LEFT JOIN organizations**, so direct-link (org-less) events work end-to-end (public page, RSVP,
My) while the discovery feed still requires a confirmed org. Feed tests cover unlisted queues,
draft orgs, paused queues, ended occurrences and org-less direct-link events.

### Per-service slots + assignment-scoped freed slots (previous session)

Capacity is **per service**, not per queue. `get_assignment_operator_count(assignment_id)` =
operators assigned to that **leaf** assignment; `queue_assignments.operator_count` is a
trigger-maintained denormalized copy (operator changes are rare). No tree inheritance — the operator
assignment UI already stores **leaf ids only** (a parent checkbox is derived). Deleting a leaf
cascades its `operator_assignments` away, by design.

- `bookTicketTx`: when an `assignmentId` is given, capacity = that service's operators and the slot
  count is filtered by `assignment_id` (index `tickets_active_assignment_slot_idx`); a service with
  0 operators is `unstaffed` (409). Service-less queues keep the queue-wide fallback.
- `queues.slot_capacity` was **dropped** (one operator = one slot = one slot duration); removed from
  create/manage UI, i18n and `types/database.ts`.
- Freed slots are **assignment-scoped**: `slot_watches` / `slot_offers` / `slot_releases` gained
  `assignment_id`; unique indexes are `NULLS NOT DISTINCT` (PG17). The release trigger carries the
  freed ticket's assignment. Watch/offer/occupancy/density routes take `assignmentId`.
- **Offer window = the slot's duration** (was a fixed 10 min). Watch quota: **1 active per service,
  3 consumed per calendar month**; a watch counts while active or once fulfilled (`fulfilled_at`),
  and cancelling does not count.
- **Guards**: booking queues cannot be `active` without a staffed service (`enforce_queue_activation`
  trigger; new booking queues are created `paused`); customers only see services with an operator
  (booking filter); operators/assignments can be **added** but not **removed** while the queue has
  active tickets (backend 409 `queue_has_active_tickets`).
- The freed-slot entry moved out of the queue page into the booking flow **after the service step**
  (`/watch?assignment=<leaf>`); the watch screen is gated on a service (shows a picker otherwise).
  The picker renders **non-selectable "closed" cells** for out-of-hours positions; a range may span
  them.

### Premium branding — logo, amber accent, features page (current session)

- **Logo**: the Arrivio mark is now a vector component `src/components/arrivio-logo.tsx`
  (`ArrivioLogo`, `gradient` = brand teal→green for the home icon, `color` = tinted glyph). The
  header home icon (`header-left.tsx`) is this gradient logo. Source assets copied to
  `assets/images/arrivio-logo.svg` (+ `-color.jpg`/`-black.jpg` raster references). App/brand raster
  set generated from the colored logo (`arrivio-icon.png` 1024, `-icon-foreground.png`,
  `-icon-monochrome.png`, `-splash.png`, transparent `-favicon.png` 196 + `-favicon-48/32.png` +
  `-favicon.ico` (16/32/48, PNG-in-ICO), `-apple-touch-180.png`, `-pwa-192/512.png`,
  `-pwa-maskable-512.png`, `-android-legacy-512.png`, `-notification-96.png`) and wired into
  `app.json` (icon, iOS icon, Android adaptive, web favicon, splash, notification icon). Every Expo
  default icon/branding asset was removed (`assets/expo.icon`, `icon.png`, `android-icon-*`,
  `expo-logo/badge`, `react-logo`, `tabIcons`, `ico/*`) along with the dead `app-tabs`,
  `web-badge`, `explore` screen; the native splash overlay (`animated-icon.tsx`) now shows the
  Arrivio mark on `#272528`. Regeneration is scripted with System.Drawing (crop → 60% + 20% margins
  → alpha matte; source rasters in `assets/images/arrivio-logo-*`).
- **Premium accent**: `theme.premium` (amber — light `#D97706`, dark `#FBBF24`) + `theme.premiumSoft`
  in `src/constants/theme.ts`. Everything a paid plan unlocks wears it.
- **Primitives** `src/components/premium.tsx`: `PremiumButton` (amber-outlined, carries the mark;
  tapping the mark opens the info page) and `PremiumLabel` (amber-bordered chip for subscriber-
  feature text). Applied to the subscription page (amber plan cards, "What's included", upgrade
  CTA), the queue page + book "freed-slot" entry/CTA, and the forecast drift label.
- **Info page** `src/app/(app)/account/features.tsx` (route `account/features`): describes what
  Personal (consumer) and Business (owner) plans include; reached from the mark on any premium
  button/label and from the subscription page. i18n `features.*`.

### J3 — subscriber freed-slot alerts + range picker (current session)

Consumer subscribers watch a **range of slots** and get the first offer when a slot frees.

**DB (`20260905000000_freed_slots.sql`, applied live):** `slot_watches` (one active range per
queue+user; FIFO by `created_at` — re-saving updates in place, preserving position),
`slot_offers` (partial unique index `(queue_id, slot_start) where status='pending'` = one live
claim per slot), `slot_releases` outbox written by the `tickets_release_slot` trigger (fires when
an active ticket is cancelled / no-showed / moved to another slot; also `pg_notify`s
`arrivio_slot_freed`). All three RLS-on/no-policies (backend-only). Entitlements:
`freed_slots` (use the watch) and `freed_slots_auto` (hands-off claim), both already seeded on
`consumer_premium`.

**Backend** `src/lib/freedSlots.ts`: `getOccupancy`, `getDensity` (`users applied / selected
slots`), `saveWatch`/`deactivateWatch`, `promoteNextLocked` (FIFO cascade, entitlement-aware,
auto-claims when `freed_slots_auto`), `claimOffer`/`declineOffer` (atomic: `pg_advisory_xact_lock`
+ `for update`), `runFreedSlotPass` (releases + offer expiry). A claim **swaps** an existing
ticket to the freed slot (its old slot's release is re-drawn to the next watcher) and deactivates
the fulfilled watch. Scheduler in `server.ts`: 30s interval safety net + instant `sql.listen(
'arrivio_slot_freed')`. `src/routes/freed-slots.ts`: `GET/PUT/DELETE /api/queues/:id/slot-watch`,
`POST .../occupancy`, `POST .../slot-density`, `GET /api/offers`, `POST /api/offers/:id/claim|
decline`. `bookTicketTx` now refuses a slot with a pending offer for another user (`slot_reserved`,
409).

**Client:** `src/lib/api/freed-slots.ts`; `src/components/slot-range-picker.tsx` (calendar + time
grid, two draggable triangular corner handles with an active-handle state — the active one is full
opacity and clicking a cell moves it; taken cells greyed; month watermarks; text-selection off; on
web a transparent interaction layer above the cells handles mouse press-highlight, drag (both
corners collapse onto the pointer; both handles show passive while pressed, cursor `grabbing`) and
double-click-to-collapse, while the handles stay above it — on native the same is reachable via
long-press to arm a drag (a plain swipe still scrolls; the grid responder only claims once armed)
and double-tap to collapse). Cells are **memoised** (a year calendar is ~370 cells, so a drag must
not re-render them all — this was the on-device lag) and each corner handle sits in a 44px touch
target that captures and blocks the native responder so the ScrollView cannot steal it; screen
`src/app/(app)/user/queues/[id]/watch.tsx` (density debounced, auto-apply switch, offer
claim/decline, subscription gate); entry points on the booking time step and the queue page. WS
boilerplate extracted to `src/hooks/use-queue-realtime.ts`; `useQueueTicketsRealtime` now consumes
it, and the picker re-reads occupancy + offers on each ticket signal. i18n `freedSlots.*` en/es.

**Tests:** `backend/tests/freed-slots.test.ts` (6) — free gate, density, FIFO cascade + reserve +
unlock, swap-on-claim, auto-apply, day-occupancy. Suite 52 passed / 3 skipped; tsc/eslint/jest
clean. Live Playwright confirmed grid + handles, save, and cancel → instant offer → claim.

**Calendar horizon + in-flow pickers (follow-up).** `queues.calendar_horizon`
(`month`|`quarter`|`year` = 30/90/365 days, migration `20260906000000`, applied live) is chosen in
the create wizard + manage screen. `book.tsx` now uses the range picker on both steps: the date
step is a **calendar grid** (weekday columns, one row per week, day-of-month in each cell, a faint
month-name watermark centred across each month's block of rows) and the time step a single-day grid of **slot**
cells. `SlotRangePicker` gained `order` (`'row'` for the calendar's row-major range vs the default
column-major), `cellLabel` and `watermarks`. The CTA
adapts: free cell in range → "Select this day" / "Book HH:MM" (books the first free slot); all
locked → "Save alert" (inline `saveSlotWatch`, 403 → subscription CTA). `POST
/api/queues/:id/day-occupancy` (comma-joined day list + `unnest`, not jsonb — postgres.js
double-encodes a jsonb param) feeds day cells so a year horizon is one query. `horizonDays()` in
`src/lib/calendar-horizon.ts`; `calendar_horizon` added to `src/types/database.ts` by hand.

**Gotchas:** the `tickets_release_slot` trigger must cast `status::text` (enum vs text param);
the backend process must be started detached (WMI `Win32_Process Create`) — `Start-Process` from
the tool is killed when the shell command times out. `forecast.ts` `buckets` is still kept but
unused (density uses live watchers, not hourly load). The `arrivio_slot_freed` listener
**coalesces** passes (one running + at most one queued): a bulk cancellation fires one notify per
slot, and an unguarded pass-per-notify stampedes the connection pool (login requests hang). Clear a
stale `slot_releases` backlog directly if a bulk delete was done outside the app.

### B2C subscription + queue drift estimate (J2) — previous session

Product decision: besides the **owner** subscription (queues/analytics, commission rates),
there is now a **consumer** (B2C) subscription selling platform value to ordinary people:
personal windows, reminders, freed-slot claims. Same account can hold both.

**J2 scope was corrected mid-session.** The original "best time to come" forecast assumed
**walk-in** queues. The product has no walk-in mode (only scheduled booking + attendance), so
the customer holds a fixed slot and a "come later" suggestion is wrong. The feature is now a
subscriber-only **drift line** — "Queue may shift by ~N min due to load" — where N is the
typical visit duration (`avgServiceSeconds`). The hourly `buckets` dataset is retained and
documented in `backend/src/lib/forecast.ts` because the **J3 range picker needs it** for its
density figure (`users applied / selected slots`). Do not delete `buckets`.

**DB (applied live via supabase MCP + migration files):**
- `20260901000000_queue_timezone.sql` — `queues.timezone` (IANA text, default 'UTC'). Postgres
  forbids a subquery in CHECK, so IANA validity is enforced at the backend boundary; the
  forecast query falls back to UTC.
- `20260901000100_subscription_kinds.sql` — `subscription_plans.kind ('owner'|'consumer')`;
  boolean feature gates in `features` (the old display array moved to `feature_list`);
  `commission_rate`/`flat_fee` made nullable (consumer plans have none); seeds
  `consumer_free` + `consumer_premium`; `account_subscriptions` gains `kind` and PK becomes
  `(owner_id, kind)`; `handle_new_profile_subscription` now creates both free rows;
  `payment_intents.subscription_kind` so a checkout intent knows which product it buys.
- **Note:** `account_subscriptions` and its trigger had been created ad-hoc on the live DB with
  no migration file; that migration now documents/extends them.

**Backend:**
- `src/lib/forecast.ts` — buckets completed tickets by (ISO weekday, hour) **in the queue's
  timezone**; wait = `completion_time - coalesce(booking_time, slot_start)`; `MIN_SAMPLES = 3`;
  90-day trailing window. Returns live estimate, best upcoming windows (next 24h), samples.
- `src/lib/entitlements.ts` — `getEntitlements(userId, kind)` merges the plan's boolean
  `features`; expired paid plans degrade to free; missing rows are treated as free.
- `src/routes/forecast.ts` — public `GET /api/queues/:id/forecast` with `optionalAuth`: basic
  block to everyone, `personal` windows only with `forecast_personal`, else `personalLocked`.
- `src/plugins/auth.ts` — new `optionalAuth` decorator (sets empty `userId`, never rejects).
- `src/routes/account.ts` — every route kind-aware (`?kind=`, `kind` from the chosen plan),
  new `GET /api/account/plans?kind=`.
- `src/routes/payments.ts` — `accountRates` filters `kind='owner'`; callback finalizes the
  subscription row of `subscription_kind`.

**Client:**
- `src/lib/api/account.ts` — `getAccountSubscription(kind)` / `getAccountPlans(kind)`;
  `AccountSubscription` gains `kind`.
- `src/lib/api/forecast.ts` + `src/components/queue-forecast-card.tsx` — free block +
  "Get Personal" CTA when locked; rendered on the queue page and the booking date step.
- `src/types/database.ts` regenerated (now includes `account_subscriptions`, `kind`,
  `subscription_kind`, `queues.timezone`).
- i18n `forecast.*` in en/es.

**Tests:** `backend/tests/forecast.test.ts` (3) + a consumer-separation test in
`subscription.test.ts`; suite 43 passed / 3 skipped. Root jest now ignores `/backend/`
(fixed I6). tsc (client+backend), eslint, jest clean. Verified live with a seeded
slow(10:00)/fast(11:00) pattern: the fast window ranks first; Playwright confirms free
account sees the CTA and a consumer subscriber sees personal windows.

**Not done:** the window is a prediction, not a reservation — drift re-estimation and
per-operator service times remain open. Public *anonymous* page does not exist yet (app has
no un-authed route), so the free block is currently seen by signed-in users only.

### J1 — smart reminders ("time to leave") — same session

Booking reminders: at each configured offset before `slot_start` (default 60/30/10 min) a
push goes out. Scoped to booking offsets; the walk-in "you are #3" alert belongs to J3.

**DB (`20260902000000_reminders.sql`, applied live):**
- `device_tokens` (user_id, token unique, platform; backend-only RLS) — where to reach a
  closed app. Expo push token per install.
- `notifications` (which already existed, empty) extended into an outbox: `title`, `channel`,
  `dispatched_at`, `sent_error`, `dedupe_key` (unique — makes enqueue idempotent), plus
  status/channel checks. **Gotcha:** the unique index on `dedupe_key` must be non-partial —
  `on conflict (dedupe_key)` cannot infer a partial index (`where dedupe_key is not null`).

**Backend:**
- `src/lib/notify.ts` — provider seam: `sendPush` (Expo Push API `exp.host/--/api/v2/push/send`)
  and SMS/WhatsApp no-op stubs; `dispatchNotification` records sent/failed/skipped per row.
  A user with no token is `skipped`, not failed.
- `src/lib/reminders.ts` — `dueOffsets` (pure, tested), `enqueueDueReminders` (idempotent),
  `dispatchPending`, `runReminderPass`; in-process `setInterval` scheduler started from
  `server.ts`. **Never use `sql.array(...)` with built-in element types:** postgres.js only
  fills `typeArrayMap` for custom types, so `sql.array(['waiting','called'])` is sent as
  `text` (oid 25) and Postgres rejects it with `42809 op ANY/ALL (array) requires array on
  right side`. Use a dynamic list instead — `t.status::text in ${sql(ACTIVE_STATUSES)}`
  (posted as `($1,$2)`); a bare JS array param also works.
- `src/routes/devices.ts` — `POST/DELETE /api/device-tokens` (requireAuth).
- `config`: `push.provider` (expo|noop, default noop), `sms.provider` (noop),
  `reminderOffsetsMinutes` from `REMINDER_OFFSETS_MINUTES`.

**Client:** `expo-notifications` (plugin added in `app.json`); `src/lib/push.ts` registers the
token on sign-in/app-restore and unregisters on sign-out (called from `contexts/auth.tsx`);
foreground banner handler in `app/_layout.tsx`.

**Tests:** `backend/tests/reminders.test.ts` (3). Suite 46 passed / 3 skipped. Verified the
live pipeline with a one-off script: the backend reached Expo and got a structured rejection
for a fake token (proving the call goes out). To deliver to a real phone, set
`PUSH_PROVIDER=expo` in `backend/.env` (done locally) and open the app in Expo Go.

Reminder text (same session): every offset now says **"Time to attend: your booking is at
HH:MM. N ahead of you in the queue."** — the people-ahead count replaced the vague "You are
next". Computed with a correlated count over active tickets in the same queue.

### UI/UX + security fixes (same session)

- **Top bar** is now `home | location | ⚙`. The role label and the screen title were removed
  (the title was `Stack.Screen options={{ title: t('role.user') }}`). The settings menu trigger
  is a gear icon; the **signed-in email is the first line** of the menu.
- The location chip lives **only on the main dashboard** (`showsLocationChip` = exact path
  match). It truncates at 264px with the full `country / city` shown in the picker dialog.
- The settings dropdown was an absolutely-positioned view inside the header and was invisible
  on Android (separate native layer). It is now a **`Modal`**; backdrop is a *sibling* of the
  menu because RN's `Pressable` `stopPropagation` is unreliable.
- **Booking stepper:** only the final Confirm has a button; picking a service or a date
  auto-advances; a queue with no service list skips step 1.
- **Cancel booking** refreshes immediately (via the realtime hook's `refresh`) and scrolls to
  top, instead of waiting for the WS echo.
- **Subscription page** is kind-aware by **active UI** (`activeView`): user area → consumer
  plans, owner area → owner plans, operator → no entry. Fixed a latent bug where the current
  plan was detected by comparing a tier string to a plan id.
- **Queue creation is owner-only again** — see TASKS.md G1-REV. Migration
  `20260903000000_queue_insert_owner_role.sql`; guarded by `backend/tests/rls.test.ts`.
- **Fixed a real 403 bug:** the booking and queue screens called staff-only assignment
  endpoints, so ordinary customers got `forbidden`. Both assignment *reads* are now
  `optionalAuth` (service list is public data); mutations stay staff-gated.
- `ApiError` now carries `METHOD path → error (HTTP n)` — this is what made the 403 findable.
- **`SafeAreaView` sweep:** screens under a native header use
  `edges={['left','right','bottom']}`. Two screens imported `SafeAreaView` from `react-native`
  (no `edges` prop) and had to switch to `react-native-safe-area-context`.

### Backend migration: Supabase → Node.js/Fastify (earlier sessions)

Goal: Expo → Node.js/Fastify → PostgreSQL (Supabase-hosted) → Ameria vPOS.
Supabase Auth kept temporarily (backend verifies GoTrue HS256 JWTs via
SUPABASE_JWT_SECRET); Supabase DB kept as PostgreSQL host; business logic +
payments move to `backend/`.

**Backend** (`backend/`, own package.json, pnpm, TS strict, CJS, Fastify 5):
- `src/config.ts` env (DATABASE_URL, SUPABASE_JWT_SECRET, AMERIA_VPOS_* —
  creds backend-only), `src/db.ts` (postgres.js, service creds, RLS bypassed
  → authz enforced in routes), `src/plugins/auth.ts` (@fastify/jwt,
  `requireAuth` preHandler, userId from `sub`), `src/app.ts`/`server.ts`,
  Dockerfile (node:22-alpine multi-stage, pnpm).
- `src/lib/ameria.ts` — InitPayment/GetPaymentDetails/RefundPayment, creds
  from env, AMERIA_TEST_OVERRIDE for sandbox (amount 10 AMD).
- `src/lib/booking.ts` — `bookTicketTx` (port of client bookTicket) runs in
  caller's transaction + `pg_advisory_xact_lock(hashtextextended(queue_id,0))`
  serializes per-queue bookings (fixes overbooking race). Uses existing RPCs
  `get_queue_operator_count` / `get_next_ticket_number`.
- `src/routes/payments.ts`:
  - `POST /api/payments/initiate` (auth): price/currency read from queues
    server-side; order_id from `ameria_order_id_seq`; inserts payment_intents;
    returns Ameria redirectUrl. platform web|native stored for callback redirect.
  - `GET /api/payments/ameria/callback` (Ameria BackURL): idempotent
    (pending→processing claim), GetPaymentDetails verify, amount check,
    finalize in one tx (fees + bookTicketTx + payment cols + intent), auto
    compensating refund on booking failure; 302 → app (web URL or
    `arrivio://` deep link) with status/orderId/queueId/error.
  - `GET /api/payments/status/:orderId` (auth, owner-only).
  - `POST /api/payments/refund` (auth): server-side org/queue-owner check.
- `src/lib/tickets.ts` — server-side ticket ops: `getStaffRole` (port of RLS
  `is_queue_staff`: queue owner or active operator), `cancelTicket`,
  `updateTicketStatus`, `verifyTicket` (code lookup server-side),
  `registerWalkin` (slot scan + advisory lock + bookTicketTx),
  `extendCheckInDeadline`, position recompute as single row_number() UPDATE.
- `src/routes/tickets.ts` — `POST /api/tickets/book` (free queues only;
  paid refused → cannot bypass payment), `/walkin`, `/verify`, `/:id/cancel`,
  `/:id/status`, `/:id/extend`. All requireAuth; authz enforced server-side.
- `POST /api/payments/mock-pay` (PAYMENT_PROVIDER=mock only) — dev mock
  payment + atomic bookTicketTx + payment columns; refund route skips the
  bank call under mock.
- Migration `20260815000000_payment_intents.sql`: payment_intents table (RLS
  enabled, NO policies → PostgREST denied; backend-only) +
  `ameria_order_id_seq` (start 4542001 sandbox range). **Must be applied to
  live DB** (`supabase db push` or paste in SQL editor).

**Client**:
- `src/lib/api-client.ts` — fetch wrapper, attaches Supabase access_token,
  base `EXPO_PUBLIC_API_URL`.
- `src/lib/api/payment.ts` — `startRedirectBooking(queueId/slot/assignment)`
  → backend initiate; `completeRedirectBooking(orderId)` → backend status;
  `payAndBook` (mock) → backend `/api/payments/mock-pay`; `refundTicket` →
  backend refund for ALL providers (mock skips bank call server-side).
  finalizePaidBooking/getOrgRates deleted.
- `src/lib/api/tickets.ts` — mutations (bookTicket/cancelTicket/
  updateTicketStatus/verifyTicket/registerWalkin/extendCheckInDeadline) are
  now backend calls via apiFetch; only reads (getQueueTickets/getMyTickets/
  checkActiveTicket) stay on PostgREST. verifyTicket now takes
  (queueId, code) — lookup is server-side. Dead `joinQueue` deleted.
- `src/lib/payment/vpos.ts` — now `backendVposProvider` placeholder (throws);
  all Ameria code removed from client. `index.ts` — hardcoded sandbox creds
  + EXPO_PUBLIC_VPOS_* config deleted.
- `callback.tsx` — consumes backend redirect params (status/orderId/queueId/
  error), polls status endpoint only as fallback. `book.tsx` passes no
  price/userId/backUrl. `redirect.ts` — getPaymentBackUrl removed.
  `pending-booking.ts` + `scripts/vpos-proxy.mjs` deleted.
- verify deep-link + monitor VerifyTab no longer pre-query tickets by code —
  single backend verify call.
- `.env.example`: EXPO_PUBLIC_API_URL added; all VPOS creds removed.

- `src/routes/orgs.ts` — POST/GET /api/orgs, GET/PATCH/DELETE /api/orgs/:id. `getOrgRole` in
  `src/lib/orgs.ts` (owner|staff|null). PATCH whitelist — protected: commission_rate,
  flat_fee, subscription fields (403 field_not_editable). DELETE 409 on FK.
- `src/routes/operators.ts` — operators list (GET /api/queues/:queueId/operators?orgId=),
  invite (409 already_invited), pending list, PUT /api/operators/:operatorId/assignments,
  PATCH queue-operators/:id/status, DELETE queue-operators/:id + invitations/:id,
  invitations mine (enriched queue_name/org_name/invited_by_name)/check/redeem,
  assignments GET (queue/org/all with global+local) + POST/PATCH/DELETE (409
  assignment_in_use). All requireAuth; authz via orgRole/getStaffRole.
- Client rewired: `src/lib/api/organizations.ts`, `operators.ts`, `invitations.ts`,
  `queue-assignments.ts` → backend apiFetch (reads+mutations). inviteOperator returns
  PendingInvitation, call sites try/catch.
- **Fixes found in verify**: `src/lib/api-client.ts` only sends Content-Type when body
  present (Fastify v5 400 FST_ERR_CTP_EMPTY_JSON_BODY on bodyless DELETE); ApiFetchOptions
  method gained 'PUT'; @fastify/cors v11 default methods GET,HEAD,POST → explicit
  GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS in `backend/src/app.ts`; jwks.ts JsonWebKey
  import (node:crypto has none) → local interface.

- src/routes/monitors.ts — GET /api/queues/:queueId/monitors (staff), POST (owner, 409
  already_exists, creates GoTrue user via src/lib/gotrue.ts admin API, returns
  email+password ONCE), PATCH .../monitors/password (owner, min 6 chars). Password
  NEVER stored — migration 20260816000000_monitor_credentials.sql dropped
  queue_monitors.password + get_queue_monitor_credentials RPC (plaintext leak fix).
  Requires SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (backend-only env). Gotrue quirk:
  admin ?email= and ?filter=email&keyword= return wrong/empty results — fetch
  per_page=1000 + exact match in JS.
- `src/routes/analytics.ts` — GET /api/orgs/:orgId/analytics/free|premium (owner-only,
  period 24h|7d|30d|90d|1y|all). Free: queue summary + ticket status counts + top 5
  queues. Premium: revenue/fees/netPayout, ticket volume, daily/weekly trends, category
  stats, global + per-queue assignment stats (tickets via ticketCountByAssignment),
  per-operator ticketsHandled (assignment-based — tickets table has NO operator_id).
  `countStats` returns Omit<TicketStats,'total'> (spread + explicit total).
- `POST /api/orgs/:id/subscription` — owner-only, planId must exist in
  subscription_plans; sets subscription_tier/start/end AND commission_rate/flat_fee
  from plan row; free → end=null. Invalid plan → 400 invalid_plan.
- Client rewired: `src/lib/api/analytics.ts` (getFreeAnalytics/getPremiumAnalytics via
  apiFetch, periodLabel attached client-side), `changeSubscription` in organizations.ts,
 hashes, bcryptjs), GET /api/auth/me,
  POST /api/auth/email-exists. Signup inserts auth.users (on_auth_user_created
  trigger auto-creates profiles row) + sets is_queue_owner/is_operator. Tokens:
  HS256 signed with AUTH_JWT_SECRET (defaults to SUPABASE_JWT_SECRET) — same secret
  means PostgREST still accepts them for reads; exp 7d.
- Client auth off Supabase: `src/lib/token-store.ts` (AsyncStorage token +
  getAuthUserId JWT sub decode), `src/lib/api/auth.ts` (login/signup/me/emailExists),
  `src/contexts/auth.tsx` rewritten (backend calls; `supabase.auth.setSession` seeds
  the PostgREST session with the backend token; autoRefreshToken now false in
  supabase.ts; signOutLocal() = clear token + local supabase signout). monitor
  detection by `qm-*@arrivio.app` email only (user_metadata gone). operator.tsx
  email check via backend. Test users' passwords were reset to `testpass123`
  (dev only). Real-time hook still uses supabase.channel (phase 7 will replace).
- Backend tsconfig: module/moduleResolution node16 (TS6 hoisted from root
  deprecated node10).
Migration plan phases: 0 skeleton ✅, 1 payments ✅, 2 booking/ticket writes ✅,
2 booking/ticket writes ✅, 3 org/operator mgmt + invitations ✅ (smoke-tested via
minted HS256 token + Playwright UI: owner dashboard reads, invite→pending→remove),
4 monitors ✅ (kill Edge Functions), 5 analytics/subscriptions ✅,
6 auth off Supabase ✅ (backend login/signup/me/email-exists; UI login/signout
round-trip verified via Playwright), 7 realtime → WS ✅ (pg_notify trigger on
tickets → backend sql.listen → ws server on /ws, subscribe msg with Bearer token,
change signal only — clients refetch via RLS-filtered PostgREST; client hook
useQueueTicketsRealtime rewritten (WS + reconnect, no supabase.channel); live
UI update verified via Playwright: external booking appeared without reload).
Phase 8 hardening (security holes closed):
- Migration `20260816130000_harden_privileged_fields.sql` — BEFORE UPDATE triggers on
  profiles (is_queue_owner/is_operator) and organizations (commission_rate, flat_fee,
  subscription_*) raise for PostgREST roles (authenticated/anon); backend service-role
  connections exempt (current_setting('role')). Verified live: self-grant 400 P0001,
  self-edit rates 400, benign profile edits + backend subscription route still 200.
- Migration 20260816140000_narrow_rls_read_leaks.sql (applied live): profiles select policy narrowed to own row (+is_admin); any_queue_access rewritten - ticket-holder clause dropped (was: any customer could read the whole queue's tickets), global is_queue_owner flag replaced with per-queue check; monitors keep ticket reads (verify screen). Guarded by backend/tests/rls.test.ts (policy qual + function body assertions).
- Edge Functions: already removed from repo (only supabase/functions/.gitkeep left);
  queue_monitors plaintext passwords already dropped in phase 4.
- e2e/home.spec.ts: real sign-in round-trip smoke (needs backend + test user);
  test.setTimeout(120s) because Metro dev bundle rebuilds on first hit.

**Backend tests** (`backend/tests/`, vitest 4, `npm test` in `backend/`):
- Integration tests via Fastify `app.inject()` against the LIVE DB - fixtures created through real routes (signup/login) + direct SQL for queues; cleaned up in afterAll (tickets -> payment_intents -> assignments -> queues -> orgs -> auth.users).
- `tests/helpers.ts` - `getApp`/`closeApp` (app singleton), `createUser`/`login`/`createOrg` (real routes), `createQueue` (direct SQL), `auth()` header helper, `freshUser` per-test pattern (one active ticket per user!), `cleanupFixture`.
- `auth.test.ts` (7) - signup/login/me/email-exists incl. 401/400/409/duplicates.
- `tickets.test.ts` (10) - book (auth/closed/paid-bypass/double-book 409), cancel authz, status transitions, verify, walkin staff-only, extend.
- `payments.test.ts` (13) - ameria lib mocked (vi.mock) with `paid: true` + amount; initiate (free-queue 400, provider failure 502, intent row + seq), mock-pay atomic fees (25 -> 1.25 fee / 23.75 payout), callback (paid/amount-mismatch/idempotent/unknown 404), status (payer-only, 404 others), refund authz.
- Gotchas: numerics come back as STRINGS from postgres.js - `Number()` before assertions; mock-pay response ticket lacks payment cols (query DB instead); status/:orderId is payer-only (404 for everyone else); duplicate pending intents are ALLOWED (409 only on active tickets); `logger: true` pino output pollutes test stdout (expected).
- Config `tests/vitest.config.ts`: root resolved to backend, `pool: forks`, `fileParallelism: false`, PAYMENT_PROVIDER=mock. ~100s (bcrypt hashing dominates).

Verify status: backend tsc build ✅, boots + /health ✅, client tsc ✅,
eslint ✅, jest ✅. Phase 3-5 smoke-tested live via minted HS256 token +
Playwright UI. Backend running: `backend/server.pid` (dist/server.js,
localhost:3000). Web dev: expo start port 8081.

### Monetization model decided: subscriptions only, no ticket money (current session)

Decision (pre-launch, breaking changes allowed):
- **Paid queue = informational flag.** The customer sees the price and pays the organizer at
  the venue; the platform collects nothing → no chargebacks, no KYC, no payouts, no
  third-party payment APIs. `queues.is_paid` + `ticket_price` are display fields.
- **Revenue = account subscriptions only** (account-scoped, H1–H5).
- Org delete policy: never standalone (409 `org_not_deletable`); only with the account.
  On account deletion the subscription is cancelled with **no refund**.

Implemented:
- `book.tsx` no longer calls any payment API — always `bookTicket`; price is shown as
  "pay at the venue" (`book.payAtVenue`) and the public queue page shows
  `queue.paidPrice` ("Paid · 10.00 USD — pay at the venue").
- Backend `POST /api/tickets/book` accepts paid queues (removed `Queue requires payment`).
- Ticket payments FROZEN with a header note in `backend/src/routes/payments.ts`:
  `/api/payments/initiate`, `/api/payments/mock-pay`, `/api/payments/refund` are unused by the
  app but kept green (tests) for a future sub-merchant/holdback model. Live there:
  `/ameria/callback` (subscription finalize) + `/status/:orderId` (subscription polling).

Cleanup done in the same pass:
- Deleted `organizations/[id]/payments` screen (payouts/paid tickets/refund), its org-page
  ActionChip and its i18n keys; client `payAndBook` / `startRedirectBooking` /
  `refundTicket` / `getOrgPayoutHistory` / `getOrgPaidTickets` / `getOrgAnalytics` removed;
  client `fees.ts` removed; dead `deleteQueue` + `queue.manage.sectionDanger` /
  `deleteQueue` / `book.payNow` keys removed.
- `TASKS.md` §J holds the payout-model options, the B2C monetization ideas and the two open
  policies (freed-slot allocation, forecast drift/slot-shift). I11 tracks the
  `tickets.user_id` / `payment_intents.user_id` CASCADE → SET NULL fix.

Tests: backend 39 passed / 3 skipped (the paid-queue test now asserts booking works without
payment); tsc (client+backend), eslint, jest clean.

### Subscription on the account + queue scope switching (previous session)

Follows the account↔org model work. Implemented G5, H1–H6 from `TASKS.md`.

**DB (applied live + migration files):**
- `queue_org_ownership_guard`: `queues_insert_authenticated` / `queues_update_owner` now also
  require `is_org_owner(organization_id)` (or `is_admin()`), so a queue owner can no longer
  attach a queue to someone else's org.
- `account_subscriptions` (H1): `owner_id` PK → profiles, `plan_id`, `tier`,
  `commission_rate`, `flat_fee`, `started_at`, `expires_at`; RLS on, **no policies**
  (backend-only, like `payment_intents`). Trigger `profiles_create_subscription` seeds a
  free row per account; backfilled from each owner's org subscription.
- `payment_intent_account_subscription_kind`: `payment_intents_kind_check` now also allows
  `queue_id null + org_id null + plan_id not null` (account subscription intents).
- `queues.organization_id` may be NULL + `queues.visibility` (see previous session).

**Backend:**
- New `src/routes/account.ts`: `GET /api/account/subscription` (creates a free row if
  missing), `POST /api/account/subscription` (free switch; paid → 400 `payment_required`),
  `POST /api/account/subscription/initiate`, `POST /api/account/subscription/mock-pay`.
  Registered in `app.ts`.
- `routes/orgs.ts`: all three org-scoped subscription endpoints **removed** (H2/H5), along
  with their now-unused imports.
- `routes/payments.ts`: `accountRates(ownerId)` helper — **fees come from the queue owner's
  account subscription** (H3), used by both `/initiate` and `/mock-pay`; callback finalizes
  account subscriptions via `if (current.plan_id && !current.queue_id)` and redirects with
  `planId`; refund query uses a **LEFT JOIN** on organizations so personal queues are
  refundable by their owner (H6 partial).

**Client:**
- `src/lib/api/account.ts` — `getAccountSubscription` / `applyAccountSubscription`
  (local `AccountSubscription` type; the table post-dates the last type generation).
- `src/lib/api/payment.ts` — subscription helpers are account-scoped (`{ planId }`), and
  `completeRedirectBooking` reports `planId` for subscription checkouts.
- `src/app/(app)/account/subscription.tsx` — moved from `organizations/[id]/subscription`
  (deleted); menu entry in `header-right.tsx`; org page Subscription chip removed; callback
  redirects there.
- Analytics screen gates premium on the **account** subscription (H4).
- Queue manage screen: **Scope & visibility** section (attach/detach org, shows listed state) — G5.

**Tests:** new `backend/tests/subscription.test.ts` (4) — free default, paid-without-payment
guard, premium mock checkout, and premium fee application on a $25 ticket (0.80 fee with
2% + $0.30, proving fees come from the account). Suite: 39 passed / 3 skipped.

**Note:** `src/types/database.ts` does not yet include `account_subscriptions`; regenerate
when convenient (H7).

### Account ↔ Organization 1:1 + personal queues (previous session)

Model change: one account = one organization (auto-created, verification-gated),
and anyone can create queues. Implemented F1–F4 + G1–G3 from `TASKS.md`.

**DB (applied live + migration files):**
- `account_org_1to1`: `organizations.status ('draft'|'pending'|'confirmed'|'rejected')`,
  `submitted_at`, `reviewed_at`, `review_note`; multi-org owners deduped (oldest org kept,
  queues/assignments/payouts re-pointed); unique `organizations_owner_id_uidx`; trigger
  `profiles_create_org` creates a draft org (`<first name> organization`) when
  `profiles.is_queue_owner` flips true; pre-existing orgs backfilled to `confirmed`.
- `queue_visibility_optional_org`: `queues.organization_id` nullable, FK `on delete set null`,
  `queues.visibility ('listed'|'unlisted')`, check `listed → organization_id IS NOT NULL`.
- RLS: `queues_insert_owner` (required `is_queue_owner`) replaced by
  `queues_insert_authenticated` (`auth.uid() = owner_id` only).
- Regenerated `src/types/database.ts` (also picked up the previously-missing
  `get_queue_operator_count` / `get_next_ticket_number` RPCs → old book.tsx tsc errors gone).

**Backend:**
- `auth.ts`: `GET /api/auth/me` + getProfile now return `is_admin`; signup comment notes the
  org trigger.
- `orgs.ts`: `POST /api/orgs` 409 `org_exists`; `GET /api/orgs` → `{ org, orgs }`;
  `POST /api/orgs/:id/submit` (owner, draft/rejected → pending, 409 already_confirmed/pending);
  `GET /api/admin/orgs?status=` + `PATCH /api/admin/orgs/:id/status` (is_admin);
  `DELETE /api/orgs/:id` → 409 `org_not_deletable`; status/review fields in `PROTECTED`.
- `lib/orgs.ts`: `getMyOrganization`, `isAdmin`.

**Client:**
- `getMyOrganization()` (+ deprecated array helper), `submitOrganizationForConfirmation`,
  `getPendingOrganizations`, `reviewOrganization`; `deleteOrganization` documented as blocked.
- `guards.tsx` gains `role="authenticated"`.
- Wizard `queues/create.tsx`: step 1 is now a **scope chooser** (My organization vs Direct link
  only, with descriptions), no org list/auto-skip; writes `organization_id` + `visibility`;
  wrapped in `RequireRole role="authenticated"`.
- Org page: status badge + submit-for-confirmation box (`org.status.*`, en/es).
- Dashboard: "Not confirmed" badge; single org.
- New admin screen `src/app/(app)/admin/orgs.tsx`, entry in the header menu for admins.
- Browse (`getActiveQueues`, `getOrgsByCategory`) filters `visibility='listed'` + non-null org.

**Verified:** tsc (client+backend), eslint, jest, backend vitest 35 passed/3 skipped.
Live: signup→draft org; 409 second org; submit→pending; admin confirm/reject; non-owner can
insert an unlisted org-less queue (PostgREST 201), spoofed owner_id 403, `listed`+no-org 400,
unlisted hidden from browse but readable by id.

**Test suite fix:** `tests/vitest.config.ts` pins `AMERIA_TEST_OVERRIDE=false` (backend/.env
sets true, which skips the amount check and broke the mismatch test). `payments.test.ts` now
cleans intents in `afterEach` (leaked pending intents could finalize the wrong queue).

### Monetization + Analytics + Global Assignments + vPOS (prior session)

**Objectives**: Paid queues (commission per ticket), premium subscription ($99/mo lower rates), mock payment service (swappable), refund flow, analytics dashboard (free/premium), global org-scoped assignments. Payment provider abstraction: mock / vPOS sandbox / vPOS live. `EXPO_PUBLIC_PAYMENT_PROVIDER` = `mock` (default) | `vpos-test` | `vpos-live`. Details in `src/lib/payment/index.ts`.

### Done

- DB migration `20260725221700_paid_queues.sql`: paid_queue flag + price/currency on queues, payment tracking on tickets, subscription on orgs, subscription_plans + payouts tables.
- DB migration `20260725233800_global_assignments.sql`: scope + organization_id on queue_assignments, nullable queue_id on queue_assignments + operator_assignments.
- TypeScript types (`src/types/database.ts`) regenerated from Supabase.
- Mock payment service: `mock.ts` (processPayment, refundPayment), `fees.ts` (calculateFees), `index.ts`.
- Paid queue toggle + price/currency in create queue wizard (step 3).
- Booking flow (`book.tsx`): uses `payAndBook` for paid queues.
- Refund flow: `refundTicket()` API + refund button (danger variant, confirm dialog) in payments page.
- Org subscription page (`organizations/[id]/subscription/`): plan cards, upgrade/downgrade.
- Org detail page: Payments + Analytics buttons in header.
- Payments page (`organizations/[id]/payments/`): payout history + paid tickets with refund.
- Analytics dashboard (`organizations/[id]/analytics/`):
  - Free: queue summary (status, mode), ticket status breakdown, top 5 queues.
  - Premium: revenue/fees/payout cards, 7d/30d volume, daily bar chart (14d), check-in rate + avg times, service popularity (top + unused), operator workload, queue performance (completion/no-show), category usage.
  - Global assignments included: `queue_assignments` query uses `.or()` for scope=org + queue-level. operator_assignments includes null queue_id. Names labeled "Global" when scope=org. UI shows 🌐 icon.
- Operators screen (`owner/queues/[id]/operators.tsx`): two-list tree (Global + Queue), uses `getAllAssignments()` + `setOperatorAssignments()` (direct delete+insert).
- `src/lib/api/operators.ts`: `getQueueOperators`, `getMyOperatorAssignmentIds` accept optional orgId to include global assignments; `setOperatorAssignments` uses direct delete+insert.
- `src/lib/api/queue-assignments.ts`: `getOrgAssignments`, `getAllAssignments`, `createOrgAssignment`.
- `src/app/(app)/operator/index.tsx`: passes orgId to `getMyOperatorAssignmentIds` for ticket counts.
- `src/app/(app)/operator/queues/[id].tsx`: loads queue first, passes orgId for global assignments in ticket filtering + operator list.
- i18n (en + es): refund, analytics, global assignment keys.
- vPOS provider layer (`src/lib/payment/`): `types.ts` (PaymentProvider iface: sync vs redirect modes), `mock.ts` (sync), `vpos.ts` (AmeriaBank vPOS 3.1 REST: InitPayment → hosted pay page `/Payments/Pay?id=` → BackURL callback → GetPaymentDetails confirm; RefundPayment needs amount; CancelPayment within 72h), `index.ts` (env selector `EXPO_PUBLIC_PAYMENT_PROVIDER`), `pending-booking.ts` (AsyncStorage booking intent), `redirect.ts` (back URL / open hosted page).
- Booking redirect flow: `startRedirectBooking()` stashes intent + InitPayment; `src/app/(app)/payment/callback.tsx` route (BackURL target) → `completeRedirectBooking()` → GetPaymentDetails → `finalizePaidBooking()` (shared with mock `payAndBook`).
- `refundTicket(ticketId, paymentId, amount?)` now passes amount (vPOS requires it); payments page passes `amount_paid`.
- vPOS test creds (sandbox defaults in code, from PDF): ClientID `04bb81c0-cc5f-4953-abd1-304e84948d55`, user `3d19541048`, pass `lazY2k`; test card `4083060013681818` 05/28 CVV 233; OrderID range 4542001-4543000; amount 10 AMD. Test gateway currently returns HTTP 500 on InitPayment even with wrong creds — merchant likely not activated (bank asked to confirm receipt by email). Do NOT burn sandbox requests until user confirms.
- `.env.example` documents all `EXPO_PUBLIC_VPOS_*` vars.
- All commits pushed to `origin/main`.

### Active

(none)

### Blocked

- vPOS sandbox verification: test gateway returns HTTP 500 on InitPayment (even with deliberately wrong creds) — likely test merchant not activated. Bank asked to confirm receipt by email; user must confirm + ask bank to activate before sandbox testing (budget: ≤2 successful requests; need ≥5 successful payments for bank to consider testing complete).
- Pre-existing tsc errors in `book.tsx` + `tickets.ts`: RPC `get_queue_operator_count` + `get_next_ticket_number` not in generated types. Not caused by this work.

### Next

1. Confirm test merchant activation with bank, then 1-2 sandbox calls (InitPayment, then full pay flow via Playwright w/ test card if InitPayment works).
2. Future: move vPOS creds to server-side proxy (Supabase Edge Function) for production; attendance mode enable; E2E tests; new feature.

### Relevant files

- `supabase/migrations/20260725221700_paid_queues.sql`
- `supabase/migrations/20260725233800_global_assignments.sql`
- `src/types/database.ts`
- `src/lib/payment/` — `types.ts`, `mock.ts`, `vpos.ts` (backend placeholder), `index.ts`, `fees.ts`, `redirect.ts`
- `src/lib/api/payment.ts`, `analytics.ts`, `queue-assignments.ts`, `operators.ts`
- `src/app/(app)/payment/callback.tsx`
- `src/app/(app)/organizations/[id]/payments/index.tsx`
- `src/app/(app)/organizations/[id]/analytics/index.tsx`
- `src/app/(app)/organizations/[id]/subscription/index.tsx`
- `src/app/(app)/owner/queues/[id]/operators.tsx`
- `src/app/(app)/queues/create.tsx`
- `src/app/(app)/user/queues/[id]/book.tsx`
- `src/app/(app)/operator/index.tsx`
- `src/app/(app)/operator/queues/[id].tsx`
- `src/i18n/locales/en.json`, `es.json`
