import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sql } from '../src/db';
import { auth, cleanupFixture, closeApp, createQueue, createUser, getApp } from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('attendance subscription packaging', () => {
  let freeToken = '';
  let premiumToken = '';
  let freeOccurrenceId = '';
  let premiumOccurrenceId = '';

  async function occurrence(queueId: string) {
    const [row] = await sql<{ id: string }[]>`
      insert into attendance_occurrences (queue_id, starts_at, ends_at, status, capacity)
      values (${queueId}, ${new Date(Date.now() + 86_400_000).toISOString()},
        ${new Date(Date.now() + 90_000_000).toISOString()}, 'active', 10)
      returning id`;
    return row.id;
  }

  beforeAll(async () => {
    const suffix = Date.now();
    const free = await createUser(`packaging-free-${suffix}@attndio.test`, { isOwner: true });
    const premium = await createUser(`packaging-premium-${suffix}@attndio.test`, {
      isOwner: true,
    });
    ids.userIds.push(free.id, premium.id);
    freeToken = free.token;
    premiumToken = premium.token;
    const freeQueue = await createQueue(null, free.id, {
      mode: 'attendance',
      name: 'Free attendance',
    });
    const premiumQueue = await createQueue(null, premium.id, {
      mode: 'attendance',
      name: 'Premium attendance',
    });
    ids.queueIds.push(freeQueue.id, premiumQueue.id);
    await sql`update account_subscriptions set plan_id = 'premium'
      where owner_id = ${premium.id} and kind = 'owner'`;
    freeOccurrenceId = await occurrence(freeQueue.id);
    premiumOccurrenceId = await occurrence(premiumQueue.id);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('keeps guest import in Free and gates Premium surfaces', async () => {
    const app = await getApp();
    const freeWebhooks = await app.inject({
      method: 'GET',
      url: '/api/webhooks',
      headers: auth(freeToken),
    });
    expect(freeWebhooks.statusCode, freeWebhooks.body).toBe(403);
    expect(freeWebhooks.json().code).toBe('premium_required');

    const premiumWebhooks = await app.inject({
      method: 'GET',
      url: '/api/webhooks',
      headers: auth(premiumToken),
    });
    expect(premiumWebhooks.statusCode, premiumWebhooks.body).toBe(200);

    const freeView = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${freeOccurrenceId}/funnel`,
      payload: { step: 'view', sessionKey: 'packaging-free-session' },
    });
    expect(freeView.statusCode, freeView.body).toBe(403);
    expect(freeView.json().code).toBe('premium_required');

    const premiumView = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${premiumOccurrenceId}/funnel`,
      payload: { step: 'view', sessionKey: 'packaging-premium-session' },
    });
    expect(premiumView.statusCode, premiumView.body).toBe(200);

    const freeFunnel = await app.inject({
      method: 'GET',
      url: `/api/attendance/occurrences/${freeOccurrenceId}/funnel`,
      headers: auth(freeToken),
    });
    expect(freeFunnel.statusCode, freeFunnel.body).toBe(403);
    const premiumFunnel = await app.inject({
      method: 'GET',
      url: `/api/attendance/occurrences/${premiumOccurrenceId}/funnel`,
      headers: auth(premiumToken),
    });
    expect(premiumFunnel.statusCode, premiumFunnel.body).toBe(200);

    const freeFeedback = await app.inject({
      method: 'GET',
      url: `/api/attendance/occurrences/${freeOccurrenceId}/feedback`,
      headers: auth(freeToken),
    });
    expect(freeFeedback.statusCode, freeFeedback.body).toBe(403);
    expect(freeFeedback.json().code).toBe('premium_required');
    const premiumFeedback = await app.inject({
      method: 'GET',
      url: `/api/attendance/occurrences/${premiumOccurrenceId}/feedback`,
      headers: auth(premiumToken),
    });
    expect(premiumFeedback.statusCode, premiumFeedback.body).toBe(200);

    const freeInvite = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${freeOccurrenceId}/next-event-invitations`,
      headers: auth(freeToken),
    });
    expect(freeInvite.statusCode, freeInvite.body).toBe(403);
    expect(freeInvite.json().code).toBe('premium_required');

    const freeEmbed = await app.inject({
      method: 'GET',
      url: `/api/attendance/occurrences/${freeOccurrenceId}/embed`,
    });
    expect(freeEmbed.json()).toEqual({ enabled: false });
    const premiumEmbed = await app.inject({
      method: 'GET',
      url: `/api/attendance/occurrences/${premiumOccurrenceId}/embed`,
    });
    expect(premiumEmbed.json()).toEqual({ enabled: true });

    const freeEntitlements = await sql<{ features: Record<string, boolean> }[]>`
      select p.features from account_subscriptions s
      join subscription_plans p on p.id = s.plan_id
      where s.owner_id = ${ids.userIds[0]} and s.kind = 'owner'`;
    expect(freeEntitlements[0].features.attendance_import).toBe(true);
    expect(freeEntitlements[0].features.attendance_funnel).toBeUndefined();
  });

  it('hides the guest feedback form and rejects submission on a Free event', async () => {
    const app = await getApp();
    const rsvp = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${freeOccurrenceId}/rsvp`,
      payload: {
        firstName: 'Free',
        email: `packaging-guest-${Date.now()}@attndio.test`,
        rsvpStatus: 'going',
      },
    });
    expect(rsvp.statusCode, rsvp.body).toBe(200);
    const { registration, manageToken } = rsvp.json();

    const read = await app.inject({
      method: 'GET',
      url: `/api/attendance/registrations/${registration.id}/feedback?manageToken=${encodeURIComponent(manageToken)}`,
    });
    expect(read.statusCode, read.body).toBe(200);
    expect(read.json()).toMatchObject({ feedback: null, eligible: false });

    const submit = await app.inject({
      method: 'POST',
      url: `/api/attendance/registrations/${registration.id}/feedback`,
      payload: { manageToken, rating: 5, optInFuture: false },
    });
    expect(submit.statusCode, submit.body).toBe(403);
    expect(submit.json().code).toBe('premium_required');
  });
});
