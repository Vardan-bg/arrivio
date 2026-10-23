# attnd.io — Development Plan

> Derived from q-master (TASKS.md, ARCHITECTURE.md, data-model.puml) parity analysis, adapted to
> Expo + Supabase stack. Written 2026-07-21.
>
> **Superseded as the working backlog by `TASKS.md`** (sections F–L plus the I-series). Phases
> B–F below are largely done: account↔org + verification (F), personal queues (G), account
> subscriptions (H), attendance MVP, and the multilingual SEO/i18n + public-site work. Read this
> doc for the original phase framing; read `TASKS.md` for what is actually open.

## Current state (done)

- Auth: 3 roles (user/owner/operator), role guards, role switcher, role-aware sign-in/out routing.
- Owner: orgs CRUD, queue create wizard (3 modes), edit (hours, status, location), operators
  (invite + token redeem, assignment tree, activate/deactivate), assignment tree editor,
  closed-queue report.
- User: location-aware browse (category → org → queue), queue preview (hours, services, live
  count + est wait), booking wizard (service leaf → date → time → confirm), ticket card
  (TKT-number + confirmation code), cancel booking, my tickets.
- Operator: duty page (ticket list, call next), invitation accept page.
- Platform: i18n (en/es), themed UI kit (Button/Segmented/colors), header back+home/sign-out,
  location context (GPS + manual override).

## Phase B — Operator tools + booking correctness (next)

> Status 2026-10: closed/obsolete — see `TASKS.md` §I2. Duty actions, WS realtime,
> double-book/per-service capacity and position recompute shipped; the category-filtered
> view and customer one-tap walk-in belonged to the retired legacy `categories`/walk-in
> FIFO (operator filtering is by assignment/service now).

1. Operator duty: call next / start serve / complete / no-show per ticket; filtered view by
   operator's assigned categories (ticket routing) — q-master Phase 2 parity.
2. Realtime: Supabase Realtime subscriptions on tickets for position/wait updates on user ticket
   card + operator duty page (replace 10s polling).
3. Walk-in mode: one-tap "Join now" (skip date/time steps, slot=now).
4. Booking policies: prevent double-booking (one active ticket per queue per user, enforce in
   bookTicket + DB unique partial index), enforce per-slot capacity from slot_config.
5. Position recompute on cancel (close gaps) or document append-only positions.

## Phase C — Verification + notifications

> Status 2026-10: QR shipped (attendance + queue tickets); notifications infra (J1) plus an
> email channel are live (reminders fall back to email when the user has no device token).
> **Geolocation check-in is cancelled by product.** OTP fallback is covered by the check-in
> code in the attendance confirmation email plus manual staff lookup.

1. QR: ticket QR generation (confirmation payload), operator scan-to-check-in (set checked_in_at).
2. ~~Geolocation check-in: verify user within queue radius~~ — **cancelled (product decision,
   2026-10-17)**.
3. OTP fallback: 6-digit code via email (Supabase Edge Function + email provider).
4. Notifications: ticket_called / position<5 / completed via Expo push tokens + notifications
   table rows; Edge Function trigger on ticket status change.

## Phase D — Attendance mode + analytics

Detailed scope, explicit MVP boundary, deferred backlog, schema direction, and acceptance criteria:
[`ATTENDANCE_MODE_PLAN.md`](./ATTENDANCE_MODE_PLAN.md).

1. Complete Phase 0 foundation and schema safety from attendance plan.
2. Implement Phase 1 MVP: public RSVP, capacity/waitlist, roster, QR/manual check-in, no-show,
   audit, export, and basic attendance analytics.
3. Add attendance-specific analytics; do not reuse queue wait-time metrics where they do not apply.

## Phase E — Scale

- Monetization = **account subscriptions only**. Paid queues are informational ("pay at the
  venue"); the platform never collects ticket money → no chargebacks, no payouts, no KYC.
  Ticket-payment endpoints are frozen pending a bank answer on sub-merchants/holdback
  (see `TASKS.md` §J).
- Tenant isolation hardening: RLS **and** backend authorization (the backend DB connection
  bypasses RLS). Track before production exposure, including org-less account-owned queues,
  public data and guest access; staged scope and acceptance in
  [`TENANT_ISOLATION_AUDIT.md`](./TENANT_ISOLATION_AUDIT.md), tracked under `TASKS.md` I4.
- Offline caching + PWA polish, kiosk/tablet mode for operators.
- Print service (only if needed; low priority vs q-master).
- Admin dashboard (org verification review exists; platform-wide next).

## Phase F — Personal (org-less) queues + org verification

> Actionable, tracked breakdown (incl. account↔org 1:1 and subscription-on-account):
> [`TASKS.md`](./TASKS.md). The bullets below are the narrative summary.

Goal: anyone can create a queue; discovery is a separate, earned state.

1. Creation gating — make queue creation a base user capability:
   - Drop the `profiles.is_queue_owner` requirement from the `queues` insert RLS
     (`20260716140312_rls_policies.sql:110-115`).
   - Drop `RequireRole role="owner"` around the wizard (`src/app/(app)/queues/create.tsx:831`).
   - Reframe owner dashboard as "My queues" (personal + org), not org-only.
2. Scope + visibility chosen on the first wizard step (replaces the org picker), with
   inline descriptions for both options:
   - **Organization queue** — requires a confirmed/allowed org; listed in browse/search.
   - **Direct-link queue (no org)** — create immediately; accessible by link/QR only, never listed.
   - Schema: `queues.organization_id` nullable (decide `on delete cascade` vs `set null`),
     optional explicit `queues.visibility ('listed' | 'unlisted')` with constraint
     `listed → organization_id IS NOT NULL`.
3. Org verification + search visibility (new):
   - `organizations.status ('pending' | 'confirmed' | 'rejected')` + admin confirm flow.
   - Browse/global search lists only `confirmed` orgs; show a "Not confirmed" badge on owner
     org cards/pages.
   - Decide: allow attaching queues to a pending org (queue stays unlisted until confirmed)
     vs block attach until confirmed.
4. Downstream when `organization_id` is null:
   - Fees: platform defaults (already `0.03` / `0.50` fallback in
     `backend/src/routes/payments.ts:238-241,328`) — surface these rates in the wizard.
   - Payouts: `payouts.organization_id NOT NULL` → block `is_paid` on direct-link queues for
     MVP, or add a payout target (owner).
   - Analytics: add a personal scope keyed by `owner_id`; check `organizations o on
     o.id = q.organization_id` joins that would drop null-org queues.
   - Public page branding: no org name/logo → fall back to owner display name; handle null
     `organization:organizations(name)` embed in `getQueueById`.
   - Access: `queues_select_public_active` (`status='active'`) already permits by-id access, so
     "unlisted" = not listed, not access-controlled. Decide if truly private queues are needed.
5. Migration path: allow moving a direct-link queue into an org later
   (set `organization_id` + `visibility='listed'`).

Open decisions: org-deletion behavior; who confirms orgs (admin UI does not exist yet);
paid direct-link queues (block vs payout-to-owner); explicit `visibility` enum vs derive from
org presence.

## Known technical debt

- ~~Legacy `categories` TABLE~~ — **dropped** (migration `20261030000000_drop_legacy_categories.sql`,
  live + local). NOTE: top-level `QUEUE_CATEGORIES` constant (healthcare/finance/...) on
  `queues.category` is INTENTIONAL (org/queue classification) — keep.
- ~~ticket_status uses 'pending'~~ — **already `waiting`** in the baseline enum; i18n matches.
- Dashboards use hidden headers + inline header dupes — unify with visible headers everywhere.
  Open (`TASKS.md` §I5).
- E2E: `home.spec.ts` + `attendance.spec.ts` exist; browse→book→cancel, operator call-next,
  scan/manual check-in/undo/no-show and guard cover still missing.
