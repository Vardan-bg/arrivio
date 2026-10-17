import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sql } from '../src/db';
import { auth, cleanupFixture, closeApp, createOrg, createQueue, createUser, getApp, fixtureToken } from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('operator queue list', () => {
  let app: Awaited<ReturnType<typeof getApp>>;
  let operatorToken = '';
  let assignedQueueId = '';

  beforeAll(async () => {
    app = await getApp();
    const owner = await createUser(`owner-operator-queues-${Date.now()}@arrivio.test`, { isOwner: true });
    const operator = await createUser(`operator-queues-${Date.now()}@arrivio.test`, { isOperator: true });
    ids.userIds.push(owner.id, operator.id);
    operatorToken = fixtureToken(operator.email);

    const orgId = await createOrg(fixtureToken(owner.email), `operator-queues-${Date.now()}`);
    ids.orgIds.push(orgId);
    const assigned = await createQueue(orgId, owner.id, { name: 'Assigned queue' });
    const unassigned = await createQueue(orgId, owner.id, { name: 'Unassigned queue' });
    assignedQueueId = assigned.id;
    ids.queueIds.push(assigned.id, unassigned.id);

    await sql`
      insert into queue_operators (queue_id, operator_id, invited_by, status)
      values (${assigned.id}, ${operator.id}, ${owner.id}, 'active')`;
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('requires authentication and returns only active queues assigned to caller', async () => {
    const unauthorized = await app.inject({ method: 'GET', url: '/api/operators/me/queues' });
    expect(unauthorized.statusCode).toBe(401);

    const response = await app.inject({
      method: 'GET',
      url: '/api/operators/me/queues',
      headers: auth(operatorToken),
    });
    expect(response.statusCode).toBe(200);
    const queues = (
      response.json() as { queues: { id: string; organization_name: string | null }[] }
    ).queues;
    expect(queues.map((queue) => queue.id)).toEqual([assignedQueueId]);
    expect(queues[0]?.organization_name).toContain('operator-queues-');
  });
});
