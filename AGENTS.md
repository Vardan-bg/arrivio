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
- **supabase** — direct DB/schema access. Currently `enabled: false` in
  `opencode.json` — flip to `true` and fill in `--project-ref` +
  `SUPABASE_ACCESS_TOKEN` once a Supabase project exists.

## Session work

### Backend migration: Supabase → Node.js/Fastify (current session)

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
  subscription screen uses it (server sets rates from plan).
- `src/routes/auth.ts` — POST /api/auth/login|signup (bcrypt verify/hash vs
  auth.users.encrypted_password — GoTrue `$2a# Arrivio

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
- **supabase** — direct DB/schema access. Currently `enabled: false` in
  `opencode.json` — flip to `true` and fill in `--project-ref` +
  `SUPABASE_ACCESS_TOKEN` once a Supabase project exists.

## Session work

### Backend migration: Supabase → Node.js/Fastify (current session)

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
