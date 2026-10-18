# What-if imbalance fixtures

These four additional **local Docker** queues belong to the existing
`operations-owner@seed.arrivio.test` account (`testpass123`). They are unlisted
scheduled-booking queues with synthetic customers, dedicated operators, recorded
shifts, availability, bookings, and completed service history. No hosted data is
changed. The original Operations Demo queue and its history are preserved.

The installed fixtures use **2026-10-15**, in **Asia/Yerevan**. Select that date
in the top calendar, open What-if, and set its explicit **Start/End** fields to the
listed time and one hour later. The bottom timeline independently inspects the
comparison; it does not set or reset the scenario interval.

| Queue | Inspect at | Try | Verified remaining work at interval end |
| --- | --- | --- | --- |
| [Demand surge](http://pc.tail45dfdb.ts.net:8082/en/owner/queues/e9b0ddc6-e8d7-4364-a41d-b1db83e244fd/operations) | 11:00 | Make Reserve available immediately; compare a 30-minute delay | 60 → 0 minutes with immediate help; delayed help leaves more work |
| [Uneven allocation](http://pc.tail45dfdb.ts.net:8082/en/owner/queues/d337f09f-35cd-476a-8957-7c1d732e697d/operations) | 11:00 | Add Complex cases to Generalist A while retaining Quick enquiries | 120 → 75 minutes; explicitly assumes the added qualification |
| [Overlapping breaks](http://pc.tail45dfdb.ts.net:8082/en/owner/queues/00267316-14bd-465d-a4af-00cb6227a789/operations) | 11:00 | Restore availability for Desk A, then both desks | 120 → 60 minutes with one desk; both desks are on shift but paused 11:00–12:00 |
| [Service overrun](http://pc.tail45dfdb.ts.net:8082/en/owner/queues/6f66eef4-617a-4824-8c62-e830cc71f9a1/operations) | 14:05, 14:20, 14:50 | Compare before the planned finish, during the overrun, and after the recorded finish | Known → unknown → known; an unknown remainder is never reported as zero |

The demand-surge queue has 21 tickets, uneven allocation 17, overlapping breaks
14, and service overrun 10: **62 tickets and 10 dedicated operators** in total.
Each customer is unique, and operator service sessions never overlap or extend
outside recorded availability. Warm-up services provide measured averages and
pressure history. Every timestamp is on or before the completed fixture day.

The API returns organization-wide evidence because simulation models shared capacity.
The comparison now isolates the connected staffing pool: an unrelated queue's
overrun cannot invalidate this queue. Shared-operator effects still propagate across
queues. These fixtures are test material, not a claim to predict actual service lengths.
The overrun case can now use an explicit assumed remaining HH:mm duration in both runs.

## Create safely

From the feature checkout:

```sh
node backend/scripts/seed-operations-what-if.mjs
# Or select a completed date explicitly:
node backend/scripts/seed-operations-what-if.mjs 2026-10-15
```

The default is the latest completed 09:00–17:00 day. The script requires
`backend/.env.local` to point to loopback PostgreSQL on port 54322, refuses dates
before history recording or with future service facts, and runs in one transaction.
It creates paused queues, configures staffed categories, then activates them using
the normal database guard. Synthetic history only replaces trigger observations
for these newly created entities. The original demo's tickets, events and sessions
are fingerprinted before and after creation.

Re-running with all four queues present is a **no-op**: it preserves any manual
test edits. Partial fixtures or reserved IDs owned by another account are rejected.
The original `seed-operations-demo.mjs` intentionally refuses an organization with
additional queues; do not use it to reset this expanded demo organization.

## Regression check

```sh
cd backend
npx vitest run --config tests/vitest.config.ts tests/operations-what-if-demo.test.ts
```

Tests cover fixture chronology and capacity, immediate versus delayed help,
qualification changes, simultaneous breaks, and unknown/recovered service duration.
The installed records were also checked through the running API, using the real
simulation over all five queues' organization-wide evidence.

## Large layout demo — 10 operators and 10 categories

[Open the 10 × 10 queue](http://pc.tail45dfdb.ts.net:8082/en/owner/queues/9ddf2c70-ab75-42a8-9cf5-689e7d9e8455/operations).
Use the same demo owner/login above. Select **15 October 2026**, then **11:30**
in the timeline for populated Scene and Statistics. For a comparison starting before
ongoing work, try What-if **10:00–11:00**.

The additional local queue has 10 dedicated operators, 10 categories, 260 synthetic
bookings and 260 recorded service sessions. Every operator covers two categories;
every category has two eligible operators sharing one assignment queue. Arrivals run
09:10–16:00, with higher demand at 11:00 and 14:00, actual service lengths of 8–18
minutes, staggered 30-minute lunch breaks and completion before 17:00. No operator
service overlaps another service or a recorded break. Existing demos are preserved.

Create this queue independently with:

```sh
node backend/scripts/seed-operations-what-if.mjs 2026-10-15 --large
```

Creation is transactional and restricted to local Docker. Re-running leaves the queue
and any manual edits unchanged. Preservation fingerprints cover ticket, event and
service history in every other queue in the demo organization. The regression suite
checks all ten operators/categories, completed totals, booking capacity, service
chronology and shared eligibility, alongside the original focused fixtures.

## Deliberately unbalanced queues

Created additively for 15 October 2026 under the same local demo owner. Select that
date; Today can have no synthetic work. Inspect the indicated time before What-if.

| Queue | ID | Inspect |
| --- | --- | --- |
| Severe understaffing | `6f0e5148-01cd-40b3-93bd-0469a22b98a1` | 11:00 |
| Shared bottleneck | `87b49c5d-b79d-4c93-b303-db69dfa0bbd4` | 11:00 |
| Dynamic imbalance | `b2f16561-8c62-46c0-b712-b5e100852331` | 11:20 |

```sh
node backend/scripts/seed-operations-what-if.mjs 2026-10-15 --unbalanced
```

Uses local Docker only, the existing additive transaction and preservation checks.
Re-running preserves existing queues and manual edits. The three cases have 69, 83
and 66 tickets, earlier service samples, varying workloads and cancellations before
and during service. Dynamic history includes join/leave and eligibility changes.
The generator shares stable identifiers with the other fixtures. Current eligibility
rows and temporal history are inserted separately, preserving the final configuration.

The latest full-day category-only review finds a conditional Quick desk → Complex
requests addition while retaining Quick checks and all recorded shifts/breaks. It
saves 228.5 waiting ticket-minutes (29.3%) with unchanged completions. The former
earlier-return option is withdrawn: attendance is fixed. The shared bottleneck and
dynamic full-day cases have no reliable recommendation. They are not
simplified to force improvement. Full outcomes and bounded exhaustive comparisons:
OPERATIONS_RECOMMENDATIONS_VALIDATION.md.

## Uneven workload without delays

[Open the workload demo](http://pc.tail45dfdb.ts.net:8082/en/owner/queues/5cc406cf-d74a-4b5d-9aee-a6773074c92b/operations).
Select **15 October 2026**; inspect **11:35** in Scene or **09:00–17:00** in
Statistics/What-if. The same demo owner can access it. Create independently with:

```sh
node backend/scripts/seed-operations-what-if.mjs 2026-10-15 --workload
```

Four operators, six categories, 106 completed bookings. All operators have the
same 09:00–17:00 shift and recorded 12:00–12:30 lunch (450 available minutes).
Every service starts at its booked time, lasts eight minutes and finishes within
its ten-minute slot. No cancellations, overruns or unfinished work are manufactured.

| Operator | Recorded categories | Completed | Busy minutes | Utilization |
| --- | --- | ---: | ---: | ---: |
| Alex | Payments, Transfers | 45 | 360 | 80% |
| Blake | Documents, Certificates | 45 | 360 | 80% |
| Casey | Rare enquiries | 8 | 64 | 14.2% |
| Drew | Archive copies | 8 | 64 | 14.2% |

Popular categories alternate throughout the day. At 11:35 Alex and Blake are
serving while Casey and Drew are available and idle. All lines remain green but now
show ordinary activity rising during service and falling in idle periods. Activity
is smoothed over half a planned slot; excess service uses a separate upper color
band. Neither line height nor color is a utilization percentage. Statistics shows
the measured utilization imbalance.

For a manual full-day trial, **move** Transfers from Alex to Casey and Certificates
from Blake to Drew; retain Rare enquiries/Archive copies. This assumes the receiving
operators are trained for those categories. Recorded attendance stays fixed. With
observed category durations, estimated utilization becomes **40.9%, 40.9%, 53.3%,
53.3%**. All 106 requests still complete, with zero waiting and the same total service
minutes. Regression checks also verify improvement under the slower-duration assumption.

**Automatic balance recommendation (17 October):** the former waiting-only early
exit is removed. The default full-day review now adds Payments to Casey and Documents
to Drew, retaining every original category link and all shifts/breaks. Estimated
busy shares become **53.3%, 53.3%, 40.9%, 40.9%**: the busiest-to-quietest gap falls
from 65.8 to 12.4 percentage points. All 106 requests still complete with zero waiting
and exactly 848 service minutes. With longer service, the busiest share falls from
95.6% to 63.6%, still with 106 completions and no waiting. No existing backup is lost.

This is a conditional category-capability proposal: the fixture does not prove that
Casey and Drew have training or equal speed in the newly covered categories. The UI
shows that assumption. Each operator's editable chips and actual/current/trial busy
time now appear together; additions/removals use icons and outlines, without duplicate
action summaries or Added/Removed text badges. See OPERATIONS_RECOMMENDATIONS_VALIDATION.md
for the five-queue rerun and acceptance criteria.
