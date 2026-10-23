import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sql } from '../src/db';
import { updateTicketStatus } from '../src/lib/tickets';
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
describe('Apply a reviewed Operations Room category configuration', () => {
  let queueId = '',
    orgId = '',
    owner = '',
    op = '',
    spare = '',
    token = '',
    opToken = '',
    a = '',
    b = '',
    foreign = '';
  const request = async (action: string, changes: unknown, revision?: string, bearer = token) =>
    (await getApp()).inject({
      method: 'POST',
      url: `/api/queues/${queueId}/operations/configuration/${action}`,
      headers: auth(bearer),
      payload: { changes, revision },
    });
  const handoff = () => [
    { operatorId: op, add: [b], remove: [a] },
    { operatorId: spare, add: [a], remove: [] },
  ];
  beforeAll(async () => {
    const stamp = Date.now();
    const users = await Promise.all([
      createUser(`apply-owner-${stamp}@attndio.test`, { isOwner: true }),
      createUser(`apply-op-${stamp}@attndio.test`, { isOperator: true }),
      createUser(`apply-spare-${stamp}@attndio.test`, { isOperator: true }),
    ]);
    [owner, op, spare] = users.map((u) => u.id);
    ids.userIds.push(owner, op, spare);
    token = await login(users[0].email);
    opToken = await login(users[1].email);
    orgId = await createOrg(token, 'Apply test');
    ids.orgIds.push(orgId);
    const queue = await createQueue(orgId, owner, { name: 'Apply test' });
    queueId = queue.id;
    ids.queueIds.push(queueId);
    const rows =
      await sql`insert into queue_assignments(queue_id,name) values(${queueId},'A'),(${queueId},'B') returning id`;
    [a, b] = rows.map((r) => r.id);
    const other = await createQueue(orgId, owner, { name: 'Other' });
    ids.queueIds.push(other.id);
    const [f] =
      await sql`insert into queue_assignments(queue_id,name) values(${other.id},'Foreign') returning id`;
    foreign = f.id;
    await sql`insert into queue_operators(queue_id,operator_id,status) values(${queueId},${op},'active'),(${queueId},${spare},'active')`;
    await sql`update account_subscriptions set plan_id='premium' where owner_id=${owner} and kind='owner'`;
  });
  beforeEach(async () => {
    await sql`delete from operations_service_sessions where queue_id=${queueId}`;
    await sql`delete from tickets where queue_id=${queueId}`;
    await sql`delete from operator_assignments where operator_id in (${op},${spare})`;
    await sql`update queue_operators set status='active' where queue_id=${queueId}`;
    await sql`update queue_assignments set archived_at=null where id in (${a},${b})`;
    await sql`insert into operator_assignments(operator_id,assignment_id,queue_id) values(${op},${a},${queueId}),(${spare},${b},${queueId})`;
  });
  afterAll(async () => {
    await sql`delete from queue_assignments where organization_id=${orgId}`;
    await cleanupFixture(ids);
    await closeApp();
  });
  it('requires owner and Pro, bounds malformed changes, and scopes categories', async () => {
    expect((await request('preview', handoff(), undefined, opToken)).statusCode).toBe(403);
    expect(
      (await request('preview', [{ operatorId: op, add: [foreign], remove: [] }])).statusCode,
    ).toBe(409);
    expect((await request('preview', [{ operatorId: op, add: [a], remove: [a] }])).statusCode).toBe(
      400,
    );
    expect((await request('preview', Array(101).fill(handoff()[0]))).statusCode).toBe(400);
    await sql`update account_subscriptions set plan_id='free' where owner_id=${owner} and kind='owner'`;
    expect((await request('preview', handoff())).statusCode).toBe(402);
    await sql`update account_subscriptions set plan_id='premium' where owner_id=${owner} and kind='owner'`;
  });
  it('previews without writes, applies an atomic handoff, preserves tickets and records history', async () => {
    const [ticket] =
      await sql`insert into tickets(queue_id,user_id,assignment_id,status,slot_start) values(${queueId},${owner},${a},'waiting',clock_timestamp()) returning *`;
    const history =
      await sql`select * from operations_eligibility where operator_id=${op} and assignment_id=${a} and effective_to is null`;
    const preview = await request('preview', handoff());
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.json().operators).toHaveLength(2);
    expect(
      (await sql`select * from operator_assignments where operator_id=${op} and assignment_id=${a}`)
        .length,
    ).toBe(1);
    const applied = await request('apply', handoff(), preview.json().revision);
    expect(applied.statusCode, applied.body).toBe(200);
    expect(
      (await sql`select * from operator_assignments where operator_id=${op} and assignment_id=${a}`)
        .length,
    ).toBe(0);
    expect(
      (
        await sql`select * from operator_assignments where operator_id=${spare} and assignment_id=${a}`
      ).length,
    ).toBe(1);
    const [unchanged] = await sql`select * from tickets where id=${ticket.id}`;
    expect(unchanged).toEqual(ticket);
    const [ended] = await sql`select * from operations_eligibility where id=${history[0].id}`;
    expect(ended.effective_to).not.toBeNull();
    const again = await request('preview', handoff());
    expect(again.json().changed).toBe(false);
  });
  it('rejects stale reviews, inactive people, archived categories and last-coverage removal without partial writes', async () => {
    const changes = handoff(),
      preview = await request('preview', changes);
    await sql`insert into operator_assignments(operator_id,assignment_id,queue_id) values(${op},${b},${queueId})`;
    expect((await request('apply', changes, preview.json().revision)).json().error).toBe(
      'configuration_changed',
    );
    expect(
      (await request('preview', [{ operatorId: op, add: [], remove: [a] }])).json().error,
    ).toBe('uncovered_assignment');
    await sql`update queue_operators set status='inactive' where queue_id=${queueId} and operator_id=${spare}`;
    expect((await request('preview', changes)).json().error).toBe('operator_inactive');
    await sql`update queue_operators set status='active' where queue_id=${queueId}`;
    await sql`update queue_assignments set archived_at=clock_timestamp() where id=${b}`;
    expect((await request('preview', changes)).json().error).toBe('assignment_unavailable');
    expect(
      (await sql`select 1 from operator_assignments where operator_id=${op} and assignment_id=${a}`)
        .length,
    ).toBe(1);
  });
  it('never interrupts an ongoing service, keeps it visible after removal and permits completion but not new work', async () => {
    await (
      await getApp()
    ).inject({
      method: 'POST',
      url: `/api/queues/${queueId}/operations/shift`,
      headers: auth(opToken),
      payload: { action: 'start' },
    });
    const [ticket] =
      await sql`insert into tickets(queue_id,user_id,assignment_id,status,slot_start) values(${queueId},${owner},${a},'called',clock_timestamp()) returning id`;
    expect((await updateTicketStatus(ticket.id, 'in_progress', op)).ok).toBe(true);
    const [session] =
      await sql`select * from operations_service_sessions where ticket_id=${ticket.id} and ended_at is null`;
    const preview = await request('preview', handoff());
    expect(preview.statusCode, preview.body).toBe(200);
    expect((await request('apply', handoff(), preview.json().revision)).statusCode).toBe(200);
    const [ongoing] = await sql`select * from operations_service_sessions where id=${session.id}`;
    expect(ongoing).toEqual(session);
    const scope = await (
      await getApp()
    ).inject({
      method: 'GET',
      url: `/api/operators/me/assignments?queueId=${queueId}`,
      headers: auth(opToken),
    });
    expect(scope.json().servingTicketIds).toContain(ticket.id);
    expect(scope.json().assignmentIds).not.toContain(a);
    expect((await updateTicketStatus(ticket.id, 'completed', op)).ok).toBe(true);
    const [finished] = await sql`select * from operations_service_sessions where id=${session.id}`;
    expect(finished.ended_at).not.toBeNull();
    expect(finished.started_at).toEqual(session.started_at);
    const [next] =
      await sql`insert into tickets(queue_id,user_id,assignment_id,status,slot_start) values(${queueId},${owner},${a},'waiting',clock_timestamp()) returning id`;
    expect(await updateTicketStatus(next.id, 'called', op)).toMatchObject({
      ok: false,
      code: 'ineligible_operator',
    });
    expect(await updateTicketStatus(next.id, 'in_progress', op)).toMatchObject({
      ok: false,
      code: 'ineligible_operator',
    });
  });
  it('checks shared-category coverage in every queue and preserves unrelated live links', async () => {
    const otherQueue = ids.queueIds[1];
    const [shared] =
      await sql`insert into queue_assignments(organization_id,scope,name) values(${orgId},'org','Shared') returning id`;
    await sql`insert into queue_operators(queue_id,operator_id,status) values(${otherQueue},${op},'active')`;
    await sql`insert into operator_assignments(operator_id,assignment_id) values(${op},${shared.id})`;
    const change = [
      { operatorId: op, add: [], remove: [shared.id] },
      { operatorId: spare, add: [shared.id], remove: [] },
    ];
    expect((await request('preview', change)).json().error).toBe('uncovered_assignment');
    await sql`insert into queue_operators(queue_id,operator_id,status) values(${otherQueue},${spare},'active')`;
    const preview = await request('preview', change);
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.json().affectedQueues).toBe(2);
    expect((await request('apply', change, preview.json().revision)).statusCode).toBe(200);
    expect(
      (await sql`select 1 from operator_assignments where operator_id=${op} and assignment_id=${a}`)
        .length,
    ).toBe(1);
  });
  it('allows only one of two conflicting reviewed changes to commit', async () => {
    const changes = handoff(),
      preview = await request('preview', changes);
    const results = await Promise.all([
      request('apply', changes, preview.json().revision),
      request('apply', changes, preview.json().revision),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(
      (
        await sql`select 1 from operator_assignments where operator_id=${spare} and assignment_id=${a}`
      ).length,
    ).toBe(1);
  });
});
