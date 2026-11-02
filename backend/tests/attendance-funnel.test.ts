import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sql } from '../src/db';
import { auth, cleanupFixture, closeApp, createQueue, createUser, getApp } from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('attendance funnel', () => {
  let ownerToken = '';
  let otherToken = '';
  let queueId = '';
  let occurrenceId = '';
  let guest: { registration: { id: string }; recoveryCode: string };

  const postFunnel = async (payload: Record<string, unknown>) =>
    (await getApp()).inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/funnel`,
      payload,
    });

  const getFunnel = async (token: string) =>
    (await getApp()).inject({
      method: 'GET',
      url: `/api/attendance/occurrences/${occurrenceId}/funnel`,
      headers: auth(token),
    });

  beforeAll(async () => {
    const suffix = Date.now();
    const owner = await createUser(`funnel-owner-${suffix}@attndio.test`, { isOwner: true });
    const other = await createUser(`funnel-other-${suffix}@attndio.test`, { isOwner: true });
    ids.userIds.push(owner.id, other.id);
    ownerToken = owner.token;
    otherToken = other.token;
    await sql`update account_subscriptions set plan_id = 'premium'
      where owner_id = ${owner.id} and kind = 'owner'`;
    const queue = await createQueue(null, owner.id, { mode: 'attendance', name: 'Funnel event' });
    queueId = queue.id;
    ids.queueIds.push(queue.id);
    const [occurrence] = await sql<{ id: string }[]>`
      insert into attendance_occurrences (queue_id, starts_at, ends_at, status, capacity)
      values (${queueId}, ${new Date(Date.now() + 86_400_000).toISOString()},
        ${new Date(Date.now() + 90_000_000).toISOString()}, 'active', 10)
      returning id`;
    occurrenceId = occurrence.id;
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('records deduplicated views and starts', async () => {
    const viewA = await postFunnel({
      step: 'view',
      sessionKey: 'funnel-session-aaaa',
      source: 'event_page',
      locale: 'en',
    });
    expect(viewA.statusCode, viewA.body).toBe(200);
    const viewADuplicate = await postFunnel({
      step: 'view',
      sessionKey: 'funnel-session-aaaa',
      source: 'event_page',
    });
    expect(viewADuplicate.statusCode).toBe(200);
    const viewB = await postFunnel({
      step: 'view',
      sessionKey: 'funnel-session-bbbb',
      source: 'embed',
    });
    expect(viewB.statusCode).toBe(200);
    const startA = await postFunnel({
      step: 'start',
      sessionKey: 'funnel-session-aaaa',
      source: 'event_page',
    });
    expect(startA.statusCode).toBe(200);

    const report = await getFunnel(ownerToken);
    expect(report.statusCode, report.body).toBe(200);
    expect(report.json().funnel.counts).toMatchObject({
      views: 2,
      starts: 1,
      registrations: 0,
      attended: 0,
    });
    expect(report.json().funnel.rates.startRate).toBe(0.5);
    expect(report.json().funnel.instrumentedAt).not.toBeNull();
  });

  it('adds authoritative registration and attendance counts', async () => {
    const rsvp = await (await getApp()).inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/rsvp`,
      payload: {
        firstName: 'Funnel',
        email: `funnel-guest-${Date.now()}@attndio.test`,
        rsvpStatus: 'going',
      },
    });
    expect(rsvp.statusCode, rsvp.body).toBe(200);
    guest = rsvp.json();

    const afterRsvp = (await getFunnel(ownerToken)).json().funnel;
    expect(afterRsvp.counts).toMatchObject({ registrations: 1, attended: 0 });
    expect(afterRsvp.rates.registrationRate).toBe(1);

    const checkIn = await (await getApp()).inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/check-in`,
      headers: auth(ownerToken),
      payload: { recoveryCode: guest.recoveryCode },
    });
    expect(checkIn.statusCode, checkIn.body).toBe(200);
    const afterCheckIn = (await getFunnel(ownerToken)).json().funnel;
    expect(afterCheckIn.counts.attended).toBe(1);
    expect(afterCheckIn.rates.attendanceRate).toBe(1);
  });

  it('rejects invalid payloads and other accounts', async () => {
    const badStep = await postFunnel({ step: 'purchase', sessionKey: 'funnel-session-cccc' });
    expect(badStep.statusCode).toBe(400);
    const shortSession = await postFunnel({ step: 'view', sessionKey: 'short' });
    expect(shortSession.statusCode).toBe(400);
    const missing = await (await getApp()).inject({
      method: 'POST',
      url: '/api/attendance/occurrences/00000000-0000-4000-8000-000000000000/funnel',
      payload: { step: 'view', sessionKey: 'funnel-session-dddd' },
    });
    expect(missing.statusCode).toBe(404);
    const forbidden = await getFunnel(otherToken);
    expect(forbidden.statusCode).toBe(403);
  });
});
