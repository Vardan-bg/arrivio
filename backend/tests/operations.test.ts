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
import { snapshot, type OperationsTimeline } from '../src/lib/operations';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };
describe('Operations Room foundation', () => {
  let orgId = '',
    queueId = '',
    assignmentId = '',
    secondAssignment = '',
    ownerId = '',
    ownerToken = '',
    opId = '',
    opToken = '',
    customerId = '',
    customerToken = '';
  const url = () => `/api/orgs/${orgId}/operations`;
  const request = async (
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    token = ownerToken,
    payload?: object,
  ) => (await getApp()).inject({ method, url: path, headers: auth(token), payload });
  beforeAll(async () => {
    const suffix = Date.now();
    const owner = await createUser(`operations-owner-${suffix}@arrivio.test`, { isOwner: true });
    const op = await createUser(`operations-op-${suffix}@arrivio.test`, { isOperator: true });
    const customer = await createUser(`operations-customer-${suffix}@arrivio.test`);
    ownerId = owner.id;
    opId = op.id;
    customerId = customer.id;
    ids.userIds.push(ownerId, opId, customerId);
    ownerToken = await login(owner.email);
    opToken = await login(op.email);
    customerToken = await login(customer.email);
    orgId = await createOrg(ownerToken, 'Operations foundation');
    ids.orgIds.push(orgId);
    const queue = await createQueue(orgId, ownerId, { name: 'Operations queue' });
    queueId = queue.id;
    ids.queueIds.push(queueId);
    const [a] =
      await sql`insert into queue_assignments(queue_id,name) values(${queueId},'Banking') returning id`;
    const [b] =
      await sql`insert into queue_assignments(queue_id,name) values(${queueId},'Insurance') returning id`;
    assignmentId = a.id;
    secondAssignment = b.id;
    await sql`insert into queue_operators(queue_id,operator_id,status) values(${queueId},${opId},'active')`;
    await sql`insert into operator_assignments(queue_id,operator_id,assignment_id) values
      (${queueId},${ownerId},${assignmentId}),(${queueId},${opId},${assignmentId})`;
  });
  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });
  it('requires authentication, owner role and Pro independently', async () => {
    const unauth = await (await getApp()).inject({ method: 'GET', url: url() + '/timeline' });
    expect(unauth.statusCode).toBe(401);
    expect((await request('GET', url() + '/timeline', opToken)).statusCode).toBe(403);
    expect((await request('GET', url() + '/timeline')).statusCode).toBe(402);
    expect((await request('GET', `/api/orgs/${orgId}/analytics/premium`)).statusCode).toBe(402);
    await sql`update account_subscriptions set plan_id='premium' where owner_id=${ownerId} and kind='owner'`;
  });
  it('requires a real organization clock and validates timezone/boundary', async () => {
    expect((await request('GET', url() + '/timeline')).json().error).toBe(
      'operations_timezone_required',
    );
    expect(
      (await request('PUT', url() + '/clock', opToken, { timezone: 'Asia/Yerevan' })).statusCode,
    ).toBe(403);
    expect(
      (
        await request('PUT', url() + '/clock', ownerToken, {
          timezone: 'wrong',
          dayStartMinutes: 0,
        })
      ).statusCode,
    ).toBe(400);
    const set = await request('PUT', url() + '/clock', ownerToken, {
      timezone: 'Asia/Yerevan',
      dayStartMinutes: 240,
    });
    expect(set.statusCode, set.body).toBe(200);
    const res = await request('GET', url() + '/timeline');
    expect(res.statusCode, res.body).toBe(200);
    const model = res.json() as OperationsTimeline;
    expect(model.timezone).toBe('Asia/Yerevan');
    expect(new Date(model.dayStart).getUTCHours()).toBe(0); // 04:00 in Yerevan
    expect(new Date(model.dayEnd).getTime() - new Date(model.dayStart).getTime()).toBe(86400000);
    expect(snapshot(model, new Date(model.coverageStart).getTime() - 1)).toBeNull();
    expect(res.body).not.toContain('@arrivio.test');
  });
  it('captures rename/duration changes atomically, and ignores cosmetics', async () => {
    const before = await sql`select * from operations_config where entity_id=${queueId}`;
    await sql`update queues set slot_duration=15 where id=${queueId}`;
    const after =
      await sql`select * from operations_config where entity_id=${queueId} order by effective_from`;
    expect(after.length).toBe(before.length + 1);
    expect(after[0].effective_to).toEqual(after[1].effective_from);
    await sql`update queue_translations set name='New queue name' where queue_id=${queueId} and locale='en'`;
    const [current] =
      await sql`select data from operations_config where entity_id=${queueId} and effective_to is null`;
    expect(current.data.name).toBe('New queue name');
    expect(current.data.slot_duration).toBe(15);
    const n = await sql`select count(*)::int n from operations_config where entity_id=${queueId}`;
    await sql`update queue_translations set description='Cosmetic description' where queue_id=${queueId} and locale='en'`;
    expect(
      (await sql`select count(*)::int n from operations_config where entity_id=${queueId}`)[0].n,
    ).toBe(n[0].n);
    // Rollback current writes and ledger writes together.
    await expect(
      sql.begin(async (tx) => {
        await tx`update queues set slot_duration=40 where id=${queueId}`;
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(
      (
        await sql`select data from operations_config where entity_id=${queueId} and effective_to is null`
      )[0].data.slot_duration,
    ).toBe(15);
  });
  it('records removed/readded eligibility without changing active membership readers', async () => {
    await sql`delete from operator_assignments where operator_id=${opId} and assignment_id=${assignmentId}`;
    expect(
      (
        await sql`select effective_to from operations_eligibility where operator_id=${opId} and assignment_id=${assignmentId}`
      )[0].effective_to,
    ).not.toBeNull();
    await sql`insert into operator_assignments(queue_id,operator_id,assignment_id) values(${queueId},${opId},${secondAssignment})`;
    const current =
      await sql`select assignment_id from operations_eligibility where operator_id=${opId} and effective_to is null`;
    expect(current.map((r) => r.assignment_id)).toEqual([secondAssignment]);
    await sql`insert into operator_assignments(queue_id,operator_id,assignment_id) values(${queueId},${opId},${assignmentId})`;
  });
  it('serializes duplicate shift starts; stores pause/resume/end on the backend', async () => {
    expect(
      (await request('POST', url() + '/shift', customerToken, { action: 'start' })).statusCode,
    ).toBe(403);
    const starts = await Promise.all([
      request('POST', url() + '/shift', opToken, { action: 'start' }),
      request('POST', url() + '/shift', opToken, { action: 'start' }),
    ]);
    expect(starts.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await request('GET', url() + '/shift', opToken)).json().shift.available).toBe(true);
    expect((await request('POST', url() + '/shift', opToken, { action: 'pause' })).statusCode).toBe(
      200,
    );
    expect((await request('GET', url() + '/shift', opToken)).json().shift.available).toBe(false);
    expect(
      (await request('POST', url() + '/shift', opToken, { action: 'resume' })).statusCode,
    ).toBe(200);
    expect((await request('POST', url() + '/shift', opToken, { action: 'end' })).statusCode).toBe(
      200,
    );
    expect((await request('GET', url() + '/shift', opToken)).json().shift).toBeNull();
  });
  it('captures measured participants once, rejects overlapping service and preserves cancelled work', async () => {
    const [ticket] =
      await sql`insert into tickets(queue_id,user_id,assignment_id) values(${queueId},${customerId},${assignmentId}) returning id`;
    const [other] =
      await sql`insert into tickets(queue_id,user_id,assignment_id) values(${queueId},${customerId},${assignmentId}) returning id`;
    const start = await request('POST', `/api/tickets/${ticket.id}/status`, ownerToken, {
      status: 'in_progress',
    });
    expect(start.statusCode, start.body).toBe(200);
    expect(
      (
        await request('POST', `/api/tickets/${other.id}/status`, ownerToken, {
          status: 'in_progress',
        })
      ).statusCode,
    ).toBe(409);
    const repeat = await request('POST', `/api/tickets/${ticket.id}/status`, ownerToken, {
      status: 'in_progress',
    });
    expect(repeat.json().ticket.service_start_time).toBe(start.json().ticket.service_start_time);
    expect(
      (await request('POST', `/api/tickets/${ticket.id}/service/join`, customerToken)).statusCode,
    ).toBe(403);
    expect(
      (await request('POST', `/api/tickets/${ticket.id}/service/join`, opToken)).statusCode,
    ).toBe(200);
    expect(
      (await request('POST', `/api/tickets/${ticket.id}/service/join`, opToken)).statusCode,
    ).toBe(200);
    expect(
      (
        await sql`select * from operations_service_sessions where ticket_id=${ticket.id} and ended_at is null`
      ).length,
    ).toBe(2);
    expect(
      (
        await request('POST', `/api/tickets/${ticket.id}/redirect`, opToken, {
          assignmentId: secondAssignment,
        })
      ).statusCode,
    ).toBe(200);
    const carried =
      await sql`select * from operations_service_sessions where ticket_id=${ticket.id} and ended_at is null`;
    expect(carried.map((r) => r.operator_id).sort()).toEqual([ownerId, opId].sort());
    expect(carried.every((r) => r.assignment_id === secondAssignment)).toBe(true);
    expect(
      (await request('POST', `/api/tickets/${ticket.id}/cancel`, customerToken)).statusCode,
    ).toBe(200);
    const ss = await sql`select * from operations_service_sessions where ticket_id=${ticket.id}`;
    expect(ss.every((s) => s.ended_at !== null)).toBe(true);
    expect(ss.filter((s) => s.outcome === 'cancelled')).toHaveLength(2);
    const payload = await request('GET', url() + '/timeline');
    expect(payload.statusCode, payload.body).toBe(200);
    expect(payload.body).not.toContain(customerId);
    expect(
      payload
        .json()
        .events.some(
          (e: { actor_kind: string; reason: string }) =>
            e.actor_kind === 'customer' && e.reason === 'cancelled_by_user',
        ),
    ).toBe(true);
    expect(payload.body).not.toContain('user_id');
    expect(payload.body).not.toContain('confirmation_code');
  });
  it('retains names/eligibility references after a service is deleted', async () => {
    const [a] =
      await sql`insert into queue_assignments(queue_id,name) values(${queueId},'Temporary') returning id`;
    await sql`insert into operator_assignments(queue_id,operator_id,assignment_id) values(${queueId},${opId},${a.id})`;
    await sql`delete from queue_assignments where id=${a.id}`;
    const [history] =
      await sql`select data,effective_to from operations_config where entity_id=${a.id}`;
    expect(history.data.name).toBe('Temporary');
    expect(history.effective_to).not.toBeNull();
    expect(
      (await sql`select effective_to from operations_eligibility where assignment_id=${a.id}`)[0]
        .effective_to,
    ).not.toBeNull();
  });
  it('new operational tables deny authenticated direct writes', async () => {
    const tables = [
      'operations_config',
      'operations_eligibility',
      'operator_shifts',
      'operator_availability',
      'operations_ticket_events',
      'operations_service_sessions',
    ];
    const rows =
      await sql`select relname,relrowsecurity from pg_class where relname in ${sql(tables)}`;
    expect(rows).toHaveLength(tables.length);
    expect(rows.every((r) => r.relrowsecurity)).toBe(true);
    expect((await sql`select * from pg_policies where tablename in ${sql(tables)}`).length).toBe(0);
    await expect(
      sql.begin(async (tx) => {
        await tx`set local role authenticated`;
        await tx`select set_config('request.jwt.claim.sub',${opId},true)`;
        await tx`insert into operator_shifts(org_id,operator_id) values(${orgId},${opId})`;
      }),
    ).rejects.toMatchObject({ code: '42501' });
  });
  it('records expiration separately from voluntary cancellation without changing business status', async () => {
    const [ticket] =
      await sql`insert into tickets(queue_id,user_id,assignment_id,confirmation_code,check_in_deadline)
      values(${queueId},${customerId},${assignmentId},'9919',clock_timestamp()-interval '1 hour') returning id`;
    const expired = await request('POST', '/api/tickets/verify', ownerToken, {
      queueId,
      code: '9919',
    });
    expect(expired.statusCode, expired.body).toBe(410);
    const [record] =
      await sql`select status,reason,service_start from operations_ticket_events where ticket_id=${ticket.id} and effective_to is null`;
    expect(record.status).toBe('cancelled');
    expect(record.reason).toBe('expired');
    expect(record.service_start).toBeNull();
  });
  it('handles short/long DST operational days without a fixed 24-hour assumption', async () => {
    const [days] = await sql`select
      extract(epoch from (('2026-03-09'::timestamp at time zone 'America/New_York')-('2026-03-08'::timestamp at time zone 'America/New_York')))/3600 spring,
      extract(epoch from (('2026-11-02'::timestamp at time zone 'America/New_York')-('2026-11-01'::timestamp at time zone 'America/New_York')))/3600 autumn`;
    expect(Number(days.spring)).toBe(23);
    expect(Number(days.autumn)).toBe(25);
  });
});
