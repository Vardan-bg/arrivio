import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sql } from '../src/db';
import {
  summarizeAttendanceAnalytics,
  type AttendanceAnalytics,
} from '../src/lib/attendance-analytics';
import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
} from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('attendance outcome analytics', () => {
  let ownerToken = '';
  let otherToken = '';
  let ownerOrgId = '';

  beforeAll(async () => {
    const suffix = Date.now();
    const owner = await createUser(`attendance-report-${suffix}@attndio.test`, { isOwner: true });
    const other = await createUser(`attendance-report-other-${suffix}@attndio.test`, {
      isOwner: true,
    });
    ids.userIds.push(owner.id, other.id);
    ownerToken = owner.token;
    otherToken = other.token;
    ownerOrgId = await createOrg(owner.token, 'Attendance report owner');
    const otherOrgId = await createOrg(other.token, 'Attendance report other');
    ids.orgIds.push(ownerOrgId, otherOrgId);

    const queue = await createQueue(null, owner.id, {
      mode: 'attendance',
      name: 'Direct-link outcomes',
    });
    const otherQueue = await createQueue(otherOrgId, other.id, {
      mode: 'attendance',
      name: 'Other outcomes',
    });
    ids.queueIds.push(queue.id, otherQueue.id);
    await sql`update account_subscriptions set plan_id='premium'
      where owner_id = any(${[owner.id, other.id]}) and kind='owner'`;

    const now = Date.now();
    const occurrence = async (queueId: string, startsAt: Date, endsAt: Date, status = 'active') => {
      const [row] = await sql<{ id: string }[]>`
        insert into attendance_occurrences (queue_id, starts_at, ends_at, status)
        values (${queueId}, ${startsAt.toISOString()}, ${endsAt.toISOString()}, ${status})
        returning id`;
      return row.id;
    };
    const registration = async (
      occurrenceId: string,
      key: string,
      rsvpStatus: string,
      attendanceStatus = 'not_checked_in',
      checkedInAt: Date | null = null,
    ) => {
      const [row] = await sql<{ id: string }[]>`
        insert into attendance_registrations (
          occurrence_id, guest_email, rsvp_status, attendance_status,
          checked_in_at, qr_secret_hash, manage_token_hash, recovery_code_hash
        ) values (
          ${occurrenceId}, ${`${key}-${suffix}@attndio.test`}, ${rsvpStatus}, ${attendanceStatus},
          ${checkedInAt?.toISOString() ?? null}, 'test', 'test', 'test'
        ) returning id`;
      return row.id;
    };

    const mainStart = new Date(now - 3 * 3600000);
    const main = await occurrence(queue.id, mainStart, new Date(now - 2 * 3600000));
    await registration(
      main,
      'early',
      'going',
      'checked_in',
      new Date(mainStart.getTime() - 20 * 60000),
    );
    await registration(
      main,
      'on-time',
      'going',
      'checked_in',
      new Date(mainStart.getTime() + 10 * 60000),
    );
    const promoted = await registration(main, 'promoted', 'waitlisted');
    await sql`update attendance_registrations set rsvp_status='going',
      attendance_status='checked_in', checked_in_at=${new Date(mainStart.getTime() + 20 * 60000).toISOString()}
      where id=${promoted}`;
    await registration(main, 'no-show', 'going', 'no_show');
    await registration(main, 'maybe', 'maybe', 'checked_in', mainStart);
    await registration(main, 'cancelled', 'cancelled', 'checked_in', mainStart);
    await registration(main, 'waiting', 'waitlisted');

    const future = await occurrence(queue.id, new Date(now + 86400000), new Date(now + 90000000));
    await registration(future, 'future', 'going');
    const cancelled = await occurrence(
      queue.id,
      new Date(now - 3 * 3600000),
      new Date(now - 2 * 3600000),
      'cancelled',
    );
    await registration(cancelled, 'cancelled-event', 'going');
    const old = await occurrence(
      queue.id,
      new Date(now - 41 * 86400000),
      new Date(now - 40 * 86400000),
    );
    await registration(old, 'old', 'going');

    const otherOccurrence = await occurrence(
      otherQueue.id,
      new Date(now - 3 * 3600000),
      new Date(now - 2 * 3600000),
    );
    await registration(otherOccurrence, 'other', 'going', 'checked_in', mainStart);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  const report = async (path: string, token: string) => {
    const response = await (
      await getApp()
    ).inject({
      method: 'GET',
      url: path,
      headers: auth(token),
    });
    expect(response.statusCode, response.body).toBe(200);
    return (response.json() as { attendance: AttendanceAnalytics }).attendance;
  };

  it('reports show-up, recorded waitlist recovery and arrival for ended dates only', async () => {
    const result = await report('/api/account/analytics/premium?period=30d', ownerToken);
    expect(result.occurrences).toBe(1);
    expect(result.confirmed).toBe(4);
    expect(result.attended).toBe(3);
    expect(result.notAttended).toBe(1);
    expect(result.showUpRate).toBe(0.75);
    expect(result.waitlist).toEqual({
      promoted: 1,
      stillWaiting: 1,
      recoveryRate: 0.5,
      attendedAfterPromotion: 1,
    });
    expect(result.arrival.averageOffsetMinutes).toBe(3);
    expect(result.arrival.early).toBe(1);
    expect(result.arrival.onTime).toBe(1);
    expect(result.arrival.late).toBe(1);
    expect(result.arrival.buckets).toEqual([
      { key: 'earlyOver30', count: 0 },
      { key: 'early15To30', count: 1 },
      { key: 'onTime', count: 1 },
      { key: 'late15To30', count: 1 },
      { key: 'late30To60', count: 0 },
      { key: 'lateOver60', count: 0 },
    ]);
  });

  it('uses occurrence end dates for the period and keeps account/org scopes isolated', async () => {
    const all = await report('/api/account/analytics/premium?period=all', ownerToken);
    expect(all.occurrences).toBe(2);
    expect(all.confirmed).toBe(5);
    expect(all.showUpRate).toBe(0.6);

    const org = await report(`/api/orgs/${ownerOrgId}/analytics/premium?period=all`, ownerToken);
    expect(org.occurrences).toBe(0);
    const other = await report('/api/account/analytics/premium?period=30d', otherToken);
    expect(other.occurrences).toBe(1);
    expect(other.confirmed).toBe(1);
    expect(other.waitlist.promoted).toBe(0);
  });

  it('keeps arrival boundaries and checked-out attendance explicit', () => {
    const start = new Date('2026-01-01T12:00:00Z');
    const row = (offset: number, status = 'checked_in') => ({
      rsvp_status: 'going',
      attendance_status: status,
      checked_in_at: new Date(start.getTime() + offset * 60000),
      starts_at: start,
      was_promoted: false,
    });
    const result = summarizeAttendanceAnalytics(
      [
        row(-30.01),
        row(-30),
        row(-15, 'checked_out'),
        row(15),
        row(15.01),
        row(30),
        row(31),
        row(60),
        row(60.01),
      ],
      1,
    );
    expect(result.attended).toBe(9);
    expect(result.arrival.early).toBe(2);
    expect(result.arrival.onTime).toBe(2);
    expect(result.arrival.late).toBe(5);
    expect(result.arrival.buckets.map((bucket) => bucket.count)).toEqual([1, 1, 2, 2, 2, 1]);
  });
});
