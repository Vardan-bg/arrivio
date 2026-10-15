# Operations Room — updated implementation plan

Owner Pro (`operations_overview`), per-queue view plus organization roll-up. Preserve
approved analytics, sharing matrix, privacy, assignment colours, accessible controls
and mobile support. Scene, Statistics and What-if ship together over one model.
This revision supersedes long-range/day navigation, equal ticket apportionment,
roster-as-availability, the Scene bucket limit and deferred What-if. Subsequent owner
decisions approve a schematic scene without belt barriers and read-time closure at
the configured daily closing time; these supersede the original room-interior and
unfinished-ticket display requirements.
Attendance remains the previously approved v1.5 extension; the three initial views
are independent of queue product modes.

## Findings before implementation

- General analytics (`backend/src/routes/analytics.ts`) reads retained ticket creation
  cohorts/current outcomes/payments. `src/lib/analytics.ts` reads existing snapshots.
  Preserve their reporting windows and source records; Operations Room enriches them.
- Premium `ticketsHandled` sums full assignment volume for each eligible employee,
  duplicating shared work. Eligibility cannot prove who served a ticket.
  `getOperatorEfficiency` also ignores its operator argument. Replace employee claims
  with measured sessions and explicit unknown coverage, never equal division.
- Tickets have assignment, status, service start/completion, but no actor, cancellation
  time/reason or transition log. Existing durations remain assignment-level evidence.
- Operator assignment replacement and its RPC hard-delete links. Add a separate interval
  ledger captured by triggers, preserving current reader semantics and stable IDs.
- No shift lifecycle exists. Active membership is not presence. Add backend start/end
  and pause/resume availability, one open shift per person across organizations.
- Queues have timezones/working hours; organizations lack timezone/day boundaries.
  Working hours are not business-day boundaries. Use the selected queue timezone and
  local midnight, per owner decision. Organization roll-up uses that same UTC interval;
  mixed-zone organizations require queue selection. Never guess from device/geography.
  Use PostgreSQL local-date conversion (DST), not fixed 24-hour days.
- No complete earlier state history exists. Baselines begin when recording starts,
  not at entity creation. Unsupported earlier instants and missing metrics stay unknown.

## Storage and write semantics

Append migrations for queue-local day scope, assignment archive/status, indexed
configuration versions, operator eligibility intervals, ticket transition events,
shift/availability intervals, service sessions and owner Pro flag. All intervals are
[start,end), with server timestamps and separate recorded_at. No retroactive edits in
v1. Current row/history writes are atomic via triggers covering backend, RPC and RLS
paths. Version operational identity/name/status/hierarchy, duration, capacity, working
hours and booking rules only. Source translation name edits must be captured too.
History retains stable IDs after entity deletion; archive/deactivate where practical.

Keep all records indefinitely in existing PostgreSQL. Never delete business tickets,
service timestamps or cancellations. No daily deletion, nightly exports, archive DB,
Redis, materialized views, snapshots, partitioning or aggregation jobs. Day rollover
reloads the logical day while retaining open tickets/shifts/service across the boundary.
For presentation, nonterminal tickets become “Closed · outcome unrecorded” at the end
of their applicable daily time span, using historical queue settings and its timezone.
Explicit completed/cancelled/no-show outcomes always take precedence. This is a derived
read state, not a stored ticket status; there is no closing job or day-close action.
Unfinished services retain measured minutes up to closing as a lower bound; further
time and capacity remain unknown until an actual finish is recorded. Raw sessions
and shifts continue without artificial endings. Consider old interval summarization only after
measuring growth; preserve business history and future historical views.

## API, analytics and shared capacity

GET /api/orgs/:orgId/operations/timeline: authenticated owner + server Pro gate,
current queue-local day only, optional queue belonging to org (required for mixed zones).
Repeatable-read payload
contains server time/day bounds/coverage, minimal anonymous ticket events, configuration,
eligibility, shifts and sessions. No customer identity/contact. Staff names are permitted.
Also enforce the existing analytics_premium gate server-side.

Organization/day indexes bound reads; fetch starting state plus today's changes,
overlapping intervals and carried open work. Explicit payload caps fail visibly, never
silently truncate. Load once; all scrub/replay/range/simulation runs locally. Live changes
refresh payload; local clock advances ongoing durations, rollover refreshes bounds.

One pure engine drives all three views. Reconstruct effective configuration at instant;
split durations/capacity at config, shift, eligibility and service boundaries. Union busy
intervals per employee; multiple participants may have workload but never multiply ticket
completion or assignment elapsed service. Counts use authoritative ticket outcomes.
Cancellation, no_show and expiration stay distinct: expiration is reason on existing
cancelled status, not a fabricated status. Rate = cancellations / distinct tickets exposed
in range (carried open + arrivals), denominator displayed. Show assignment/time/actor/reason
and before/during-service cancellation when known. Preserve cancelled service minutes.
Measured busy minutes, average/median known durations and per-assignment service time
replace count-only performance; no ranking that rewards artificially short requests.

What-if ships now: read-only deterministic FIFO service-minute engine, historical instant
baseline, interval and eligible moves/availability, future bookings, capacity/schedule
constraints, baseline/scenario backlog comparison. One resource clock per shared employee.
Show real facts, duration/demand assumptions and estimates separately. Unknown stays null.
No simulation mutation endpoints or writes.

## UI and visual topology

Owner route organizations/[id]/operations, native-header-safe insets, localized org and
analytics entry links, default Statistics. Queue/org scope; Scene/Statistics/What-if;
Live, accessible today point/range, replay/pause/speed and professional/decorative display.
No historical calendar. One shared assignment-level cat queue/cluster with exact count,
clamped sprites + overflow, assignment colour and real display number where appropriate.
Puppies/dogs show every eligible assignment sign; selecting either side highlights all
relationships. Never create separate operator queues or invented serving relationships.
The owner approved schematic assignment/operator cards instead of a room interior;
belt barriers are removed. Ticket signs retain assignment colour wherever displayed,
including “Now serving”. Selection uses an outline and contrasting dark-theme controls.
The timeline is docked at the bottom, with HH:mm entry, regular clock ticks and the
exact configured closing instant even when it falls between regular ticks. Future
ticks are visibly unavailable for actual replay. Calendar/query day boundaries remain
queue-local midnight; daily closing comes from working-hour spans/date overrides,
including overnight schedules. Due/called demand, later bookings and outcome counts
are separate; none is claimed as physical attendance. Mobile retains all
views using compact puppy portraits, chips and counts. Professional view changes visuals
only. Reuse premium components, Segmented, theme, stat cards and scrubber conventions.

## Phases and mandatory proof

1. Schema, temporal capture, archival references, queue-local clock, shifts, service
   actors and entitlements. Verify permissions, RLS, duplicate/overlapping shifts,
   concurrency and existing workflow regression.
2. Aggregated outcomes/cancellations, clipped service minutes/median, historical
   reconstruction, shared capacity/scenario engine; fix employee attribution semantics.
3. Functional Scene, Statistics, What-if, owner entry and responsive mobile interfaces.
4. Pixel-art schematic scene, cats/dogs/signs/highlights, aggregate populations, professional
   display, replay and accessible interaction refinement.
5. Integration/client tests and measured local EXPLAIN (ANALYZE, BUFFERS), representative
   data, query loops/scans/latency/payload. Simplify expensive queries first; defer only
   demonstrated disproportionate calculations and document evidence/limitation here.

Tests: assignment added/removed, operator moves/shared operators, shifts, mid-bucket config,
rename/disable/archive, cross-bucket durations, before/during cancellation, multiple service
participants, missing history, midnight carryover, exact reconstruction, What-if immutability
and three-view consistency. Invariants: no shared capacity duplication, authoritative
completion counts, conserved minutes, no modern config substituted into history, unknown
not zero, estimates not facts. Each slice needs regression before commit; full test:all
before push. Scratch artifacts stay in .tmp/.

## Delivery evidence

Inspection and updated plan complete. Implementation progress and measured evidence follow;
file existence alone does not establish completion of any phase.

### First checkpoint (phase 1 foundation; later phases remain open)

- Topic checkout: `.tmp/operations-worktree`, branch `codex/operations-room`.
  Two additive migrations applied **locally only**. No hosted migration/deploy/push.
- Atomic configuration/name and eligibility capture, stable retained ledger references,
  anonymous ticket intervals, measured multi-participant sessions, partial-start coverage,
  backend shift/availability lifecycle, organization clock and Pro access checks implemented.
- Today-only repeatable-read endpoint includes carried intervals, explicit payload limits,
  coverage epoch and deleted staff IDs with a former-operator label. No customer UUID,
  email or confirmation code in its payload. Unsupported early instants return unknown.
- Pure reconstruction/range and initial deterministic scenario code is present and tested.
  It is **not yet connected to a user-facing dashboard**. The scenario engine currently
  holds the selected availability/configuration constant and assumes one-minute service
  quanta and observed bookings only. It must be extended for configuration/availability
  changes throughout the requested interval, ongoing remaining service, physical capacity,
  scheduling and fair allocation before phase 2 is complete. No scope is deferred.
- Existing reporting periods/data remain intact. Premium reporting now has its server
  gate; the old employee-volume semantics and ignored efficiency argument still need
  the measured-data migration in phase 2. No ticket apportionment was added.
- Finish phase 1 with disable/archive/delete lifecycle semantics and operator-console
  shift controls (delivered below); show queue-local clock basis in phase 3.
  Historical ledgers survive current-row deletion, but the existing delete APIs still
  need changes to preserve business rows and close genuinely terminated service/presence.
- Statistics retain approved demand trends, sharing matrix and utilization presentation
  bands (<0.5 oversupplied, 0.5–0.9 healthy, 0.9–1.1 tight, >1.1 understaffed), only
  when duration and availability coverage support the estimate. Unknown remains neutral.
- Local `EXPLAIN (ANALYZE, BUFFERS)` on 25,000 older terminal events, 250 today events,
  50 carried active tickets and 100 configuration rows: day reconstruction returned 300
  rows in **0.868 ms**, configuration read 100 rows in **0.125 ms**. Ticket reads used
  day/active-history indexes, 10 shared buffer hits, no disk/temp reads and no history
  full scan. Synthetic data rolled back. Plan artifact: `.tmp/operations-query-plan.json`.
  These measurements cover the base reads, not the full endpoint/joins or future engine;
  representative full-path measurements remain part of phase 5.
- Client checks: typecheck and lint passed (two existing warnings); **142 tests** passed.
  Backend typecheck passed; **46 affected backend tests** passed (Operations integration,
  pure-model, ticket, day-schedule and RLS suites), including midnight/DST and expiration.
  Jest is explicitly rooted at `src` to avoid Windows worktree path regexes collecting
  backend Vitest and browser Playwright suites as client Jest tests.

### Second checkpoint — confirmed shift and timezone decisions

- User decisions: **require shift start before service**; **use queue time zone**.
  No new owner clock setup. Removed the unused organization clock endpoint/settings
  in a follow-up migration; the original checkpoint above is historical evidence.
- Starting or explicitly joining service requires the operator's active, unpaused
  shift in the queue's organization (or that standalone queue). One open shift per
  person remains global. Monitors cannot start service. Completing existing service
  remains possible even if it predates shift recording.
- Pause/end and start/join serialize on the same operator lock. Busy operators cannot
  pause/end; duplicate starts and cross-scope attempts are rejected without ticket writes.
  Organization shifts cover its queues; standalone queues have their own shift scope
  and measured service sessions. No artificial midnight ending was added.
- Operator console exposes Start / Pause / Resume / End with translated feedback.
  A failed shift read stays unknown, rather than showing a fabricated off-shift state.
- Timeline uses queue-local midnight and independent DST-aware conversion of tomorrow.
  Common-zone organizations can omit queueId; mixed zones return an explicit selection
  requirement. A selected queue sets the day for the whole shared-resource payload.
- Local migration only; no hosted schema changes, push or merge. Dashboard modes,
  archival lifecycle and the remaining phase 2–5 work described above remain open.
- Regression: client typecheck/lint and **146 client tests** passed (two pre-existing
  lint warnings); backend typecheck and **48 affected backend tests** passed. Includes
  no-shift/paused/wrong-scope rejection, start-versus-end race, standalone sessions,
  mixed timezones, unknown UI state and serving-versus-available labels. Device/browser
  visual verification and full backend-suite validation remain for later delivery gates.

### Third checkpoint — owner queue page and development preview

- Owner queue management now links to `/[locale]/owner/queues/:id/operations`.
  The real page reads the owner/Pro-gated timeline for its queue and handles permission,
  missing organization and load failures explicitly. Sample data is never substituted
  into a failed production read. Stale responses after queue navigation are ignored.
- `/[locale]/operations-preview` is a development-only sample view of the same component;
  production renders a home redirect. Local preview: `http://localhost:8082/en/operations-preview`.
  Metro runs in the topic checkout on 8082, with its local backend on 3001 so the existing
  server on 3000 is not interrupted. No deployment or main-worktree edits.
- All three tabs are interactive: assignment-level cat clusters with exact counts and
  shared puppy eligibility highlights; range statistics, cancellation timeline/denominator,
  mean/median known request durations and measured staff workload; read-only availability
  and assignment-subset scenarios with baseline/backlog comparisons. Professional display,
  local replay, earlier-today selection and precise elapsed-minute entry are connected.
- Ticket signals, focus, manual refresh and a day-boundary timer reload the real payload.
  Configuration/shift signals across other queues and advancing live elapsed time still
  need the shared organization refresh integration. The page labels its current read
  “Latest snapshot”; this checkpoint is not a claim that all live monitoring is finished.
- Duration means now require the actual service start and terminal session, including
  every available redirect segment. Missing earlier segments remain unknown. Terminal
  transitions at range starts count once under half-open bucket boundaries. Removed
  assignment references with waiting customers still render an unknown-history group.
- The scenario engine remains the phase-2 preview described above. It now uses leaf
  assignments correctly, rejects unknown ongoing remaining durations and exposes an
  explicit calculation limit rather than hanging or silently inventing results. Its
  minute-step worst-case scan budget is 2 million; replace this with an event-driven
  shared resource engine for full temporal/capacity behavior. This is pending work,
  not a scope reduction. The assumptions and unknown reasons are visible in the UI.
- Measured pure-engine preview: 1,000 open tickets / 3 shared operators / 60 minutes,
  20 runs: median **3.97 ms**, maximum **31.19 ms** on this dev machine. A 20,000-ticket
  long scenario returned the explicit limit in **77.00 ms**. Artifact: `.tmp/room-benchmark.json`.
  No per-frame or scenario-slider database queries. SVG paths keep each pet compact.
- Regression: **153 client tests**, client typecheck/lint (two existing warnings),
  backend typecheck and **26 Operations integration/model tests** passed. Local web
  export compiled successfully into `.tmp/operations-export`; it was not published.
  Browser visual inspection was blocked by automatic approval review's usage-limit
  failure; it remains unverified. Desktop interior, responsive visual QA, employee-report
  semantics, archival lifecycle, detailed capacity, charts and remaining phase-5 proof
  remain open. No approved feature is removed or marked complete prematurely.

### Fourth checkpoint — populated queue, temporal scenarios and live updates

- Corrected the preview setup: the user's main checkout on 8081 has older code;
  the topic checkout runs on 8082 with backend 3001. Both use the same local
  PostgreSQL on 54322. The static sample never represented a populated owner account.
  Background preview processes now persist between turns; main remains unchanged.
- Added a repeatable, strictly local-only populated demo, documented in
  [OPERATIONS_DEMO.md](OPERATIONS_DEMO.md). Stable queue ID and owner login; 36 tickets,
  3 operators, 3 directions, 4 shift intervals, cancellations before/during service,
  shared eligibility, operator moves and multiple participants. Synthetic history is
  explicitly labeled, bounded by the recording epoch and never inserted into hosted
  data. This development fixture replacement is not a production retention mechanism.
- Browser-verified the actual queue Manage → Operations Room flow as its demo owner.
  Statistics returned 6 completed, 2 cancelled, 1 no-show and 26 waiting, alongside
  the open service. Desktop and phone-width (390 CSS px) checks passed with no horizontal
  overflow or browser errors. Corrected the missing Refresh label and SVG accessibility
  warning; improved dark-mode ticket signs and assignment labels. Counter displays use
  only recorded ticket/operator relationships. Full illustrated interior remains open.
- Replaced minute-by-ticket scans with an event-driven scenario engine. It splits at
  observed configuration/eligibility/shift/availability changes, booking arrivals,
  schedule minute boundaries and estimated service completions. Queued work takes
  its service-start planned duration; already-started work retains its earlier plan.
  Shared operators are one resource, constrained staff are allocated first and
  multi-participant requests consume elapsed request time once. Hypothetical change
  intervals can begin later today, with no mutations to real shifts or tickets.
- Remaining planned service time is estimated only with known actual starts and
  participants. Overruns, incomplete starts and unsupported transfers stay unknown.
  Recorded staffing applies through the latest observation; future capacity carries
  the last known staffing state, subject to queue working hours. Physical counter
  limits and additional queue-rule integration still need domain-specific verification;
  no admission-capacity field is silently treated as a service-counter count.
- Added commit-delivered PostgreSQL organization invalidation over the existing WS
  transport. Owner + Pro checks guard subscription; messages contain only org ID and
  a change signal. Shift, availability, service, ticket and shared assignment changes
  in other queues refresh the selected queue. Bursts coalesce on the client. Tests
  confirm rejected staff/free subscriptions and no notification after rollback.
- Open-interval time advances locally every 15 seconds from server time plus monotonic
  elapsed time, independent of device wall-clock changes and capped at day end.
  What-if freezes its historical baseline. No database polling or per-frame reads.
- Measured availability join with 25,000 old intervals: sequential scan / 212 shared
  hits / **1.407 ms**, then indexed lookup / 11 hits / **0.045 ms**. Added only the
  supporting `(shift_id,started_at,ended_at)` index. Synthetic benchmark rolled back;
  `.tmp/availability-query-plan.json` stores EXPLAIN (ANALYZE, BUFFERS) evidence.
- New engine benchmark: 1,000 tickets, 3 operators, 60 minutes, 20 runs: median
  **2.14 ms**, maximum **13.14 ms**. A 20,000-ticket case now produces an estimate
  in **51.75 ms** instead of the former blanket preview limit. A defensive actual-work
  budget remains. Real demo endpoint: **30,930 bytes / 42–57 ms** locally, with
  authenticated reconstruction and read-only baseline/scenario comparison verified.
- Full `npm run test:all` passed: **158 client tests**, **256 backend tests**, 3 backend
  skips, typecheck and lint (two existing warnings). The
  transport-specific affected set passed 39 tests. Local migrations only; no hosted
  migration, merge or push. Employee-report attribution, archival lifecycle, additional
  charts/capacity rules, broader native-device QA and remaining polish are still open.

### Fifth checkpoint — operator participation, measured load and assignment additions

- Statistics now shows distinct completed-ticket participation per operator, measured
  service minutes in the selected queue, and a per-assignment service-time breakdown.
  Participation is joined to authoritative completion events, including operators who
  helped before a handover. Repeated session segments count once per operator/ticket.
  Shared participants can each count a ticket; queue completions remain unique, so
  employee participation must never be summed as unique queue throughput.
- Load bars show unioned measured organization service time / unioned recorded
  on-shift availability in the selected range. Availability excludes pauses and is
  intersected with its shift. Service in other queues is shown separately; shared
  assignment links never multiply the denominator. Missing work observations,
  unknown session starts or work outside recorded availability leave the ratio
  unknown. No idle zero, performance ranking or penalty for long requests is invented.
- Repository investigation confirmed there is no independent qualification matrix:
  `operator_assignments` describes current allocation. Actual management permits
  additions but rejects assignment removal while the relevant queue/org has active
  tickets (`queue_has_active_tickets`). Preserve that workflow restriction for now;
  What-if explores hypothetical removal without claiming management will accept it.
- What-if now offers new assignment links for an operator with active recorded queue
  membership at the selected historical instant (organization directions require an
  active membership in that organization). Only existing, unarchived leaf directions
  are offered. New links are labeled assumptions, never recorded eligibility facts.
  The model also loads membership-only operators with no current assignment, so they
  can be included with explicit hypothetical availability. No new schema is needed.
- Overrides remain interval-scoped, recheck recorded membership/configuration changes,
  and restore actual allocation at interval end. A shared operator remains one resource.
  Unsupported removal of a participant from actual ongoing work remains unknown;
  no fictitious handover occurs. No production mutation endpoint is called.
- Added baseline → scenario backlog minutes by assignment. FIFO with constrained staff
  allocated first is deterministic, not a staffing optimizer; additional directions
  can redistribute work rather than improve every direction. Actuals and estimates
  remain labeled separately. Historical configuration is the scenario baseline.
- Grouped service records by ticket/operator and availability by shift, avoiding
  per-completion full session scans and interval cross-products. In-memory benchmark:
  **10,000 completed services / 100 operators / 10 runs**, median **128.9 ms**,
  maximum **177.6 ms**, with 10,000 authoritative completions and participations.
  Local demo payload remains **30,930 bytes**; read measured **144 ms** while the full
  backend suite was running. No slider queries, cache layer or infrastructure added.
- Regression coverage adds handover participation, shared completions, ghost session
  outcomes, pauses, cross-queue load, missing availability, inconsistent coverage,
  membership-only candidates, historical/foreign membership boundaries, hypothetical
  additions, interval restoration, UI controls and read-only model immutability.
  Full gate passed **159 client / 260 backend tests**, with 3 existing backend skips.
  Phone browser check at **390 CSS px**: no overflow, no browser errors. Populated
  demo shows Alex 4 / Maria 3 participations against 6 unique completed tickets.
- This checkpoint advances phases 2, 3 and 5. The remaining employee-report correction,
  archive lifecycle, additional analytics charts/capacity rules and visual/native
  polish remain required; the overall approved implementation is not yet complete.

### Sixth checkpoint — daily closing, clearer demand and traceable tickets

- Owner decisions now use the day's configured queue time span for closing, including
  date overrides and overnight spans. Queue-local midnight still bounds the API day.
  Waiting/called/in-progress tickets without a terminal outcome become a derived
  “Closed · outcome unrecorded” at closing. No job, day-close action, enum change or
  ticket/session/shift write is introduced. An explicit later recorded outcome wins.
  Unfinished service contributes known minutes up to closing, marked `≥`; later
  service time and scenario capacity remain unknown. Resolving a real open service
  remains necessary in the operator workflow before starting another service.
- Scene now separates due/called tickets, future bookings today and other-day booking
  activity. Cat numbers are waiting ticket identifiers; `+N more waiting` is overflow,
  not processed throughput. Physical presence cannot be inferred: existing
  `checked_in_at` also represents early verification deadlines/call transitions and
  has incomplete historical coverage. No fabricated attendance metric was added.
- Schematic cards replace the originally requested interior, as explicitly approved
  by the owner; barriers are removed. Selection uses outlines, dark selected controls
  contrast with the background, and assignment-coloured signs identify every ticket
  in “Now serving” and closed-service labels. Assignment/operator cards show measured
  work and completed participation. What-if additions/removals use compact chips.
- Statistics adds completed-service average/median/sample counts per assignment,
  operator and operator × assignment. Complete request records are required; shared
  assignment time is unioned and employee time reflects individual participation.
  Cancelled work remains in busy minutes; the existing overall finished-service
  averages explicitly include cancellations. Unknown stays unknown.
- Corrected the existing general analytics employee report: grouped measured sessions
  attribute completed-ticket participation instead of multiplying assignment counts
  by eligible operators. Its original ticket-creation reporting cohorts, totals and
  payments remain intact. Earlier handover/former staff participation is retained;
  unmeasured attribution is null, and shared counts must not be summed as throughput.
  Removed the unused helper that ignored its operator argument.
- Timeline is docked outside scrolling content. HH:mm entry uses queue-local time,
  validates recorded coverage, supports repeated DST times and survives live clock
  ticks. Regular 15/30/60-minute marks no longer inherit arbitrary recording seconds.
  The exact configured closing instant is included even off-grid; future marks are
  disabled for actual replay. Live observation can continue after closing.
- Local-only migration `20261030000500_operations_ticket_day_anchor.sql` retains
  immutable ticket creation time in operational events so deleted/unscheduled tickets
  keep their day anchor. No business history is removed. Carried-state reads exclude
  known stale waiting tickets while retaining unresolved services, unknown anchors,
  recent carryover and today's bookings created earlier; this prevents retained stale
  rows from exhausting today's payload cap.
- Measured local `EXPLAIN (ANALYZE, BUFFERS)` with 25,000 old open events and 25,000
  old sessions in a rollback-only fixture: old carry query **9.303 ms / 20,001 rows**;
  bounded carry **4.272 ms / 435 shared hits / no stale rows**; employee aggregation
  **3.464 ms / 461 shared hits**. No extra index or infrastructure was justified.
  Evidence: `.tmp/checkpoint-six-query-plans.json`.
- Correct timezone/date closing initially cost **52.39 ms** median for 1,000-ticket
  scenarios and **963.51 ms** at 20,000. Reusing derived daily closing instants per
  loaded schedule reduced these to **18.69 ms** and **395.94 ms**. Full 10,000-service /
  100-operator analytics including the new averages measured **334.5 ms** median,
  **406.4 ms** maximum over ten runs; demo API **34,926 bytes / 66.2 ms**. These are
  bounded local calculations, with no per-frame SQL or slider reads. Large-population
  replay can still exceed a smooth frame budget; profile incremental/local computation
  before expanding payload limits. No cache service or aggregation job is introduced.
- Full gate passed **167 client / 273 backend tests**, with 3 existing backend skips,
  typecheck and lint (two pre-existing warnings); the final off-grid closing marker
  regression also passed. Tests cover overrides, overnight/DST closing, no-write
  closure, retained lower-bound workload, historical carry bounds, average definitions
  and general-report participation. Browser verification at 390 CSS px shows no
  overflow/errors: D010 is in Banking at 13:32, with Alex at 13:49, and closed with an
  unrecorded finish at 17:00. Its actual start remains 13:47:33; no ticket was reseeded.
- Phases 2–5 advance; archive lifecycle, remaining capacity rules/charts and broader
  native-device verification remain open. The original interior requirement is
  superseded by the owner's schematic-scene decision, not deferred for convenience.

### Seventh checkpoint — replay controls, duration editing and overdue demand

- Replay/pause now uses accessible icons. A visible minute-step input defaults to
  the selected historical queue's slot/service duration (30 minutes only as a UI
  fallback when absent). Playback advances one step every 500 ms. Editing the step
  pauses playback; invalid/zero steps cannot start it. Manual backward/forward controls
  use the same step. Playback stops at the latest actual observation and makes no
  API requests. Removed the “Faded time” explanation and duplicate due/called labels.
- Waiting/called tickets with a known scheduled start strictly before the selected
  time receive a clock mark and “Past scheduled start” counts. Unscheduled tickets,
  early calls for future slots, tickets exactly at their scheduled start, serving
  tickets and derived/recorded closed tickets are excluded. This timing observation
  does not infer attendance, no-show, completion, service duration or operator fault.
  The shared snapshot supplies counts across all modes; What-if already includes
  this unresolved demand in its existing backlog inputs.
- Repository/browser inspection found two reasons for the missing duration field:
  booking settings were collapsed, and the populated fixture uses the retained
  legacy walk-in mode, which hid the entire slot section. A mode-descriptor flag now
  exposes planned service duration for booking and legacy walk-in queues while
  keeping booking calendars exclusive to booking. Editing a walk-in queue no longer
  silently overwrites its measured/planned service-duration setting with null.
- Queue creation/editing share a directly editable required duration input, default
  30 minutes, with five-minute increment buttons and validation before proceeding or
  saving. Existing whole-minute schedules such as 12 minutes remain valid; the older
  create-only multiple-of-five restriction conflicted with supported stored values.
  Attendance still has no slot-duration field. Edit settings open this section by
  default, retain the stored value and do not write anything until Save.
- Full gate passed **172 client / 274 backend tests**, with 3 existing backend skips.
  Coverage includes half-second timing, pause/custom/invalid step, no frame requests
  or model mutations, required/default duration controls, legacy-mode visibility,
  and passed-slot classification. Browser checks verified the actual demo edit
  field, historical duration as replay default, clock-mark counts, removed labels,
  and no horizontal overflow at desktop/390 CSS px. No migration, fixture reset,
  automatic ticket completion, merge or push was introduced.

### Eighth checkpoint — realistic demo and on-time/late visual grouping

- Moved the shared required duration input into **Working hours** on both create and
  edit screens, including retained walk-in queues. Edit opens Working hours by default.
  Booking horizon controls remain in their own booking-only section. Stored durations
  are preserved until the owner saves an explicit change.
- The owner's newer decision refines the seventh checkpoint's passed-start marker:
  a waiting/called ticket is overdue only at or after its **recorded booked-slot end**.
  Waiting within the slot is normal. Missing/invalid slot ends stay unknown; no grace
  period or lateness is invented from the queue's current duration. Cancellation,
  no-show and service outcomes remain authoritative and separate.
- Local migration `20261030000600_operations_ticket_slot_end.sql` retains slot ends in
  operational events and captures end-only changes atomically with the current ticket.
  Older unrecorded ends remain null instead of being backfilled from today's values.
  The organization/day-bounded payload adds this scalar field, with no extra join,
  query loop, job, index or service. It is applied locally only.
- Scene displays within-slot/unknown-timing customers first and overdue customers last,
  preserving each group's existing order and exact counts. Only overdue pet sprites
  are dimmed to 50%; ticket signs retain their contrast and assignment colour, with a
  clock marker/explanation. This is visual grouping, never a change to ticket priority,
  operator assignment or the simulation's actual FIFO/resource semantics.
- The owner explicitly requested replacing the unrealistic synthetic fixture. The
  local-only guarded seed now generates a deterministic 09:00–17:00 day: bookings
  precede their slots, calls precede service, operators serve eligible assignments
  without overlapping their own work, and durations vary. It includes shared service,
  a pause, staff moves, an added direction, cancellations before/during service, two
  explicitly recorded no-shows, some delays and only four unresolved tickets at close.
  No future service events or finishes are written when seeding an earlier moment.
  Other owners' data is untouched; production has no reset or day-close automation.
- After-hours demo totals are now **27 completed / 3 cancelled / 2 no-show / 4 derived
  closed**. At **11:15**, D011 is normal/first and D009 is dimmed/last; D009 only becomes
  a recorded no-show at 11:20. D010 now starts with Alex at **16:52** and has an
  unrecorded finish at 17:00. The previous D010 timings were replaced by this requested
  fixture regeneration, not changed by the real queue lifecycle.
- Full gate passed **172 client / 275 backend tests**, with 3 existing backend skips;
  two deterministic demo tests also pass and are now part of the backend test command.
  Added slot-end-only history regression, within-slot/missing-end boundaries and visual
  sorting/dimming proof. Browser checks verified Working hours contains the field,
  mixed normal/late cats at 11:15 and no phone-width horizontal overflow. Remaining
  archive lifecycle, capacity-rule/chart work and broader native QA remain open.

### Ninth checkpoint — operator title counts and current shared-demand bars

- Operator titles now show recorded completed-ticket participation before the puppy
  and name, using the selected-range Statistics measure. Shared completions may count
  once for each participant; queue throughput stays unique and unmeasured counts stay
  unknown. Professional display retains the title count and bar.
- Estimated waiting shares split each due/called request equally among its currently
  on-shift, unpaused eligible staff. Multiple directions accumulate into one operator
  workload, without independent full capacity for each direction. Future bookings are
  excluded; unstaffed requests remain an explicit separate count. These are estimates,
  never actual ticket associations or changes to dispatch/What-if FIFO semantics.
- Width compares planned service minutes across all queues: shared waiting demand at
  the selected configuration plus the full nominal plan for requests being served.
  The current queue's approximate waiting share appears below. This is neither remaining
  time nor an ETA or employee score. Running work uses its historical service-start plan;
  duplicate session segments do not multiply a participant's work.
- Colour measures only unfinished work, continuously green → yellow/orange/red → dark
  red at three booked-slot lengths overdue. It uses recorded booked ends, or actual
  service start + historical duration for unscheduled service. The minutes label gives
  the longest current delay; colour gives the largest slot-relative delay. Cleared
  requests drop out. Remaining delayed requests retain their own deadlines; after
  clearance a later anomaly starts afresh. No lifetime penalty or attendance/staff-fault
  inference is introduced. Missing duration, actor/start/end or real finish stays unknown,
  including open raw service after read-time closing. Unknown demand timing also leaves
  the waiting estimate unknown.
- Reused one reconstructed organization snapshot for Scene scope and demand. Initially,
  duplicate reconstruction cost median **14.89 / 306.92 ms** at 1,000 / 20,000 waiting
  requests. Reuse reduced the added calculation to **1.30 / 24.23 ms**, maximum
  **1.95 / 26.66 ms**, ten runs/three staff, with every request share conserved.
  Evidence: `.tmp/operator-load-benchmark*.json`. No query, migration, payload expansion,
  service cache or per-frame request was added; earlier large-payload costs still apply.
- Full gate passed **173 client / 284 backend tests** plus 2 demo tests, with 3 existing
  backend skips and the two existing lint warnings. Backend types and nine affected
  demand tests passed again after tightening unknown counts. Tests cover shared
  directions/queues, pauses, future/unstaffed demand, historical plans, duplicate/shared
  service, missing actors/times, read-time closure, reset/new anomaly and UI semantics.
- Browser verified on the Tailscale preview: 11:15 title counts are 4/4/1, Alex's planned
  load is ~6.7 minutes (40% bar) versus ~16.7 each for Maria/Sam (100%). At 12:00 load
  and delay clear to zero/green. Width is relative to the busiest visible operator,
  not a utilization percentage. Phone-width layout has no horizontal overflow.
  No fixture reset or production write; remaining lifecycle/capacity/chart/native QA
  scope remains open.
