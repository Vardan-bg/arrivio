# Operations Room — updated implementation plan

Latest What-if implementation: [OPERATIONS_WHAT_IF_REDESIGN.md](OPERATIONS_WHAT_IF_REDESIGN.md),
“Implemented: review category configurations against recorded history” (16 October),
supersedes the earlier one-hour default, timed operator interventions and duration
switcher. Full recorded-day defaults, category-only trial edits, one automatic/manual
configuration, observed category-duration evidence and one weighted slot reference are
implemented. Statistics and What-if share an exact HH:mm analysis range; draggable
timeline handles appear only in What-if. Scene totals run from timeline start to its
actual replay cursor, independently of that range. Every mode shows the same recorded
overall service-delay line. Real configuration Apply remains deferred. Historical
implementation sections below retain earlier decisions; the latest revision wins.

Owner Pro (`operations_overview`), per-queue view plus organization roll-up. Preserve
approved analytics, sharing matrix, privacy, assignment colours, accessible controls
and mobile support. Scene, Statistics and What-if ship together over one model.
The historical-date revision now enables day navigation while preserving equal-capacity
semantics. Earlier decisions superseded equal ticket apportionment,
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
one queue-local operational day, optional YYYY-MM-DD date (defaults to today) and queue
belonging to org (required for mixed zones). Future dates are rejected.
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
analytics entry links, default Scene. Queue/org scope; Scene/Statistics/What-if;
Live today, accessible selected-day point/range, replay/pause/speed and professional/decorative display.
Compact previous-day/date-picker/next-day navigation; future dates disabled. One shared assignment-level cat queue/cluster with exact count,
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


### Tenth checkpoint — service-pressure curves and clearer Scene

- Supersedes the ninth checkpoint's Scene waiting-share/planned-load bars and their
  estimates. Scene opens by default. Completed participation remains before the puppy;
  average completed-service duration remains below the chart. Removed the combined
  participation/busy-minute line from Scene: busy time includes all measured service,
  whereas the completed-service average uses completed work, so dividing those values
  was misleading. Detailed measured workload remains in Statistics.
- Each operator gets a local, read-only service-pressure curve. Debt is measured in
  historical planned-service-slot equivalents, with one common display scale capped
  at three slots. Service raises debt only after its own historical planned duration;
  faster completed work and reliably recorded idle time reduce it. An on-time catch-up
  clears it, allowing a later anomaly to start afresh. Cancelled work keeps measured
  overrun without successful-completion credit. This is accumulated service overrun,
  not a waiting count, predicted ETA, utilization percentage or employee score.
- Merge duplicate participant intervals; each participant has their own actual service
  record. Missing start/duration/participant evidence and overlapping ambiguous work
  break the curve rather than inventing idle time. Off-shift periods are unobserved.
  Derived closing never creates a stored session ending. Future completion events do
  not leak into earlier selected moments. Actual ticket and service history is retained.
- Charts cover recorded today through the selected moment, capped at the selected
  historical queue configuration's daily closing span. They are independent of the
  Statistics aggregation range. The demo therefore ends at 17:00 even when live time
  is 22:00; 08:00 is recording coverage, not an assumed opening time. Axis times sit
  directly below the graph. Green baseline means on time; greater overrun turns peaks
  orange/red, using the same gradient for every operator. Removed numeric ceiling and
  “Normal” labels and requested gaps copy; missing evidence still remains unknown.
- Replay retains historical planned duration (demo 10 → 12 minutes at 13:00), unless
  the owner types a manual step. No API request on chart or replay frames, no migration,
  database write, cache layer or background job. Pressure runs only in Scene.
- Five-run synthetic in-memory measurement: 1,000 sessions/3 operators median 16.11 ms,
  maximum 16.39 ms; 10,000/100 median 140.78 ms, maximum 244.58 ms. These are desktop
  algorithm measurements, not mobile rendering or SQL timings. Existing bounded payload
  limits still apply; profile large real mobile organizations before adding indexing or
  reducing displayed points. Evidence: .tmp/pressure-benchmark.json.
- Regression coverage includes normal/slow/fast/idle recovery, cancellation, historical
  duration changes, future-event isolation, range carryover, shared/duplicate sessions,
  missing participants/plans, overlap, off-shift gaps, unfinished service after closing,
  model immutability, Scene default, closing-time axis, common cap and gradient rendering.
  Browser verified on the populated Tailscale preview at phone width: 08:00–17:00 axis
  directly below SVG, no removed copy or horizontal overflow. Existing phase work remains
  open as documented above; this checkpoint does not claim all original phases complete.
- Validation: full gate passed 177 client / 287 backend tests plus 2 demo tests before
  the final chart presentation changes. The updated client gate then passed 178 tests,
  TypeScript and lint (two existing warnings); backend calculation code was unchanged.
- Follow-up: removed the fixed “More delay” scale caption. The chart now labels its
  endpoint as On time, Delay accumulating, Catching up, Delay remains or Delay unknown.
  Direction compares adjacent recorded points, never across an unknown interval;
  absent/unknown endpoint data cannot claim on-time service. This describes the plotted
  endpoint (closing when capped), not an operator's attendance or dispatch availability.
- The bottom timeline's regular steps and range caption also stop at configured closing,
  even when the current clock is later. Live time and explicit time entry still permit
  inspecting genuine after-hours records without implying additional arrivals or
  creating shift/service endings. Regression checks cover a 22:00 live clock with
  a 17:00 final timeline step.
- Follow-up: a circled information button hides Scene explanations, auxiliary demand
  counts, work-range context and mode-specific help by default. Opening it restores
  the details and closed-ticket drill-down; the underlying counts and outcomes are
  unchanged. The dimmed-cat rule only tests waiting/called status and recorded slot
  end, not terminal arrival or an explicit no-show outcome.
- Timeline segments now follow effective queue slot-duration versions, rather than
  the previous 15/30/60-minute display shortcut. Configuration changes split a segment;
  partial final intervals end exactly at closing. Segment widths reflect actual elapsed
  milliseconds, including 10-to-12-minute changes, without database frame requests.
  If no usable duration history exists, the former coarse time scale remains a display
  fallback only. Tests cover the information toggle, hidden counts, mid-slot configuration
  changes, proportional widths and exact closing. No schema or stored-history changes.
- Replay uses the earlier of recorded-through time and configured closing, and restarts
  at recording coverage when pressed at/after that limit. Latest and explicit time entry
  still expose genuine after-hours records. Future steps remain disabled: the new queue
  day after midnight contains only its recorded first minutes, not yesterday's fixture.
  A recorded-through caption explains the unavailable part of the axis. Browser verified
  real clicks and playback across the populated sample; tests cover early-day limits and
  after-hours replay reaching closing, stopping and restarting.
- Statistics range now uses HH:mm duration input (01:30 = 90 minutes before selection),
  default 24:00, preserving the bounded current-day aggregation. Invalid minute fields,
  zero and durations beyond 24:00 stay invalid. Browser verified 01:30 produces
  15:00–16:30 for a 16:30 selection, with no phone-width horizontal overflow.
- Verification: TypeScript/lint passed with the existing two warnings; the full client
  run exposed two stale range accessibility labels, corrected together. All 33 affected
  Operations Room tests then passed; the other 39 suites had already passed. Browser
  clicks selected 10:00 and replay advanced through 14:00 in the populated sample.


### Historical-date navigation — approved revision and implementation findings

This supersedes the initial today-only restriction. Add previous/date-picker/next controls;
default today, never navigate into the future. All three modes share one selected-day
payload and reset their replay/scenario state when the date changes. Current retained
configuration intervals, eligibility, shifts, sessions, ticket transitions and existing
organization/time indexes support this without a migration or archive infrastructure.

The queue schema has an IANA timezone but no separate business-day boundary: the earlier
organization boundary field was intentionally removed. Reuse local midnight as the actual
configured convention, with separate PostgreSQL conversions for each DST boundary.
Do not infer a business-day boundary from working hours. Daily closing controls the
normal visible replay horizon; genuine later operational changes remain inspectable.

Phase A: date-scoped API and explicit missing/partial coverage. Phase B: compact existing
date picker, synchronized selected-day route, today-only Live clock, historical replay
and missing-history interaction. Phase C: date/race/replay/DST/configuration tests,
browser verification on the populated retained demo day and measured SQL plans.

Reuse the bounded payload contract; no load of all prior days, no per-frame database
requests, no current-config backfill. History before recording began remains unavailable.
An empty reliably recorded day is distinct from missing history. Measurements and final
regression results will be appended after implementation.


#### Historical-date implementation and measured verification

- Optional API date is validated YYYY-MM-DD in the queue clock; default and future guard
  use server-local queue date. Past payload now is capped at the last millisecond of
  that day, so recorded service/shift intervals and existing pure calculations retain
  their original meanings. All retained source tables and indexes are reused.
- Return date/today plus complete/partial/missing configuration coverage. The recording
  epoch and effective queue intervals bound reliability. No current-row configuration
  backfill. Missing instants retain timeline navigation; aggregates crossing a known
  configuration gap remain unknown rather than claiming zero. An empty reliably
  recorded day can show zero outcomes, unlike an unsupported date.
- Existing native/web date picker extended with a maximum civil date; no new package.
  Previous/next and picker load one date only. In-flight response guards discard stale
  day/queue responses. Date change remounts replay/scenario state and keeps the selected
  mode. Historical views have no live clock or realtime subscription; Day end replaces
  Latest. Returning to today restores live monitoring and midnight rollover.
- Recorded muted segments remain selectable; only missing/future instants are disabled.
  Daily closing bounds normal replay, extended for genuine after-hours records. Automatic
  replay reduces the step for a short partial historical recording; a manual step remains
  explicit. The current-day fixed-step behavior is unchanged. No frame-level database call.
- DST test coverage includes server 23/25-hour day bounds, repeated/missing wall-clock
  handling from existing time tests, civil previous/next, and full-day HH:mm ranges of
  23:00 or 25:00. Empty days, missing epochs, configuration gaps, old duration versions,
  muted clicks, historical playback, stale responses and immutable What-if are tested.
- Browser verification on the retained demo: 15 October opens at 08:00 with Partial
  History (earlier hours were not recorded); clicking 11:00 and replaying reaches 17:00.
  Scene counts 10/9/9 participations retain 27 unique completions in Statistics. Historical
  Statistics and What-if remain functional. 14 October shows Missing Data without fake
  completion totals; returning to 15 October resets scenario/replay while keeping mode.
  Phone width has no horizontal overflow. No fixture regeneration was performed.
- Read-only EXPLAIN (ANALYZE, BUFFERS), with a 5-second statement limit, measured the
  actual config/eligibility/shift/availability/event/session/operator query templates on
  the populated 15 October demo (129 event rows, 30 sessions) and missing 14 October.
  Execution per query: 0.018–0.431 ms; populated event query 0.350 ms and config 0.089 ms.
  Existing organization/time indexes serve the main interval reads; small reference
  scans are expected. These are warm local realistic-demo measurements, not a production
  scale claim. Earlier large-payload measurements remain relevant. No new indexes,
  aggregation jobs, archive infrastructure or cache layers are justified by this change.
  Evidence: .tmp/historical-query-plans.json and .tmp/history-query-plans.mjs.

- Final full regression gate: 201 client tests, 290 backend tests and 2 demo checks
  passed, with 3 existing backend skips and the 2 existing lint warnings. Backend
  TypeScript also passed. The final 25-hour What-if horizon refinement was verified
  again in the affected Operations Room suite; it reuses the actual day-length bound.
  No push, migration, production write or fixture reset was needed.


#### Before-opening navigation and explicit partial-history reason

Owner refinement supersedes the calendar-today default before opening: the default
is the latest started calendar operational day. Before the current date's configured
opening (or on a configured closed date), the API selects yesterday and returns a
latest selectable date. Both picker and Next enforce it; requesting the unopened
current date directly returns day_not_started. Unknown schedules remain explicitly
unknown rather than inventing an opening cutoff. Previous historical dates remain
inspectable, including reliable empty days. Daily date boundaries remain local
midnight; opening controls navigation availability, not history storage or closure.

The queue's date override/weekday span supplies opening, with IANA DST conversion.
Repeated opening wall times use their first occurrence; missing spring times use the
next valid minute. The response includes server time and the next date-availability
instant, allowing a default view to refresh at opening without jobs or writes.
Explicitly selected past dates remain selected. Browser confirmed the populated
queue defaults to 15 October with maximum selectable date 15 October before the
16 October 09:00 opening.

Partial history due only to the initial recording epoch now says when recording began
(e.g. 08:00); internal configuration gaps retain the general Partial History warning.
No retained record was deleted. Changes before history capture began cannot be
reconstructed; all subsequent history continues to be retained. Tests cover before-
opening API/navigation, opening-time default refresh and DST/override opening rules.


#### Compact timeline footer refinement

Removed the expansion control, ±step buttons and duplicate recording-range/queue-time/
closing captions. The start time sits below the left edge, followed by the always-visible
Go to moment action and HH:mm field; closing/end time is aligned to the right edge.
Keyboard submission also seeks. Invalid-time feedback and repeated-DST-time occurrence
choices remain conditional. Playback, date scope and historical availability rules are
unchanged. Updated all existing timeline tests for persistent input: 39 Operations Room
tests pass; phone-width browser verification shows no horizontal overflow.


#### Button contrast and chart presentation

The pressure line retains its green-to-dark-red gradient and existing shared scale.
Known available idle time plots at zero even without a ticket; off-shift, paused or
unsupported intervals break the line. The demo Sam pattern (09:00–12:00 and
13:00–17:00) is covered by a split-shift test with no service tickets, distinguishing
09:10 green idle time from the 12:10 off-shift gap.

Shared Button now uses dedicated buttonBorder/buttonText/buttonPressedBackground
tokens for transparent secondary/ghost actions. Generic surface, selected-background
and border tokens are unchanged. Existing primary/danger fill/text pairings and
semantic overrides remain intact. Dark outlined borders use softer grey #92929C;
normal/pressed surface contrast tests require at least 3:1 borders and 4.5:1 text.
Native palette and CSS variables remain mirrored; usage guidance lives in theme.ts,
button.tsx, global.css and AGENTS.md. Custom playback outline uses buttonBorder.

Full client check passed 208 tests, TypeScript and lint (existing two warnings).
After the gradient restoration and dark-border refinement, 53 affected client tests
passed again; 13 pressure-engine tests passed including the new idle/split-shift case.
Browser verified gradient stroke references, both theme token sets, unchanged shared
surface colours and no phone-width horizontal overflow. Preview style cache was
refreshed on port 8082 to expose new CSS variables.


#### Operator card header layout

Scene operator cards place the operator name on its own first line. The following
row is puppy, actual service ticket sign, kitten, with recorded completed-participation
count at the right edge. The visible Now serving label is removed; accessibility still
identifies the active service. Only real active sessions produce a service kitten/sign.
Professional display keeps name, ticket and count while hiding pet artwork. Existing
status, averages, pressure curve, assignment selection and unresolved-service records
remain. Updated card tests pass; browser verified D010 between puppy and kitten with
no phone-width overflow. No calculation or history changes.


#### Compact queue kitten row

Queue cards now reserve a 76px kitten viewport whether populated or empty, with
2px vertical padding, 8px spacing between customers and 2px kitten/sign spacing.
Booked-slot clock marks sit immediately beside the kitten, centred on its portrait,
rather than beneath its ticket. The one-row viewport scrolls horizontally when needed;
existing exact header counts and the 12-cat aggregation limit are preserved.
Browser verified a populated and empty assignment card both measure 216px high at
phone width, with 76px kitten space and no page overflow. All 40 Operations Room
tests pass, including the new empty/populated row-height regression.


#### What-if staffing comparison implemented

The approved redesign is now functional: independent HH:mm Start/End, compact timed
staffing edits, an outlined timeline interval, waiting-over-time comparisons, unique
estimated completions, per-assignment effects and connected-queue trade-offs. Historical
arrivals and fixed withdrawal outcomes enrich the existing simulator. Explicit remaining
service assumptions never modify actual evidence. See [OPERATIONS_WHAT_IF_REDESIGN.md](OPERATIONS_WHAT_IF_REDESIGN.md)
for precise semantics, limits, regression results and measured runtime. No database or
background infrastructure changes were required.


#### Available-width layouts, including tablets

Operations Room now uses its measured container width, falling back to window width
until layout is measured. No platform, pointer/touch detection, user-agent classification
or shortest-edge rule selects the presentation. Narrow windows below 600px use compact
summary rows. Medium widths (600–1199px) use a tablet layout: two aligned columns of
scene cards, full pet/ticket relationships and pressure charts, smaller headings and
16px page padding. Widths of 1200px or more retain the full desktop layout, even in a
short window or on a touch screen. Rotation and split-panel resizing preserve selection,
playback, analytical evidence and What-if drafts. All three modes remain available.
Regression: 54 Operations Room tests pass, including breakpoint boundaries, wide/short
windows, medium portrait/landscape sizes and scenario preservation through measured
container resizing. TypeScript and targeted lint pass; browser verified medium-width
two-column alignment and no horizontal overflow.

#### Manual minified Scene view

Scene now has a Minified view / Full view action at every available width. Until an
owner makes a choice, the existing width-based default applies (minified below 600px).
An explicit choice remains in place through resizing and switching modes. Minified
category and operator rows use two aligned columns from 720px, and one column below
720px; name/status widths depend on the row width so each load chart retains space.
Full cards can also be selected on a narrow window, with wrapping controls and cards
bounded to available width. This changes presentation only: selection, exact counts,
pressure evidence and What-if edits are preserved. Regression: all 56 Operations Room
tests pass, with focused checks for manual toggling, the 719/720px column boundary,
measured values and narrow full cards. TypeScript and targeted lint pass. Browser
verified the populated 10×10 queue as paired rows, single rows and narrow full cards.

#### Minified pet-head indicators

Operator rows show a small puppy head before the name and a kitten before the
completed-participation checkmark/count. Category rows place waiting kitten heads
directly before the waiting label; their completed count keeps only its checkmark.
Waiting heads align to the right within their allotted area. Show one per waiting
ticket when they fit; otherwise show a leading + and the faces that fit, retaining
the exact numeric waiting count. Zero waiting produces no waiting faces. The
width-measured strip bounds rendered artwork even for very large queues. Faces
reuse the existing vector pets cropped above their bodies. Browser verified all
10 operators and categories, including 320px width without overflow. Regression:
62 tests pass across Operations Room and waiting-head layout/rendering checks.

#### Landscape minified default

Automatic minification now applies below **1100px** of available container width,
superseding the earlier 600px default. This keeps ordinary phone landscape widths
minified without platform, pointer or shortest-edge detection. Rows remain two-column
from 720–1099px and single-column below 720px. At 1100px and wider, Full view is the
default. Explicit Full/Minified choices still override this automatic behavior and
survive resizing. Tablet full cards remain available through the manual toggle.
Regression: 61 Operations Room tests pass, including 844×390 and 932×430 landscape
sizes, the 1099/1100 boundary, rotation without lost selection/chart evidence and
manual full cards below the cutoff. Browser verified all 10 operators in two mini
columns at 844×433 CSS pixels without horizontal overflow. TypeScript and lint pass.

#### Automatically suggested What-if starting point

Fresh What-if drafts can now start with one simulation-verified staffing change.
The bounded search tests existing shared qualifications first, then an explicitly
hypothetical earlier return from a recorded pause by an on-shift operator. Never add
skills, shifts or guessed service remainders. Accept only reduced waiting without
fewer completions, more waiting at End, greater maximum delay or harm to other queues
sharing staff. Stop the override at recorded availability/shift/qualification changes.
Historical initial opening can choose a busy recorded hour; an owner's selected
moment, edited draft or Reset is preserved. Suggest staffing / Replace with suggestion
retries explicitly and leaves edits intact if no beneficial candidate is found.
The verified origin label hides after editing or when refreshed evidence no longer
supports its benefit; edits remain intact. All changes remain read-only estimates.

Reuses loaded selected-day inputs and the same pure shared-capacity engine; no SQL,
schema or infrastructure changes. At most six candidate trials across two shortlisted
historical windows. A representative 1,000-ticket / 20-operator / 8-hour, six-trial
search measured 206 ms median / 300 ms warm maximum (373 ms cold); the surge example
about 4 ms. Browser verified the prefilled Reserve scenario (11:00–12:00, waiting
6 → 0, completions 12 → 18) on the retained 15 October day without overflow. Detailed
acceptance rules and future performance alternatives: OPERATIONS_WHAT_IF_REDESIGN.md.

#### Recommendation reliability and unbalanced demo validation

Supersedes the initial planned-duration, six-trial heuristic. Running services finish
before staffing changes affect new work. Priority-preserving dispatch matching and
staffing schedule keys remove operator-ID artifacts. Ticket, service and shared
capacity accounting has regression coverage, including time finishing outside assumed
availability. Duration estimates use reliable samples completed by Start: 8 per
assignment or 20 per queue, planned fallback/floor, and a slower robustness test.

Accept only meaningful gains (10 waiting ticket-minutes and 5% in both duration tests)
with bounded assignment harm, no shared-queue harm and no benefit from extra finishing
time outside availability. No reliable improvement is valid. Short 10/15/20/30-minute
interventions are searched after the correctness gate. A measured costly long-range
search was reduced; long/large intervals disclose a six-trial budget. No SQL or new
infrastructure was needed.

Added three local-only queues: severe understaffing, shared bottlenecks and dynamic
staffing. The original 10×10 fragile option is rejected. The understaffed queue has a
robust conditional pause-return option; the other tested intervals honestly have no
reliable reallocation. Scene/Statistics/What-if now distinguish recorded evidence from
estimates, explain benefits and harms, scope staff correctly, improve touch targets
and fix filtered chart inspection. Detailed evidence, IDs, performance, exhaustive
comparisons, limitations and larger UX opportunities:
OPERATIONS_RECOMMENDATIONS_VALIDATION.md.

16 October owner clarification: recommendations optimize category allocation with
recorded attendance fixed; earlier pause returns and editable availability are removed.
Equal-time categories are interleaved in the simulator. Backup protection and a
workload-balance preference supplement waiting/completion/assignment-harm checks.
The prior pause-return recommendation is withdrawn under this scope. See the final
allocation-only section in OPERATIONS_WHAT_IF_REDESIGN.md for controls and limitations.

### 17 October — on-time service activity in charts

Individual operator lines and the shared timeline now display ordinary activity in
a reserved green band, rather than flattening every on-time service to zero. The
causal busy/idle signal rises during measured service and decays in recorded idle
time, with an exponential time constant of half the service's historical planned
slot. It resets across unavailable/unknown intervals. It uses no future finishes,
new queries, snapshots or background jobs; the existing event sweep does the work.

Accumulated excess service remains a separate `slots` metric with unchanged recovery
rules. Positive excess uses the band above ordinary activity and the existing
green/yellow/orange/red gradient. Activity height is not utilization %, ticket counts
or an employee score. Statistics retains actual busy/available minutes and ratios.
The shared timeline averages activity and excess separately, counting each available
operator once; missing evidence still breaks the line. What-if calculations are
unchanged. Information-panel text explains the distinction in English and Spanish.

Verified with the uneven-workload demo: frequently serving desks have sustained green
activity, sparse desks have isolated green peaks. Regression checks cover causal
activity, range continuity, missing evidence, participant deduplication, aggregate
activity and chart geometry; 32 backend and 83 client tests pass. Client/backend
typechecking and targeted lint pass. Desktop and 390px mobile verified manually.

### 17 October — useful What-if balance recommendations and unified editing

Removed the waiting-only early exit for materially uneven modeled utilization.
Allocation can now improve either waiting or workload balance, with a separate
acceptance policy: sufficiently large samples, availability-weighted deviation
improvement of at least 5 points and 25%, unchanged attendance/work/outcomes, no
new per-assignment or connected-queue harm, no lost backup and no higher busiest
utilization. The same objective must survive typical and slower-duration checks.
The deterministic 24-candidate budget includes a few joint category configurations;
dispatch, current-service continuity and production data remain unchanged.

The on-time uneven demo now recommends adding Payments to Casey and Documents to
Drew, keeping original links. Utilization changes 80/80/14.2/14.2% to
53.3/53.3/40.9/40.9%, with all 106 completions, zero waiting and 848 service minutes.
The busiest share is 95.6% → 63.6% under slower service, still without waiting harm.
Training and comparable service times in added categories are explicit assumptions.
Other demos retain their honest recommendations/no-improvement outcomes.

Owner review requested one block rather than duplicate suggested actions and edit
cards. Each operator now has actual/current/trial busy time with editable category
chips directly beneath it. Plus/green outlines mark additions; minus/red outlines
and strike-through mark removals; checks mark kept coverage. Added/Removed text
badges are omitted; native accessibility hints retain the state. Per-person category
expansion and Reset have icons. There is no separate full-editor toggle. Unknown
actual workload stays unknown instead of copying model values. Empty waiting charts
become a compact explanation; detailed category impacts expand, while harms remain
called out. Shared definitions and hidden evidence remain available under information.

Five-demo metrics, conservative assumptions, small-fixture exhaustive comparison,
runtime measurements, remaining dispatch/qualification limits and inspection at
1440/820/390/320px are documented in OPERATIONS_RECOMMENDATIONS_VALIDATION.md.
No migrations, new queries, periodic jobs, AI or optimization infrastructure were
introduced. The remaining large-case UI-thread cost is documented rather than hidden.

### 18 October — Statistics range and explicit live application

Statistics and What-if share HH:mm endpoints and draggable timeline boundaries;
Scene still accumulates from opening to the replay cursor. The analysis interval
is not a staffing schedule.

What-if calculations remain pure. An explicit **Apply to queue → live review →
Apply now** flow now applies category-link deltas from now onward, permanently
until edited again. It never writes a historical configuration over current rows,
changes working hours/shifts, reschedules bookings or ends service sessions. New
category qualification remains the owner's responsibility. Current settings may
differ from the historical analysis; the review shows only effective live deltas.

The owner/Pro-gated batch checks membership, category scope/archive state,
revision and final coverage, including other queues affected by org categories.
All handoffs commit together through existing temporal triggers. A stale review
or loss of last coverage is rejected without partial updates. Queue advisory
locks serialize starts/bookings; a short link-table write lock also covers legacy
writers. It has a three-second lock timeout and is never held during UI review.
Apply is bounded to 100 changed operators and 100 added/removed categories per
person; organizations over 500 queues need a narrower server-side review before
using this flow.

Existing services remain visible to their participating operator after category
removal, including reload. They may finish, but cannot call/start new work in the
removed category. A called ticket without a service session stays in the common
category pool; no personal association is invented. Queue invalidation signals
refresh coverage and service scope after commit. Existing future bookings remain
valid even if lower capacity increases waiting; no cancellations are fabricated.
No migration, job, archive or automatic apply/rollback was introduced.
