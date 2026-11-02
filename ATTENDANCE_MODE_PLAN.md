# attnd.io Attendance Mode Plan

Status: MVP implemented; release hardening and competitive roadmap below remain open
Last updated: 2026-10-19

Related: [page builder specification](./ATTENDANCE_PAGE_BUILDER_PLAN.md),
[actionable backlog](./TASKS.md#n--attendance-growth-and-page-builder),
[calendar proposal](./CALENDAR_PLAN.md), [target use cases](./USE_CASES.md).

## Implementation checkpoints (2026-10-19)

- **N1 admission correctness:** normal QR/manual check-in now requires `going`; Maybe no
  longer bypasses reserved capacity. Check-in rereads cancellation under the occurrence row
  lock. A concurrent duplicate regression proves one admission audit record.
- **N2 core implemented locally:** shared notification outbox supports guests, encrypted
  recovery links, stored guest locale, scheduled reminders, expiring worker claims, bounded
  retries, suppression reasons and immutable provider requests with idempotency keys.
  RSVP/promotion/cancellation/reschedule/source-venue changes enqueue atomically through
  database triggers. Old direct attendance email/notification paths were removed.
- Owners can choose reminder times and inspect/retry delivery problems per event date;
  cancelled and past dates retain diagnostics. Default reminders are 24h and 1h, only for
  confirmed attendees. Superseded jobs are cancelled. Booking delivery remains separate.
- Local migrations: `20261102000100_attendance_delivery.sql` and
  `20261102000200_attendance_location_notices.sql`. No hosted migration, deployment, or real
  email/push send was performed. Test scopes isolate attendance workers; `scheduled` attendance
  jobs are excluded from the legacy booking dispatcher.
- Verification: full typecheck/lint/client gate (338 tests), focused backend checks including
  11 delivery tests, and browser editing/delivery diagnostics at desktop and phone sizes.
  **Still open:** production sender/device proof, full staff E2E,
  waitlist claim offers, forms/groups/series/offline, import and expanded reporting.
- **N4 web v1 implemented locally:** typed public bindings, shared renderer, nine blocks,
  layout-only controls for existing fields, separate cover/title, responsive shared rows,
  equal-height Flexbox cards, a centered width cap, templates and phone/tablet preview,
  private autosaved drafts, optimistic conflicts, atomic publish, history restore and design
  reuse on event duplication. Existing RSVP/confirmation/recovery stays inside the renderer.
  En/es static HTML and hydration were verified, including no-JavaScript published content
  and no stale remaining-place claims. Native-device/RTL/large-font and owner-pilot proof
  remain open; see the builder specification for the exact checkpoint.
- **N2 operational updates implemented locally:** owner previews snapshot selected RSVP
  groups for 15 minutes, may queue an owner-only test, then explicitly send. Cancellation
  removes recipients before enqueue; new registrations after preview are not silently added.
  Audited sends and outbox jobs commit together, repeat requests dedupe, stale event previews
  are rejected. Limits: 5 updates/event/24h and 5,000 recipients/update. Text is sent as written;
  marketing opt-in remains separate. Trial messages use the same bounded delivery worker,
  without registering the owner or generating a pass. Local migration `20261102000500` only.
- **N1 recovery privacy:** request logs omit query values/authorization, including default
  404 handling; client errors/stacks omit recovery queries while actual requests retain them.
  Focused production-logger and client regressions cover these boundaries.

## Repository review (2026-10-18)

This is a source review, not a claim that these features have been deployed or passed a new
end-to-end run. Reviewed the attendance plan, TASKS, DEVELOPMENT_PLAN, CALENDAR_PLAN,
DISCOVERY_PLAN, USE_CASES, Operations Room decisions, and the implementation listed below.
The competitive roadmap is a recommendation; the small page builder is explicitly requested
by the owner. All new roadmap items remain unchecked until implemented and verified.

| Capability we wanted | Current source status | Remaining work |
| --- | --- | --- |
| Shareable event, cover, multilingual discovery, guest/account RSVP, My upcoming/past events, calendar download | Implemented | Release/device proof; calendar subscriptions are separate backlog |
| Capacity, separate RSVP/attendance states, FIFO waitlist | Implemented | Promotion currently confirms immediately; no acceptance deadline or expiring offer |
| QR/manual lookup, duplicate detection, undo, no-show, staff console, realtime, CSV, basic analytics | Implemented | Full staff-action E2E, mobile proof, permission/UX review, fast continuous scanning |
| Event with multiple dates and repeat helper | Implemented: explicit dates, weekly/monthly/yearly expansion, batch create, individual edit/cancel | Persisted series rules, exceptions, rolling generation, this/future/all edit scope, course enrollment |
| Queue + initial dates created together | Implemented in one backend transaction | Keep rollback regression coverage; no longer an orphan-queue blocker |
| Confirmation, lifecycle email and operational announcements | Durable account/guest delivery, reschedule/venue notices, retained guest locale; reviewed/audited operational sends and owner-only tests | Production sender verification |
| Timezone-correct confirmation email | Implemented via `formatInZone` | Device/queue timezone mismatch and DST proof across all date-entry paths |
| Scheduled attendance reminders | Implemented in this branch; configurable per date, account/guest jobs with retries and invalidation | Production delivery proof |
| Visibility and privacy | Queue-level `listed` / `unlisted`; hidden guest list | Invite-only/approval access would be a new feature; unlisted is reachable by link |
| Custom questions/consents; groups/plus-ones; sessions/exit tracking | Deferred | Priorities and boundaries below; `checked_out` storage/type alone is not a working checkout flow |
| Kiosk/device registration; offline scanner | Deferred | Dedicated permission/device design; native offline sync and conflict UX |
| Branded page with movable/resizable blocks and live field bindings | Web v1 implemented and locally verified; private drafts/publish/history and shared public renderer | Native/RTL/large-font and owner-pilot proof; [checkpoint](./ATTENDANCE_PAGE_BUILDER_PLAN.md#implementation-checkpoint-2026-10-19) |
| Wallets, badges, video links, calendar sync, API/webhooks/CRM, SMS/WhatsApp | Deferred | Sequence after core reliability; provider/integration selection still required |
| Paid tickets, refunds, discounts, transfers | Original idea, currently frozen | Current product takes no ticket money; changing this needs a separate product/payment decision |
| Networking, polls/Q&A, sponsors, RFID/NFC, enterprise/SIS/workforce/guardian workflows | Deferred modules | Validate a customer need before expansion; no biometric or geolocation enforcement on this roadmap |

Evidence: `backend/src/lib/attendance.ts`, `backend/src/routes/attendance.ts`,
`backend/src/routes/queues.ts`, `backend/src/lib/event-notify.ts`,
`backend/src/lib/email.ts`, `backend/src/lib/reminders.ts`,
`src/components/occurrence-dates-editor.tsx`, `src/components/queue-occurrences.tsx`,
`src/components/attendance-staff-console.tsx`, `src/app/[locale]/events/[id].tsx`,
`backend/tests/attendance-schedule.test.ts`, `backend/tests/queue-create.test.ts`,
`backend/tests/event-notify.test.ts`, and `e2e/attendance.spec.ts`.

## Product decisions (2026-10-17)

- **Email delivery is wired** (Resend via `backend/src/lib/email.ts`; `EMAIL_PROVIDER=resend`).
  Deploy step left: verify a domain in Resend (DNS) — until then the sandbox sender only
  reaches the account owner. The confirmation email carries the check-in code, so a guest can
  be checked in by staff manual lookup without the app (the "OTP fallback" in effect).
- **Geolocation check-in is cancelled.** Not implemented and will not be; the
  `verification_method` enum keeps the value for compatibility.
- **Event visibility is inherited from the queue** (`queues.visibility = listed|unlisted`),
  not stored per occurrence. Unlisted does not provide access control. Truly private or
  invite-only registration is a future capability, separate from discovery visibility.
- **No ticket money:** paid attendance/refunds are frozen under the account-subscriptions
  business model (`TASKS.md` §J). Attendance can display a pay-at-venue price; this plan
  does not reopen ticket checkout.
- **Attendance has no Operations Room:** use roster and attendance-specific reports, never
  ticket positions, service duration, or booking load as attendance metrics.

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
- FIFO waitlist with automatic promotion (response deadline remains future work)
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
- Queue-inherited listed/unlisted visibility (private access remains future work)
- Hidden guest list by default
- Basic accessibility: manual path, large targets, high contrast, text result announcement
- Backend authorization, audit history, and realtime roster refresh

### MVP does not include

- Paid attendance or refunds
- Full event-series management (the explicit-date repeat helper already exists)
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
- A standalone global event marketplace (local public discovery already exists)

## State model

RSVP intent and observed attendance must remain separate.

### RSVP state

Current RSVP states: `going`, `maybe`, `declined`, `cancelled`, `waitlisted`.

Future invitation/approval flow (not current stored states): `invited -> pending_approval -> going`.

`going -> cancelled`

`going -> waitlisted -> going`

`maybe -> going`

### Attendance state

`not_checked_in -> checked_in -> checked_out`

`not_checked_in -> no_show`

Future explicit staff correction: `no_show -> not_checked_in -> checked_in` with audit reason.
Normal check-in currently rejects a no-show registration.

`maybe` does not consume capacity by default. Only approved `going` registrations count against capacity.

## Planned data model

### `attendance_occurrences`

One actual event date. Stores queue ID, start/end, timezone, capacity override, RSVP open/close times, status, and location override.

The current UI creates one or multiple explicit occurrences, including dates expanded by a
repeat helper. No persisted RRULE/series identity or bulk edit scope exists yet.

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
- Durable attendance delivery jobs (reuse/extend the existing notification outbox where
  possible; decide the guest recipient extension before adding a parallel jobs table)
- Page layout revisions and public content, specified in `ATTENDANCE_PAGE_BUILDER_PLAN.md`

## Planned API and UI

### Backend

- `POST /api/attendance/queues/:queueId/occurrences` creates occurrence
- `POST /api/attendance/queues/:queueId/occurrences/bulk` creates an explicit date batch
- `GET /api/attendance/occurrences/:id` returns public event details
- `POST /api/attendance/occurrences/:id/rsvp` creates or changes RSVP
- `POST /api/attendance/registrations/:id/cancel` cancels registration
- `GET /api/attendance/occurrences/:id/roster` returns role-filtered roster
- `POST /api/attendance/occurrences/:id/check-in` performs idempotent check-in
- Future only: a registration check-out endpoint records exit (not implemented)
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

- [x] Add explicit dates and bounded weekly/monthly/yearly repeat expansion
- [ ] Add persisted event series, rolling occurrence generation and exception semantics
- [ ] Add occurrence edit scope: this, future, or all
- [ ] Add custom registration questions and consent records
- [ ] Add group registration and plus-ones
- [ ] Add session check-in and entry/exit
- [x] Add reliable push/email reminder jobs (shared guest/account outbox, 2026-10-19)
- [ ] Add kiosk mode and device registration
- [ ] Add native offline scanner with local outbox and conflict UI

### Phase 3: integrations (ticket monetization frozen)

- [!] Paid registration, discounts, refunds, and financial transfers — frozen by the
      no-ticket-money decision; nonfinancial attendee substitutions can be evaluated separately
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
- [ ] Enterprise extensions require separate customer validation; biometrics are outside
      the recommended attendance roadmap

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
- `src/app/[locale]/(app)/operator/queues/[id].tsx` remains ticket-oriented; attendance uses
  its dedicated staff console route
- Local schema comes from the baseline plus appended migrations; historical migration files
  are archived (do not replay the old attendance migration history)
- Existing generic ticket status remains separate from attendance state
- `e2e/attendance.spec.ts` covers guest RSVP/credential recovery and opening the owner console; it does not yet exercise check-in actions end to end and tests require configured fixture env vars
- Mobile E2E remains pending; requires a device/emulator runner
- Resend confirmation adapter exists, but deployment provider/key/from-address and live delivery remain unverified
- Attendance reminders now use the shared outbox; J1 booking reminders remain a separate dispatcher
- Queue and initial occurrences now share one transaction; retain atomic-create tests
- Confirmation email now formats times in the occurrence timezone; audit other date inputs separately
- Waitlist promotion is immediate; there is no offer acceptance deadline
- Guest cancellation/promotion jobs are durable; production delivery still requires sender verification
- WebSocket queue authorization and attendance change broadcasts are implemented
- Existing queue four-digit confirmation generation remains unchanged for legacy modes

## Competitive priorities (reviewed 2026-10-18)

Recommended positioning: **the easiest way for a local organizer to publish a good event page,
fill real places, and admit people reliably, in their language.** Start with workshops/classes
and recurring community/hobby events from `USE_CASES.md`. This is a product hypothesis to test
with organizers, not a claim of superiority over every event platform.

QR, RSVP, a pretty page and a waitlist are baseline capabilities. Win through the complete
workflow and measured organizer outcomes. The following order replaces the older sequence;
phase lists above preserve the full inventory, not a commitment to build every module.

### N1 — Release reliability (first)

- Verify the production sending domain and delivery to external recipients; expose failed/
  suppressed delivery and a safe resend path. Source configuration alone is not delivery proof.
- Cover RSVP → recover confirmation → QR/manual check-in → duplicate → undo → no-show with
  web E2E; exercise a real iOS and Android device, camera denied, cold reload and slow network.
- Retain transaction/race tests for capacity, cancellations, queue+dates rollback and tenant
  isolation. Review staff permissions and sensitive fields in the console, not just the API.
- `maybe` admission is fixed: normal check-in requires a confirmed `going` registration.
  An attendee must obtain a capacity-checked confirmation first. Audit credential expiry and
  revocation against the security requirements rather than assuming opaque QR implies both.
- Prove event-local dates remain correct when organizer device timezone differs and across DST;
  confirmation formatting is fixed, but that does not prove every input/export path.
- Add an organizer readiness checklist: sending ready, date/location complete, registration
  policy set, scanner tested, fallback ready. Keep this small and actionable.

### N2 — Attendance communications that survive failures (highest product priority)

- Schedule event reminders (suggested defaults 24h and 1h, editable/off); include event-local
  time, directions, confirmation/QR access and one-tap secure cancel. Never imply a waitlisted
  attendee has a confirmed place.
- Reuse the outbox for confirmations, cancellation, promotion and reminders for **accounts and
  guests**. Guest locale is now retained for later notices. Commit delivery
  intent with the domain change, retry with backoff and show delivery state to the owner.
- Add reschedule/location-change notices, old/new details and a reconfirm/cancel action.
  Invalidate jobs for the old occurrence revision; do not send stale reminders after cancellation.
- Allow a simple operational announcement to selected registration states with preview, test
  recipient, audit and deduplication. Marketing remains a separate opt-in.
- Acceptance: repeated worker runs do not duplicate jobs; a failed guest email remains retryable;
  cancelled/rescheduled occurrences do not emit old reminders; quiet-hour/cap suppression is visible.

### N3 — Recover empty places without overbooking

- Keep current FIFO auto-confirm behavior as the compatibility default. Offer an optional
  **claim by a deadline** policy, then cascade to the next person when the offer expires.
- Model a reserved offer separately from RSVP intent. `going` + active offers must fit capacity;
  accept/expire/cancel races must release or consume exactly one place. Use an explicit expiry
  instant and the event timezone for display; never offer a past/cancelled event.
- Add optional pre-event reconfirmation. An unanswered reminder must not silently cancel an
  existing confirmed place; automatic release requires a separate owner policy explained at RSVP.
- Cover capacity increases/decreases, multiple vacancies, unlimited capacity and changing dates.
  No-show labels are observed attendance data, not automatic permission to oversell.
- Measure places recovered, offer acceptance and no-show rate. Avoid personal reliability scores
  or opaque AI predictions in v1.

### N4 — Small owner page builder (explicitly requested)

Deliver after release proof, alongside the first communications improvements. Start from the
existing event page; owners move blocks, enlarge/shrink them, preview phone/desktop and publish.
Any block can occupy a full line or share a line with any number of existing blocks; responsive
wrapping preserves reading order. Owners choose relative widths and a centered maximum page width.
Bind title, dates, venue, cover, capacity/status and RSVP to real event fields. Save reusable
designs for the next event. Detailed interaction, schema, bindings, static export and acceptance:
[ATTENDANCE_PAGE_BUILDER_PLAN.md](./ATTENDANCE_PAGE_BUILDER_PLAN.md).

### N5 — Registration that fits the event

- Add typed short/long text, choice, checkbox and terms fields. Basic one-level conditions
  (for example, show a follow-up only after a selected answer) are a useful second slice.
- Version questions/answers and consent text; archive a question without losing historical
  answers. Separate required event terms from optional marketing/photo consent. Limit sensitive
  answer visibility by role and keep answers out of public pages and analytics events.
- Add genuine invite-only registration and optional organizer approval, separately from
  listed/unlisted discovery. Decide whether event details also require access control. Enforce
  restrictions server-side and on direct URLs; invitation identity must not rely on a forwarded link.
- Add group/plus-one RSVP with one record and check-in status per person, a booking contact,
  explicit partial-arrival UX, and atomic group capacity. Decide all-or-nothing vs split waitlist
  before shipping; never count a party of five as one place.

### N6 — Repeat events without repeated admin work

- Extend the existing date/repeat helper with series identity, bounded generation, exclusions,
  this/future/all edits and a clear change preview. Preserve past attendance and individual overrides.
- Support register-for-one-date first, then course/series enrollment if pilots need it. Series
  enrollment must report per-date availability and avoid partial silent success.
- Add a public upcoming-dates block and owner template reuse. Coordinate with `CALENDAR_PLAN.md`;
  calendar views/ICS are mirrors of occurrences, not a second recurrence system.

### N7 — A dependable door on ordinary phones

- Make continuous/express scanning an option, with manual review mode, clear text + sound/haptic
  feedback, duplicate guard, recent scans and fast fallback search. No color-only results.
- Native offline scanning: pre-download a minimal authorized event roster/validators, encrypt
  local data, show last sync and pending operations, keep an idempotent outbox, reconcile on reconnect.
  Independently disconnected devices cannot guarantee global duplicate prevention. Show offline
  admissions as provisional and conflicts explicitly; document revocation lag and cache expiry.
- Device pairing, named devices and revocation precede shared-tablet kiosk mode. Kiosk sessions
  expose no full roster/email search and reset between people; staff escape requires authentication.
  The existing monitor console is useful groundwork, not proof of unattended-kiosk privacy.
- Start web scanning online with manual fallback; PWA offline admission is a separate proof later.
  Advanced badges, sessions and occupancy require measured demand; checked-in totals alone do
  not prove current occupancy without exit/re-entry tracking.

### N8 — Bring existing organizers over and show results

- Add CSV roster import with mapping/preview, validation, duplicate policy and a batch audit.
  Imported names/emails are organizer records, not proof of account identity or marketing consent.
  Provide preview/test before an owner explicitly sends invitations; no automatic mass email.
- Improve reports: registration funnel, show-up rate, waitlist recovery, arrival curve and repeat
  attendance within the organizer's own scope. Define denominators and excluded cancelled/maybe
  records; do not infer attendance from QR display or an online-link click.
- Offer optional feedback and a next-event invitation with appropriate opt-in. Embeddable RSVP
  and basic signed webhooks come before a broad CRM/Zapier integration catalog.
- Wallet passes are useful after delivery/scanning reliability. Sessions/entry-exit, badges,
  video links, SMS/WhatsApp, sponsors/networking/polls and enterprise modules stay demand-led.

#### CSV participant field contract (stage 2)

Import initially creates **guest/attendance records**, not new `auth.users` or `profiles` rows.
An existing account can be linked through the verified invitation flow below; an imported email
alone is not proof of account identity. Start with a bounded mapping rather than arbitrary user
JSON:

| CSV field | Rule and purpose |
| --- | --- |
| `external_id` | Optional source-specific dedupe key, unique inside the organizer + source system; never treated as an attnd.io account ID. |
| `full_name` | Maps to `guest_name`; split `first_name`/`last_name` aliases may be combined during preview. Require a name or at least one contact channel. |
| `email` | Optional for a roster, normalized for dedupe and required only when the owner explicitly sends an invitation. Import itself sends nothing. |
| `phone` | Optional organizer contact/dedupe field, normalized where possible; it does not enable SMS/WhatsApp, which remain separate demand-led features. |
| `locale` | Optional BCP 47 language for operational attendee messages; validate against enabled languages and fall back explicitly instead of guessing from country. |
| `rsvp_status` | Optional `going`/`maybe`/`waitlisted`, default chosen in preview. Capacity is rechecked atomically at commit; the CSV cannot force an over-capacity confirmed roster. |
| `note` | Optional owner-only operational note; never public page content, a support message or a marketing-consent claim. |

Optional regional fields are `country_code` (ISO 3166-1 alpha-2), `country` (display text,
preferably derived from the code) and `city`. They can support organizer segmentation and a
later next-event suggestion. They do **not** become billing evidence, confirmed account location
or a proven current location. Add `timezone` only when a real attendee-specific scheduling use
case needs it; event times currently follow the occurrence timezone.

#### Reuse existing account data without exposing the platform profile

The database already has useful fields; do not duplicate them into a new global import profile:

| Existing data | Import/RSVP reuse |
| --- | --- |
| `profiles.first_name`, `last_name`, `email`, `phone`, `locale` | Prefill an empty attendee field after the person accepts the invitation in a verified account session. |
| `account_regions.country_code`, `city` | Optionally prefill attendee region after that acceptance and a clear sharing notice. The backend stores country/city only, not GPS coordinates. |
| Existing attendance guest name/email/phone/locale | Dedupe and update the organizer's own guest record according to the selected policy. |
| `support_language_preferences`, Crisp identity tokens, device tokens | Keep inside support/delivery. They are not organizer import data or an identity-matching key. |
| Billing country, subscriptions and activity in other organizations | Never use to enrich an organizer's imported roster. Same-database storage is not authorization to share it. |

Duplicate detection and account linking are different operations. The import must not reveal whether
an email has an attnd.io account. After an explicit invitation, the recipient signs in with a
verified matching email (including a verified OAuth email), reviews the RSVP and accepts the
registration link. Only then may the backend attach `user_id` and offer prefill. It must not
overwrite non-empty imported fields silently. No new global account columns are needed initially:
country/city stay in `account_regions`, while an attendee-specific timezone is added only for a
proven scheduling use case. Birth date, company, dietary/accessibility needs and similar answers
belong to N5 event-specific typed questions, not an ever-growing global profile.

Later, subscription features can add **tools around the organizer's own data**, not sell access to
more of a person's platform data. Reasonable demand-led options are saved segments and filters by
country/city, locale, import source, attendance history, show-up/no-show, waitlist recovery and
repeat attendance; filtered export; event comparisons; and next-event suggestions. Basic import,
roster access, safe duplicate handling and data export should not become hostage to a paid plan.
Premium can justify saved/advanced segmentation, larger operational workflows and richer outcome
analysis after usage is measured. Bulk messages to a segment still need the existing explicit-send
flow, and marketing requires separate opt-in. All filters run server-side inside the authorized
owner scope; no paid lookup of Crisp profiles, precise location or other organizations' attendees.

Keep provenance and delivery outside the attendee: source system, import batch/row, imported at,
duplicate decision, validation errors and invitation delivery belong in the batch audit. Dedupe
uses `external_id + source`, normalized email or normalized phone — never name, city or a Crisp
session ID. Updating a duplicate must not overwrite a non-empty attendee field with a blank CSV
cell or silently merge two different people.

Do not import precise GPS coordinates, street address/postcode, IP address, device/browser
fingerprint, support conversation/token, Crisp avatar or internal session identifiers into the
roster. A lawful CSV export from a location/support tool may still map its ordinary name, email,
phone, language, country or city columns, but there is no automatic Crisp/account/location
identity merge. Generic `marketing_opt_in=true` is not consent evidence; future marketing consent
needs its own timestamp, source, policy/version and withdrawal model. Operational event
invitations remain an explicit owner action and are separate from marketing opt-in. Arbitrary
`custom.*` columns stay unmapped with a preview warning until N5 typed questions give them a safe
schema. Historical `attendance_status`, check-in times and check-in audit events are a separate
migration flow, not fields that a normal roster CSV may fabricate.

#### Stage 2 implementation (2026-11-02)

- Backend: `backend/src/lib/attendance-import.ts` (pure parser, header aliases, row
  normalization) and `attendance-import-service.ts` (preview, transactional commit, invitation
  queue). Routes live in `backend/src/routes/attendance.ts`; the append-only migration
  `20261111000000_attendance_import.sql` adds the batch audit table, participant columns and the
  delivery-suppression guard in both enqueue helpers.
- Preview/commit limits: 5,000 data rows and 2 MB; comma, semicolon and tab delimiters; one header
  row. Mapping requires a name or an email/phone source. Duplicate matching uses external ID,
  normalized email, then normalized phone. `skip` leaves the row untouched; `update` fills only
  empty contact, external-ID, note, country and city fields and never changes RSVP or check-in.
  Going rows over capacity become waitlisted in the same transaction that serializes capacity.
- Invitations: after commit, an explicit action queues one `attendance_import_invite` email per
  newly created participant with an email address and batch. Dedupe prevents a second send for the
  same batch. The email carries the event link and the guest's manage token.
- UI: each unfinished date row offers `Import participants`; the import screen provides file
  selection on web, CSV paste everywhere, mapping, preview counts/rows, commit, explicit
  invitation confirmation and recent-batch history.
- Deliberate boundary: imported rows keep `suppress_delivery` so no confirmation, reminder or
  change email is generated by the import. Only the explicit invitation is sent; later operational
  updates remain a manual Messages action. Account linking stays future work: an invited guest can
  view/cancel through the manage link, but the import never proves identity.

#### Feedback and next event implementation (2026-11-02)

- `attendance_feedback` stores one row per registration: rating 1–5, optional owner-only comment,
  a separate `opt_in_future` flag and its consent metadata (`consent_at`, `consent_updated_at`,
  `consent_source`, `consent_policy_version`). Submitting or updating feedback never implies
  consent; unchecking the box withdraws it in the same upsert.
- Eligibility is deliberately narrow: the date must have ended, not be cancelled, and the guest
  must have a recorded `checked_in`/`checked_out` attendance. A no-show or a future date cannot
  submit feedback. Guests authorize with their manage token; signed-in guests with their account.
- The event page shows the form inside the confirmed-registration panel after the event, and a
  `Next event by this organizer` card for the same queue when a later active date exists.
- Owners/operators read an occurrence report (count, average, rating distribution, opt-in count
  and up to 100 comments) from the date row's Feedback action. Ratings, comments and opt-ins are
  not public.
- Boundaries: no automatic feedback-request email and no automatic consent-based next-event
  campaign in this slice. Consent is captured and owner-visible, but sending remains an explicit
  future action. Nothing here changes marketing consent, which requires its own opt-in.

#### Signed webhooks implementation (2026-11-02)

- `webhook_endpoints` belongs to the owner account: URL, subscribed events, status, encrypted
  signing secret and last success/failure timestamps. `webhook_deliveries` keeps one durable row
  per endpoint and domain event with a stable event id, payload, attempts, response status and
  error. Both tables are backend-only.
- Event catalog: `booking.created`, `booking.cancelled`, `attendance.registered`,
  `attendance.checked_in`, `waitlist.slot_filled`. Emission happens after the domain write commits;
  participant payloads contain only data the organizer already sees.
- Delivery: a 15-second worker claims due rows atomically, POSTs JSON and signs
  `t=<unix>,v1=<HMAC-SHA256(secret, "<t>.<raw body>")>` in `x-attndio-signature`, with
  `x-attndio-event-id` and `x-attndio-event-type`. Timeout 12 s, redirects rejected, up to eight
  attempts with 1 m/5 m/30 m/2 h/6 h/24 h backoff. A stale `sending` row is reclaimed after five
  minutes. Delivery is at-least-once; receivers should deduplicate by event id and check the
  timestamp window.
- Security: HTTPS in production, plain http only for localhost in development, credentials in URLs
  rejected, DNS resolution checked against private address ranges, no redirects. The secret is
  returned once on creation/rotation and stored encrypted; rotation also affects still-pending
  deliveries. DNS re-resolution between validation and fetch is a residual risk. The post-launch
  fix (connect-time address pinning / egress policy) is tracked in
  `docs/POST_PRODUCTION_HARDENING.md`.
- Owner UI: account-level Webhooks screen lists endpoints, creates with event checkboxes, shows the
  secret once, supports pause/activate, test delivery, rotate, delete and the last 20 deliveries.
  Integration details live in `docs/WEBHOOKS.md`.

#### Embed implementation (2026-11-02)

- `/[locale]/embed/event?eventId=…` is a public, chrome-free registration page: title, date,
  venue, spots left, guest RSVP form and confirmation with QR/recovery code. Finished or cancelled
  dates show the finished message and the organizer's next active date.
- The locale layout hides its stack header on `embed/event`; the global location prompt and
  support bubble explicitly skip `/embed/` routes. The page sends `noindex` and has no site
  navigation or share row.
- The owner date row offers **Embed** for an unfinished date. The settings screen copies a
  responsive iframe snippet (`max-width:720px`, `height:640`) and can open a preview. The snippet
  uses the configured public site origin, so a production build points at the real host.
- Verified inside a third-party host page: the iframe renders the RSVP form cross-origin, accepts a
  registration and shows the confirmation. The form uses the same API and rate limits as the public
  event page.
- Boundaries: attendance events only; no booking-queue embed, no JS auto-resize loader, no
  per-organizer styling controls and no clickjacking protection beyond the public, low-risk form.
  Those remain demand-led.

#### Funnel instrumentation and report (2026-11-02)

- `attendance_funnel_events` stores `view` and `start` rows keyed by occurrence, step and a
  SHA-256 hash of a browser-local session key; the raw key and any account identity are never
  stored. The public event page and the embed page send fire-and-forget beacons; failures never
  affect registration.
- `POST /api/attendance/occurrences/:id/funnel` accepts one step per request, rate-limited by IP.
  A unique constraint makes reloads count once per session and step. `GET` is owner/operator-only.
- The owner date row opens a funnel report: session views, session starts, server registrations,
  attended check-ins and start/registration/attendance rates. Registrations and attendance stay
  authoritative; the report notes client-side coverage and its first recorded timestamp.
- Boundaries: client-side only (JavaScript-disabled visitors and bots are not counted), a client
  can inflate its own session, and rates can exceed 100% when registrations predate
  instrumentation. Post-launch hardening is tracked in `docs/POST_PRODUCTION_HARDENING.md`.

#### Consent-based next-event invitations (2026-11-02)

- The feedback report shows **Invite opted-in guests** only when the source date has opt-ins and a
  later active date exists. It is an explicit owner action with a confirmation step.
- `POST /api/attendance/occurrences/:id/next-event-invitations` reads `attendance_feedback` rows
  with `opt_in_future`, non-null consent and consent version; withdrawn opt-ins are excluded.
  Guests with no email are counted and skipped.
- One `attendance_next_event_invite` notification per source date, next date and registration is
  queued; a repeat action adds nothing. The delivery context loads the next event name/date/locale
  and links to `/events/<nextId>`; the email is operational, not marketing.
- Boundaries: no automatic send, no bulk campaign builder and no personalised ranking. The owner
  decides when to send; consent remains revocable through the feedback form.

#### Subscription packaging (2026-11-02)

- **Free:** CSV guest import, roster/export, basic booking and manual verification. Imported guest
  invitations stay free so migration is not held hostage by a paid plan.
- **Business/Premium:** attendance outcomes and the registration funnel, post-event feedback and
  next-event invitations, signed webhooks and website embeds. Consumer plans are unchanged.
- The gate is the **queue owner's** plan, not the operator's: staff inherit the owner's feature set.
  Free guests see no feedback form, the public embed reports `enabled: false`, funnel beacons are
  rejected, and webhook routes return `premium_required`.
- The plan feature lists, Business feature page, subscription screen checklist and Subscription &
  Pricing Policy describe the same split. `docs/WEBHOOKS.md` and `docs/EMBED.md` repeat it.
- Boundaries: no per-feature add-ons, usage metering or trial-specific feature set. A lapsed plan
  stops new access; already queued webhook deliveries may still be attempted.

### Delivery order and success evidence

1. N1 release proof → N2 durable messages/reminders.
2. N4 builder v1 can follow N1 independently of new forms; N3 offer/deadline policy follows N2.
3. N5 basic questions → N6 series improvements → N7 native offline + devices; prioritize N7
   earlier if pilot venues have unreliable connectivity. Groups/approval/kiosk remain separate slices.
4. N8 import/reporting and integrations follow real organizer usage. Keep subscriptions as
   revenue; advanced designs/automation can be plan capabilities, while core admission correctness,
   accessible fallback and attendee data export remain available. Pricing is not decided here.

Proposed pilot: five organizers across workshops/classes and community events, with repeat events
to observe retention. Measure a baseline before promising improvements. Targets to validate:
first page published in ≤5 minutes; no designer help; online scan confirmation p95 ≤2 seconds
on the agreed device/network test profile; no lost admissions during tested reconnect/retry flows.
Track registration completion, show-up rate, recovered places, delivery failures, time spent at
the door and whether owners run their next event on attnd.io. Report sample sizes; a before/after
change is not by itself causal proof.

## Competitive evidence and implications

Official product/help pages checked 2026-10-18. This is a focused benchmark, not an exhaustive
internet survey or a hands-on quality comparison. Feature/plan availability may change.

| Product | Documented capability | Implication for attnd.io |
| --- | --- | --- |
| [Luma check-in](https://help.luma.com/p/check-in) | QR/manual entry, standard/express scan modes, wallet passes, check-in staff | Scanning alone is baseline; make our full arrival flow easy and reliable |
| [Luma registration](https://help.luma.com/p/event-registration-process) | Guest signup, registration emails, event reminders | No-account RSVP already matches the expected flow; attendance reminders are a real gap |
| [Luma questions](https://help.luma.com/p/collect-registration-questions) | Custom questions; its help page lists conditional branching as unsupported | Simple conditional questions are a possible advantage to validate, not a universal market gap |
| [Ticket Tailor sync](https://help.tickettailor.com/en/articles/9330194-when-does-my-check-in-app-sync) | Downloaded doorlist supports offline use; online connection required to synchronize | Offline readiness and honest sync/conflict status matter at real venues |
| [RSVPify builder](https://rsvpify.com/event-website-builder/) and [blocks](https://help.rsvpify.com/en/articles/3961305-how-to-add-details-to-my-event-website) | Branded drag/drop pages with content blocks and integrated registration | A builder is useful but already exists in the market; our hypothesis is simpler editing plus dependable field bindings |
| [Eventbrite check-in](https://www.eventbrite.com/help/en-gb/articles/741083/how-to-check-in-attendees-at-the-event-with-eventbrite-organizer/) and [recurring events](https://www.eventbrite.com/help/en-us/articles/692566/create-a-recurring-or-timed-entry-event-in-eventbrites-new-recurring-event/) | Manual/scanned check-in and multiple event dates/time slots | Build on our existing multi-date foundation; compete on repeat-event operations |
| [Cvent OnArrival](https://www.cvent.com/en/event-marketing-management/onarrival-event-check-in-software) | Kiosks, badge printing, session capacity and onsite reporting | Useful later capabilities; do not make a local workshop organizer configure an enterprise suite |

Our proposed advantage is the combination of small-owner simplicity, multilingual pages/messages,
fewer wasted places and trustworthy door operations. The benchmark does not establish that any
competitor lacks this whole combination; pilots must establish whether owners prefer our execution.

## Additional benchmark references (original research list; not all revalidated)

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
