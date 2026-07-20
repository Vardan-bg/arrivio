# Arrivio — Development Plan

> Derived from q-master (TASKS.md, ARCHITECTURE.md, data-model.puml) parity analysis, adapted to
> Expo + Supabase stack. Status: 2026-07-21.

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

1. Operator duty: call next / start serve / complete / no-show per ticket; filtered view by
   operator's assigned categories (ticket routing) — q-master Phase 2 parity.
2. Realtime: Supabase Realtime subscriptions on tickets for position/wait updates on user ticket
   card + operator duty page (replace 10s polling).
3. Walk-in mode: one-tap "Join now" (skip date/time steps, slot=now).
4. Booking policies: prevent double-booking (one active ticket per queue per user, enforce in
   bookTicket + DB unique partial index), enforce per-slot capacity from slot_config.
5. Position recompute on cancel (close gaps) or document append-only positions.

## Phase C — Verification + notifications

1. QR: ticket QR generation (confirmation payload), operator scan-to-check-in (set checked_in_at).
2. Geolocation check-in: verify user within queue radius (expo-location already present).
3. OTP fallback: 6-digit code via email (Supabase Edge Function + email provider).
4. Notifications: ticket_called / position<5 / completed via Expo push tokens + notifications
   table rows; Edge Function trigger on ticket status change.

## Phase D — Attendance mode + analytics

1. Attendance: RSVP flow (no position), roster view for owner/operator, QR check-in.
2. Analytics: nightly snapshot job → analytics_snapshots (Supabase scheduled Edge Function /
   pg_cron), owner dashboard: volume, avg wait, avg service, per-operator efficiency, per-category.

## Phase E — Scale

- Payments (Stripe) for paid bookings.
- Multi-tenant hardening (org-level RLS audit).
- Offline caching + PWA polish, kiosk/tablet mode for operators.
- Print service (only if needed; low priority vs q-master).
- Admin dashboard (platform-wide).

## Known technical debt

- Legacy `categories` TABLE (per-queue tree) is superseded by `queue_assignments`; 0 tickets use
  `tickets.category_id`. Deprecate table + FK. NOTE: top-level `QUEUE_CATEGORIES` constant
  (healthcare/finance/...) on `queues.category` is INTENTIONAL (org/queue classification) — keep.
- ticket_status uses 'pending' where product language is "Waiting" — consider enum rename
  (pending → waiting) with migration; touches operator filters.
- Dashboards use hidden headers + inline header dupes — unify with visible headers everywhere.
- No automated tests — add Playwright e2e for: browse→book→cancel, operator call-next, guards.
