import { createHash } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sql } from '../src/db';
import { FEEDBACK_CONSENT_VERSION } from '../src/lib/attendance-feedback';
import { auth, cleanupFixture, closeApp, createQueue, createUser, getApp } from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

function hashSecret(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

describe('attendance feedback and next event', () => {
  let ownerToken = '';
  let otherToken = '';
  let queueId = '';
  let pastOccurrenceId = '';
  let futureOccurrenceId = '';
  let futureOccurrenceId2 = '';
  let attendedToken = '';
  let attendedRegistrationId = '';
  let secondToken = '';
  let secondRegistrationId = '';
  let noShowToken = '';
  let noShowRegistrationId = '';
  let futureToken = '';
  let futureRegistrationId = '';

  const get = async (path: string, token?: string) =>
    (await getApp()).inject({
      method: 'GET',
      url: path,
      headers: token ? auth(token) : {},
    });

  const post = async (path: string, payload: Record<string, unknown>, token?: string) =>
    (await getApp()).inject({
      method: 'POST',
      url: path,
      payload,
      headers: token ? auth(token) : {},
    });

  beforeAll(async () => {
    const suffix = Date.now();
    const owner = await createUser(`feedback-owner-${suffix}@attndio.test`, { isOwner: true });
    const other = await createUser(`feedback-other-${suffix}@attndio.test`, { isOwner: true });
    ids.userIds.push(owner.id, other.id);
    ownerToken = owner.token;
    otherToken = other.token;
    await sql`update account_subscriptions set plan_id = 'premium'
      where owner_id = ${owner.id} and kind = 'owner'`;
    const queue = await createQueue(null, owner.id, { mode: 'attendance', name: 'Feedback event' });
    queueId = queue.id;
    ids.queueIds.push(queue.id);
    const now = Date.now();

    const [past] = await sql<{ id: string }[]>`
      insert into attendance_occurrences (queue_id, starts_at, ends_at, status, capacity)
      values (${queueId}, ${new Date(now - 3 * 3_600_000).toISOString()},
        ${new Date(now - 3_600_000).toISOString()}, 'active', 50)
      returning id`;
    pastOccurrenceId = past.id;
    const [future] = await sql<{ id: string }[]>`
      insert into attendance_occurrences (queue_id, starts_at, ends_at, status, capacity)
      values (${queueId}, ${new Date(now + 86_400_000).toISOString()},
        ${new Date(now + 90_000_000).toISOString()}, 'active', 50)
      returning id`;
    futureOccurrenceId = future.id;
    const [future2] = await sql<{ id: string }[]>`
      insert into attendance_occurrences (queue_id, starts_at, ends_at, status, capacity)
      values (${queueId}, ${new Date(now + 172_800_000).toISOString()},
        ${new Date(now + 180_000_000).toISOString()}, 'active', 50)
      returning id`;
    futureOccurrenceId2 = future2.id;

    const registration = async (
      occurrenceId: string,
      key: string,
      attendanceStatus: string,
      checkedIn: Date | null,
    ) => {
      const token = `${key}-manage-${suffix}`;
      const [row] = await sql<{ id: string }[]>`
        insert into attendance_registrations (
          occurrence_id, guest_name, guest_email, rsvp_status, attendance_status,
          checked_in_at, qr_secret_hash, manage_token_hash, recovery_code_hash
        ) values (
          ${occurrenceId}, ${`Guest ${key}`}, ${`${key}-${suffix}@attndio.test`},
          'going', ${attendanceStatus}, ${checkedIn?.toISOString() ?? null},
          ${hashSecret(`${key}-qr`)}, ${hashSecret(token)}, ${hashSecret(`${key}-recovery`)}
        ) returning id`;
      return { id: row.id, token };
    };

    const attended = await registration(
      pastOccurrenceId,
      'attended',
      'checked_in',
      new Date(now - 2 * 3_600_000),
    );
    attendedRegistrationId = attended.id;
    attendedToken = attended.token;
    const second = await registration(
      pastOccurrenceId,
      'second',
      'checked_out',
      new Date(now - 2 * 3_600_000),
    );
    secondRegistrationId = second.id;
    secondToken = second.token;
    const noShow = await registration(pastOccurrenceId, 'noshow', 'no_show', null);
    noShowRegistrationId = noShow.id;
    noShowToken = noShow.token;
    const futureRegistration = await registration(
      futureOccurrenceId,
      'future',
      'checked_in',
      new Date(now - 60_000),
    );
    futureRegistrationId = futureRegistration.id;
    futureToken = futureRegistration.token;
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('records feedback and a revocable future-event opt-in', async () => {
    const path = `/api/attendance/registrations/${attendedRegistrationId}/feedback?manageToken=${encodeURIComponent(attendedToken)}`;
    const empty = await get(path);
    expect(empty.statusCode, empty.body).toBe(200);
    expect(empty.json()).toMatchObject({ feedback: null, eligible: true });

    const submitted = await post(
      `/api/attendance/registrations/${attendedRegistrationId}/feedback`,
      { manageToken: attendedToken, rating: 5, comment: 'Great event', optInFuture: true },
    );
    expect(submitted.statusCode, submitted.body).toBe(200);
    expect(submitted.json().feedback).toMatchObject({
      rating: 5,
      comment: 'Great event',
      optInFuture: true,
      consentPolicyVersion: FEEDBACK_CONSENT_VERSION,
    });
    expect(submitted.json().feedback.consentAt).not.toBeNull();

    const [stored] = await sql<
      { opt_in_future: boolean; consent_at: Date | null; consent_source: string }[]
    >`select opt_in_future, consent_at, consent_source from attendance_feedback
      where registration_id = ${attendedRegistrationId}`;
    expect(stored.opt_in_future).toBe(true);
    expect(stored.consent_at).not.toBeNull();
    expect(stored.consent_source).toBe('guest_manage');

    const withdrawn = await post(
      `/api/attendance/registrations/${attendedRegistrationId}/feedback`,
      { manageToken: attendedToken, rating: 2, comment: 'Changed my mind', optInFuture: false },
    );
    expect(withdrawn.statusCode, withdrawn.body).toBe(200);
    expect(withdrawn.json().feedback).toMatchObject({
      rating: 2,
      optInFuture: false,
      consentAt: null,
      consentPolicyVersion: null,
    });
    const [rowCount] = await sql<{ count: number }[]>`
      select count(*)::int as count from attendance_feedback
      where registration_id = ${attendedRegistrationId}`;
    expect(rowCount.count).toBe(1);
  });

  it('rejects no-shows, future events, invalid ratings and missing access', async () => {
    const noShowResult = await post(
      `/api/attendance/registrations/${noShowRegistrationId}/feedback`,
      { manageToken: noShowToken, rating: 5 },
    );
    expect(noShowResult.statusCode).toBe(409);

    const futureResult = await post(
      `/api/attendance/registrations/${futureRegistrationId}/feedback`,
      { manageToken: futureToken, rating: 5 },
    );
    expect(futureResult.statusCode).toBe(409);

    const invalid = await post(
      `/api/attendance/registrations/${attendedRegistrationId}/feedback`,
      { manageToken: attendedToken, rating: 9 },
    );
    expect(invalid.statusCode).toBe(400);

    const unauthorized = await post(
      `/api/attendance/registrations/${attendedRegistrationId}/feedback`,
      { rating: 5 },
    );
    expect(unauthorized.statusCode).toBe(403);
  });

  it('summarizes feedback and opt-ins for the owner only', async () => {
    const submitted = await post(
      `/api/attendance/registrations/${secondRegistrationId}/feedback`,
      {
        manageToken: secondToken,
        rating: 3,
        comment: 'Fine',
        optInFuture: true,
      },
    );
    expect(submitted.statusCode, submitted.body).toBe(200);

    const summary = await get(
      `/api/attendance/occurrences/${pastOccurrenceId}/feedback`,
      ownerToken,
    );
    expect(summary.statusCode, summary.body).toBe(200);
    const body = summary.json().summary;
    expect(body.count).toBe(2);
    expect(body.average).toBeCloseTo(2.5);
    expect(body.optInCount).toBe(1);
    expect(body.distribution).toEqual({ '1': 0, '2': 1, '3': 1, '4': 0, '5': 0 });
    expect(body.comments.map((comment: { comment: string }) => comment.comment).sort()).toEqual([
      'Changed my mind',
      'Fine',
    ]);

    const forbidden = await get(
      `/api/attendance/occurrences/${pastOccurrenceId}/feedback`,
      otherToken,
    );
    expect(forbidden.statusCode).toBe(403);
  });

  it('sends one consent-based next-event invitation', async () => {
    const sent = await post(
      `/api/attendance/occurrences/${pastOccurrenceId}/next-event-invitations`,
      {},
      ownerToken,
    );
    expect(sent.statusCode, sent.body).toBe(200);
    expect(sent.json()).toMatchObject({
      queued: 1,
      eligible: 1,
      skippedNoEmail: 0,
      nextOccurrenceId: futureOccurrenceId,
    });

    const [notification] = await sql<
      {
        recipient_email: string;
        type: string;
        status: string;
        attendance_registration_id: string;
        data: string | Record<string, string>;
      }[]
    >`select recipient_email, type, status, attendance_registration_id, data
      from notifications where type = 'attendance_next_event_invite'
        and attendance_registration_id = ${secondRegistrationId}`;
    expect(notification).toMatchObject({
      recipient_email: expect.stringContaining('second-'),
      type: 'attendance_next_event_invite',
      status: 'scheduled',
      attendance_registration_id: secondRegistrationId,
    });
    const notificationData =
      typeof notification.data === 'string'
        ? (JSON.parse(notification.data) as Record<string, string>)
        : notification.data;
    expect(notificationData.nextOccurrenceId).toBe(futureOccurrenceId);

    const duplicate = await post(
      `/api/attendance/occurrences/${pastOccurrenceId}/next-event-invitations`,
      {},
      ownerToken,
    );
    expect(duplicate.statusCode, duplicate.body).toBe(200);
    expect(duplicate.json().queued).toBe(0);

    const forbidden = await post(
      `/api/attendance/occurrences/${pastOccurrenceId}/next-event-invitations`,
      {},
      otherToken,
    );
    expect(forbidden.statusCode).toBe(403);
  });

  it('offers the next active date of the same queue', async () => {
    const next = await get(`/api/attendance/occurrences/${pastOccurrenceId}/next`);
    expect(next.statusCode, next.body).toBe(200);
    expect(next.json().occurrence.id).toBe(futureOccurrenceId);

    const afterFirst = await get(`/api/attendance/occurrences/${futureOccurrenceId}/next`);
    expect(afterFirst.json().occurrence.id).toBe(futureOccurrenceId2);

    await sql`update attendance_occurrences set status = 'cancelled' where id = ${futureOccurrenceId2}`;
    const none = await get(`/api/attendance/occurrences/${futureOccurrenceId}/next`);
    expect(none.json().occurrence).toBeNull();
  });
});
