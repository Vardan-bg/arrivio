# What-if — proposed staffing comparison redesign

Design proposal, not an implemented screen. This extends the approved shared,
read-only Operations Room simulator; Scene and Statistics remain authoritative
views of recorded events. No new reporting system or infrastructure is proposed.

## Purpose

Help the owner answer:

1. Which assignments will build a waiting queue, and when?
2. Would moving a particular operator or adding availability reduce that wait?
3. Which other assignments would get worse, and how much extra staffing is needed?

Keep the feature. Its existing simulation engine is useful groundwork, but its
current controls and results do not make those decisions understandable.

## Findings in the current implementation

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
