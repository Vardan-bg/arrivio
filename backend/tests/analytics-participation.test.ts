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
describe('existing analytics measured employee attribution', () => {
  let token = '',
    org = '',
    queue = '',
    otherQueue = '',
    opA = '',
    opB = '',
    unknownOp = '';
  beforeAll(async () => {
    const suffix = Date.now();
    const owner = await createUser(`analytics-owner-${suffix}@arrivio.test`, { isOwner: true });
    ids.userIds.push(owner.id);
    token = await login(owner.email);
    org = await createOrg(token, 'Measured analytics');
    ids.orgIds.push(org);
    queue = (await createQueue(org, owner.id, { name: 'Measured queue' })).id;
    otherQueue = (await createQueue(org, owner.id, { name: 'Other queue' })).id;
    ids.queueIds.push(queue, otherQueue);
    await sql`update account_subscriptions set plan_id='premium' where owner_id=${owner.id} and kind='owner'`;
    const operators = [];
    for (const name of ['a', 'b', 'unknown']) {
      const operator = await createUser(`analytics-${name}-${suffix}@arrivio.test`, {
        isOperator: true,
      });
      ids.userIds.push(operator.id);
      operators.push(operator.id);
      await sql`insert into queue_operators(queue_id,operator_id,status) values(${queue},${operator.id},'active')`;
    }
    [opA, opB, unknownOp] = operators;
    const [assignment] =
      await sql`insert into queue_assignments(queue_id,name) values(${queue},'Shared service') returning id`;
    for (const operator of operators)
      await sql`insert into operator_assignments(queue_id,operator_id,assignment_id) values(${queue},${operator},${assignment.id})`;
    const now = Date.now();
    const insert = async (status: string, old = false, queueId = queue) => {
      const base = now - (old ? 40 : 0) * 86400000 - 3600000;
      const [row] =
        await sql`insert into tickets(queue_id,user_id,status,assignment_id,created_at,service_start_time,completion_time)
        values(${queueId},null,${status},${queueId === queue ? assignment.id : null},${new Date(base)},${new Date(base + 60000)},${status === 'completed' ? new Date(base + 660000) : null}) returning id`;
      return {
        id: row.id as string,
        start: new Date(base + 60000),
        end: new Date(base + 660000),
        queueId,
      };
    };
    const measured = await insert('completed');
    await insert('completed'); // old business history with no operator evidence
    const cancelled = await insert('cancelled');
    const old = await insert('completed', true);
    await insert('waiting');
    const other = await insert('completed', false, otherQueue);
    const session = async (ticket: typeof measured, operator: string, outcome: string) => {
      await sql`insert into operations_service_sessions(org_id,queue_id,ticket_id,assignment_id,operator_id,started_at,ended_at,outcome)
        values(${org},${ticket.queueId},${ticket.id},${ticket.queueId === queue ? assignment.id : null},${operator},${ticket.start},${ticket.end},${outcome})`;
    };
    await session(measured, opA, 'redirected'); // participation before a handover still counts
    await session(measured, opA, 'completed'); // repeated segments count the ticket once
    await session(measured, opB, 'completed');
    await session(cancelled, opA, 'cancelled');
    await session(old, opA, 'completed');
    await session(other, opB, 'completed'); // historical participant, no current membership here
  });
  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });
  const report = async (period: string) => {
    const response = await (
      await getApp()
    ).inject({
      method: 'GET',
      url: `/api/orgs/${org}/analytics/premium?period=${period}`,
      headers: auth(token),
    });
    expect(response.statusCode, response.body).toBe(200);
    return response.json();
  };
  it('preserves report cohorts and ticket totals without assigning shared volume to every eligible operator', async () => {
    const result = await report('30d');
    expect(result.ticketVolume).toBe(5);
    const detail = result.queueDetails.find((q: { id: string }) => q.id === queue);
    expect(detail.ticketStats).toMatchObject({ total: 4, completed: 2, cancelled: 1, waiting: 1 });
    const counts = new Map(
      detail.operators.map((o: { operatorId: string; ticketsHandled: number | null }) => [
        o.operatorId,
        o.ticketsHandled,
      ]),
    );
    expect(counts.get(opA)).toBe(1);
    expect(counts.get(opB)).toBe(1);
    expect(counts.get(unknownOp)).toBeNull();
    const other = result.queueDetails.find((q: { id: string }) => q.id === otherQueue);
    expect(other.operators).toEqual(
      expect.arrayContaining([expect.objectContaining({ operatorId: opB, ticketsHandled: 1 })]),
    );
  });
  it('retains long-term reporting and never changes stored history during aggregation', async () => {
    const result = await report('all');
    expect(result.ticketVolume).toBe(6);
    const detail = result.queueDetails.find((q: { id: string }) => q.id === queue);
    expect(detail.ticketStats.completed).toBe(3);
    expect(
      detail.operators.find((o: { operatorId: string }) => o.operatorId === opA).ticketsHandled,
    ).toBe(2);
    expect(
      (await sql`select count(*)::int count from tickets where queue_id=any(${ids.queueIds})`)[0]
        .count,
    ).toBe(6);
  });
});
