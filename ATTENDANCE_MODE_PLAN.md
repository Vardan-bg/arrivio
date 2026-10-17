# Arrivio Attendance Mode Plan

Status: MVP implemented; release hardening remains
Last updated: 2026-10-17

## Product decisions (2026-10-17)

- **Email delivery is wired** (Resend via `backend/src/lib/email.ts`; `EMAIL_PROVIDER=resend`).
  Deploy step left: verify a domain in Resend (DNS) — until then the sandbox sender only
  reaches the account owner. The confirmation email carries the check-in code, so a guest can
  be checked in by staff manual lookup without the app (the "OTP fallback" in effect).
- **Geolocation check-in is cancelled.** Not implemented and will not be; the
  `verification_method` enum keeps the value for compatibility.
- **Event visibility is inherited from the queue** (`queues.visibility = listed|unlisted`),
  not stored per occurrence. The MVP list below still says "private, unlisted, and public" —
  treat that as the desired end state if per-event visibility is ever needed; today a third
  level does not exist.

## Product decision

Attendance mode is event registration plus reliable check-in. It is not queue mode with positions removed.

Keep `queues` as shared public parent entity. Add attendance-specific entities instead of adding many nullable fields to `tickets`.

Initial target: local organizations, classes, workshops, clubs, community events, and small conferences. Enterprise conference, school, and workforce features remain later modules.

## MVP definition

MVP must support one complete flow:

`share event -> RSVP -> receive confirmation -> arrive -> QR/manual check-in -> organizer sees attendance`

### MVP includes

- One-time attendance event with name, description, location, timezone, start, end, visibility, and optional capacity
- Public shareable event page
- Authenticated RSVP and guest RSVP through secure email/token link
- RSVP states: `going`, `maybe`, `declined`, `cancelled`, `waitlisted`
- Capacity enforcement inside transaction
- FIFO waitlist with automatic promotion and response deadline
- Organizer manual attendee registration
- Confirmation email and calendar download
- Opaque high-entropy QR code per registration
- Manual lookup by name, email, or recovery code
- Online QR scanning from phone, tablet, and web where camera works
- Duplicate scan detection with clear result
- Check-in undo with reason and audit record
- Check-in-only staff role
- Roster filters: all, going, waitlisted, checked in, not checked in, no-show
- Organizer CSV export
- Manual no-show marking after event
- Basic attendance analytics: registrations, checked in, no-show, utilization, conversion rate
- Private, unlisted, and public visibility
- Hidden guest list by default
- Basic accessibility: manual path, large targets, high contrast, text result announcement
- Backend authorization, audit history, and realtime roster refresh

### MVP does not include

- Paid attendance or refunds
- Recurring-event management UI
- Session or agenda check-in
- Offline scanning
- Self-service kiosk mode
- Badge printing
- Apple Wallet or Google Wallet passes
- SMS, WhatsApp, or marketing campaigns
- Custom forms, waivers, or complex consent flows
- Group registration, plus-ones, or seating
- Networking, matchmaking, polls, Q&A, gamification, or sponsor tools
- CRM, calendar bidirectional sync, Zapier, or public API
- RFID, NFC, facial recognition, biometrics, or GPS enforcement
- School SIS, payroll, workforce, or guardian workflows
- Global event discovery marketplace

## State model

RSVP intent and observed attendance must remain separate.

### RSVP state

`invited -> pending_approval -> going`

`going -> cancelled`

`going -> waitlisted -> going`

`maybe -> going`

### Attendance state

`not_checked_in -> checked_in -> checked_out`

`not_checked_in -> no_show`

`no_show -> checked_in`

`maybe` does not consume capacity by default. Only approved `going` registrations count against capacity.

## Planned data model

### `attendance_occurrences`

One actual event date. Stores queue ID, start/end, timezone, capacity override, RSVP open/close times, status, and location override.

MVP creates one occurrence. Schema must support future event series without forcing recurrence UI into MVP.

### `attendance_registrations`

One attendee registration for one occurrence. Stores optional authenticated user ID, guest name/email/phone, RSVP state, attendance state, source, recovery token reference, and timestamps.

Add database uniqueness preventing duplicate active registrations for one attendee and occurrence.

### `attendance_checkin_events`

Append-only operational history. Stores registration, action (`entry` or `exit`), method (`qr`, `manual`, `kiosk`, `offline`), actor, device, device timestamp, server timestamp, operation ID, result, and conflict reason.

### Future tables

- `attendance_sessions` for agenda and session capacity
- `attendance_devices` for registered scanners and kiosks
- `attendance_consents` for waivers, marketing, photo, and accessibility data
- `attendance_invites` for groups, plus-ones, approval, and invitation tokens
- `attendance_notification_jobs` for reliable email, push, SMS, and WhatsApp delivery

## Planned API and UI

### Backend

- `POST /api/attendance/occurrences` creates occurrence
- `GET /api/attendance/occurrences/:id` returns public event details
- `POST /api/attendance/occurrences/:id/rsvp` creates or changes RSVP
- `POST /api/attendance/registrations/:id/cancel` cancels registration
- `GET /api/attendance/occurrences/:id/roster` returns role-filtered roster
- `POST /api/attendance/registrations/:id/check-in` performs idempotent check-in
- `POST /api/attendance/registrations/:id/check-out` records exit
- `POST /api/attendance/registrations/:id/no-show` marks no-show
- `POST /api/attendance/registrations/:id/undo-check-in` reverses check-in with reason
- `POST /api/attendance/occurrences/:id/manual-registration` adds walk-in or organizer entry
- `GET /api/attendance/occurrences/:id/export` returns authorized CSV

All attendance writes go through Fastify. Client-side direct updates to tickets or registrations are not allowed.

### Attendee UI

- Public event page
- RSVP form
- Confirmation page with QR, calendar download, cancellation, and event details
- My attendance page with upcoming and past events

### Organizer UI

- Attendance creation step in queue wizard
- Event detail and roster
- Capacity and waitlist controls
- Manual add, promote, cancel, no-show, and export
- Basic attendance dashboard

### Staff UI

- Event selection
- QR scanner
- Name/email/recovery-code fallback
- Success, duplicate, invalid, cancelled, and waitlist result states
- Roster lookup with minimum necessary personal data

## Security and correctness requirements

- QR payload contains opaque random secret, never personal data
- QR secret is revocable and scoped to one registration and occurrence
- Check-in endpoint accepts idempotency `operation_id`
- Duplicate check-in is atomic at database level
- Capacity and waitlist promotion are atomic at database level
- Staff can check in but cannot edit event configuration
- Kiosk permissions must be separate from staff permissions when kiosk ships
- Every RSVP, promotion, cancellation, check-in, undo, and no-show has actor and timestamp
- Public event pages expose only explicitly public fields
- Guest recovery links are short-lived, revocable, and rate limited
- Attendance WebSocket subscriptions authorize queue and organization membership
- `checked_in` must never be represented by queue statuses such as `called` or `in_progress`
- QR/manual check-in must remain available for accessibility and camera failures
- All occurrence times use explicit event timezone and DST-safe calculations

## Execution phases

### Phase 0: foundation and schema safety

- [ ] Reconcile migration, generated type, and backend ticket-status drift
- [x] Decide whether attendance registration remains separate from `tickets`
- [x] Add attendance occurrence, registration, and check-in-event migration
- [x] Add unique active-registration constraint
- [x] Add transaction-safe capacity and waitlist functions
- [x] Add backend authorization and idempotency integration tests
- [x] Replace four-digit attendance identity with secure QR secrets
- [x] Remove remaining legacy direct client writes
  - Current client attendance mutations use `src/lib/api/attendance.ts` → Fastify; no direct attendance-table writes found in `src/`.
- [x] Fix WebSocket subscription checks

### Phase 1: MVP product flow

- [x] Enable attendance mode in queue creation
- [x] Add public event detail and RSVP flow
- [x] Add guest registration token flow
- [x] Add calendar sharing
- [x] Add optional Resend confirmation email adapter
- [x] Configure email provider (Resend key + `EMAIL_PROVIDER=resend` in `backend/.env`) —
      production step left: verify the sending domain in Resend
- [x] Restore encrypted QR and recovery credentials after page reload
- [x] Add organizer roster and manual registration
- [x] Add QR/manual online check-in
- [x] Add duplicate handling, undo, no-show, and audit history
- [x] Add check-in-only staff screen
- [x] Add CSV export and basic analytics
- [x] Add English and Spanish translations
- [x] Add live backend integration tests
- [ ] Add full staff-console E2E coverage
  - Current `e2e/attendance.spec.ts` covers guest RSVP/recovery and opening owner console; it does not exercise scan/manual check-in, duplicate result, undo, or no-show.
- [ ] Add mobile E2E coverage

### Phase 2: recurring and operational depth

- [ ] Add event series and occurrence generation
- [ ] Add occurrence edit scope: this, future, or all
- [ ] Add custom registration questions and consent records
- [ ] Add group registration and plus-ones
- [ ] Add session check-in and entry/exit
- [ ] Add reliable push/email reminder jobs
- [ ] Add kiosk mode and device registration
- [ ] Add native offline scanner with local outbox and conflict UI

### Phase 3: monetization and integrations

- [ ] Add paid registration, discounts, refunds, and transfers
- [ ] Add Apple Wallet and Google Wallet passes
- [ ] Add badge printing integration
- [ ] Add calendar sync and video meeting links
- [ ] Add webhooks, API, Zapier, and CRM adapters
- [ ] Add SMS and WhatsApp delivery where regionally supported

### Phase 4: enterprise and engagement modules

- [ ] Add agenda, networking, matchmaking, polls, Q&A, and gamification
- [ ] Add sponsors, exhibitors, lead capture, and smart badges
- [ ] Add RFID/NFC access control
- [ ] Add SSO, SIS, payroll, guardian, and workforce integrations
- [ ] Evaluate biometric verification only after legal, privacy, and customer validation

## MVP acceptance criteria

- One attendee cannot create two active registrations for one occurrence
- Concurrent RSVPs cannot exceed configured capacity
- Waitlist promotion cannot promote the same registration twice
- QR check-in succeeds once and returns duplicate result on retry
- Two staff devices cannot silently create conflicting confirmed check-ins online
- Cancelled, waitlisted, and no-show registrations cannot pass normal check-in
- Staff cannot view or mutate organizer-only fields
- Organizer sees roster changes without manual reload
- Public page works without exposing guest list or private attendee data
- Event timezone remains correct across DST changes
- Android, iOS, and web provide manual fallback when camera is unavailable
- Backend tests cover authorization, capacity race, duplicate scan, cancellation, and waitlist promotion
- Playwright covers public RSVP, organizer roster, and staff check-in flows

## Current repository blockers

- `backend/src/lib/booking.ts` remains queue-style by design; attendance uses separate registration flow
- Attendance uses dedicated routes in `backend/src/routes/attendance.ts`; legacy ticket routes remain queue/booking-only
- Legacy `src/app/(app)/operator/queues/[id].tsx` still filters ticket entries by `slot_start`; attendance uses dedicated staff console route
- Attendance migrations applied remotely (`20260818182058 / attendance_mvp` plus secret-recovery and actor-index follow-ups)
- Existing generic ticket status remains separate from attendance state
- `e2e/attendance.spec.ts` covers guest RSVP/credential recovery and opening the owner console; it does not yet exercise check-in actions end to end and tests require configured fixture env vars
- Mobile E2E remains pending; requires a device/emulator runner
- Resend confirmation adapter exists, but deployment provider/key/from-address and live delivery remain unverified
- Attendance reminder scheduling is not implemented; J1 reminders currently target booking tickets only
- Queue and first occurrence are created by separate client requests; occurrence failure can leave an orphan attendance queue
- Confirmation email formats event times in server-local timezone instead of the occurrence timezone
- WebSocket queue authorization and attendance change broadcasts are implemented
- Existing queue four-digit confirmation generation remains unchanged for legacy modes

## Recommended development sequence (2026-10-08)

1. **Close MVP launch gaps:** make queue + first occurrence creation atomic (or safely compensate on
   occurrence failure); configure and smoke-test Resend in deployment; format confirmation times in
   the occurrence timezone; add web E2E for RSVP → QR/manual check-in → duplicate → undo/no-show, and
   run core flow on iOS/Android.
2. **Add attendance reminders:** idempotent notification jobs for registration confirmation and
   event offsets, with cancellation/reschedule handling. Reuse notification infrastructure, but keep
   occurrence notifications distinct from booking-ticket reminders.
3. **Add event series:** series + generated occurrences, then edit scope (this / future / all) and
   recurrence/timezone/DST tests. Keep current single-occurrence flow as simplest path.
4. **Expand operations from customer evidence:** group registration/custom questions first if demanded;
   kiosk/offline check-in only after online scanner reliability and device support are established.
   Paid attendance, wallet passes, and enterprise modules remain outside MVP.

## Benchmark references

- Eventbrite Organizer: https://www.eventbrite.com/organizer/features/organizer-check-in-app/
- Cvent OnArrival: https://www.cvent.com/en/event-marketing-management/onarrival-event-check-in-software
- Whova check-in: https://whova.com/event-management-software/paperless-check-in/
- Swoogo Go Onsite: https://swoogo.events/mobile/go-onsite/
- Ticket Tailor offline check-in: https://www.tickettailor.com/free-checkin-app
- Swapcard offline access control: https://www.swapcard.com/features/onsite-control-access-checkpoints
- Accelevents check-in: https://www.accelevents.com/platform/event-check-in
- Luma check-in: https://help.luma.com/p/check-in
- RSVPify check-in: https://rsvpify.com/event-check-in-app/
- Mindbody scheduling: https://www.mindbodyonline.com/business/scheduling
- SchoolPass attendance: https://schoolpass.com/solutions/attendance-automation/
- Deputy attendance: https://www.deputy.com/features/time-and-attendance
