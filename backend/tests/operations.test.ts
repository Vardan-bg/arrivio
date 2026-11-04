import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../src/db';
import { WebSocket } from 'ws';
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
    const owner = await createUser(`operations-owner-${suffix}@attndio.test`, { isOwner: true });
    const op = await createUser(`operations-op-${suffix}@attndio.test`, { isOperator: true });
    const customer = await createUser(`operations-customer-${suffix}@attndio.test`);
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
  it('rejects a queueId that belongs to another organization', async () => {
    // Authz regression guard: the org-scoped timeline must not read another
    // organization's queue through a hand-picked queueId.
    const other = await createUser(`operations-other-${Date.now()}@attndio.test`, {
      isOwner: true,
    });
    ids.userIds.push(other.id);
    const otherOrg = await createOrg(await login(other.email), 'Operations other org');
    ids.orgIds.push(otherOrg);
    const otherQueue = await createQueue(otherOrg, other.id, { name: 'Other org queue' });
    ids.queueIds.push(otherQueue.id);
    expect((await request('GET', url() + `/timeline?queueId=${otherQueue.id}`)).statusCode).toBe(
      404,
    );
  });
  it('rejects an attendance queue — attendance has no Operations Room', async () => {
    const attendance = await createQueue(orgId, ownerId, {
      name: 'Attendance only',
      mode: 'attendance',
    });
    ids.queueIds.push(attendance.id);
    const res = await request('GET', url() + `/timeline?queueId=${attendance.id}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'queue_not_supported' });
    // Remove it again: the org-wide timeline tests require a single timezone,
    // and any extra queue (default UTC) would make this org mixed-zone.
    await sql`delete from queues where id=${attendance.id}`;
  });
  it('localizes category names without changing recorded source history', async () => {
    await sql`insert into queue_assignment_translations (assignment_id, locale, name)
      values (${assignmentId}, 'ru', 'Банковские услуги')`;
    const translated = await request('GET', url() + `/timeline?queueId=${queueId}&locale=ru`);
    expect(translated.statusCode).toBe(200);
    const categories = (translated.json() as OperationsTimeline).config;
    expect(categories.find((r) => r.entity_id === assignmentId)?.data.name).toBe(
      'Банковские услуги',
    );
    expect(categories.find((r) => r.entity_id === secondAssignment)?.data.name).toBe('Insurance');
    const source = await request('GET', url() + `/timeline?queueId=${queueId}&locale=en`);
    expect(
      (source.json() as OperationsTimeline).config.find((r) => r.entity_id === assignmentId)?.data
        .name,
    ).toBe('Banking');
  });
  it('uses the queue timezone and requires selection for a mixed-zone organization', async () => {
    await sql`update queues set timezone='Asia/Yerevan' where id=${queueId}`;
    const res = await request('GET', url() + '/timeline');
    expect(res.statusCode, res.body).toBe(200);
    const model = res.json() as OperationsTimeline;
    expect(model.timezone).toBe('Asia/Yerevan');
    expect(new Date(model.dayStart).getUTCHours()).toBe(20);
    expect(new Date(model.dayEnd).getTime() - new Date(model.dayStart).getTime()).toBe(86400000);
    expect(snapshot(model, new Date(model.coverageStart).getTime() - 1)).toBeNull();
    const second = await createQueue(orgId, ownerId, { name: 'Other zone' });
    ids.queueIds.push(second.id);
    await sql`update queues set timezone='America/New_York' where id=${second.id}`;
    expect((await request('GET', url() + '/timeline')).json().error).toBe(
      'queue_selection_required',
    );
    expect((await request('GET', url() + '/timeline?queueId=' + second.id)).json().timezone).toBe(
      'America/New_York',
    );
    await sql`update queues set timezone='Asia/Yerevan' where id=${second.id}`;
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
  it('validates historical dates and rejects future navigation', async () => {
    for (const date of ['2025-02-30', 'not-a-date', '2025-2-01', '0000-01-01']) {
      const response = await request(
        'GET',
        url() + '/timeline?queueId=' + queueId + '&date=' + date,
      );
      expect(response.statusCode).toBe(400);
      expect(response.json().error).toBe('invalid_date');
    }
    const future = await request(
      'GET',
      url() + '/timeline?queueId=' + queueId + '&date=9999-12-31',
    );
    expect(future.statusCode).toBe(400);
    expect(future.json().error).toBe('future_date');
  });
  it('defaults to the previous day until the current working span opens and blocks that date', async () => {
    const queue = await createQueue(orgId, ownerId, { name: 'Before opening' });
    ids.queueIds.push(queue.id);
    const hours = Object.fromEntries(
      ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => [
        day,
        { start: '23:59', end: '24:00' },
      ]),
    );
    await sql`update queues set timezone='UTC',working_hours=${sql.json(hours)} where id=${queue.id}`;
    const [clock] =
      await sql`select to_char(current_timestamp at time zone 'UTC','YYYY-MM-DD') today, to_char((current_timestamp at time zone 'UTC')::date-1,'YYYY-MM-DD') previous`;
    const response = await request('GET', url() + `/timeline?queueId=${queue.id}`);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({
      date: clock.previous,
      today: clock.today,
      latestDate: clock.previous,
    });
    expect(new Date(response.json().nextDayAvailableAt).getTime()).toBeGreaterThan(
      new Date(response.json().serverNow).getTime(),
    );
    const unavailable = await request(
      'GET',
      url() + `/timeline?queueId=${queue.id}&date=${clock.today}`,
    );
    expect(unavailable.statusCode).toBe(400);
    expect(unavailable.json().error).toBe('day_not_started');
    await sql`update queues set timezone='Asia/Yerevan',working_hours='{}' where id=${queue.id}`;
  });
  it('converts selected dates independently across both DST transitions and reports missing old history', async () => {
    const queue = await createQueue(orgId, ownerId, { name: 'Historical clock' });
    ids.queueIds.push(queue.id);
    await sql`update queues set timezone='America/New_York' where id=${queue.id}`;
    for (const [date, hours, firstHour, lastHour] of [
      ['2025-03-09', 23, 5, 4],
      ['2025-11-02', 25, 4, 5],
    ] as const) {
      const response = await request('GET', url() + `/timeline?queueId=${queue.id}&date=${date}`);
      expect(response.statusCode, response.body).toBe(200);
      const model = response.json() as OperationsTimeline;
      expect(model.date).toBe(date);
      expect(new Date(model.dayStart).getUTCHours()).toBe(firstHour);
      expect(new Date(model.dayEnd).getUTCHours()).toBe(lastHour);
      expect(new Date(model.dayEnd).getTime() - new Date(model.dayStart).getTime()).toBe(
        hours * 3600000,
      );
      expect(new Date(model.now).getTime()).toBe(new Date(model.dayEnd).getTime() - 1);
      expect(model.historyStatus).toBe('missing');
      expect(model.config).toEqual([]);
      expect(model.events).toEqual([]);
    }
    await sql`update queues set timezone='Asia/Yerevan' where id=${queue.id}`;
  });
  it('loads old configuration versions rather than present settings and bounds transitions to the selected day', async () => {
    const queue = await createQueue(orgId, ownerId, { name: 'Versioned history' });
    ids.queueIds.push(queue.id);
    await sql`insert into operations_config(org_id,entity_id,kind,effective_from,effective_to,data)
      values(${orgId},${queue.id},'queue','2025-02-01T00:00:00Z','2025-02-01T12:00:00Z',${sql.json({ name: 'Old name', timezone: 'UTC', slot_duration: 10 })}),
      (${orgId},${queue.id},'queue','2025-02-01T12:00:00Z','2025-02-02T00:00:00Z',${sql.json({ name: 'Renamed then', timezone: 'UTC', slot_duration: 20 })})`;
    await sql`update queues set timezone='UTC',slot_duration=30 where id=${queue.id}`;
    const response = await request('GET', url() + `/timeline?queueId=${queue.id}&date=2025-02-01`);
    expect(response.statusCode, response.body).toBe(200);
    const model = response.json() as OperationsTimeline;
    expect(
      model.config.filter((row) => row.entity_id === queue.id).map((row) => row.data.slot_duration),
    ).toEqual([10, 20]);
    expect(
      model.events.every(
        (event) => new Date(event.at).getTime() < new Date(model.dayEnd).getTime(),
      ),
    ).toBe(true);
    expect(model.historyStatus).toBe('missing'); // Before the authoritative history epoch.
    await sql`update queues set timezone='Asia/Yerevan' where id=${queue.id}`;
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
  it('loads membership-only operators as scenario candidates without inventing actual assignment links', async () => {
    const candidate = await createUser(`operations-unallocated-${Date.now()}@attndio.test`, {
      isOperator: true,
    });
    ids.userIds.push(candidate.id);
    await sql`insert into queue_operators(queue_id,operator_id,status) values(${queueId},${candidate.id},'active')`;
    const res = await request('GET', url() + '/timeline?queueId=' + queueId);
    expect(res.statusCode, res.body).toBe(200);
    const timeline = res.json() as OperationsTimeline;
    const operator = snapshot(timeline, new Date(timeline.now).getTime(), queueId)!.operators.find(
      (o) => o.id === candidate.id,
    )!;
    expect(operator.assignments).toEqual([]);
    expect(operator.assignableAssignments).toEqual(
      expect.arrayContaining([assignmentId, secondAssignment]),
    );
    expect(operator.onShift).toBe(false);
  });
  it('retains booked slot ends and records end-only changes without changing outcomes', async () => {
    const [ticket] = await sql`insert into tickets(queue_id,user_id,slot_start,slot_end)
      values(${queueId},null,current_timestamp,current_timestamp+interval '15 minutes') returning id,slot_end`;
    await sql`update tickets set slot_end=slot_end+interval '15 minutes' where id=${ticket.id}`;
    const response = await request('GET', url() + '/timeline?queueId=' + queueId);
    expect(response.statusCode, response.body).toBe(200);
    const events = (response.json() as OperationsTimeline).events.filter(
      (event) => event.ticket_id === ticket.id,
    );
    expect(events).toHaveLength(2);
    expect(events.every((event) => event.status === 'waiting')).toBe(true);
    expect(Date.parse(events[0].slot_end!)).toBe(new Date(ticket.slot_end).getTime());
    expect(Date.parse(events[1].slot_end!) - Date.parse(events[0].slot_end!)).toBe(15 * 60000);
  });
  it('retains the immutable ticket day anchor and derives closure without writing a status transition', async () => {
    const [ticket] =
      await sql`insert into tickets(queue_id,user_id,created_at) values(${queueId},null,current_timestamp-interval '3 days') returning id,created_at`;
    const response = await request('GET', url() + '/timeline?queueId=' + queueId);
    expect(response.statusCode, response.body).toBe(200);
    const timeline = response.json() as OperationsTimeline;
    const event = timeline.events.find((e) => e.ticket_id === ticket.id)!;
    expect(new Date(event.ticket_created_at!).getTime()).toBe(
      new Date(ticket.created_at).getTime(),
    );
    const derived = snapshot(timeline, new Date(timeline.now).getTime(), queueId)!.tickets.find(
      (e) => e.ticket_id === ticket.id,
    )!;
    expect(derived).toMatchObject({
      status: 'closed',
      recorded_status: 'waiting',
      derived_closed: true,
    });
    expect((await sql`select status from tickets where id=${ticket.id}`)[0].status).toBe('waiting');
    expect(
      (
        await sql`select count(*)::int count from operations_ticket_events where ticket_id=${ticket.id}`
      )[0].count,
    ).toBe(1);
  });
  it('bounds retained open history while carrying earlier-booked demand for today', async () => {
    const initial = await request('GET', url() + '/timeline?queueId=' + queueId);
    const day = initial.json() as OperationsTimeline;
    const old = new Date(new Date(day.dayStart).getTime() - 30 * 86400000);
    const today = new Date(new Date(day.dayStart).getTime() + 3600000);
    const tomorrow = new Date(new Date(day.dayEnd).getTime() + 3600000);
    const tickets = [];
    for (const slot of [old, today, tomorrow]) {
      const [ticket] =
        await sql`insert into tickets(queue_id,user_id,created_at,slot_start) values(${queueId},null,${old},${slot}) returning id`;
      tickets.push(ticket.id as string);
      await sql`update operations_ticket_events set at=${old} where ticket_id=${ticket.id}`;
    }
    const result = (
      await request('GET', url() + '/timeline?queueId=' + queueId)
    ).json() as OperationsTimeline;
    const loaded = new Set(result.events.map((e) => e.ticket_id));
    expect(loaded.has(tickets[0])).toBe(false);
    expect(loaded.has(tickets[1])).toBe(true);
    expect(loaded.has(tickets[2])).toBe(false);
    expect(
      (await sql`select count(*)::int count from tickets where id=any(${tickets})`)[0].count,
    ).toBe(3);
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
    const denied = await request('POST', `/api/tickets/${ticket.id}/status`, ownerToken, {
      status: 'in_progress',
    });
    expect(denied.statusCode).toBe(409);
    expect(denied.json().error).toBe('shift_required');
    expect(
      (await sql`select service_start_time from tickets where id=${ticket.id}`)[0]
        .service_start_time,
    ).toBeNull();
    await request('POST', url() + '/shift', ownerToken, { action: 'start' });
    await request('POST', url() + '/shift', ownerToken, { action: 'pause' });
    expect(
      (
        await request('POST', `/api/tickets/${ticket.id}/status`, ownerToken, {
          status: 'in_progress',
        })
      ).json().error,
    ).toBe('shift_paused');
    const pausedCall = await request('POST', `/api/tickets/${ticket.id}/status`, ownerToken, {
      status: 'called',
    });
    expect(pausedCall.statusCode).toBe(409);
    expect(pausedCall.json().error).toBe('shift_paused');
    await request('POST', url() + '/shift', ownerToken, { action: 'resume' });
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
      (await request('POST', `/api/tickets/${ticket.id}/service/join`, opToken)).json().error,
    ).toBe('shift_required');
    await request('POST', url() + '/shift', opToken, { action: 'start' });
    await request('POST', url() + '/shift', opToken, { action: 'pause' });
    expect(
      (await request('POST', `/api/tickets/${ticket.id}/service/join`, opToken)).json().error,
    ).toBe('shift_paused');
    await request('POST', url() + '/shift', opToken, { action: 'resume' });
    expect(
      (await request('POST', url() + '/shift', ownerToken, { action: 'end' })).json().error,
    ).toBe('operator_serving');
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
  it('serializes shift end against service start without leaving off-shift service', async () => {
    const [ticket] = await sql`insert into tickets(queue_id,user_id,assignment_id)
      values(${queueId},${customerId},${assignmentId}) returning id`;
    const [start, end] = await Promise.all([
      request('POST', `/api/tickets/${ticket.id}/status`, ownerToken, { status: 'in_progress' }),
      request('POST', url() + '/shift', ownerToken, { action: 'end' }),
    ]);
    expect([start.statusCode, end.statusCode].sort()).toEqual([200, 409]);
    const shift = (await request('GET', url() + '/shift')).json().shift;
    if (start.statusCode === 200) {
      expect(shift?.available).toBe(true);
      await request('POST', `/api/tickets/${ticket.id}/status`, ownerToken, {
        status: 'completed',
      });
      await request('POST', url() + '/shift', ownerToken, { action: 'end' });
    } else expect(shift).toBeNull();
  });
  it('rolls shifts over by the queue-local date even before 24 hours, without interrupting service', async () => {
    const actor = await createUser(`stale-shift-${Date.now()}@attndio.test`, { isOwner: true });
    ids.userIds.push(actor.id);
    const token = await login(actor.email);
    const first = await createQueue(null, actor.id, { name: 'Previous workplace', mode: 'queue' });
    const second = await createQueue(null, actor.id, { name: 'New workplace', mode: 'queue' });
    ids.queueIds.push(first.id, second.id);
    const [zone] =
      await sql`select name from pg_timezone_names where name like 'Etc/GMT%' and extract(hour from now() at time zone name)=0 limit 1`;
    await sql`update queues set timezone=${zone.name} where id in (${first.id},${second.id})`;
    const [old] =
      await sql`insert into operator_shifts(queue_id,operator_id,started_at) values(${first.id},${actor.id},now()-interval '2 hours') returning id,started_at`;
    await sql`insert into operator_availability(shift_id,started_at) values(${old.id},${old.started_at})`;
    const path = `/api/queues/${second.id}/operations/shift`;
    expect((await request('GET', path, token)).json().otherShift).toMatchObject({
      stale: true,
      serving: false,
    });
    expect(
      (await request('GET', `/api/queues/${first.id}/operations/shift`, token)).json().shift,
    ).toBeNull();
    await sql`update operator_shifts set started_at=now() where id=${old.id}`;
    const [ticket] =
      await sql`insert into tickets(queue_id,user_id) values(${first.id},null) returning id`;
    expect(
      (await request('POST', `/api/tickets/${ticket.id}/status`, token, { status: 'in_progress' }))
        .statusCode,
    ).toBe(200);
    await sql`update operator_shifts set started_at=now()-interval '2 hours' where id=${old.id}`;
    const previousDayCall = await request('POST', `/api/tickets/${ticket.id}/status`, token, {
      status: 'called',
    });
    expect(previousDayCall.statusCode).toBe(409);
    expect(previousDayCall.json().error).toBe('shift_required');
    expect((await request('POST', path, token, { action: 'start' })).json().error).toBe(
      'operator_serving',
    );
    expect(
      (await sql`select ended_at from operator_shifts where id=${old.id}`)[0].ended_at,
    ).toBeNull();
    await request('POST', `/api/tickets/${ticket.id}/status`, token, { status: 'completed' });
    expect((await request('POST', path, token, { action: 'start' })).statusCode).toBe(200);
    expect(
      (await sql`select ended_at from operator_shifts where id=${old.id}`)[0].ended_at,
    ).not.toBeNull();
    expect(
      (await sql`select ended_at from operator_availability where shift_id=${old.id}`)[0].ended_at,
    ).not.toBeNull();
    expect(
      (
        await sql`select queue_id from operator_shifts where operator_id=${actor.id} and ended_at is null`
      ).map((s) => s.queue_id),
    ).toEqual([second.id]);
  });
  it('supports standalone queue shifts without borrowing another scope’s availability', async () => {
    const q = await createQueue(orgId, ownerId, { name: 'Standalone' });
    ids.queueIds.push(q.id);
    await sql`update queues set organization_id=null,visibility='unlisted' where id=${q.id}`;
    const [ticket] =
      await sql`insert into tickets(queue_id,user_id) values(${q.id},${customerId}) returning id`;
    const path = `/api/queues/${q.id}/operations/shift`;
    await request('POST', url() + '/shift', ownerToken, { action: 'start' });
    expect(
      (
        await request('POST', `/api/tickets/${ticket.id}/status`, ownerToken, {
          status: 'in_progress',
        })
      ).json().error,
    ).toBe('shift_required');
    expect((await request('POST', path, ownerToken, { action: 'start' })).statusCode).toBe(409);
    expect((await request('GET', path, ownerToken)).json().otherShift).toMatchObject({
      scope: 'orgs',
      scopeId: orgId,
      serving: false,
    });
    await request('POST', url() + '/shift', ownerToken, { action: 'end' });
    expect((await request('POST', path, ownerToken, { action: 'start' })).statusCode).toBe(200);
    expect(
      (
        await request('POST', `/api/tickets/${ticket.id}/status`, ownerToken, {
          status: 'in_progress',
        })
      ).statusCode,
    ).toBe(200);
    expect((await request('POST', path, ownerToken, { action: 'pause' })).json().error).toBe(
      'operator_serving',
    );
    await request('POST', `/api/tickets/${ticket.id}/status`, ownerToken, { status: 'completed' });
    expect((await request('POST', path, ownerToken, { action: 'end' })).statusCode).toBe(200);
    const [session] =
      await sql`select * from operations_service_sessions where ticket_id=${ticket.id}`;
    expect(session.operator_id).toBe(ownerId);
    expect(session.ended_at).not.toBeNull();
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
      'operations_history_epoch',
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
  it('authorizes organization-wide live signals and only publishes committed changes', async () => {
    const app = await getApp();
    await app.listen({ host: '127.0.0.1', port: 0 });
    const port = (app.server.address() as { port: number }).port;
    const sockets: WebSocket[] = [];
    const next = (ws: WebSocket) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('operations signal timeout')), 4000);
        ws.once('message', (data) => {
          clearTimeout(timer);
          resolve(JSON.parse(String(data)));
        });
      });
    const subscribe = async (token: string) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      sockets.push(ws);
      await new Promise<void>((resolve) => ws.once('open', () => resolve()));
      const message = next(ws);
      ws.send(JSON.stringify({ type: 'subscribe_operations', orgId, token }));
      return { ws, message: await message };
    };
    try {
      expect((await subscribe(opToken)).message).toMatchObject({
        type: 'error',
        message: 'operations access denied',
      });
      expect((await subscribe('bad-token')).message).toMatchObject({
        type: 'error',
        message: 'invalid token',
      });
      await sql`update account_subscriptions set plan_id='free' where owner_id=${ownerId} and kind='owner'`;
      expect((await subscribe(ownerToken)).message).toMatchObject({
        type: 'error',
        message: 'operations access denied',
      });
      await sql`update account_subscriptions set plan_id='premium' where owner_id=${ownerId} and kind='owner'`;
      const { ws, message } = await subscribe(ownerToken);
      expect(message).toMatchObject({ type: 'subscribed_operations', orgId });
      const messages: Record<string, unknown>[] = [];
      ws.on('message', (data) => messages.push(JSON.parse(String(data))));
      await expect(
        sql.begin(async (tx) => {
          await tx`update queues set slot_duration=21 where id=${queueId}`;
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(messages).toHaveLength(0);
      // A change to another queue invalidates this organization's shared staffing view.
      const signal = next(ws);
      const other = await createQueue(orgId, ownerId, { name: 'Shared org live change' });
      ids.queueIds.push(other.id);
      expect(await signal).toEqual({ type: 'operations', orgId });
      const presenceSignal = next(ws);
      expect(
        (await request('POST', url() + '/shift', opToken, { action: 'pause' })).statusCode,
      ).toBe(200);
      expect(await presenceSignal).toEqual({ type: 'operations', orgId });
    } finally {
      for (const ws of sockets) ws.terminate();
      await sql`update account_subscriptions set plan_id='premium' where owner_id=${ownerId} and kind='owner'`;
    }
  });
});
