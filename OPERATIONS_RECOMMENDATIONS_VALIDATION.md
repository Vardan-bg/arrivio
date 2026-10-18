# History-led category configuration review — 16 October 2026

This is the current validation. The earlier timed-intervention report below is retained
as an implementation record; its pause-return recommendation, one-hour defaults and
visible duration switches are superseded. **No operator work hours or breaks are
optimized.** Both runs keep recorded attendance, demand and fixed withdrawals.

## New flow and evidence

A fresh What-if opening fills one automatic trial configuration. Editing categories
or the shared range immediately recalculates that trial. Only **Choose automatically**
starts another search and replaces the trial. Tab switches preserve it; Reset stays
reset. No separate proposal transfer, production Apply, per-operator time fields or
availability switches. Dates still load only one operational day.

Default range is the full historically configured recorded working span (Today capped
at now). The shared Start/End fields accept HH:mm, DST occurrences are explicit, and
24:00 can represent a midnight endpoint. Drag handles use actual elapsed coordinates,
have 44px targets and keyboard/native accessibility adjustment. They change the range
without moving the cursor. Statistics and What-if share it; Scene work totals stop at
the actual inspection cursor. The dock's green-to-red line is recorded average normalized
service delay, each available eligible person once, with honest missing-data gaps.
It stays factual on What-if. Progress and cursor have separate blue theme tokens.

Retrospective durations use completed-service evidence known by the recorded endpoint,
not future data on Today. Eight reliable samples are needed per category; sparse
categories fall back to historical plan and reduce confidence. Unlike predictive mode,
this policy does not borrow another category's average or impose plan as a minimum.
Both runs use identical category profiles; slower-service robustness is internal.
The displayed overall slot reference weights category means by demand. It is unavailable
if any demanded category lacks reliable samples; it does not edit queue settings.
Shared service participants are unioned once. Cancelled work remains capacity consumed,
never a successful duration sample. Predictive callers retain their original policy.

Ongoing measured work at Start finishes with its participants before reallocations
can affect dispatch. Multi-queue operator overrides replace only this queue's categories.
Actual historical membership, assignment versions and attendance still constrain work.
New category capability without recorded eligibility is an explicit conditional assumption.

## Search and acceptance

At most 24 deterministic whole-range category allocations, including retained overlap,
known historical category unions and coordinated two-person handoffs; at most four
promising results receive slower checks. No timed availability interventions. Candidate
ordering uses demand and simulated utilization/name, not database IDs. Equivalent IDs
and input order produce equal evidence and equivalent named changes in regression tests.
Read-only full-day API checks on all four seeded queues also retained identical
recommendation evidence after operator IDs and all relevant input arrays were reordered
(numbers compared to six decimal places).

Standard benefit: at least 10 waiting ticket-minutes and 5% saved in both profiles,
no worse overall completions/end waiting/maximum delay, backup retained, workload-spread
increase at most 10 percentage points. The separately disclosed substantial-benefit
path requires at least 30 minutes and 20%, no fewer completions/more end waiting,
overall maximum-delay increase at most 5 minutes, spread increase at most 15 points,
per-category maximum-delay increase at most 10 minutes/end waiting at most +1, and
regression waiting minutes at most 40% of gains. Both reject new uncovered-demand
minutes, introduced out-of-shift finishing benefit or harm to connected queues.
Among options within 90% of best robust saving, prefer standard, more balanced and
smaller changes. These are product thresholds, not statistical certainty.

A seven-configuration exhaustive permitted single-worker review on the small cross-trained fixture
matches the automatic best robust saving. This does not prove global optimality on
larger queues. No-benefit cases remain no recommendation, including shared-capacity
bottlenecks and fragile options.

## Full-day local demo measurements

Read-only API runs on retained **15 October 2026**, **09:00–17:00 Asia/Yerevan**.
The original three challenging fixtures were not altered to force positive outcomes.
The table shows typical estimates; no-change rows have identical scenario results.
Waiting minutes are summed across tickets, not clock minutes of the working day.

| Queue | Automatic result | Waiting ticket-minutes | Completions | Maximum delay | Waiting at End |
| --- | --- | ---: | ---: | ---: | ---: |
| Original 10×10 | No reliable improvement (24 tested) | 3170.8 | 260 | 50 min | 0 |
| A — Severe understaffing | Quick desk also covers Complex requests (6 tested) | 780.5 → 552 | 67 → 67 | 61 → 47.5 min | 0 → 0 |
| B — Shared bottleneck | No reliable improvement (12 tested) | 3020.9 | 81 | 126.1 min | 0 |
| C — Dynamic imbalance | No reliable improvement (16 tested) | 761.1 | 64 | 37 min | 0 |

**A:** Quick desk retains Quick checks and adds Complex requests only during actual
recorded availability. Saving **228.5 ticket-minutes (29.3%)**, no tested category
regression or lost completion. Slower profile: **956.6 → 691.6**, saving **265 minutes
(27.7%)**, maximum delay **77.2 → 61**, same 67 completions. Slot reference ~10 minutes.
This is useful **if the operator can handle Complex requests**. Qualification is not
proven by membership. Utilization range changes **12.4–30.9% → 9.3–31.6%**: slightly
less balanced, not overload, and not presented as an improvement in balance. No pause
is shortened, including the paused relief operator's actual break.

**B:** Three shared people remain three resources, despite six assignment links.
Slower baseline 3978.6 waiting minutes, 81 completions, 157.4-minute maximum delay.
No allocation passed the robust gates. More capacity cannot be manufactured by labels.
Slot reference ~12 minutes. Whole-day spare periods do not eliminate the peak bottleneck.

**C:** Actual joining/leaving and historical moves remain fixed. Ongoing work is
preserved. Slower baseline 1362.7 waiting minutes, 64 completions, 62.4-minute maximum
delay. No reliable whole-day category configuration found; slot reference ~13 minutes.
The old timed search is not used to promise attendance changes.

**10×10:** Still rejects the fragile prior suggestion. Slower baseline has 9521 waiting
minutes, 250 completions, 2 waiting and 89.2-minute maximum delay. Reference ~13 minutes.
The owner can narrow the range for a local review; no global optimum is claimed.

## Performance and UI inspection

The initial full-day 10×10 search measured **3.6–4.7 seconds**. Reusing queue-open
checks within each event step removed repeated timezone formatting from the job/operator
loops. Same full day, 24 candidates and numerical results: **662/799/909 ms** over
three local runs. A measured **74–79 ms**, B **94–105 ms**, C **116–136 ms**. No new
cache, SQL, schema, background aggregation, archive, Redis or reduced default window.
The existing organization/day payload is bounded (~1.46MB for the large fixture).

Desktop (1400 CSS px), tablet (811px), portrait phone (390px) and landscape phone
layouts inspected. All three modes retain both range controls and the overall line,
without horizontal overflow. Light and dark theme chrome were inspected. Wholly
unrecorded days no longer show a misleading near-midnight timeline; partially recorded
gaps remain navigable. Non-midnight day endpoints keep their actual local time. Actual pointer dragging changed 09:00 to 09:55;
keyboard decrement changed End to 16:59 while cursor stayed 08:00. Manual category
edits survived tab switches and the automatic button replaced them. Instrumented
range/tab interactions made **zero API requests**. Console has no application errors;
React Native Web emits the existing pointerEvents deprecation warning.

Remaining limits: simulated readiness is not confirmed physical attendance; withdrawals
stay recorded; training for added categories is conditional; one selected day's case
mix may not represent future days. Charts use selection rather than rich hover tooltips.
Very narrow ranges are easier to set with HH:mm fields. The finite heuristic search
can miss better multi-operator matrices. Operator-specific speed is not fabricated.

## Timeline and compact-card refinement

The recorded pressure line overlays the selectable timeline slots instead of taking
an additional strip above them. SVG non-scaling strokes keep 2.5px line thickness
throughout wide, short and narrow charts; the gradient still follows delay severity.
Overlay pointer events are disabled, preserving click-to-scrub and range dragging.
The cryptic question-mark badge is removed; unknown data remains an accessible status
and a true line gap, with the explanation under the room's information control.

Compact operators show category-colored 2px underline segments positioned inside their
existing card bounds. Only categories effective in this queue at the inspected time
appear; category names are also included in the accessibility hint. Browser measurements
retain 52px card height. Desktop/tablet/390px phone inspection confirmed the overlay,
uniform stroke and category marks, no horizontal overflow, timeline clicks and range
dragging still work. Regression assertions cover overlay geometry/hit testing, SVG
non-scaling stroke, category color/relationship and unchanged compact minimum height.

### Compact transparent timeline controls

The timeline track is 44px high (previously 56px), with its start/end labels absolutely
positioned inside the track rather than on another row. Range handles retain 44px touch
targets, have transparent 32px outlined grips, and are vertically centered. Both chart
reference rules are disabled only for the timeline overlay: these rules caused the
apparent split/header inside each step. Individual operator charts keep their guides.

Measured dock height on the 390px phone preview falls from ~156.5px to ~116.5px.
Desktop and phone checks confirm transparent control fills, centered grips, labels
inside the track, no overflow, click-to-scrub, pointer drag and keyboard adjustment.
Range edits still leave the independent replay cursor unchanged. Recorded samples,
tick intervals, simulation inputs and the chart's severity scale are unchanged.

### Replay-led Scene totals (17 October follow-up)

The analysis outline and centered range handles now appear only on What-if. Left/right
outline borders have zero width; the top/bottom lines remain. Statistics retains exact
HH:mm analysis inputs. Scene ignores that saved range: its measured work is accumulated
from the recorded timeline start to the replay cursor, while waiting counts remain a
snapshot at that cursor. Narrowing the trial range or leaving an invalid analysis range
must not hide Scene work. Tab switches retain the trial for returning to What-if.

Browser verification at 12:00 preserved all six operators' Scene completed counts after
changing the trial period to 11:30–13:30. Scene and Statistics expose no range handles;
What-if exposes two, with no vertical outline borders. Regression coverage also advances
Scene playback through an actual completion while the saved trial starts later.

Follow-up checks pass: 76 targeted Scene/What-if tests, client TypeScript and lint
(the same two unrelated warnings). Browser replay from 12:00 to 13:00 increases real
recorded counts while preserving the independently edited What-if interval.

### Active kitten/category markers (17 October follow-up)

Removed the permanent kitten from compact completed-ticket totals: the checkmark and
count remain. Actual service alone creates an attended kitten. A small category-colored
dot marks the kitten in both layouts. Compact rows show only this kitten/marker, without
a ticket-number card or category text; full cards retain the colored ticket number.
Ticket/category details remain in the accessible label, and marker meaning is under i.
The category is read from the actual service, not the first operator eligibility.

A terminal ticket with a missing session-end timestamp is no longer presented as still
attended. The open session remains unresolved, and simulation remains unknown rather
than inventing an end time or extra staffing capacity. Stored history is untouched.
Tests cover completed/cancelled/no-show outcomes and normal/missing service endings.

Browser checks in both layouts found 0 attended kittens at 08:00, 3 at 11:30 and 0
at 17:00. Compact rows remain 52px high, with no numeric ticket cards or extra category
labels. Current verification: 82 client regressions and 73 calculation/backend tests
pass; both TypeScript checks pass; lint has only the two existing unrelated warnings.

### Unified working-day timeline start (17 October follow-up)

Reproduced on shared-bottleneck queue 87b49c5d-b79d-4c93-b303-db69dfa0bbd4, retained
15 October: comparison 09:00–17:00, timeline 08:00–17:00, initial replay cursor 08:00.
The timeline independently used recording coverage (configuration preparation at 08:00),
while comparison initialization correctly used the historical 09:00 opening.

The timeline start, initial historical cursor, replay restart, chart domain and default
comparison now reuse operationsWorkingRange. Earliest time is the configured historical
opening bounded by actual recording coverage, so later-starting partial history still
begins later. No historical records are rewritten. Scene still accumulates from its
visible timeline start to its independent cursor; manual analysis edits do not change it.

Verified all three modes on that queue: 09:00–17:00, default comparison starts 09:00,
and the full-day What-if outline aligns with the full track. Phone and desktop inspected.
82 focused client regressions pass, including recording before opening, recording after
opening, replay restart, historical duration changes, non-midnight boundaries and DST.
Client TypeScript and lint pass with the same two unrelated warnings.

## Final regression result

Client check passes: TypeScript, lint (two existing unrelated warnings), all **260
client tests** in 45 suites. Backend strict typecheck passes; all **359 backend tests**
and **two demo fixture checks** pass, with three intentionally skipped backend tests.
The final changed boundary fixture respects its actual 08:00 recording start, while
its overnight endpoint remains 06:00. No current configuration fills missing history.
Diff whitespace checks pass; the main checkout remains clean. Preview runs from the
existing Operations Room worktree on port 8082.

## Earlier timed-intervention validation (superseded)

# What-if reliability validation — 16 October 2026

All cases use the retained **15 October 2026** day in **Asia/Yerevan**, verified
through the running local API. Results are simulation estimates, not changes to
recorded outcomes. This supersedes the initial six-trial suggestion heuristic.

## Correctness

Running services retain their participants and remaining work until completion or
a fixed recorded withdrawal. Reassignments, pauses, qualification expiry and shift
ends affect new dispatch only. Work never restarts or transfers merely because a
staffing edit begins or expires. Finishing may extend beyond Until, but does not
authorize another service. Automated options cannot profit from added finishing
time outside assumed availability compared with the baseline.

Ticket accounting includes completed, withdrawn, waiting, in-service and pending
fixed outcomes. Service minutes are unioned per ticket; participant busy minutes
are counted separately. Overlapping tickets claiming the same worker return unknown.
Shared operators remain one resource. No completion is manufactured at closing.

Dispatch uses booked time, recorded creation time and human ticket number, followed
by priority-preserving bipartite matching. A flexible worker cannot unnecessarily
block the only worker eligible for another ticket. Equivalent worker ties are based
on qualification/availability/override schedules rather than database IDs or employee
performance. Ten ID permutations of the 10×10 topology and renamed/reordered versions
of all three new cases reproduce the same comparisons. Correctness tests passed
before expanding the search. A legacy test expecting interruption at Until now
expects the current service to finish.

## Duration evidence and acceptance

Use only authoritative completed events with known starts, identities, closed service
coverage and matching finishes **completed by Start**. Multi-participant intervals
are unioned. Cancellation workload is preserved but is not a completed-duration
sample. Later completions do not estimate an earlier moment.

- Require **8 assignment samples**, otherwise **20 queue samples**, otherwise use
  historical planned duration. Typical estimate is the greater of measured mean and
  plan. Slower estimate is the greater of typical plus 20% and observed 80th percentile.
- An initial overrun needs a positive estimated remainder. Beyond the typical duration,
  conditional residuals require three longer observed services; otherwise keep unknown
  or use the owner's explicit remaining-time assumption. Missing identities/starts
  cannot be repaired with a guessed duration.
- A recommendation must save **10 waiting ticket-minutes and 5%** in both typical
  and slower tests, without fewer completions, more waiting at End or a worse overall
  maximum delay. Assignment harm may consume at most 25% of gross saved waiting;
  no assignment may gain over 5 minutes of maximum delay or over one waiting ticket.
- Other queues sharing staff must not worsen. Added finishing time outside assumed
  availability cannot create the benefit. A too-short grant that looks useful only
  by borrowing extra time is rejected.

These are conservative product thresholds, not statistical significance. Confidence
describes evidence and robustness, not a probability. Pause-return feasibility,
explicit remainders and planned fallback lower confidence. The UI reports regressions
from either duration test; it supports “No reliable improvement found”.

## Search and performance

Search existing qualifications, including up to eight within-period staffing
transitions. The shortlist includes full-period and **10/15/20/30-minute** interventions.
At most 24 nominal candidates across up to two historical periods, then slower tests
for up to three promising candidates per period. A pause-return candidate retains a
shortlist slot. No virtual staff, invented qualification, AI or combination explosion.

The initial expanded 1,000-ticket / 20-operator / 8-hour search took about 3 seconds.
That cost was rejected. Duration evidence is now reused within each request; periods
over two hours or 240,000 event-minutes use six nominal trials per period and disclose
the narrower search. The same benchmark measured **282 ms median, 448 ms warm maximum,
509 ms cold**. Choosing a shorter period enables a fuller search. Existing work/trace
guards still return explicit unknown calculations when exceeded.

Real local selected-day API reads measured **157–377 ms**, with a **1.46 MB** bounded
organization-day payload. Calculation isolates connected staff. There is no query per
replay frame, chart point or slider movement, and no new SQL, migration, Redis, archive
or job. If a real large organization reaches the existing payload limit, first narrow
the loaded staffing pool rather than adding infrastructure.

## Original 10 operators / 10 categories

Queue `9ddf2c70-ab75-42a8-9cf5-689e7d9e8455`, 11:00–12:00. The old Blake→Payments
option is **rejected**. The 39 services completed before Start average 11.87 minutes,
rather than the optimistic 10-minute plan.

Corrected typical baseline: **617.8 waiting ticket-minutes, 50 completions, 1 waiting,
10 in service, 27.5-minute maximum delay**. Slower service: 928 waiting minutes,
40 completions, 20 waiting and a 40-minute maximum delay. Earlier audit recorded 686
booked-ticket waiting minutes; dispatch and later case-mix differences remain.

The bounded wider audit evaluated **420 windows**. No option passed the robustness
and regression gates. Its best nominal gain was only 17.0 minutes, below 5%. This
removes a fragile recommendation rather than inventing an impressive replacement.

## A — Severe understaffing

Queue `6f0e5148-01cd-40b3-93bd-0469a22b98a1`, 11:00–12:00: six operators, three
assignments, 69 tickets. Complex requests have uneven heavy demand; short checks and
documents have lower demand. Skills overlap, and qualified relief is on shift but paused.

**Option:** Paused relief returns to existing Complex requests / Documents coverage
at **11:00 instead of 11:40**. This adds 40 minutes of assumed availability; changing
an assignment label alone does not create it.

| Typical estimate | Baseline | Option |
| --- | ---: | ---: |
| Waiting ticket-minutes | 629 | 487 |
| Completions | 16 | 19 |
| Waiting at End | 7 | 4 |
| Maximum delay | 40 min | 38 min |
| Remaining service backlog | 97 min | 59 min |

Saving **142 minutes (22.6%)**. Slower service: waiting **704.8→584.4**, saving
**120.4 minutes (17.1%)**; completions **15→18**, maximum delay **47.6→38**. No
assignment regressions in either test. The **84-window** audit found the same option.
It is genuinely useful **if earlier return is practical**. The UI explicitly labels
the pause assumption and limited confidence. If the break must remain fixed, this
benefit is not available through an allocation trick. Real shifts/breaks are unchanged.

## B — Shared bottleneck

Queue `87b49c5d-b79d-4c93-b303-db69dfa0bbd4`, 11:00–12:00: three assignments have
six eligibility relationships but only **three people**. Peaks overlap and services vary.

Typical baseline: **1,393.5 waiting minutes, 17 completions, 26 waiting, two in service,
45-minute maximum delay, 270 service minutes of backlog**. Capacity is **180 operator-
minutes**, not 360. Slower service yields 1,488 waiting minutes and 13 completions.

The **126-window** audit found no reliable move. Its best tiny nominal gain of 0.75
minutes also reduced completions and increased maximum delay. **No recommendation
is the useful outcome:** reallocating a fully used pool cannot manufacture capacity.
The UI explains that more available staffing time or reduced incoming demand may be needed.

## C — Dynamic imbalance

Queue `b2f16561-8c62-46c0-b712-b5e100852331`, 11:20–12:20: relief joins at 11:15,
Early desk leaves at 13:00, Moving desk changes eligibility at 12:30, and real work
is already underway at Start. Morning/afternoon demand differs. Earlier long-service
samples support observed estimates rather than erasing overruns.

Typical baseline: **166.25 waiting minutes, 15 completions, no waiting at End, one in
service, 22-minute maximum delay, one service minute of backlog**. Slower service:
238.5 waiting minutes, 12 completions and a 33.4-minute maximum. Planned-only remainder
is unknown for the overrun; it is not converted into zero.

The **126-window** audit found **no positive reliable intervention** in this decision
period. Shorter edits do not outperform full-hour/no-change behavior after services
finish correctly. The fixture was intentionally not simplified to force a positive
headline. Replay and timed edits preserve join/leave/eligibility transitions, ongoing
work and accounting. Other periods remain inspectable; no day-wide optimum is claimed.

## UI changes and inspection

- Scene retains cats/puppies and shared queues. A compact recorded snapshot shows
  waiting, serving and free staff. Waiting assignments without eligible available
  staff get a factual warning. Selection still highlights eligibility, not invented
  customer-to-operator relationships.
- Statistics is labelled recorded history and lists only historically related staff
  for this queue, retaining shared operators' other-queue workload. Unrelated staff
  previously cluttered the list. Missing metrics remain unknown.
- What-if leads with action, interval, estimated benefit, confidence, improving and
  worsening assignments and the slower-service check. Observed/planned/slower choices
  have visible selected outlines. Samples/explanations expand under information.
  A fully occupied pool gets an explanatory no-gain state. Drafts and Reset survive.
- Timeline targets are taller and expose selected/disabled state. Comparison charts
  distinguish dashed baseline and solid scenario, with an accessible metric summary.
  Filtered inspection now reads the selected assignment rather than total waiting.
- All three modes were inspected at **1400px desktop** and **390px mobile**, without
  horizontal overflow. Mobile Statistics verified A's 67 completed tickets and two
  cancellations, including before/during-service history and corrected customer actors.

Remaining UX opportunities: dense timelines still need Go to moment for precise
phone selection; charts use an inspection cursor rather than hover tooltips; long
staff lists need scrolling. Optional side-by-side drafts or virtual additional staff
could help explore bottleneck remedies, with explicit qualifications/availability.
These larger changes are separate from the implemented reliability work.

## Remaining model limits

Counterfactual estimates assume known bookings are ready on time; future walk-ins,
later ticket rerouting and operator-specific speeds are not invented. Fixed recorded
cancellations/no-shows stay fixed. The loaded selected-day samples may miss later
case complexity changes. The search includes a small bounded set of joint category
changes; it is not a global optimizer. Results are not causal proof, physical attendance or employee
performance judgments. Unknown evidence stays unknown.

Regression tests cover service continuity, multiple assignments/participants, ID and
input-order invariance, conservation, observed sample cutoffs, duration alternatives,
short intervals, weak gains, category harm, shared capacity, staffing transitions,
reduced budgets, read-only models, persisted drafts, accessibility and responsive views.

Final full gate: **252 client tests, 339 backend tests and two demo checks pass**;
three backend tests are skipped. TypeScript and lint pass with two pre-existing
unrelated lint warnings. Historical Play advanced beyond the first few steps and
Pause stopped it in the mobile browser. Evidence and screenshots are retained in
the ignored `.tmp/` directory; no real staffing or ticket data was changed.

## 17 October — workload balance without waiting, and unified What-if report

The previous early return below 10 waiting ticket-minutes hid real allocation
imbalance. Workload balance is now a separate objective, not merely a tie-break
between waiting-saving proposals. The existing waiting-benefit policy remains.

Detection requires at least two modeled available operators, 30 available minutes
each, 60 total busy minutes and eight simulated completions. The busiest must be at
least 50% busy, the busiest-to-quietest gap at least 25 percentage points, and the
availability-weighted mean absolute deviation from team utilization at least 10
points. These conservative thresholds reject tiny samples and already-even work.

Acceptance requires deviation to fall by both **5 points and 25%** in typical and
longer-service tests, with the same objective supported in both. Availability is
fixed per person. Unique tickets, service minutes and busy minutes are conserved;
completions cannot decrease, withdrawals cannot change, and no assignment or connected
queue may gain waiting, maximum delay or unfinished backlog. No new uncovered work,
lost backup, work beyond availability or higher busiest utilization is accepted for
the balance objective. It is intentionally stricter than the substantial waiting-gain
trade-off exception. Unknown evidence stays unknown.

At most 24 nominal configurations and four slower-service checks are used. When
imbalance exists, the same budget reserves a few trials for spare/busy category
additions or hand-offs, and re-simulates useful disjoint pairs jointly. It never sums
independent gains. Existing mixed FIFO dispatch and service-continuity rules are
unchanged. Historical shifts, breaks, ticket arrivals and outcomes remain fixed.

Rerun: all five synthetic queues, **15 October, 09:00–17:00**, local data only.
Numbers below are model estimates, not causal measurements of a deployed change.

| Queue | Result / intervention | Waiting minutes, current → trial | Completions | Maximum delay, current → trial | Waiting at End |
| --- | --- | ---: | ---: | ---: | ---: |
| Uneven workload, no delays | Add Payments to Casey; Documents to Drew; keep old links | 0 → 0 | 106 → 106 | 0 → 0 | 0 → 0 |
| Severe understaffing | Quick desk also covers Complex requests | 780.5 → 552 | 67 → 67 | 61 → 47.5 min | 0 → 0 |
| 10 operators / 10 categories | No reliable improvement | 3170.8 → unchanged | 260 | 50 min | 0 |
| Shared bottleneck | No reliable improvement | 3020.9 → unchanged | 81 | 126.1 min | 0 |
| Dynamic imbalance | No reliable improvement over full day | 761.1 → unchanged | 64 | 37.0 min | 0 |

For uneven work, observed/current modeled utilization is 80/80/14.2/14.2%; the
trial gives **53.3/53.3/40.9/40.9%**. Weighted dispersion falls from 32.9 to 6.2
points (81% reduction), while measured available time remains 450 minutes per
operator. Typical and slower runs respectively conserve **848** and **1011.2**
service minutes. The slower model retains all 106 completions with zero delay,
and reduces the busiest share from 95.6% to 63.6%. No category worsens or loses
existing coverage. The proposal adds useful substitution instead of removing it.
Regression tests compare it to all 16 pairs of one-category additions from the four
popular categories to the two spare desks and match the best accepted dispersion. Arbitrary
operator-ID remapping and reversed operator/eligibility arrays yield the same
assessment and mapped changes. New category training and comparable operator speed
remain explicit assumptions, so confidence is conditional.

The understaffing proposal is unchanged: typical saving **228.5 ticket-minutes
(29.3%)**, slower saving **265**; slower maximum delay 77.2 → 61 minutes. No category
waiting regresses and all old links remain. This proposal shifts load to Quick desk:
its typical busy share rises 17.5 → 31.6%; the full-day utilization range widens
slightly (18.5 → 22.3 points). The report shows the named-person effects rather
than calling this a fairness gain. Capability in Complex requests is conditional.

No positive recommendation is manufactured for the other three cases. The shared
pool and 10×10 work are already comparatively even; allocation cannot create capacity.
For the 10×10 slower model, 250 finish, two wait and eight remain in service at End;
this sensitivity is retained rather than hidden. Dynamic attendance remains a fixed
historical input; this result does not rule out useful changes over a selected
shorter period. The earlier bounded short-period continuity tests remain applicable.

Measured one-shot engine runtimes during concurrent validation: approximately
**431 ms** (uneven), **80 ms** (understaffing), **1425 ms** (10×10), **142 ms** (shared),
**613 ms** (dynamic). A browser open of the uneven What-if, including rendering,
measured about **774 ms**. This is bounded local work on explicit opening/automatic
request, not per replay frame or per slider movement. The 10×10 search is the main
remaining UI-thread cost. If real larger days exceed this, first prune equivalent
configurations or move the same pure search to a worker; no caches, database jobs,
new queries or analytical infrastructure were introduced.

UI changes:

- One allocation/workload panel combines actual history, current/trial utilization
  and category edits for each named person. The duplicate suggested-action list is
  removed. The unchanged case remains editable from the same row.
- Added coverage has a green plus/outline; removed original coverage remains visible
  with a red minus/outline and strike-through. Kept categories use a check. There are
  no Added/Removed text badges; screen-reader hints still announce the difference.
  Extra categories open with a per-operator plus button; Reset restores that person.
- A balance gain is described separately from waiting saved, with no `0/0` percentage
  or invented extra completions. Small before/after graphs share a 0–100% busy scale;
  this is not the Scene delay color scale or an employee score.
- Unknown actual busy time is shown as a dash, even when modeled time is known.
  Typical/slower outcomes, qualification assumptions and category harms remain visible.
  Manual drafts report when no robust improvement has been established.
- Zero-waiting curves become a compact explanation. Category details expand on demand;
  harmful categories are called out even while details are collapsed. Slot reference
  is a compact line. Formulas and supporting evidence remain under the information icon.
- Evidence refresh invalidates stale no-benefit/suggestion labels and enables another
  automatic request without overwriting edits. Manual edits, date/range behavior and
  in-progress services retain their previous semantics.

Manual inspection: **1440, 820, 390 and 320 CSS-pixel widths**, no horizontal overflow;
two recommended operator edits, each rendered once. Removed-category red minus and
strike-through inspected at 320px. No visible Added/Removed labels. Screenshots and
structured run results are retained in ignored `.tmp/what-if-unified-mobile.png`
and `.tmp/workload-review.json`. Real shifts, assignments, bookings and history
were not modified by any trial.

Validation for this checkpoint: client TypeScript and lint passed (two existing
lint warnings), all **276 client tests** passed, backend TypeScript passed, and the
backend rerun passed **388 tests** with **3 existing skips**, plus both Node demo
tests. The initial full run had two unrelated locale-publishing failures and a
locale restore foreign-key error while using the shared local database; all five
locale tests passed in isolation and the complete backend rerun passed. No locale
production code or test-isolation behavior was changed as part of this task.
The icon-only category-state regression was also rerun after adding explicit
assertions that Added/Removed hints are not rendered as visible labels.

## 18 October — Statistics ranges and live category application

- Statistics now shares the analysis contour and draggable/keyboard-accessible
  endpoints with What-if. Its HH:mm inputs, selected interval and aggregates stay
  synchronized. Scene continues from opening to the replay cursor.
- Explicit apply is separate from simulation: review live additions/removals, then
  confirm Apply now. Changes persist from that point, not just for the comparison
  interval. Draft deltas preserve unrelated live links. A preview performs no writes.
- Server authorization checks both queue/org ownership and the Pro entitlement.
  Batch validation covers inactive people, archived/foreign categories, stale
  revisions and last coverage in every affected queue. Shared categories carry a
  cross-queue warning. Concurrent conflicting applies cannot both commit.
- An existing service keeps its original ticket, participant, start time and open
  session after removal. The operator console includes own open service tickets
  independently of current category links, including after reload; completion
  remains allowed. Calling/starting another removed-category ticket is rejected.
- Existing reservations are not moved/cancelled; shifts and availability are never
  changed. Reduced eligibility may increase future waiting. Qualification and
  service-speed assumptions remain the owner's decision, not a simulated fact.
- Queue locks serialize application against service starts and bookings. A short
  current-link table lock covers legacy writers, with a three-second timeout;
  it does not span preview/confirmation. Existing history triggers and invalidation
  transport are reused; no new schema or background infrastructure.

Local integration checks include atomic handoff, unchanged tickets and ongoing
session, subsequent completion, new-work rejection, no-op/idempotent preview,
stale review, malformed/out-of-scope inputs, entitlement, membership/archive
changes, shared-category coverage in both queues, preservation of unrelated links,
and two simultaneous conflicting applies (one succeeds, one conflicts). Preview
and apply measured about 15–40 ms on the small local fixtures; no scale claim is
made from these timings. The first shared-fixture teardown failed on its org
category FK; the cleanup was corrected and its exact leftover test fixture removed.

Browser inspection at 1440px and 390px verified keyboard range adjustment, live
review contents and mobile fit, with no horizontal overflow. Review was cancelled:
no demo configuration was applied. Screenshots: `.tmp/apply-review-desktop.png`
and `.tmp/apply-review-mobile.png`.

Validation: client TypeScript and lint passed (two existing unrelated warnings);
the full client run passed **279 tests**, followed by the new actual-console
continuity regression (own ongoing ticket remains visible without categories or a
booked slot; another operator's ticket stays hidden). The direct Statistics
keyboard-range regression was rerun after its assertion update. Backend
TypeScript passed; the full standalone backend run passed **394 tests**, with
**3 existing skips**, plus both Node demo tests. The combined command ended
before a backend summary, so backend validation was completed separately. The
final batched-insert/indexed-in-memory coverage refinement was checked again
with all six apply integration cases. No additional broad tests were needed for
that bounded query/algorithm refinement.
