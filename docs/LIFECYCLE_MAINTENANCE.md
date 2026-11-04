# Shift and watch lifecycle maintenance

The existing freed-slot scheduler runs every 30 seconds while the backend is up.
Its process-wide scheduler leadership lock already prevents multiple replicas
from running the same maintenance loop. Shift cleanup reuses this loop; there is
no new worker, periodic timer, client heartbeat, or app-root lifecycle coordinator.

## Shifts

After the freed-slot pass, `closeStaleShifts` selects at most 100 idle, open shifts
whose starting calendar day has passed in their workplace's time zone. This is
a calendar-day boundary, not a rolling 24-hour duration. A backlog is drained in
subsequent passes. If the backend is down, cleanup resumes when it starts again.

`operator_shifts.work_queue_id` records the queue where a shift was started,
including organization-wide shifts. It only supplies clock context: the existing
organization/standalone-queue scope and permissions are unchanged. Existing
standalone shifts are backfilled from `queue_id`. Legacy organization shifts
without a workplace wait until every current queue in the organization has
crossed the starting day; organizations with no queues use UTC. If the workplace
is deleted, its foreign key becomes null and this fallback applies.

Each closure tries the same per-operator transaction advisory lock used by shift
and service actions. If the operator is busy, that shift is skipped. Staleness and
the absence of an active service session are rechecked under the lock before the
shift and open availability interval are ended. Repeated passes are idempotent.
An active service is never interrupted; the shift can close after service ends.
Same-day shifts remain open. The existing lazy rollover on Start still works.

Committed shift changes send a small invalidation through the existing queue
notification and WebSocket transport. Organization changes invalidate the
organization's queues; standalone changes invalidate that queue. Delivery uses
the existing subscription authorization checks. The operator workspace refreshes
its shift panel on these signals, subscription acknowledgement, app foreground,
browser visibility return, and network return, covering missed notifications
without another socket or periodic client polling.

## Tickets and watches

The ticket status enum has `waiting`, `called`, `in_progress`, `completed`,
`cancelled`, and `no_show`. There is no separate late status. Maintenance does
not change tickets or treat lateness as a no-show.

Freed-slot watches already expire in the existing `expireWatches` pass, including
their offers, independently of the page or whether the customer app is open.
Watch listing also excludes elapsed ranges. This behavior is unchanged.

## Deployment and rollback

Apply `20261121000000_shift_workplace_context.sql` before deploying this backend.
It adds a nullable foreign key and backfills standalone shifts; it does not remove
or rewrite existing shift scope. Older application versions can keep running
against the expanded schema. To roll back, deploy the previous application and
leave the extra column in place. Do not drop it while newer code is still running.

The migration has been applied to the local development database only. Hosted
migration/deployment is a separate operation.

## Regression evidence

`backend/tests/shift-maintenance.test.ts` covers idle closure, repeat passes,
workplace time zones, legacy organization clocks, active service, concurrent
operator actions, creation context, and delivery over a real WebSocket.
`src/__tests__/use-queue-realtime.test.tsx` covers invalidation, reconnect,
foreground refresh, one socket, and listener cleanup. Existing operations,
freed-slot, and shift-control suites cover surrounding behavior.
