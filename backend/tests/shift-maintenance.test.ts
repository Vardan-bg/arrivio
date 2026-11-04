import { afterAll, describe, expect, it } from 'vitest';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { sql } from '../src/db';
import { closeStaleShifts } from '../src/lib/shifts';
import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
} from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };
const now = new Date('2025-01-02T00:30:00Z');
const started = '2025-01-01T23:30:00Z';
async function fixture(org = false) {
  const actor = await createUser(`maintenance-${Date.now()}-${Math.random()}@attndio.test`, {
    isOwner: true,
  });
  ids.userIds.push(actor.id);
  const orgId = org ? await createOrg(actor.token, 'Maintenance org') : null;
  if (orgId) ids.orgIds.push(orgId);
  const q = await createQueue(orgId, actor.id, { name: 'Maintenance', mode: 'queue' });
  ids.queueIds.push(q.id);
  await sql`update queues set timezone='UTC' where id=${q.id}`;
  return { actor, q, orgId };
}
async function shift(
  operatorId: string,
  queueId: string,
  orgId: string | null = null,
  context: string | null = queueId,
) {
  const [s] =
    await sql`insert into operator_shifts(operator_id,org_id,queue_id,work_queue_id,started_at)
 values(${operatorId},${orgId},${orgId ? null : queueId},${context},${started}) returning id`;
  await sql`insert into operator_availability(shift_id,started_at) values(${s.id},${started})`;
  return s.id as string;
}
afterAll(async () => {
  await cleanupFixture(ids);
  await closeApp();
});

describe('shared stale shift maintenance', () => {
  it('closes an idle previous-day shift and availability once, without a client or ticket mutations', async () => {
    const { actor, q } = await fixture();
    const id = await shift(actor.id, q.id);
    const [ticket] =
      await sql`insert into tickets(queue_id,status) values(${q.id},'waiting') returning id`;
    expect(await closeStaleShifts(now, actor.id)).toBe(1);
    expect(await closeStaleShifts(now, actor.id)).toBe(0);
    expect(
      (await sql`select ended_at from operator_shifts where id=${id}`)[0].ended_at,
    ).not.toBeNull();
    expect(
      (await sql`select ended_at from operator_availability where shift_id=${id}`)[0].ended_at,
    ).not.toBeNull();
    expect((await sql`select status from tickets where id=${ticket.id}`)[0].status).toBe('waiting');
  });
  it('uses the workplace timezone for an organization shift even when another queue is on a different date', async () => {
    const { actor, q, orgId } = await fixture(true);
    const other = await createQueue(orgId, actor.id, { name: 'Different timezone', mode: 'queue' });
    ids.queueIds.push(other.id);
    await sql`update queues set timezone='Asia/Tokyo' where id=${other.id}`;
    await shift(actor.id, q.id, orgId, other.id);
    expect(await closeStaleShifts(now, actor.id)).toBe(0); // Tokyo: same Jan 2 for both instants.
    expect(await closeStaleShifts(new Date('2025-01-02T15:30:00Z'), actor.id)).toBe(1);
  });
  it('keeps legacy organization shifts until all queue-local days have passed', async () => {
    const { actor, q, orgId } = await fixture(true);
    const other = await createQueue(orgId, actor.id, { name: 'Legacy Tokyo', mode: 'queue' });
    ids.queueIds.push(other.id);
    await sql`update queues set timezone='Asia/Tokyo' where id=${other.id}`;
    await shift(actor.id, q.id, orgId, null);
    expect(await closeStaleShifts(now, actor.id)).toBe(0);
    expect(await closeStaleShifts(new Date('2025-01-02T15:30:00Z'), actor.id)).toBe(1);
  });
  it('does not interrupt service; closes the shift on the next pass after service finishes', async () => {
    const { actor, q } = await fixture();
    const id = await shift(actor.id, q.id);
    const [ticket] =
      await sql`insert into tickets(queue_id,status) values(${q.id},'in_progress') returning id`;
    const [session] =
      await sql`insert into operations_service_sessions(queue_id,ticket_id,operator_id,started_at)
   values(${q.id},${ticket.id},${actor.id},${started}) returning id`;
    expect(await closeStaleShifts(now, actor.id)).toBe(0);
    expect((await sql`select ended_at from operator_shifts where id=${id}`)[0].ended_at).toBeNull();
    await sql`update operations_service_sessions set ended_at=clock_timestamp() where id=${session.id}`;
    expect(await closeStaleShifts(now, actor.id)).toBe(1);
  });
  it('skips a concurrent operator action and does not close its replacement shift', async () => {
    const { actor, q } = await fixture();
    const id = await shift(actor.id, q.id);
    await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${`shift:${actor.id}`},0))`;
      expect(await closeStaleShifts(now, actor.id)).toBe(0);
      await tx`update operator_shifts set started_at=${now.toISOString()} where id=${id}`;
    });
    expect(await closeStaleShifts(now, actor.id)).toBe(0);
  });
  it('records the queue clock context when starting an organization shift', async () => {
    const { actor, q, orgId } = await fixture(true);
    const app = await getApp();
    const response = await app.inject({
      method: 'POST',
      url: `/api/queues/${q.id}/operations/shift`,
      headers: auth(actor.token),
      payload: { action: 'start' },
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(
      (
        await sql`select work_queue_id,org_id,queue_id from operator_shifts where id=${response.json().shift.id}`
      )[0],
    ).toMatchObject({ work_queue_id: q.id, org_id: orgId, queue_id: null });
  });
  it('invalidates a connected queue over the existing websocket when maintenance closes a shift', async () => {
    const { actor, q } = await fixture();
    await shift(actor.id, q.id);
    const app = await getApp();
    await app.listen({ host: '127.0.0.1', port: 0 });
    const address = app.server.address();
    if (!address || typeof address === 'string') throw new Error('Missing port');
    const ws = new WebSocket(`ws://127.0.0.1:${address.port}/ws`);
    try {
      await once(ws, 'open');
      const subscribed = once(ws, 'message');
      ws.send(JSON.stringify({ type: 'subscribe', queueId: q.id, token: actor.token }));
      expect(JSON.parse(String((await subscribed)[0])).type).toBe('subscribed');
      const signal = new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('No shift signal')), 3000);
        ws.on('message', (raw) => {
          const data = JSON.parse(String(raw));
          if (data.type === 'shift') {
            clearTimeout(timeout);
            expect(data.queueId).toBe(q.id);
            resolve();
          }
        });
      });
      expect(await closeStaleShifts(now, actor.id)).toBe(1);
      await signal;
    } finally {
      ws.close();
      await once(ws, 'close');
    }
  });
});
