import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sql } from '../src/db';
import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
  fixtureToken,
} from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

/** Local `daysFromNow` at `hour`, as an ISO instant. */
function isoAt(daysFromNow: number, hour: number): string {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
}

describe('attendance schedule (multi-date batches, history, cancel)', () => {
  let ownerToken = '';
  let outsiderToken = '';
  let queueId = '';
  let bookingQueueId = '';

  beforeAll(async () => {
    const owner = await createUser(`as-owner-${Date.now()}@arrivio.test`, { isOwner: true });
    ids.userIds.push(owner.id);
    ownerToken = fixtureToken(owner.email);
    const outsider = await createUser(`as-outsider-${Date.now()}@arrivio.test`, {});
    ids.userIds.push(outsider.id);
    outsiderToken = fixtureToken(outsider.email);
    const orgId = await createOrg(ownerToken, 'Attendance Schedule Org');
    ids.orgIds.push(orgId);
    queueId = (
      await createQueue(orgId, owner.id, {
        mode: 'attendance',
        name: 'schedule-events',
        capacity: 10,
      })
    ).id;
    ids.queueIds.push(queueId);
    // A non-attendance queue, to prove the public list is attendance-only.
    bookingQueueId = (
      await createQueue(orgId, owner.id, { mode: 'booking', name: 'schedule-booking' })
    ).id;
    ids.queueIds.push(bookingQueueId);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('creates a batch of dates and skips the ones that already exist', async () => {
    const app = await getApp();
    const first = isoAt(3, 10);
    const second = isoAt(10, 18);
    const res = await app.inject({
      method: 'POST',
      url: `/api/attendance/queues/${queueId}/occurrences/bulk`,
      headers: auth(ownerToken),
      payload: {
        occurrences: [
          { startsAt: first, endsAt: isoAt(3, 12), timezone: 'UTC', capacity: 10 },
          { startsAt: second, endsAt: isoAt(10, 20), timezone: 'UTC', capacity: 10 },
          // Same start instant as the first row: a double click or an
          // overlapping recurrence must not create a second date.
          { startsAt: first, endsAt: isoAt(3, 13), timezone: 'UTC' },
        ],
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as {
      occurrences: { id: string; startsAt: string }[];
      skipped: number;
    };
    expect(body.occurrences.map((o) => o.startsAt)).toEqual([first, second]);
    expect(body.skipped).toBe(1);

    const repeat = await app.inject({
      method: 'POST',
      url: `/api/attendance/queues/${queueId}/occurrences/bulk`,
      headers: auth(ownerToken),
      payload: {
        occurrences: [
          { startsAt: first, endsAt: isoAt(3, 12), timezone: 'UTC' },
          { startsAt: second, endsAt: isoAt(10, 20), timezone: 'UTC' },
        ],
      },
    });
    expect(repeat.statusCode).toBe(200);
    const repeatBody = repeat.json() as { occurrences: unknown[]; skipped: number };
    expect(repeatBody.occurrences).toEqual([]);
    expect(repeatBody.skipped).toBe(2);
  });

  it('rejects the whole batch when one date is malformed', async () => {
    const app = await getApp();
    const before = await sql<{ count: number | string }[]>`
      select count(*)::int as count from attendance_occurrences where queue_id = ${queueId}`;
    const res = await app.inject({
      method: 'POST',
      url: `/api/attendance/queues/${queueId}/occurrences/bulk`,
      headers: auth(ownerToken),
      payload: {
        occurrences: [
          { startsAt: isoAt(20, 10), endsAt: isoAt(20, 12), timezone: 'UTC' },
          { startsAt: isoAt(21, 12), endsAt: isoAt(21, 10), timezone: 'UTC' },
        ],
      },
    });
    expect(res.statusCode).toBe(400);
    const after = await sql<{ count: number | string }[]>`
      select count(*)::int as count from attendance_occurrences where queue_id = ${queueId}`;
    expect(Number(after[0].count)).toBe(Number(before[0].count));

    // Non-object entries are refused as invalid dates, not as a 500.
    const garbage = await app.inject({
      method: 'POST',
      url: `/api/attendance/queues/${queueId}/occurrences/bulk`,
      headers: auth(ownerToken),
      payload: { occurrences: [null] },
    });
    expect(garbage.statusCode, garbage.body).toBe(400);
  });

  it('refuses batch writes from anyone but the queue owner', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: `/api/attendance/queues/${queueId}/occurrences/bulk`,
      headers: auth(outsiderToken),
      payload: { occurrences: [{ startsAt: isoAt(30, 10), endsAt: isoAt(30, 12) }] },
    });
    expect(res.statusCode).toBe(403);
  });

  it('rejects dates that already started', async () => {
    const app = await getApp();
    const before = await sql<{ count: number | string }[]>`
      select count(*)::int as count from attendance_occurrences where queue_id = ${queueId}`;
    const res = await app.inject({
      method: 'POST',
      url: `/api/attendance/queues/${queueId}/occurrences/bulk`,
      headers: auth(ownerToken),
      payload: { occurrences: [{ startsAt: isoAt(-1, 10), endsAt: isoAt(-1, 12), timezone: 'UTC' }] },
    });
    expect(res.statusCode, res.body).toBe(400);
    expect((res.json() as { error: string }).error).toBe('Occurrence must start in the future');
    const after = await sql<{ count: number | string }[]>`
      select count(*)::int as count from attendance_occurrences where queue_id = ${queueId}`;
    expect(Number(after[0].count)).toBe(Number(before[0].count));
  });

  it('lists upcoming and past dates for the owner and hides them from others', async () => {
    const app = await getApp();
    // A past date can only exist because time passed, so seed it directly.
    const past = isoAt(-4, 10);
    await sql`
      insert into attendance_occurrences (queue_id, starts_at, ends_at, timezone)
      values (${queueId}, ${past}, ${isoAt(-4, 12)}, 'UTC')`;

    const res = await app.inject({
      method: 'GET',
      url: `/api/attendance/queues/${queueId}/occurrences?locale=en`,
      headers: auth(ownerToken),
    });
    expect(res.statusCode, res.body).toBe(200);
    const occurrences = (res.json() as { occurrences: { startsAt: string; goingCount: number }[] })
      .occurrences;
    // History is pinned too: the past date is part of the owner's schedule.
    expect(occurrences[0].startsAt).toBe(past);
    expect(occurrences.length).toBeGreaterThanOrEqual(3);
    const sorted = [...occurrences].every(
      (entry, index) => index === 0 || occurrences[index - 1].startsAt <= entry.startsAt,
    );
    expect(sorted).toBe(true);
    expect(typeof occurrences[0].goingCount).toBe('number');

    const forbidden = await app.inject({
      method: 'GET',
      url: `/api/attendance/queues/${queueId}/occurrences`,
      headers: auth(outsiderToken),
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it('serves the public date list (upcoming + history) without auth, attendance-only', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'GET',
      url: `/api/attendance/queues/${queueId}/occurrences/public?locale=en`,
    });
    expect(res.statusCode, res.body).toBe(200);
    const occurrences = (
      res.json() as { occurrences: { startsAt: string; status: string; goingCount: number }[] }
    ).occurrences;
    // Same schedule the owner sees (upcoming and the seeded past date), no account.
    expect(occurrences.length).toBeGreaterThanOrEqual(3);
    const sorted = occurrences.every(
      (entry, index) => index === 0 || occurrences[index - 1].startsAt <= entry.startsAt,
    );
    expect(sorted).toBe(true);
    expect(typeof occurrences[0].goingCount).toBe('number');

    // A booking queue has no attendance dates to serve.
    const booking = await app.inject({
      method: 'GET',
      url: `/api/attendance/queues/${bookingQueueId}/occurrences/public?locale=en`,
    });
    expect(booking.statusCode).toBe(200);
    expect((booking.json() as { occurrences: unknown[] }).occurrences).toHaveLength(0);
  });

  it('refuses a batch larger than the scheduling cap', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: `/api/attendance/queues/${queueId}/occurrences/bulk`,
      headers: auth(ownerToken),
      payload: {
        occurrences: Array.from({ length: 201 }, (_, index) => ({
          startsAt: isoAt(400 + index, 10),
          endsAt: isoAt(400 + index, 12),
        })),
      },
    });
    expect(res.statusCode).toBe(400);
    expect((res.json() as { error: string }).error).toContain('At most 200');
  });

  it('cancels a date, then lets the freed date be scheduled again', async () => {
    const app = await getApp();
    const upcoming = isoAt(45, 9);
    const created = await app.inject({
      method: 'POST',
      url: `/api/attendance/queues/${queueId}/occurrences/bulk`,
      headers: auth(ownerToken),
      payload: { occurrences: [{ startsAt: upcoming, endsAt: isoAt(45, 11), timezone: 'UTC' }] },
    });
    const occurrenceId = (created.json() as { occurrences: { id: string }[] }).occurrences[0].id;

    const forbidden = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/cancel`,
      headers: auth(outsiderToken),
    });
    expect(forbidden.statusCode).toBe(403);

    const cancelled = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/cancel`,
      headers: auth(ownerToken),
    });
    expect(cancelled.statusCode, cancelled.body).toBe(200);
    expect((cancelled.json() as { occurrence: { status: string } }).occurrence.status).toBe(
      'cancelled',
    );

    const second = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/cancel`,
      headers: auth(ownerToken),
    });
    expect(second.statusCode).toBe(409);

    // The cancelled row no longer blocks the slot (partial unique index).
    const rescheduled = await app.inject({
      method: 'POST',
      url: `/api/attendance/queues/${queueId}/occurrences/bulk`,
      headers: auth(ownerToken),
      payload: { occurrences: [{ startsAt: upcoming, endsAt: isoAt(45, 11), timezone: 'UTC' }] },
    });
    expect(rescheduled.statusCode, rescheduled.body).toBe(200);
    const rescheduledBody = rescheduled.json() as { occurrences: { id: string }[]; skipped: number };
    expect(rescheduledBody.skipped).toBe(0);
    expect(rescheduledBody.occurrences[0].id).not.toBe(occurrenceId);
  });

  it('freezes a date that already started: no edit, no cancel', async () => {
    const app = await getApp();
    const [row] = await sql<{ id: string }[]>`
      insert into attendance_occurrences (queue_id, starts_at, ends_at, timezone)
      values (${queueId}, ${isoAt(-1, 8)}, ${isoAt(2, 20)}, 'UTC')
      returning id`;

    const edit = await app.inject({
      method: 'PATCH',
      url: `/api/attendance/occurrences/${row.id}`,
      headers: auth(ownerToken),
      payload: { capacity: 5 },
    });
    expect(edit.statusCode).toBe(409);

    const cancel = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${row.id}/cancel`,
      headers: auth(ownerToken),
    });
    expect(cancel.statusCode).toBe(409);
  });

  it('edits a date after creation, merging a partial patch with the stored schedule', async () => {
    const app = await getApp();
    const startA = isoAt(60, 10);
    const startB = isoAt(61, 10);
    await app.inject({
      method: 'POST',
      url: `/api/attendance/queues/${queueId}/occurrences/bulk`,
      headers: auth(ownerToken),
      payload: {
        occurrences: [
          { startsAt: startA, endsAt: isoAt(60, 12), timezone: 'UTC' },
          { startsAt: startB, endsAt: isoAt(61, 12), timezone: 'UTC' },
        ],
      },
    });
    const list = await app.inject({
      method: 'GET',
      url: `/api/attendance/queues/${queueId}/occurrences`,
      headers: auth(ownerToken),
    });
    const occurrences = (
      list.json() as { occurrences: { id: string; startsAt: string; capacity: number | null }[] }
    ).occurrences;
    const first = occurrences.find((entry) => entry.startsAt === startA)!;
    const second = occurrences.find((entry) => entry.startsAt === startB)!;

    // Move both the date and the time.
    const movedStart = isoAt(60, 15);
    const movedEnd = isoAt(60, 17);
    const moved = await app.inject({
      method: 'PATCH',
      url: `/api/attendance/occurrences/${first.id}`,
      headers: auth(ownerToken),
      payload: { startsAt: movedStart, endsAt: movedEnd, capacity: 42 },
    });
    expect(moved.statusCode, moved.body).toBe(200);
    const movedBody = moved.json() as {
      occurrence: { startsAt: string; endsAt: string; capacity: number | null };
    };
    expect(movedBody.occurrence.startsAt).toBe(movedStart);
    expect(movedBody.occurrence.endsAt).toBe(movedEnd);
    expect(movedBody.occurrence.capacity).toBe(42);

    // A partial patch keeps the stored end time (merged validation).
    const partial = await app.inject({
      method: 'PATCH',
      url: `/api/attendance/occurrences/${first.id}`,
      headers: auth(ownerToken),
      payload: { startsAt: isoAt(60, 16) },
    });
    expect(partial.statusCode, partial.body).toBe(200);
    expect(
      (partial.json() as { occurrence: { endsAt: string } }).occurrence.endsAt,
    ).toBe(movedEnd);

    // Moving onto another live date is a conflict, not a duplicate date.
    const collision = await app.inject({
      method: 'PATCH',
      url: `/api/attendance/occurrences/${first.id}`,
      headers: auth(ownerToken),
      payload: { startsAt: startB, endsAt: isoAt(61, 14) },
    });
    expect(collision.statusCode).toBe(409);

    // Editing into the past and inconsistent ranges are refused.
    const pastTarget = await app.inject({
      method: 'PATCH',
      url: `/api/attendance/occurrences/${first.id}`,
      headers: auth(ownerToken),
      payload: { startsAt: isoAt(-1, 10), endsAt: isoAt(-1, 12) },
    });
    expect(pastTarget.statusCode).toBe(400);
    const badRange = await app.inject({
      method: 'PATCH',
      url: `/api/attendance/occurrences/${first.id}`,
      headers: auth(ownerToken),
      payload: { endsAt: isoAt(60, 5) },
    });
    expect(badRange.statusCode).toBe(400);

    const forbidden = await app.inject({
      method: 'PATCH',
      url: `/api/attendance/occurrences/${first.id}`,
      headers: auth(outsiderToken),
      payload: { capacity: 3 },
    });
    expect(forbidden.statusCode).toBe(403);

    // Cancelled and already-finished dates stay frozen.
    const cancelled = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${second.id}/cancel`,
      headers: auth(ownerToken),
    });
    expect(cancelled.statusCode).toBe(200);
    const editCancelled = await app.inject({
      method: 'PATCH',
      url: `/api/attendance/occurrences/${second.id}`,
      headers: auth(ownerToken),
      payload: { capacity: 9 },
    });
    expect(editCancelled.statusCode).toBe(409);

    const [pastRow] = await sql<{ id: string }[]>`
      insert into attendance_occurrences (queue_id, starts_at, ends_at, timezone)
      values (${queueId}, ${isoAt(-2, 9)}, ${isoAt(-2, 11)}, 'UTC')
      returning id`;
    const editPast = await app.inject({
      method: 'PATCH',
      url: `/api/attendance/occurrences/${pastRow.id}`,
      headers: auth(ownerToken),
      payload: { capacity: 9 },
    });
    expect(editPast.statusCode).toBe(409);
  });
});
