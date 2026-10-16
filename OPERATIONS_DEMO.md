# Operations Room local demo

The feature currently lives on `codex/operations-room` in `.tmp/operations-worktree`.
The main checkout's server on port **8081** has the earlier code and therefore does
not show its Operations Room button. The feature server uses **8082**, backend
**3001**. Both are configured for the same local Docker database on **54322**.

## Open the populated queue

- Sign in at <http://localhost:8082/en/owner/sign-in>.
- Email: `operations-owner@seed.arrivio.test`
- Password: `testpass123`
- Organization: **Operations Demo Organization**
- Queue: **Operations Demo — populated today**
- Manage: <http://localhost:8082/en/owner/queues/4cdaedc0-40a9-4edb-a9cb-d0e0c1000001/manage>
- Operations Room: <http://localhost:8082/en/owner/queues/4cdaedc0-40a9-4edb-a9cb-d0e0c1000001/operations>

Use the date arrows or calendar to select **2026-10-15** for the retained populated
fixture after midnight. Today remains the default; earlier unsupported dates show
Missing Data. Date changes reset the replay position and scenario.

The demo owner has a local Pro entitlement. This is a real organization-scoped API
view over **synthetic database rows**, rather than the separate no-sign-in static
sample at `/en/operations-preview`. Other existing owners' data is left intact.

The regenerated queue has 36 tickets: **27 completed, three cancelled** (before and
during service), two recorded no-shows, one ongoing service, two waiting and one
called. Three operators cover
Banking, Insurance and Advice with shared eligibility, shifts, a pause, a staffing
move and historical name/duration changes. One completed service has two measured
participants. Their workload is retained separately from the ticket completion count.
Tickets use separate synthetic customers, respecting the single-active-ticket rule.

The configured daily time span is **09:00–17:00**, in the queue's Asia/Yerevan time
zone. At 17:00 the view derives closure for the four unfinished tickets. Their
stored statuses remain unchanged; completions stay 27 and cancellations stay three.
This is a presentation rule, with no scheduled action. The owner requested this
fixture regeneration, so the former ticket timings/counts have been replaced.

For mixed on-time/late demand, enter **11:15**: D011 appears first at full brightness;
D009 follows with a dimmed cat and clock mark. D009 becomes a recorded no-show only
at 11:20. D012/D022 are serving with recorded operators at 11:15.
To track **D010**, enter **16:45** in the bottom timeline: it enters Banking's queue.
At **16:52**, it moves to Alex's blue “Now serving” badge. At **17:00**, it remains traceable as “Closed ·
finish unrecorded”. The closed-count control opens the derived-closure explanation
and ticket list. Recorded service/shift rows are never automatically finished.

The demo is a retained legacy **Walk-in** queue. Both booking and legacy walk-in
create/edit screens expose the duration field inside **Working hours**.
The field preserves the configured value, is required, and defaults to 30 minutes
when unset. Replay's **Step (min)** starts from the duration effective at the selected
historical moment, so it can differ from the queue's current setting. The play/pause
icon advances by that number of minutes every half second; changing it pauses replay.

Clock marks identify waiting/called tickets whose **recorded booked slot has ended**.
Waiting within a booked slot is normal. Late sprites are dimmed and shown last;
ticket signs remain readable. This changes display order only, not real dispatch.
Missing slot ends stay unknown. Bookings are created 30–45 minutes before their
slots; most pass through calls, recorded staff service and completion. A few include
delays, cancellations, a recorded no-show or an unfinished outcome. Called means
the operator called the ticket, rather than proof of attendance or completion.

Scene opens by default. Operator titles show measured completed participations before
the puppy. Service-pressure curves rise when recorded service exceeds its historical
planned duration and fall with faster completed work or recorded idle time. Catching
up clears the delay. Green means on time; higher peaks turn red on a common scale.
Missing evidence stays unknown. These are not waiting counts or performance scores.
Charts start at recording coverage (08:00 in this fixture) and end at the selected
moment or configured closing (17:00), whichever is earlier. Times sit below the line.
Average completed-service duration remains visible. Replay follows the historical
10-minute duration before 13:00 and 12 minutes afterwards, unless manually overridden.

Phone preview: <http://pc.tail45dfdb.ts.net:8082/en/sign-in>. The feature's ignored local
environment points API **3001** and Supabase **54321** at this same Tailscale host, so
the phone contacts the PC. Loopback service URLs work only when browsing on the PC.

## Run and refresh

In the feature checkout, run `npm run web -- --port 8082`. In a second terminal
in that checkout, run `npm run backend:dev`. Its ignored local configuration sets
`EXPO_PUBLIC_API_URL=http://pc.tail45dfdb.ts.net:3001` and backend `PORT=3001`, with both
Supabase/PostgreSQL settings pointing at the local Docker stack.

The current preview processes run hidden in the background so they persist between
chat turns; their process IDs and logs are in the feature checkout's `.tmp/`.
They do not replace the user's server on 8081.
The main backend on 3000 was also started when it was absent. Both running APIs
were verified to authenticate the same locally seeded owner ID; their code differs.

To regenerate today's synthetic data, run from the feature checkout:

```sh
node backend/scripts/seed-operations-demo.mjs
```

The script requires `backend/.env.local` on local port 54322 and has no remote
override. It resets only the dedicated demo organization, keeps the queue ID/link
stable and refuses to reset it if someone has added another queue there. It never
changes the project's other demo or real accounts. Historical times are explicitly
synthetic, bounded within today and the history-recording epoch.

Open service continues as time passes. If it exceeds its planned duration, What-if
correctly reports an unknown remaining time. Regenerating this fixture resets the
example; production has no such history replacement or scheduled reset.

## Review the behavior

Use Scene to select an assignment or operator and inspect shared eligibility.
Statistics uses a range ending at the selected moment, including cancellation
denominators and measured busy minutes. Scrubbing/replay stays local.

What-if freezes the selected baseline. Change operator availability or its eligible
assignment subset, choose a horizon and optionally delay the staffing change to a
future interval today. Scenario changes have no write endpoint. Ongoing service
stays associated with recorded participants; unknown handovers and overruns do not
turn into invented completion estimates.

See [OPERATIONS_PLAN.md](OPERATIONS_PLAN.md) for remaining scope and validation.
