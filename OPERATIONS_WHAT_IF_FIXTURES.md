# What-if imbalance fixtures

These four additional **local Docker** queues belong to the existing
`operations-owner@seed.arrivio.test` account (`testpass123`). They are unlisted
scheduled-booking queues with synthetic customers, dedicated operators, recorded
shifts, availability, bookings, and completed service history. No hosted data is
changed. The original Operations Demo queue and its history are preserved.

The installed fixtures use **2026-10-15**, in **Asia/Yerevan**. Select that date
in the top calendar, enter the inspection time in the bottom timeline, then open
What-if. Use a **60-minute** comparison interval for the cases below.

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

The API returns organization-wide evidence because the simulation models shared
capacity. An unknown ongoing service elsewhere in this organization can therefore
make a comparison unavailable too; use the documented times when reproducing a
specific case. These fixtures are test material for future What-if improvements,
not an assertion that the current simulator predicts actual service durations.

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
