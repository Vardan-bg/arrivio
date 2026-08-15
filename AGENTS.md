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

## Caveman mode

Enabled for this project (terse output). `/caveman <level>` to change level,
"normal mode" to pause. Once we have more instruction files worth shrinking,
run `/caveman-compress` on them for permanent input-token savings.

## Session work

### Monetization + Analytics + Global Assignments + vPOS (current session)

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
- `src/lib/payment/` — `types.ts`, `mock.ts`, `vpos.ts`, `index.ts`, `fees.ts`, `pending-booking.ts`, `redirect.ts`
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
