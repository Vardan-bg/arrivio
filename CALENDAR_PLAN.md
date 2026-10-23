# attnd.io Calendar — Backlog Plan

Status: **backlog proposal** — nothing implemented, no migrations, no dependencies added.
Actionable index: `TASKS.md` §M. Last updated: 2026-10-18 (attendance status reconciliation)

Related: `TASKS.md` §M (task breakdown), `ATTENDANCE_MODE_PLAN.md` (recurrence/series, reminders),
`DISCOVERY_PLAN.md` (public event feed, discovery rules), `USE_CASES.md` §4 (education use cases).

---

## 0. Corrections applied to the original brief

1. **"Events from subscribed organizations" — no such concept exists.** There is no org
   follow/subscribe model anywhere (no table, no API, no UI). The native calendar MVP must
   aggregate the relationships that *do* exist: my bookings, my attendance registrations, my
   slot watches/offers, queues I own or staff. Org follow is a later candidate (§11) that needs
   its own privacy decision before it gets a table.
2. **The calendar is a read model, not a new source of truth.** Every action shown on a
   calendar entry must call the existing backend route (cancel ticket, claim offer, manage
   watch). No new write paths, no duplicated state.
3. **Week view is deferred.** Month + agenda carry the information on phone; week view is a
   later enhancement, not MVP. The calendar grid also has different *interaction* semantics
   than the existing picker (see §4).
4. **Booking and attendance reminders have distinct dispatch paths.** J1 targets booking
   tickets; attendance now schedules durable guest/account outbox jobs per occurrence
   (`ATTENDANCE_MODE_PLAN.md` N2, 2026-10-19). The calendar can mirror their state but must not
   create a second scheduler or assume queued messages have already been delivered.
5. **Google Calendar reminders only work for events we create natively via API.** VALARM
   entries in subscribed/imported ICS are stripped by Google by design (see §6). The ICS tier
   provides display, not reminders.
6. **Recurrence is not stored as RRULE anywhere.** `attendance_occurrences` are materialized
   one row per date. Explicit multi-date entry and a weekly/monthly/yearly repeat helper
   already generate those dates; individual dates can be edited/cancelled. Persisted series
   rules, rolling generation and this/future/all edit scopes remain planned under
   `ATTENDANCE_MODE_PLAN.md` N6. Calendar feeds mirror materialized occurrences; ICS compaction
   into `RRULE`+`EXDATE` is an export-layer option only (§5.4).
7. **"Smart slot recommendations" already exist in pieces.** J2 forecast (drift + personal
   windows) and J3 freed slots/offers are the recommendation surface; the calendar should
   surface them under existing entitlements, not grow a second recommendation engine.

---

## 1. Product vision and primary scenarios

attnd.io owns the calendar experience and remains the source of truth. External providers
(Google, Outlook, Apple) are optional mirrors and export targets, never dependencies.

Primary scenarios:

1. **Parent / attendee (class 2b open doors).** Sees the event on the unified calendar (from
   their RSVP), gets reminders, has the school's org schedule, can add it to their own
   external calendar, and can check in at the door.
2. **Booker (scheduled booking).** Sees upcoming and past bookings, postpones/cancels from a
   calendar entry, sees the "time to leave" reminder and its state.
3. **Watcher (consumer subscriber).** Sees active watches as spans on the calendar, sees a
   pending offer as an **actionable deadline** (`slot_offers.expires_at`), claims or declines
   from the entry, and sees the swapped booking land in place.
4. **Org member / staff.** Sees the organization's schedule (queues with working hours,
   upcoming occurrences) in one view.
5. **Owner.** Sees per-queue booking load and attendance events as schedule context
   (operational calendar is a later phase, §11).
6. **Discovery.** Browses public events by city/country/category in calendar form, with a
   visible toggle between personal, subscribed, and public layers.

Non-goal: a generic Google Calendar replacement. Anything not tied to a booking, queue,
attendance entity, watch, or reminder is out of scope.

---

## 2. Findings from the existing architecture

### 2.1 Data model (baseline `supabase/migrations/20260101000000_baseline.sql`)

| Entity | Relevant facts |
| --- | --- |
| `queues` | `timezone` (IANA), `working_hours` jsonb weekly pattern (`mon..sun` + `overrides`), `calendar_horizon` (30/90/365d), `visibility` (`listed`/`unlisted`), `category`, `city`/`country_code`, nullable `organization_id`, `cover_image_url`. |
| `tickets` | Booking rows: `slot_start` (timestamptz), active-status set, `assignment_id`, `client_id`/`client_paid` (Pro). Reads today: `getMyTickets` via PostgREST (`src/lib/api/tickets.ts:18`). |
| `attendance_occurrences` | One row per date: `starts_at`/`ends_at`/`timezone`/`status`, `capacity`, `registration_open_at`/`registration_close_at`, `going_count` (trigger-maintained). Indexes on `(queue_id, starts_at)` and `starts_at`. |
| `attendance_registrations` | `rsvp_status` + `attendance_status` (separate state machines), nullable `user_id` (guest RSVPs), unique active per attendee+occurrence. |
| `slot_watches` | `range_start`/`range_end`, `active`, `fulfilled_at`, `missed_at`, `auto_apply`, `assignment_id`; backend-only (RLS on, no policies). |
| `slot_offers` | `slot_start`/`slot_end`, `expires_at`, `status` (`pending`…), partial unique index = one live offer per slot; backend-only. |
| `slot_releases` | Outbox + `pg_notify('arrivio_slot_freed')`. |
| `notifications` | Outbox: `type`, `status`, `channel`, `dedupe_key` (unique), `data` jsonb. Booking reminders use `dedupe_key = booking:<ticketId>:<offset>`; freed-slot notifications use `type='freed_slot'` with `data`. |
| `device_tokens` | Expo push token per install. |
| `organizations` | `status` (`draft|pending|confirmed|rejected`), `category`, structured address, `country`/`country_code`/`city` (on org rows; translations-only content model). |

No table stores calendar feeds, follow relationships, series definitions, RRULEs, or
external-calendar links. **Grep for `ics`/`webcal`/RRULE across the repo: none.**

### 2.2 Existing read surfaces (calendar sources of truth)

- `GET /api/attendance/occurrences` — public discovery feed. Filters: `category`, `city`,
  `from`, `to`, `sort` (`soon|popular`), `limit`, `locale` (`backend/src/routes/attendance.ts:139`).
  **No country filter** — orgs carry `country`/`country_code`; a country-level feed needs a
  join/filter extension.
- `GET /api/attendance/my-registrations` and `GET /api/attendance/occurrences/:id/my-registration`
  (backend, auth-gated).
- `getMyTickets` / `checkActiveTicket` (PostgREST reads, `src/lib/api/tickets.ts`).
- Watch/offer reads: `src/lib/api/freed-slots.ts` → backend routes.
- Browse: `getActiveQueues` / `getOrgsByCategory` (confirmed org + `visibility='listed'` rules).
- Alert list screen: `src/app/[locale]/(app)/user/watches.tsx` (the natural parent of a
  calendar's "watching" layer).

### 2.3 Existing UI pieces

- `SlotRangePicker` (`src/components/slot-range-picker.tsx`): memoised cell grid (~370 cells
  for a year), two drag handles, range semantics, row/col reading order, watermarks. It is a
  **picker**, not a month viewer — see §4.3 for the reuse verdict.
- `EventCard`, `ServiceCard`, `SegmentedControl`, `QueueForecastCard`, `PremiumButton`.
- My tab already partitions tickets + registrations into Upcoming/Past **at load** because
  React Compiler purity forbids `Date.now()` in render — the calendar must follow the same
  pattern.
- Header menu (`header-right.tsx`) hosts entries like `user/watches` and `user/clients`; the
  calendar entry belongs there.
- Route areas: public `src/app/[locale]/**` (home `index.tsx`, `queues/[id]` with `book` and
  `watch`, `events/[id]`, `org/[id]`, `browse`) and gated `src/app/[locale]/(app)/**`
  (owner/operator/admin/user lists). The legacy `/(app)/user` shapes are mapped by
  `src/lib/i18n/href.ts` — new routes must use `lhref()` per call, never module constants.

### 2.4 Known correctness debts that directly affect a calendar

- **I12 — timezone-aware aggregation**: booking slots in `book.tsx` are built from
  device-local hours; analytics bucket in server time. A calendar that renders across queues
  in different timezones must resolve per-queue `timezone`, not the device.
- Attendance confirmation email now formats in the occurrence timezone. Still prove every
  date-input/calendar/export path with device timezone different from the event and across DST
  (`ATTENDANCE_MODE_PLAN.md` N1); a fixed email formatter does not prove those paths.
- Attendance reminders are implemented in the attendance outbox; calendar display is still backlog.
- `notifications.data` payload content is minimal today; the calendar's "actionable deadlines"
  need stable deep-link payloads (offer id, watch id, occurrence id). Verify/extend as part
  of C1 rather than inventing a second table.

---

## 3. Product principles (proposed, treat as invariants once accepted)

1. **Source of truth: attnd.io DB.** The calendar never holds state.
2. **Read model, one aggregation.** The calendar reads through one range-query interface
   instead of each screen stitching sources ad hoc (§5.1).
3. **Actions reuse existing mutations and their authorization.** Calendar entries deep-link
   to, or invoke, the existing route for cancel/postpone/claim/decline/manage-watch/RSVP.
   Deleting or editing a mirrored Google event never cancels a booking (§6.3).
4. **External calendars are optional mirrors.** Every feature works without any OAuth.
5. **No PII in public feeds.** Public feeds carry only already-public listing data (no
   attendee names, no guest emails, no watch ranges, no capacity internals).
6. **Timezone correctness is a launch blocker for the calendar page**, not a follow-up.

---

## 4. UI integration points

### 4.1 New `/calendar` screen

- Route: `src/app/[locale]/(app)/calendar.tsx` (gated tree; personal data).
- Views: **Month** (default) + **Agenda** (week view deferred). Filters as chips/segments:
  `All | Bookings | Events | Watching | Reminders | Public`.
- Entries show kind-distinct styling (color + icon), reuse `lhref()` routes:
  queue page (`/queues/:id`), booking/confirmation, event page (`/events/:id`), watch screen
  (`/queues/:id/watch`), offer claim (watch screen claim state), registration manage.
- Actions rendered per kind and capability (e.g. a cancelled-but-past booking shows nothing;
  a pending offer shows Claim / Decline with a countdown; a watch shows Manage / Remove).
  Capability mapping is client-side and static per kind; **authorization stays where it
  already is** — the mutation routes re-check ownership/entitlements.
- "Book nearby" (city/country/category toggle) reuses the existing discovery APIs; the
  calendar presents them as a public layer that can be toggled off (privacy/quiet mode).

### 4.2 Integrations

- **Home (`[locale]/index.tsx`)** — "Upcoming" strip: next booking/registration/offer with
  the primary action; deep-link to `/calendar`.
- **Header menu (`header-right.tsx`)** — Calendar entry next to `watches`/`clients`.
- **Queue page / booking / watch screens** — "Add to calendar" on confirmation and ticket
  detail; "View in calendar" context links.
- **Event page (`events/[id]`)** — Add to calendar + (later) subscribe to the org feed.
- **Org page (`org/[id]`)** — organization schedule block + (later) feed subscribe.
- **Owner attendance console** (`(app)/owner/queues/[id]/attendance.tsx`) — occurrence list
  gains calendar-style dates; no new surface needed in C1.

### 4.3 SlotRangePicker reuse verdict

Do **not** force reuse. `SlotRangePicker` models *selection of a range with two handles*
and fixed geometry; a month viewer needs *non-interactive cells carrying items* with
variable density. What transfers is the **pattern**: memoised cells keyed by
`selected/pressed` state, a transparent web interaction layer pattern, and watermark
rendering. C1 may extract a small shared `MonthGrid` cell abstraction **only if** the
implementation proves the duplication real — not upfront.

---

## 5. Calendar data architecture

### 5.1 One read model (aggregation layer)

Recommended: **a backend aggregation endpoint** (`GET /api/calendar/items?from&to&kinds&locale`)
returning a normalized item list, because the calendar needs cross-entity range queries,
consistent timezone resolution, and one authorization gate; the backend already reads all
these tables directly as service role, and every mutation is backend-first anyway.

Alternative considered: client fan-out over existing APIs (`getMyTickets`,
`my-registrations`, `freed-slots` reads, `getMyRegistrations`). Simpler at first, but each
source filters differently (`getMyTickets` returns active/archive, not a range), produces N
requests per month navigation, and pushes timezone merging into the client. Keep fan-out only
for the home "Upcoming" strip (one item), where a range query is overkill.

Sketch of item shape (refine at implementation):

```ts
type CalendarItem = {
  id: string;
  kind: 'booking' | 'attendance' | 'watch' | 'offer' | 'reminder' | 'public';
  entityId: string;           // ticket / registration / watch / offer id
  route: string;              // lhref-resolved target (server returns path, client lhrefes)
  startsAt: string;           // ISO
  endsAt: string | null;
  timezone: string;           // queue/occurrence tz
  status: string;             // display-relevant state
  title: string;              // localized via existing resolveTranslationContent
  subtitle?: string;
  coverUrl?: string | null;
  metadata?: Record<string, unknown>; // e.g. offer expiresAt, watch range
};
```

Sources per kind:

| Kind | Source | Range filter |
| --- | --- | --- |
| `booking` | `tickets` + `queues_with_content` (status active; includes past for agenda) | `slot_start` between from/to |
| `attendance` | `attendance_registrations` join `attendance_occurrences` join queue | `starts_at` between from/to |
| `watch` | `slot_watches` (active or recently fulfilled) | overlap of `range_start/range_end` with window |
| `offer` | `slot_offers` (pending — a deadline item, not a span) | `expires_at` / `slot_start` in window |
| `reminder` | `notifications` (pending/failed, channel push) | scheduled time derived from ticket offset |
| `public` | `listOccurrences` (approved discovery rules) | `starts_at` in window; cap + category/city/country filters |

### 5.2 What likely ships with zero migrations

C1 (native calendar page) needs **no schema change**: all sources exist and are queryable by
range. The first schema touch appears with ICS feeds (token storage, §6.2) and later with
Google OAuth (§6.3) — both explicitly deferred.

### 5.3 Recurrence and exceptions

- Storage stays as-is: materialized occurrence rows per date; the row set is the exception
  model (edit/delete one date = edit/delete one row).
- Full series editing ("this / future / all") is `ATTENDANCE_MODE_PLAN.md` N6 —
  **a calendar dependency, not a calendar feature**. The calendar displays whatever rows
  exist.
- Booking recurrence is derived from `working_hours` + `slot_duration` (+ horizon); the
  calendar shows actual booked slots, not the theoretical grid, in C1 (a "available slots"
  overlay is a later idea, §11).

### 5.4 Calendar export mechanics (when feeds land)

- ICS is generated **at read time** from occurrence rows, not stored.
- Simple and correct: one `VEVENT` per occurrence. Compact alternative: `RRULE` + `EXDATE`
  when rows form a regular pattern with one timezone — an export-layer optimization with
  pure helpers + tests; adopt only if feed size/limits demand it.
- `DTSTART`/`DTEND` in UTC (`Z`) for absolute instants (materialized rows are timestamptz, so
  this is DST-correct per occurrence); include `TZID` metadata only if a client needs it.
- Stable `UID`s (`queueId-occurrenceId@attnd.io`) so re-fetch updates instead of
  duplicating.

---

## 6. External calendar integration options and limitations

Tiered, per the brief: native first, then export/subscriptions, then optional OAuth.

### 6.1 Tier 1 — Export and one-shot add (no OAuth)

- "Add to Google Calendar" = `https://calendar.google.com/calendar/render?action=TEMPLATE&...`
  deep link. Zero auth, works today.
- `.ics` file download for one item (`GET /api/calendar/ics/...`) attached to confirmation
  emails as well (the Resend adapter already exists; the attendance plan lists "confirmation
  email and calendar download" — **the ICS file does not exist yet**, grep confirms).
- Native device calendar: `expo-calendar` (new client dependency — needs its own mini-review;
  permission strings on iOS, `WRITE_CALENDAR` on Android). Writes a real native event with
  real device reminders. No OAuth, no server state.

### 6.2 Tier 2 — ICS subscription feeds

Feeds:

1. **Personal** `/api/calendar/feed/<token>.ics` — my bookings + registrations (+ optionally
   watch deadlines). Capability URL (ICS clients cannot send Authorization headers).
2. **Organization** `/api/calendar/feed/org/<id>.ics` — public schedule of a confirmed org
   (listed queues + upcoming occurrences). Reuses discovery visibility rules.
3. **Discovery** `/api/calendar/feed/city/<slug>.ics` and `.../country/<code>.ics` — public
   upcoming events. Subscribing to a city feed in Google Calendar gives the *native* show/hide
   toggle for free.

Verified limitations to design around:

- **Refresh lag:** Google polls subscribed ICS roughly every 12–24 h (reports up to 2–5
  days); there is no manual refresh (unsubscribe/re-add with a `#N` fragment forces one
  fetch). Fine for schedules, wrong for same-day changes → the app remains the live surface.
- **VALARM is ignored/stripped** for subscribed and imported ICS → **feeds never carry
  reminders**; reminders stay with our push (J1) and, in Tier 3, with native events we create.
- Mitigations: `ETag`/`Last-Modified` + `Cache-Control` on the route; window cap (e.g. past
  30 days + next 12 months, hard event cap); `X-WR-CALNAME` with the localized name.
- Token handling: a per-profile capability token with a "reset feed link" action. Storage
  options: nullable `profiles.calendar_feed_token` column vs stateless signed token —
  an open decision (§10).
- Privacy: public feeds emit only listed/confirmed public data; personal feeds are the only
  ones carrying personal payloads, and they are unguessable + revocable.
- Outlook/Apple: both consume the same ICS; no separate work. Outlook's refresh is similar
  (hours). Keeping the architecture at "ICS + optional native events" is the provider seam.

### 6.3 Tier 3 — Google Calendar API (optional, later)

- OAuth, sensitive scopes (`calendar.events.owned` / `calendar.app.created` for a dedicated
  secondary "attnd.io" calendar we own and manage). Consequences: Google **verification** for
  public use; until verified, testing mode caps at **100 test users** and refresh tokens
  expire after 7 days; sensitive-scope verification reported at ~3–5 business days once
  submitted (plus brand verification).
- Capabilities: create/update/delete mirrored booking/attendance events; watcher state as a
  live event ("Watching … #3 in line" → "Slot freed — claim by HH:MM"); **native reminders**
  (`reminders.overrides`) because we create the events; optionally read `free/busy` to
  improve recommendations.
- Explicitly rejected: two-way sync, "edit in Google cancels the booking", Calendar
  Workspace add-on sidebars. Conflict rule: **attnd.io wins; Google edits are ignored** (the
  mirror is repaired on the next write). A deleted mirrored Google event is *not* a
  cancellation signal.
- Operational requirements: encrypted refresh-token storage, revoke on disconnect (and on
  account deletion), a reconciliation sweep for missed changes, per-user sync failure
  states, and quota-friendly batching. Default Calendar API quota is large (1M queries/day
  class), so cost is not the constraint — verification and token custody are.
- Sync ownership model (must be written before code):
  - attnd.io → Google only, on explicit state transitions; each mirrored item stores
    `google_event_id` + `etag`.
  - Per-item links table sketch (implementation-time): `calendar_event_links (user_id,
    kind, entity_id, google_event_id, etag, last_synced_at)`; connection row
    `google_calendar_connections (user_id, encrypted_refresh_token, calendar_id,
    connected_at, revoked_at)`.
- This tier is **not required by any product scenario**; it is a convenience mirror and a
  premium candidate (§10 decides whether it is ever sold as one).

---

## 7. Security and privacy

- **Public feeds:** only data already public under discovery rules (confirmed org, listed
  queue, active occurrence, no attendee data). Never `going_count` internals beyond what the
  public event page already shows; never guest names/emails; never watch ranges.
- **Personal feed tokens:** treated as secrets (capability URLs). Rotatable; log only token
  prefixes; rate-limit feed endpoints; no personal data in ICS `UID`s/filenames.
- **OAuth tokens (Tier 3):** credentials — encrypted at rest with a backend key, never in
  client storage, revoked on disconnect/account deletion (`I11`-adjacent: account deletion
  must not leave live mirrors or refresh tokens).
- **Authorization:** every calendar mutation goes through the existing route with its
  existing checks (owner/staff/entitlement). The aggregation endpoint is auth-required and
  scoped to the calling user (`optionalAuth` only for the pure-public layer).
- **Kids/school context (from the originating discussion):** a class/org feed must expose
  only schedule info; anything with child or family data stays inside the personal feed or
  the authenticated app. Photo/gallery features are out of scope here (separate decision).
- **Rate limiting / scraping:** feed routes get conservative limits; the calendar endpoint
  is bounded by window size and a hard item cap.

---

## 8. Phased roadmap

Sizes: S ≈ 1–2 days, M ≈ 3–8 days, L ≈ 2–3 weeks + external waiting. Ordered by priority;
each phase is independently shippable.

### C1 — Native calendar MVP (M) — no migrations, no new deps

- Backend `GET /api/calendar/items` (window params, kinds filter, locale; sources per §5.1).
- Client `(app)/calendar.tsx`: month + agenda, kind filters, kind-distinct styling, entries
  deep-linking into existing screens; load-time upcoming/past partitioning (React Compiler
  rule).
- Home "Upcoming" strip + header menu entry; i18n en/es.
- Tests: backend aggregation (window correctness, ownership scoping, kind mapping,
  timezone resolution); client mapping/render tests; no e2e requirement yet.
- Dependencies: none hard; **timezone correctness debt (I12 / occurrence-tz) should be
  fixed in the same phase** for anything cross-queue.

### C2 — Add-to-calendar (S) — one new client dependency (expo-calendar), no OAuth

- Google TEMPLATE deep link + `.ics` single-item download route + "Add to device calendar"
  (native).
- Placed on booking confirmation, ticket detail, event page, registration confirmation.
- Optional: attach the `.ics` to the existing confirmation emails.

### C3 — ICS subscriptions (M) — first migration (feed token), no OAuth

- Personal / org / city / country feeds (§6.2) with caching headers, size caps, UTC
  instants, stable UIDs.
- Token column + "reset feed link"; i18n `X-WR-CALNAME` by locale param.
- Country/city filters: extend `listOccurrences` (country filter missing — §2.2).
- Public feed exposes only discovery-visible data (test it against the discovery rules).
- Tests: ICS text snapshot/contract tests, token rotation, visibility filtering, window caps.

### C4 — Google Calendar sync (L, optional) — OAuth + verification + token storage

- Connect/disconnect, dedicated secondary calendar, mirror on state transitions, native
  reminders, watcher live-status events; sync-error surfacing; revoke/cleanup.
- Requires: Google Cloud project, OAuth consent (sensitive scopes), verification run, privacy
  policy pages; token encryption.
- Hardening: reconciliation sweep, failure states, disconnect semantics, account-deletion
  cleanup.
- Decision gate before starting (§10): is this a product feature or a premium feature?

### C5 — Engagement follow-ups (later, each independently sized)

- Organization follow/subscribe (new table + privacy decision) → "my schools/clubs" layer.
- Week view; owner operational calendar (per-queue load, staff shifts); availability overlay
  on the month grid; forecast/freed-slot suggestions surfaced as calendar hints.

Dependency summary: C1 → C2 → C3; C4 needs C1 (entities present) and the §10 gate; C5 items
need C1 and, for follow, a product decision.

---

## 9. Risks

1. **Timezone drift (highest).** Cross-queue calendars rendered in device time will show
   wrong hours around DST; I12 and the occurrence-tz email bug are the precedents. C1 must
   render in each entity's `timezone`.
2. **Read-model staleness vs fan-out divergence.** If the calendar fan-outs per source, two
   screens will disagree; the aggregation endpoint avoids it, but must stay the only path.
3. **ICS expectations mismanaged.** Users will expect instant updates; the 12–24 h Google
   poll is unfixable. Product copy must set expectations; keep the app as the live surface.
4. **Google verification delay** can block a launch plan that assumes Tier 3; hence optional
   and last.
5. **Feed leakage.** A leaked personal token = someone else's schedule (school events!).
   Token rotation UX + no PII in feed titles are the guardrails.
6. **Notification/deadline coupling.** "Actionable deadlines" depend on `notifications.data`
   carrying stable ids; extending payloads lightly is fine, but the calendar must not become
   a second notification system.
7. **Recurrence scoping creep.** Calendar work must not absorb full series management
   (attendance N6); display the materialized dates that exist.
8. **Grid performance on native** (month cells with items) — memoised cells + windowed
   loading per month, learned from the range picker's 370-cell case.

---

## 10. Open decisions (documented; none block starting C1)

1. **Read model shape:** backend aggregation endpoint (recommended) vs client fan-out.
2. **Personal feed token storage:** nullable `profiles.calendar_feed_token` vs stateless
   signed token; rotation policy (reset link only).
3. **Organization follow model:** build or not; if yes, is it same following list publicly
   visible on the org page, and does it default to notifications off?
4. **Google tier:** build ever? Premium-gated or free convenience? This decides whether the
   OAuth verification cost is on the roadmap at all.
5. **Free/busy read:** needed for recommendations, or is forecast (J2) enough?
6. **Week view:** does any scenario need it, or are month + agenda sufficient?
7. **Cancelled item visibility:** show cancelled items greyed for N days, or hide immediately
   in agenda and month?
8. **Feed locale:** per-feed locale param (same entity, several feeds) vs source locale.
9. **Owner operational calendar** (staff shifts, load): same `/calendar` page with a role
   layer, or an owner-console surface? (Leaning: same page, filter layer, later phase.)
10. **expo-calendar dependency** (C2): accept the platform permission surface, or stay
    link-only (Google/Apple web links + ICS)?

---

## 11. Later ideas (explicitly beyond the roadmap)

- Class/group bulletin: an org feed parents subscribe to once (from the school discussion).
- "Available slots" overlay on the month grid (uses `working_hours` + occupancy; pairs with
  J3 density).
- Calendar layer for organizations the user staffs (operator shifts), then owner load view.
- Import external busy times to improve watch/freed-slot suggestions (Tier 3 free-busy).
- Digest email with the month's `.ics` attachment; weekly "your week" push.
- Family/child profiles (J8) surfacing in the calendar as delegated entries.
- Shareable read-only attnd.io calendar link (public or token) for a class/group.
- Print/flyer QR generation for an org/event feed link.
- Saved-search feeds (category + city) as first-class subscriptions.
