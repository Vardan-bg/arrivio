# Operations Room — updated implementation plan

Owner Pro (`operations_overview`), per-queue view plus organization roll-up. Preserve
approved analytics, sharing matrix, privacy, assignment colours, accessible controls
and mobile support. Scene, Statistics and What-if ship together over one model.
This revision supersedes long-range/day navigation, equal ticket apportionment,
roster-as-availability, the Scene bucket limit and deferred What-if/web interior.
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
reloads the logical day while carrying open tickets/shifts/service across the boundary;
never invent shift endings/completions. Consider old interval summarization only after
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
Desktop interior includes counters, terminal/display, belt barriers. Mobile retains all
views using compact puppy portraits, chips and counts. Professional view changes visuals
only. Reuse premium components, Segmented, theme, stat cards and scrubber conventions.

## Phases and mandatory proof

1. Schema, temporal capture, archival references, queue-local clock, shifts, service
   actors and entitlements. Verify permissions, RLS, duplicate/overlapping shifts,
   concurrency and existing workflow regression.
2. Aggregated outcomes/cancellations, clipped service minutes/median, historical
   reconstruction, shared capacity/scenario engine; fix employee attribution semantics.
3. Functional Scene, Statistics, What-if, owner entry and responsive mobile interfaces.
4. Pixel-art interior, cats/dogs/signs/highlights, aggregate populations, professional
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
