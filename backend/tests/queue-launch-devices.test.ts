import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../src/db';
import { tokenHash } from '../src/lib/auth-session';
import { resetRateLimits } from '../src/lib/rate-limit';
import { auth, cleanupFixture, closeApp, createQueue, createUser, getApp } from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };
const pairIds: string[] = [];
describe('guided launch and scoped device access', () => {
  let owner: Awaited<ReturnType<typeof createUser>>;
  let other: Awaited<ReturnType<typeof createUser>>;
  let bookingId: string;
  let eventId: string;
  let otherQueueId: string;
  beforeAll(async () => {
    owner = await createUser(`launch-${Date.now()}@attndio.test`, { isOwner: true });
    other = await createUser(`launch-other-${Date.now()}@attndio.test`, { isOwner: true });
    ids.userIds.push(owner.id, other.id);
    bookingId = (
      await createQueue(null, owner.id, { name: 'Clinic', mode: 'booking', status: 'paused' })
    ).id;
    eventId = (await createQueue(null, owner.id, { name: 'Workshop', mode: 'attendance' })).id;
    otherQueueId = (await createQueue(null, other.id, { name: 'Other', mode: 'attendance' })).id;
    ids.queueIds.push(bookingId, eventId, otherQueueId);
  });
  afterAll(async () => {
    if (pairIds.length)
      await sql`delete from queue_device_pairings where secret_hash in ${sql(pairIds)}`;
    await cleanupFixture(ids);
    await closeApp();
  });
  const start = async (scope: string) => {
    resetRateLimits();
    const res = await (
      await getApp()
    ).inject({ method: 'POST', url: '/api/device-pairings', payload: { scope } });
    expect(res.statusCode, res.body).toBe(200);
    pairIds.push(tokenHash(res.json().pairingToken));
    return res.json();
  };
  const approve = async (
    pair: { code: string },
    scope: string,
    queueId = bookingId,
    token = owner.token,
  ) =>
    (await getApp()).inject({
      method: 'POST',
      url: `/api/queues/${queueId}/device-pairings`,
      headers: auth(token),
      payload: { code: pair.code, name: 'Front desk', scope },
    });
  const exchange = async (pairingToken: string) =>
    (await getApp()).inject({
      method: 'POST',
      url: '/api/device-pairings/exchange',
      payload: { pairingToken },
    });
  const paired = async (scope: string, queueId = bookingId) => {
    const pair = await start(scope);
    const res = await approve(pair, scope, queueId);
    expect(res.statusCode, res.body).toBe(200);
    const exchanged = await exchange(pair.pairingToken);
    expect(exchanged.statusCode).toBe(200);
    return exchanged.json().sessionToken as string;
  };

  it('returns real readiness only to the owner and atomically assigns a service without retry duplicates', async () => {
    const app = await getApp();
    const denied = await app.inject({
      url: `/api/queues/${bookingId}/launch`,
      headers: auth(other.token),
    });
    expect(denied.statusCode).toBe(403);
    const before = await app.inject({
      url: `/api/queues/${bookingId}/launch`,
      headers: auth(owner.token),
    });
    expect(before.json().services).toHaveLength(0);
    const results = await Promise.all(
      [1, 2].map(() =>
        app.inject({
          method: 'POST',
          url: `/api/queues/${bookingId}/setup-service`,
          headers: auth(owner.token),
          payload: { name: 'Consultation' },
        }),
      ),
    );
    expect(results.map((res) => res.statusCode)).toEqual([200, 200]);
    expect(results[0].json().serviceId).toBe(results[1].json().serviceId);
    const after = await app.inject({
      url: `/api/queues/${bookingId}/launch`,
      headers: auth(owner.token),
    });
    expect(after.json().services).toHaveLength(1);
    expect(after.json().services[0].operator_count).toBeGreaterThan(0);
    expect(after.json().operators).toEqual([{ operator_id: owner.id, status: 'active' }]);
    await sql`update queues set status='active' where id=${bookingId}`;
    const wrongMode = await app.inject({
      method: 'POST',
      url: `/api/queues/${eventId}/setup-service`,
      headers: auth(owner.token),
      payload: { name: 'Not applicable' },
    });
    expect(wrongMode.statusCode).toBe(400);
  });
  it('requires owner approval of the same purpose and binds each one-time exchange to its high-entropy secret', async () => {
    const pair = await start('terminal');
    expect((await exchange(pair.pairingToken)).json()).toEqual({ pending: true });
    expect((await approve(pair, 'terminal', bookingId, other.token)).statusCode).toBe(403);
    expect((await approve(pair, 'display')).statusCode).toBe(400);
    expect((await approve(pair, 'terminal')).statusCode).toBe(200);
    expect((await approve(pair, 'terminal')).statusCode).toBe(400);
    expect((await exchange('a'.repeat(64))).statusCode).toBe(410);
    const results = await Promise.all([exchange(pair.pairingToken), exchange(pair.pairingToken)]);
    expect(results.map((res) => res.statusCode).sort()).toEqual([200, 410]);
  });
  it('does not issue expired codes or display access to an attendance event', async () => {
    const pair = await start('display');
    expect((await approve(pair, 'display', eventId)).statusCode).toBe(400);
    await sql`update queue_device_pairings set expires_at=now()-interval '1 minute' where secret_hash=${tokenHash(pair.pairingToken)}`;
    expect((await approve(pair, 'display')).statusCode).toBe(400);
    expect((await exchange(pair.pairingToken)).statusCode).toBe(410);
  });
  it('keeps a display read-only, sanitized, separate from account auth and immediately revocable', async () => {
    const token = await paired('display');
    const app = await getApp();
    const snapshot = await app.inject({ url: '/api/device-session', headers: auth(token) });
    expect(snapshot.statusCode, snapshot.body).toBe(200);
    expect(snapshot.json()).toEqual(
      expect.objectContaining({ scope: 'display', queueId: bookingId, tickets: expect.any(Array) }),
    );
    for (const forbidden of [
      'email',
      'confirmation_code',
      'registration',
      'attendeeName',
      'owner_id',
    ])
      expect(snapshot.body).not.toContain(forbidden);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/device-session/check-in',
          headers: auth(token),
          payload: { code: '123' },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/device-session/walk-in',
          headers: auth(token),
          payload: {},
        })
      ).statusCode,
    ).toBe(403);
    expect((await app.inject({ url: '/api/auth/me', headers: auth(token) })).statusCode).toBe(401);
    const sessions = await app.inject({
      url: `/api/queues/${bookingId}/device-sessions`,
      headers: auth(owner.token),
    });
    const row = sessions
      .json()
      .sessions.find((session: { scope: string }) => session.scope === 'display');
    expect(row.last_seen_at).toBeTruthy();
    expect(sessions.body).not.toContain(tokenHash(token));
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/queues/${bookingId}/device-sessions/${row.id}`,
          headers: auth(other.token),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/queues/${bookingId}/device-sessions/${row.id}`,
          headers: auth(owner.token),
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ url: '/api/device-session', headers: auth(token) })).statusCode,
    ).toBe(401);
  });
  it('denies expired sessions and cross-queue terminal admission', async () => {
    const token = await paired('terminal', eventId);
    const app = await getApp();
    const [occurrence] =
      await sql`insert into attendance_occurrences(queue_id, starts_at, ends_at, timezone) values (${otherQueueId},now()+interval '1 day',now()+interval '2 days','UTC') returning id`;
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/device-session/check-in',
          headers: auth(token),
          payload: { occurrenceId: occurrence.id, code: '123456' },
        })
      ).statusCode,
    ).toBe(403);
    await sql`update queue_device_sessions set expires_at=now()-interval '1 minute' where secret_hash=${tokenHash(token)}`;
    expect(
      (await app.inject({ url: '/api/device-session', headers: auth(token) })).statusCode,
    ).toBe(401);
  });
  it('checks in an event pass once without exposing a roster and rejects paused admission', async () => {
    const token = await paired('terminal', eventId);
    const app = await getApp();
    const [occurrence] =
      await sql`insert into attendance_occurrences(queue_id, starts_at, ends_at, timezone) values (${eventId},now()+interval '1 hour',now()+interval '2 hours','UTC') returning id`;
    const { rsvp } = await import('../src/lib/attendance');
    const registered = await rsvp(occurrence.id, {
      userId: null,
      firstName: 'Guest',
      email: 'isolated@attndio.test',
    });
    expect(registered.ok).toBe(true);
    if (!registered.ok) return;
    const snapshot = await app.inject({ url: '/api/device-session', headers: auth(token) });
    expect(snapshot.body).not.toContain('isolated@attndio.test');
    const payload = {
      occurrenceId: occurrence.id,
      recoveryCode: registered.payload.recoveryCode,
      code: registered.payload.recoveryCode,
    };
    const admitted = await app.inject({
      method: 'POST',
      url: '/api/device-session/check-in',
      headers: auth(token),
      payload,
    });
    expect(admitted.statusCode, admitted.body).toBe(200);
    expect(admitted.json().duplicate).toBe(false);
    const repeated = await app.inject({
      method: 'POST',
      url: '/api/device-session/check-in',
      headers: auth(token),
      payload,
    });
    expect(repeated.json().duplicate).toBe(true);
    await sql`update queues set status='paused' where id=${eventId}`;
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/device-session/check-in',
          headers: auth(token),
          payload,
        })
      ).statusCode,
    ).toBe(409);
  });
  it('invalidates approved pairings after a password reset', async () => {
    const pair = await start('terminal');
    expect((await approve(pair, 'terminal')).statusCode).toBe(200);
    await sql`update profiles set token_version=token_version+1 where id=${owner.id}`;
    expect((await exchange(pair.pairingToken)).statusCode).toBe(410);
    await sql`update profiles set token_version=token_version-1 where id=${owner.id}`;
  });
  it('does not assign a parent service with unstaffed children through the solo shortcut', async () => {
    const [root] =
      await sql`insert into queue_assignments(queue_id,name,scope) values (${bookingId},'Branch','queue') returning id`;
    await sql`insert into queue_assignments(queue_id,name,scope,parent_id) values (${bookingId},'Leaf','queue',${root.id})`;
    const response = await (
      await getApp()
    ).inject({
      method: 'POST',
      url: `/api/queues/${bookingId}/setup-service`,
      headers: auth(owner.token),
      payload: { name: 'Branch' },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error).toBe('service_has_children');
  });
  it('deduplicates a paired walk-in retry inside the booking transaction', async () => {
    const queue = await createQueue(null, owner.id, { name: 'Walkins', mode: 'queue' });
    ids.queueIds.push(queue.id);
    const [service] =
      await sql`insert into queue_assignments(queue_id,name,scope) values (${queue.id},'Desk','queue') returning id`;
    await sql`insert into operator_assignments(queue_id,operator_id,assignment_id) values (${queue.id},${owner.id},${service.id})`;
    const token = await paired('terminal', queue.id);
    const app = await getApp();
    const responses = await Promise.all(
      [1, 2].map(() =>
        app.inject({
          method: 'POST',
          url: '/api/device-session/walk-in',
          headers: auth(token),
          payload: { serviceId: service.id, operationKey: 'test_retry_123456' },
        }),
      ),
    );
    expect(responses.map((res) => res.statusCode)).toEqual([200, 200]);
    expect(responses[0].json().number).toBe(responses[1].json().number);
    const tickets = await sql`select id from tickets where queue_id=${queue.id}`;
    expect(tickets).toHaveLength(1);
  });
  it('supports service-less walk-ins with sanitized receipts and retry deduplication', async () => {
    const queue = await createQueue(null, owner.id, { name: 'No service', mode: 'queue' });
    ids.queueIds.push(queue.id);
    const token = await paired('terminal', queue.id);
    const app = await getApp();
    const request = {
      method: 'POST' as const,
      url: '/api/device-session/walk-in',
      headers: auth(token),
      payload: { operationKey: 'no_service_retry_123' },
    };
    const first = await app.inject(request);
    expect(first.statusCode, first.body).toBe(200);
    expect(Object.keys(first.json().ticket).sort()).toEqual([
      'assignment_id',
      'created_at',
      'id',
      'position',
      'ticket_number',
    ]);
    const again = await app.inject(request);
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json().ticket.id).toBe(first.json().ticket.id);
    expect(again.json().duplicate).toBe(true);
  });
  it('allows only the current owner to extend or make live device access unlimited; revoke still wins',async()=>{
    const token=await paired('terminal');
    const [session]=await sql`select id,expires_at from queue_device_sessions where secret_hash=${tokenHash(token)}`;
    const app=await getApp();
    const update=(duration:string,account=owner.token)=>app.inject({method:'PATCH',url:`/api/queues/${bookingId}/device-sessions/${session.id}`,headers:auth(account),payload:{duration}});
    expect((await update('never',other.token)).statusCode).toBe(403);
    expect((await update('invalid')).statusCode).toBe(400);
    const extended=await update('30');
    expect(extended.statusCode).toBe(200);
    expect(Date.parse(extended.json().session.expires_at)).toBeGreaterThan(new Date(session.expires_at).getTime()+29*86400000);
    expect((await update('never')).json().session.expires_at).toBeNull();
    expect((await app.inject({url:'/api/device-session',headers:auth(token)})).statusCode).toBe(200);
    await app.inject({method:'DELETE',url:`/api/queues/${bookingId}/device-sessions/${session.id}`,headers:auth(owner.token)});
    expect((await update('never')).statusCode).toBe(403);
    expect((await app.inject({url:'/api/device-session',headers:auth(token)})).statusCode).toBe(401);
  });
  it('does not count inactive operator assignments as ready', async () => {
    const app = await getApp();
    await sql`update queue_operators set status='inactive' where queue_id=${bookingId} and operator_id=${owner.id}`;
    const result = await app.inject({
      url: `/api/queues/${bookingId}/launch`,
      headers: auth(owner.token),
    });
    expect(result.statusCode).toBe(200);
    expect(
      result
        .json()
        .services.every((service: { operator_count: number }) => service.operator_count === 0),
    ).toBe(true);
    await sql`update queue_operators set status='active' where queue_id=${bookingId} and operator_id=${owner.id}`;
  });
  it('limits code generation', async () => {
    resetRateLimits();
    const app = await getApp();
    for (let index = 0; index < 10; index++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/device-pairings',
        payload: { scope: 'terminal' },
      });
      pairIds.push(tokenHash(res.json().pairingToken));
    }
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/device-pairings',
          payload: { scope: 'terminal' },
        })
      ).statusCode,
    ).toBe(429);
  });
});
