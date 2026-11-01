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
  login,
} from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

/**
 * G6: analytics for personal (direct-link) queues. The report scope is the
 * account that owns the queues — the same scope as the subscription — not the
 * organization, because a personal queue has none.
 */
describe('account analytics scope', () => {
  let ownerToken = '';
  let otherToken = '';
  let orgQueue = '';
  let personalQueue = '';
  let otherQueue = '';

  beforeAll(async () => {
    const suffix = Date.now();
    const owner = await createUser(`account-analytics-${suffix}@attndio.test`, { isOwner: true });
    const other = await createUser(`account-analytics-other-${suffix}@attndio.test`, {
      isOwner: true,
    });
    ids.userIds.push(owner.id, other.id);
    ownerToken = await login(owner.email);
    otherToken = await login(other.email);
    const org = await createOrg(ownerToken, 'Analytics org');
    ids.orgIds.push(org);
    orgQueue = (await createQueue(org, owner.id, { name: 'Org queue' })).id;
    personalQueue = (await createQueue(null, owner.id, { name: 'Direct-link queue' })).id;
    const otherOrg = await createOrg(otherToken, 'Other analytics org');
    ids.orgIds.push(otherOrg);
    otherQueue = (await createQueue(otherOrg, other.id, { name: 'Other queue' })).id;
    ids.queueIds.push(orgQueue, personalQueue, otherQueue);

    await sql`update account_subscriptions set plan_id='premium'
      where owner_id=${owner.id} and kind='owner'`;

    const ticket = (queueId: string, status: string) =>
      sql`insert into tickets(queue_id,user_id,status,created_at)
        values(${queueId},null,${status},now())`;
    await ticket(orgQueue, 'waiting');
    await ticket(orgQueue, 'completed');
    await ticket(personalQueue, 'waiting');
    await ticket(otherQueue, 'waiting');
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  const report = async (path: string, token: string, expectStatus = 200) => {
    const response = await (await getApp()).inject({
      method: 'GET',
      url: path,
      headers: auth(token),
    });
    expect(response.statusCode, response.body).toBe(expectStatus);
    return response.json();
  };

  it('covers organization and direct-link queues in one account report', async () => {
    const free = await report('/api/account/analytics/free?period=30d', ownerToken);
    expect(free.queues.total).toBe(2);
    expect(free.queues.active).toBe(2);
    expect(free.tickets.total).toBe(3);
    expect(free.tickets.waiting).toBe(2);
    expect(free.tickets.completed).toBe(1);
    const topIds = free.topQueues.map((q: { id: string }) => q.id);
    expect(topIds).toContain(orgQueue);
    expect(topIds).toContain(personalQueue);
    expect(topIds).not.toContain(otherQueue);
  });

  it('keeps the organization report scoped to that organization', async () => {
    const orgReport = await report(
      `/api/orgs/${ids.orgIds[0]}/analytics/free?period=30d`,
      ownerToken,
    );
    expect(orgReport.queues.total).toBe(1);
    expect(orgReport.topQueues.map((q: { id: string }) => q.id)).toEqual([orgQueue]);
  });

  it('reports a personal queue in the premium account view', async () => {
    const premium = await report('/api/account/analytics/premium?period=30d', ownerToken);
    expect(premium.ticketVolume).toBe(3);
    const detailIds = premium.queueDetails.map((q: { id: string }) => q.id);
    expect(detailIds).toContain(orgQueue);
    expect(detailIds).toContain(personalQueue);
    expect(detailIds).not.toContain(otherQueue);
    const personal = premium.queueDetails.find(
      (q: { id: string }) => q.id === personalQueue,
    );
    expect(personal.ticketStats.total).toBe(1);
  });

  it('never leaks another account’s queues and gates premium on the account plan', async () => {
    const free = await report('/api/account/analytics/free?period=30d', otherToken);
    expect(free.queues.total).toBe(1);
    expect(free.topQueues.map((q: { id: string }) => q.id)).toEqual([otherQueue]);

    const gated = await report(
      '/api/account/analytics/premium?period=30d',
      otherToken,
      402,
    );
    expect(gated.error).toBe('premium_required');
  });

  it('rejects an unknown period instead of silently reporting all time', async () => {
    const invalid = await report(
      '/api/account/analytics/free?period=eternity',
      ownerToken,
      400,
    );
    expect(invalid.error).toBe('invalid_period');
  });
});
