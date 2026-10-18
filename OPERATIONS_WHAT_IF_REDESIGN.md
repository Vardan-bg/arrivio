# What-if — staffing comparison redesign

The history-led configuration review below is implemented, 16 October 2026.
It supersedes the one-hour default,
timed operator interventions and duration-switcher UI described later in this file.
Those later sections record earlier implementation decisions and validation only.
Scene and Statistics remain authoritative views of recorded events; What-if compares
estimated alternatives. No new reporting system or infrastructure is proposed.

## Implemented: review category configurations against recorded history

### Product scope and defaults

The owner chooses a representative recorded day, then asks whether another allocation
of its categories to the same operators would have served that demand better. This is
a retrospective comparison, not an editor for working hours, unexpected absences or
future staffing. Recorded shifts, pauses, arrivals, cancellations and historical
configuration remain authoritative inputs in both runs. No production Apply action
is included; applying an approved configuration is a separate future feature.

Default to the selected day's entire configured working span: opening to closing for
a past day, and opening to the latest recorded current moment (bounded by closing) for
Today. Use the queue's IANA timezone, operational-day boundary and historical working
hours. Never extend a missing interval with current configuration. Retain partial
history indicators; a complete estimate across a history gap stays unavailable. A
saved draft keeps its range when switching tabs; changing dates starts a new range.

Remove automatic busiest-hour selection and the arbitrary one-hour default. A busy
hour is useful for inspecting a local problem, not inherently more accurate or
representative. A full-day comparison must include downstream effects and assignment
regressions. The owner can narrow the range using the common timeline or HH:mm fields.

### A category configuration, not an operator schedule

Replace “Choose an operator to change” with a clearer action such as “Change categories
for an operator”. Each compact card shows the operator's name and original versus
proposed categories. Remove the operator card's From/Until fields. Its proposed
allocation applies throughout the selected analysis range, only while that person is
actually on shift and available. Existing work finishes before new allocation affects
dispatch. Do not introduce availability edits, extra work minutes or hypothetical staff.

Baseline historical assignment changes continue at their effective times. The proposed
matrix changes only category allocation, respects category creation/deactivation and
queue membership, and does not move tickets between categories. Different categories
share each operator's one resource, with mixed ready-time dispatch and interleaving of
equal-time categories. No category-prefix batches or arbitrary operator-ID preference.

Reuse existing eligibility/membership definitions. There is no separate, complete
skills matrix: serving a category in history supports that competence; membership alone
does not prove it. Any proposed addition without that evidence must be conditional on
the operator being able to handle it, as manual additions already are. Do not present
new qualifications as an observed fact.

### Duration estimates and one suggested slot duration

Remove the visible three-way service-duration selector and its large detail panel.
Use reliable category-level observed durations automatically; retain the slower-service
robustness check internally. Put sample counts, fallback explanations and sensitivity
details behind the existing information control. Missing or inadequate evidence stays
explicit. Longer or more complex categories must still consume more service minutes.

Use the selected recorded interval's reliable completed-service evidence for this
explicit retrospective mode, up to the selected recorded endpoint. This intentionally
differs from the existing predictive estimator's cutoff at comparison Start. Reuse its
sample validation and union logic, with an explicit retrospective evidence policy; do
not silently alter Live/forecast semantics or use future data on Today. For reliable
category evidence, remove the current plan-as-minimum floor in this mode:
an oversized historical slot must not prevent detecting shorter actual services. Keep
historical planned fallback conservative and disclosed where observations are missing.

Show one compact result: “Estimated slot duration: about N minutes”, with the current
historical configured value alongside it when available. Calculate an overall estimate
weighted by the selected interval's category demand, not an unweighted mean of category
means. Count unique service work: overlapping participants must not multiply a ticket's
duration. Preserve cancellation workload in capacity calculations, but do not treat
cancelled or incomplete services as reliable successful-service duration samples.

Use the same observed category duration profile for both comparison runs. If a material
category lacks reliable evidence, label the overall estimate conditional or insufficient
rather than inventing a precise recommendation. Round only the displayed/settable value
to the queue's supported precision. This reference is not a promise of no waiting or an
automatic setting change. Future booking density changes caused by editing slot_duration
are outside this recorded-demand comparison.

### One configuration, chosen manually or automatically

A fresh What-if opening automatically searches and fills one trial configuration.
Category edits and range edits recalculate the displayed outcomes immediately; they
never start another search or silently replace the edited configuration. The explicit
**Choose automatically** button searches the currently selected period and replaces
the trial. There is no separate proposal-to-draft transfer or competing suggestion.
The button says **Automatic configuration shown** and is disabled while that same
verified automatic configuration is already displayed; editing re-enables it.

Switching tabs preserves the draft and range. Reset selects recorded allocations and
stays reset when switching tabs. Changing dates starts a fresh recorded-day comparison.
A fresh page opening can therefore show a newly selected automatic configuration.
No action changes real assignments, shifts, tickets or settings; production Apply is
future scope. Unknown/limited search results retain the trial with an explanation.
No reliable improvement selects the recorded baseline rather than a fabricated gain.

Benefits, robustness and trade-off classification are revalidated against refreshed
loaded evidence. Manual drafts always show their own recalculated outcomes, not stale
recommendation gains. Slower-service robustness remains internal, with detail under i.

### Benefit, balanced work and substitution

Evaluate waiting ticket-minutes, unique completions, maximum delay, end backlog,
per-category harm and service-minute utilization of operators. Prefer more even work
and useful backup coverage among comparably beneficial variants. Do not equate ticket
counts with workload or penalize staff handling longer services.

Standard options must save at least 10 waiting ticket-minutes and 5%, preserve backup
coverage, avoid overall completion/backlog/maximum-delay harm, and increase utilization
spread by no more than 10 percentage points. A disclosed trade-off requires at least
30 ticket-minutes and 20% saved in both duration checks, no fewer completions or extra
end backlog, at most 5 minutes extra overall maximum delay and 15 points extra workload
spread. Per-category regressions are bounded (one end-waiting ticket, 10 minutes maximum
delay, harm at most 40% of gross gains). Never introduce uncovered-demand minutes,
operator overbooking, added out-of-shift finishing benefit, or harm to connected queues.
Among options within 90% of the best robust saving, prefer standard options, more even
workload and fewer edits. These are product thresholds, not statistical confidence.

Search bounded category allocations, including retained multi-category combinations;
do not restrict the new design to one-category, short-window interventions. Preserve
the existing deterministic dispatch and resource-conservation tests before expanding
candidate generation. Report bounded-search limitations, not a claimed global optimum.

### Shared timeline: range handles and an overall line

Keep one analysis range for Statistics and What-if and an independent replay cursor.
Scene reconstructs the cursor’s actual snapshot; accumulated Scene totals run from the
recorded timeline start to that cursor, independently of any saved analysis range.
Statistics uses the selected range, and What-if uses that same range for comparison. Preserve the established distinction between instantaneous queue
counts and interval work totals. Switching modes must not reset the range or cursor.

Show the range outline and drag handles only in What-if. Its top and bottom borders
remain visible; side borders are absent and handle fills are transparent. Statistics
retains HH:mm range inputs without a timeline overlay. Keep HH:mm inputs as an exact
and accessible alternative. Handles change the
range, not the operator's shift. Enforce ordered endpoints within the available selected
day. Use actual elapsed-time coordinates for DST and overnight spans; allow minute
precision with gentle snapping to actual historical timeline ticks. Provide generous
touch targets, keyboard adjustment and usable controls when the range is narrow.
Dragging handles must not trigger a click-to-scrub or start playback accidentally.

Overlay a small overall operational-delay line on the timeline slots on Scene,
Statistics and What-if. Use a non-scaling stroke so responsive plots retain uniform
line thickness. Reuse the meaning of the individual operator-pressure lines: accumulated
service delay relative to expected duration, not physical visitor count or employee
performance. Aggregate unclipped, normalized operator values using each operator once
and a consistent active-capacity denominator; clamp only for drawing. Off-shift is not
zero pressure, missing coverage is not zero delay, and partial coverage must not appear
as a complete whole-queue result. Explain the metric and coverage under information.
Keep the full day's chart context visible while the range outline selects an interval.

The common dock line always represents recorded history, including on What-if. Keep
simulated alternatives in the comparison chart with explicit labels; never mix them
silently into the recorded timeline. Reuse loaded one-day data; no database call per
drag, replay frame or slider movement.

Preserve the chart's green-to-red gradient. Change the timeline progress fill to a
subdued neutral/blue treatment with its own theme tokens, leaving global brand,
success and selection backgrounds unchanged. Range outline, cursor, progress and chart
must remain distinguishable in dark/light themes and without relying on color alone.

### Completed implementation and validation sequence

1. Refactor shared range state and defaults; synchronize modes and remove busiest-hour
   initialization. Test Today/past days, partial/empty days, mode/date changes and DST.
2. Add the explicit retrospective duration policy and compact overall slot estimate.
   Test category mixtures, sparse samples, shorter-than-plan cases, overlapping service
   participants, cancellations and separation from Live/predictive calculations.
3. Simplify category-allocation controls; remove per-operator timing and the duration
   switcher. Revalidate whole-range candidate selection, mixed dispatch, ongoing work,
   workload/backup trade-offs, preserved drafts and automatic recalculation/proposals.
4. Add the normalized recorded overall line and distinct timeline tokens, then drag
   handles and accessible alternatives. Verify click/drag/replay conflicts, missing
   data, extremes, tablet/phone/desktop layouts and theme contrast in the browser.
5. Rerun the 10-operator and three unbalanced fixtures over full days and narrowed
   ranges. Compare meaningful benefits, harms, balance, robustness and conservation.
   Measure default full-day runtime and payloads; optimize reusable inputs/candidate
   evaluation before adding infrastructure or shrinking the analysis window. Disclose
   a computational limit instead of silently reverting to an hour or a weak search.

Implemented in the existing pure engine and Operations Room components. No migration,
new SQL, background job or external optimizer. The full-day 10-operator automatic
search measured 662–909 ms after eliminating repeated per-job working-hours checks;
24 candidates and the full-day range remain intact. Complete measured results and
remaining limitations: [OPERATIONS_RECOMMENDATIONS_VALIDATION.md](OPERATIONS_RECOMMENDATIONS_VALIDATION.md).

## Earlier implementation record (superseded UI)

The following sections preserve the earlier timed-intervention design for context.
The category-only workflow above is authoritative. Old duration switches, per-operator
work times, separate proposal-transfer controls and pause-return suggestions are not
part of the current UI.

## Purpose

Help the owner answer:

1. Which assignments will build a waiting queue, and when?
2. Would moving a particular operator or adding availability reduce that wait?
3. Which other assignments would get worse, and how much extra staffing is needed?

Keep the feature. Its existing simulation engine is useful groundwork, but its
previous controls and results do not make those decisions understandable.

## Findings before this redesign

- The bottom timeline silently determines both baseline and scenario start.
  Moving it also discards the scenario edits tied to the old instant.
- “Scenario interval” is a duration in minutes; “Apply staffing changes after” is
  another relative duration. The latter only shifts existing staffing overrides;
  entering a delay without an override cannot change anything.
- Results primarily show remaining service minutes at the endpoint. Both versions
  can finish with zero backlog despite substantially different waits earlier.
- The displayed organization-wide capacity is not a queue-specific benefit. A
  capacity increase can be irrelevant when the affected assignment has no demand.
- Removing an assignment chip changes hypothetical eligibility; it does not express
  an understandable instruction to move or reserve an operator for a direction.
- Demand is built from tickets known at the baseline instant. Scheduled bookings
  already known then are included, but tickets created later are not introduced
  during historical simulation. The tab must not imply that this replays all demand
  that actually appeared during a historical interval.
- An unknown remaining duration for ongoing service can make the entire result
  unknown. The UI needs to explain the missing input and possible assumptions.

## Main screen

### 1. Choose a period

Show two explicit, always-visible fields: **Start HH:mm** and **End HH:mm**.
Initialize from a useful supported period, then keep it independent of the inspection
cursor. Include small shortcuts such as Next hour and Until closing where applicable.
Validate against the selected operational day, coverage and working hours; retain
DST repeated-time disambiguation. Durations, if displayed, are derived HH:mm values.

While What-if is selected, outline that interval on the bottom timeline. Clicking
inside the interval inspects the comparison at that moment and moves a cursor; it
does not rewrite the interval or erase edits. Explicit field changes update the
simulation baseline at Start. Clearly mark edits that no longer fit a new interval.
Changing dates resets the scenario as today, while preserving the selected mode.

Remove the global relative “Apply staffing changes after” field. Each staffing edit
has its own absolute From/Until fields, defaulting to the chosen period. Changes
apply only during those times; baseline staffing continues before and afterward.

### 2. Describe a staffing change

Use compact changes with direct wording, for example:

- Maria: help Banking, 13:00–14:00.
- Sam: unavailable, 12:00–12:30.
- Additional hypothetical operator: Banking, 13:00–14:00.

These are illustrative labels, not recommendations based on the demo.

Start with Move/help an assignment and Change availability for existing operators.
Retain the ability to add/remove hypothetical assignments in an Advanced control,
with eligibility assumptions explicit. Moving someone to a direction must describe
the assignments they stop covering during that interval. Helping several directions
still shares one person's time; it never grants full independent capacity to each.
If additional hypothetical staff is added, it is one virtual resource with declared
skills and availability, never a real account or shift write.

Show changed operators first, with a compact original → proposed summary, remove
change and Reset scenario. Do not fill the page with unchanged operator cards.

### 3. Show the benefit immediately

Compare **Same staffing** and **Your changes**, both explicitly simulated estimates
using identical demand and service assumptions. Start with three results:

- Longest estimated wait in this period.
- Tickets still waiting at End.
- Estimated tickets completed by End, counted uniquely.

Lead with a plain-language summary of improvement and trade-offs. If a result is
unchanged, say No change and show what did change. Never rank employees by these
estimates. A short staffing-effort summary can say +1 operator for 01:00 rather than
expose organization capacity minutes as a headline metric.

The main chart is **Tickets waiting over time**, with both estimate lines visible.
It shows whether a queue grows, clears and grows again, even when endpoint totals
are equal. Zero waiting does not mean operators are idle; serving tickets are separate.
Use an optional per-assignment filter. An assignment comparison below shows which
directions improve or worsen; highlight harm to other queues sharing the operators.
No invented visitor attendance or ticket-to-operator association is introduced.

Explain neutral results specifically: no staffing edit yet; no waiting demand during
the changed period; new capacity unused; another assignment/capacity constraint is
still the bottleneck; or insufficient recorded data. Derive explanations from the
simulation trace, not generic advice or unverified staffing recommendations.

## Demand, duration and uncertainty

Put a short assumption summary near the interval, with details under the existing
information icon. The demand model must be explicit:

- **Historical comparison:** use recorded ticket creation/arrival and scheduled
  times across the period, including initial open work. Known historical
  cancellations/no-shows are separate events; holding them fixed is an explicit
  assumption, not a claim that different staffing could not change those outcomes.
- **Today/future:** start with known bookings/open work. State that unknown future
  walk-ins are excluded. A projected-arrival option can follow, with an explicit
  owner-selected rate/pattern; it must never silently invent demand.

Use historical planned service durations initially. A measured per-assignment typical
duration option may be added with its sample size, date range and coverage exposed.
Do not infer operator speed from completed-ticket counts or assign a shorter duration
because someone historically received easier cases.

Name the timing metric according to the product mode: estimated delay past booked
time for scheduled queues; estimated queue wait from a reliable ready/check-in time
for walk-ins. The existing event payload does not establish physical arrival for
every ticket. A scheduled-demand scenario must state its on-time-arrival assumption;
never label its estimate as measured visitor waiting. If the model cannot clear the
known work within the period, say Not cleared by End instead of inventing a finish time.

For an ongoing overrun with unknown remaining service, show the blocker. An owner
can explicitly supply an assumed remaining HH:mm value for both comparison runs.
Without it, affected estimates stay unknown. Known facts and unaffected results may
remain visible; do not turn an unknown result into zero or hide its uncertainty.

## Implementation sequence

1. Explicit interval state, HH:mm fields, timeline outline/cursor and compact timed
   staffing changes. Preserve current read-only and historical-configuration guards.
2. Extend the shared engine with event-driven waiting counts, predicted starts and
   completions, unique outcomes, per-assignment waits and shared-worker use. Introduce
   historical arrivals/cancellations explicitly. Avoid recalculating once per chart
   point: produce an aggregate trace in the existing run.
3. Add comparison cards, the two-line waiting chart, assignment impacts and specific
   reasons for unchanged results. Keep assumptions visible and detailed help collapsed.
4. Add explicit uncertainty inputs and then evaluate optional projected demand,
   measured duration selection, extra staff and bounded suggested comparisons.

All computation reuses the selected-day payload. No database query on slider changes,
no jobs, no Redis and no automatic changes to real staffing or tickets. Measure trace
size and scenario runtime before adding automated searches across staffing combinations.

## Acceptance examples

- Moving Maria at 13:30 changes only that period. The timeline shows when it applies.
- Two scenarios both clear by End, but a reduced earlier wait is still visible.
- Helping Banking at Insurance's expense shows both effects.
- A shared operator is never available at full capacity to two assignments at once.
- Historical arrivals after Start enter the comparison at their recorded availability
  times; future bookings do not enter merely when the ticket was created.
- Missing configuration, partial history and unresolved service remain explicit.
- Changing the inspection cursor does not erase a scenario or move its interval.
- Empty demand yields an explanation of no waiting benefit, not an ambiguous capacity
  number. All simulated results remain clearly separate from actual Statistics.


## Implemented checkpoint — 16 October 2026

- Explicit Start/End and per-change From/Until HH:mm fields, DST occurrence choices,
  and a 24:00 end sentinel use the actual selected-day bounds. Until closing uses
  recorded queue hours. Changing the inspection cursor or switching modes preserves
  the period and edits; changing dates remounts the scenario. The dock outlines the
  period only in What-if and remains clickable beneath the pointer-transparent outline.
- Compact add/remove staffing edits retain hypothetical assignment additions, removals
  and availability, validated against membership/eligibility effective at each edit's
  start. Added qualifications are disclosed assumptions. Only relevant operators are
  offered; unchanged operators do not occupy cards.
- Both runs use the same selected-day evidence, historical planned durations, recorded
  arrivals after Start, and fixed cancellations/expirations/no-shows. Fixed withdrawals
  never count as successful simulated completions; consumed service remains workload.
  Existing tickets retain their starting assignment and booked-time assumption; later
  ticket rerouting/rescheduling is not replayed as a counterfactual dispatch instruction.
- Comparison shows longest estimated delay, waiting at End and unique completions.
  One event-driven run produces the two waiting curves, category filters and impacts;
  no per-point reruns or database calls. Waiting excludes service in progress. Unfinished
  waits are lower bounds at End, not invented clearing times or physical attendance.
- Connected staffing pools include other queues sharing operators, memberships or
  relevant service sessions. Their waiting harm remains visible. Unrelated queues and
  unrelated overruns neither clutter nor invalidate a comparison. Each operator remains
  one resource; actual service at Start finishes before a hypothetical removal blocks
  new work. Actual availability-history inconsistencies remain unknown.
- Unknown ongoing remainder can use an explicit positive HH:mm assumption for every
  ticket already in progress at Start, applied identically to both estimates. Missing
  start/identity/availability evidence cannot be repaired with a fabricated duration.
- Optional projected arrivals, virtual additional staff, measured-duration selection
  and export are still future extensions, not hidden inputs. A bounded, verified
  single-operator suggestion search is implemented below.

Performance: a local 1,000-ticket / 20-shared-operator / 8-hour scenario measured about
52 ms median (61 ms maximum in ten warmed samples), with 559 trace points / 44,626 JSON
bytes. Schedule checks now use actual opening/closing transitions rather than scanning
all tickets every minute. Guards bound work to 2 million operations and trace size to
10,000 changes; exceeding them returns an explicit unknown result. Large, highly
fragmented scenarios should first use incremental waiting aggregates if this guard is
encountered in real usage. No SQL, migration, cache, archive or aggregation job was added;
previous selected-day query measurements remain applicable.

Validation: full project gate passed (226 client tests; 314 backend tests, 3 skipped;
TypeScript and lint, with two pre-existing lint warnings). New regression scenarios
cover independent intervals, mode/cursor preservation, timed staffing and newly created
assignments, fixed withdrawals, unique completions, old duration versions, history gaps,
shared-queue harm, unrelated overruns, DST and explicit remaining-time assumptions.
Browser verified dark-theme phone and desktop layouts with no horizontal overflow.
Demand-surge fixture 11:00–12:00: Reserve available immediately changes waiting at End
6 → 0 and completions 12 → 18; starting help at 11:30 gives 3 waiting / 15 completions.

## Suggested starting scenarios — 16 October 2026

Opening an untouched What-if draft now runs a deterministic search over up to six
single-operator changes. It first tests focusing an already-qualified shared operator
on a busy assignment. If none improves that period, it may test an on-shift operator
returning early from a recorded pause. That is explicitly a feasibility assumption,
never a recommendation to cancel a real break or a staffing write. New qualifications,
off-shift staff and guessed service remainders are never supplied automatically.

A candidate must reduce total waiting by at least one ticket-minute without increasing
waiting at End or maximum delay, reducing unique completions, or worsening those metrics
in another queue sharing staff. Both runs use the existing counterfactual simulator,
historical configuration, actual arrivals and fixed withdrawals. Availability, shift,
membership and eligibility boundaries cap the hypothetical change. This is a useful
tested starting point, not a global optimization or proof that every assignment improves.

At a past day's initial recording cursor, up to two recorded demand windows are ranked
and checked to avoid opening with an empty warm-up hour. A deliberately selected cursor
keeps its current scenario interval. Existing drafts, mode switches, refresh, scrubbing
and Reset never trigger another automatic fill. The explicit Suggest staffing / Replace
with suggestion action retries the current interval; failure leaves edits intact. Editing
inputs hides the suggestion's verified label while the comparison keeps recalculating.
Refreshed evidence rechecks that label against the current comparison without another
search; a suggestion that no longer improves results loses its label but keeps the draft.
Date changes begin a new draft. Unknown history and no beneficial tested move remain
explicit instead of manufacturing a recommendation.

No SQL, migrations, API calls, background jobs or AI service are involved. On the local
1,000-ticket / 20-operator / 8-hour benchmark with ten paused and ten available operators,
the full six-trial search measured 206 ms median and 300 ms maximum in six warmed samples
(373 ms cold); the small surge fixture took about 4 ms. Search work runs once on opening
or explicit request, never on a slider movement or replay frame. The simulator's existing
work/trace guards still apply. If real larger datasets make this pause material, first
shorten the candidate interval or move the same pure search off the UI thread.

Validation: full project gate passes (250 client tests; 322 backend tests, 3 skipped;
2 demo checks; TypeScript and lint with two pre-existing warnings). Regressions cover
reproducible/read-only suggestions, shared capacity and cross-queue harm, unknown
overruns, missing configuration, quiet periods, historical demand windows, interval
boundaries, saved/reset drafts and removal of stale verification after data refresh.
Browser verified the surge prefill, manual replacement, preserved edits across modes
and a 320px phone layout without horizontal overflow.

## Reliability revision — 16 October 2026

The initial planned-only six-trial rules above are superseded by
OPERATIONS_RECOMMENDATIONS_VALIDATION.md. Services now finish before reassignment;
dispatch matching removes arbitrary operator-ID effects. Observed-duration samples
are cut off at Start, with historical planned fallback and a slower-service test.
Options must save 10 waiting ticket-minutes and 5% in both tests, limit assignment
regressions, protect shared queues and avoid added work outside assumed availability.
Short interventions use bounded search; long or large ranges disclose a reduced budget.
The UI explains the tested action, interval, gain, confidence, assumptions and harms.
Three unbalanced fixtures include intentional no-reliable-improvement outcomes.

## Allocation-only scope and simpler controls — 16 October 2026

Owner feedback supersedes pause-return suggestions and manual availability changes.
What-if now changes category allocation only; both comparison runs use identical
recorded shifts and pauses. Old in-memory availability edits are stripped. The
paused-reserve fixtures remain deliberately difficult, without recalling staff.

Mixed dispatch respects booked/ready-time priority. Equal-time categories are
interleaved rather than drained by alphabetical ticket prefixes. Begun work finishes
before an allocation changes new dispatch. Recommendations reject loss of the last
operator or a two-person backup where it already exists, including mid-window staffing
changes. Among robust gains within 10% of the best tested gain, a narrower simulated
busy/available-time range wins. A meaningful waiting improvement may still have a
modest workload trade-off, which is displayed. This is a bounded search of existing
eligibility, not a global optimum or proof of staff qualifications for new categories.
An optional future exception for unusually valuable changes that reduce backup needs
an explicit, reviewable trade-off rule; it is not silently accepted today.

Comparison starts/ends bound the measurement window; per-operator Change starts/ends
bound a trial allocation inside it. Results recalculate without Apply. Identical
suggestions cannot be applied twice. The replacement action replaces the whole draft.
Duration assumptions live in a disclosure with the actual per-category input minutes
and sample/fallback explanation. Action icons retain text labels and theme foregrounds.

## 17 October — separate balance objective and one operator editor/report

The current implementation now recognizes uneven utilization without a backlog.
The waiting-only early exit is superseded by the criteria and measured outcomes in
OPERATIONS_RECOMMENDATIONS_VALIDATION.md. The same bounded search includes a few
joint category changes, with no additional staffing time or production writes.

Owner feedback supersedes the duplicate recommendation list and separate expanded
edit cards: each operator now has one actual/current/trial workload row with its
category chips directly underneath. Added/removed/kept states use plus/minus/check,
distinct outlines and strike-through for removals; Added/Removed text labels are
omitted. A per-person plus reveals other categories and Reset restores recorded
coverage. Global automatic selection still replaces the draft only on opening a
fresh draft or explicit request. All before/after information belongs to the same
allocation panel. The standalone full category-editor toggle is no longer needed.

Balance and waiting improvements have different conclusions. Recorded facts never
take values from the simulation; the report shows a dash for unknown actual workload.
Zero-waiting charts collapse to an explanation and category-level details expand on
demand, while regressions remain called out. Training/comparable-duration assumptions,
slower-service checks and read-only status remain explicit. Dense long staff lists
still require scrolling; there is no added reporting subsystem or export workflow.
