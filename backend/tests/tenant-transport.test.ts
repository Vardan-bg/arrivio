import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

import { config } from '../src/config';
import { sql } from '../src/db';
import { cleanupFixture, closeApp, createOrg, createQueue, createUser, getApp } from './helpers';

// The explicit audit runner requires local HTTP services and never skips this suite.
// Ordinary unit/backend runs can still run without a Storage/PostgREST gateway.
const transport = process.env.TENANT_AUDIT_TRANSPORT === '1';
const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };
type User = Awaited<ReturnType<typeof createUser>>;
const sockets: WebSocket[] = [];

function next(ws: WebSocket): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', message);
      reject(new Error('Timed out waiting for WebSocket message'));
    }, 4000);
    const message = (data: unknown) => {
      clearTimeout(timer);
      resolve(JSON.parse(String(data)));
    };
    ws.once('message', message);
  });
}

describe.skipIf(!transport)('tenant isolation over PostgREST, Storage and WebSockets', () => {
  let app: Awaited<ReturnType<typeof getApp>>;
  let a: User;
  let b: User;
  let operator: User;
  let queueA = '';
  let queueB = '';
  let orgA = '';
  let orgB = '';
  let ticketB = '';
  let wsUrl = '';
  let key = '';
  const imagePath = `${randomUUID()}.png`;

  async function request(path: string, user?: User, init: RequestInit = {}) {
    return fetch(`${config.supabaseUrl}${path}`, {
      ...init,
      headers: {
        apikey: key,
        ...(user ? { Authorization: `Bearer ${user.token}` } : {}),
        ...init.headers,
      },
    });
  }

  async function subscribe(user: User, scopeId: string, operations = false) {
    const ws = new WebSocket(wsUrl);
    sockets.push(ws);
    await once(ws, 'open');
    const message = next(ws);
    ws.send(
      JSON.stringify(
        operations
          ? { type: 'subscribe_operations', orgId: scopeId, token: user.token }
          : { type: 'subscribe', queueId: scopeId, token: user.token },
      ),
    );
    return { ws, message: await message };
  }

  beforeAll(async () => {
    for (const url of [config.databaseUrl, config.supabaseUrl]) {
      expect(['127.0.0.1', 'localhost', '[::1]']).toContain(new URL(url).hostname);
    }
    key = process.env.TENANT_AUDIT_ANON_KEY ?? '';
    expect(key).toBeTruthy();
    // A service key would bypass the boundary this suite is meant to prove.
    if (key.startsWith('ey'))
      expect(JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role).toBe('anon');
    else expect(key).toMatch(/^sb_publishable_/);
    app = await getApp();
    a = await createUser(`transport-a-${randomUUID()}@attndio.test`, { isOwner: true });
    b = await createUser(`transport-b-${randomUUID()}@attndio.test`, { isOwner: true });
    operator = await createUser(`transport-op-${randomUUID()}@attndio.test`, { isOperator: true });
    ids.userIds.push(a.id, b.id, operator.id);
    orgA = await createOrg(a.token, 'Transport A');
    orgB = await createOrg(b.token, 'Transport B');
    ids.orgIds.push(orgA, orgB);
    queueA = (await createQueue(orgA, a.id, { name: 'Transport A', status: 'paused' })).id;
    queueB = (await createQueue(orgB, b.id, { name: 'Transport B', status: 'paused' })).id;
    ids.queueIds.push(queueA, queueB);
    await sql`update queues set visibility='unlisted' where id in (${queueA},${queueB})`;
    await sql`insert into queue_operators(queue_id,operator_id,invited_by,status) values(${queueA},${operator.id},${a.id},'active')`;
    const [service] =
      await sql`insert into queue_assignments(queue_id,name,scope) values(${queueA},'Public service','queue') returning id`;
    await sql`insert into operator_assignments(queue_id,operator_id,assignment_id) values(${queueA},${operator.id},${service.id})`;
    const [ticket] =
      await sql`insert into tickets(queue_id,user_id,status,position) values(${queueB},${b.id},'waiting',1) returning id`;
    ticketB = ticket.id;
    await app.listen({ host: '127.0.0.1', port: 0 });
    const address = app.server.address();
    if (!address || typeof address === 'string') throw new Error('Missing test server address');
    wsUrl = `ws://127.0.0.1:${address.port}/ws`;
  });

  afterAll(async () => {
    sockets.forEach((ws) => ws.terminate());
    try {
      if (a && key) {
        for (const owner of [a, b]) {
          const response = await request('/storage/v1/object/queue-covers', owner, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prefixes: [`${owner.id}/${imagePath}`] }),
          });
          expect(response.status).toBe(200);
        }
      }
      await cleanupFixture(ids);
    } finally {
      await closeApp();
    }
  });

  it('serves own profile over PostgREST and hides foreign/anonymous profiles', async () => {
    const own = await request(`/rest/v1/profiles?id=eq.${a.id}&select=id`, a);
    expect(own.status).toBe(200);
    expect(await own.json()).toEqual([{ id: a.id }]);
    for (const user of [a, undefined]) {
      const foreign = await request(`/rest/v1/profiles?id=eq.${b.id}&select=id`, user);
      expect(foreign.status).toBe(200);
      expect(await foreign.json()).toEqual([]);
    }
  });

  it('enforces ticket RLS through relationship embeds and rejects direct writes', async () => {
    const path = `/rest/v1/tickets?id=eq.${ticketB}&select=id,queue:queues_with_content(id)`;
    expect(await (await request(path, b)).json()).toHaveLength(1);
    expect(await (await request(path, a)).json()).toEqual([]);
    const changed = await request(`/rest/v1/tickets?id=eq.${ticketB}`, a, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({ status: 'completed' }),
    });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual([]);
    const [unchanged] = await sql`select status from tickets where id=${ticketB}`;
    expect(unchanged.status).toBe('waiting');
  });

  it('denies privileged legacy RPC through the actual gateway', async () => {
    for (const user of [a, undefined]) {
      const response = await request('/rest/v1/rpc/add_queue_operator', user, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          p_queue_id: queueB,
          p_operator_id: operator.id,
          p_assignment_ids: [],
        }),
      });
      expect([401, 403, 404]).toContain(response.status);
    }
    expect(
      await sql`select id from queue_operators where queue_id=${queueB} and operator_id=${operator.id}`,
    ).toEqual([]);
  });

  it('redacts organization internals on the wire and preserves public relationship reads', async () => {
    await sql`update organizations set review_note='Wire private note',registration_id='Wire private registration' where id=${orgB}`;
    for (const user of [a, undefined]) {
      const raw = await request(`/rest/v1/organizations?id=eq.${orgB}&select=review_note`, user);
      expect([401, 403]).toContain(raw.status);
      const view = await request(
        `/rest/v1/organizations_with_content?id=eq.${orgB}&select=id,review_note,registration_id`,
        user,
      );
      expect(view.status).toBe(200);
      expect(await view.json()).toEqual([{ id: orgB, review_note: null, registration_id: null }]);
      const rpc = await request('/rest/v1/rpc/organization_private_fields', user, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_org_id: orgB }),
      });
      expect(rpc.status).toBe(200);
      expect(await rpc.json()).toEqual({});
    }
    const owner = await request(
      `/rest/v1/organizations_with_content?id=eq.${orgB}&select=review_note`,
      b,
    );
    expect(await owner.json()).toEqual([{ review_note: 'Wire private note' }]);
    const publicOrg = await request(
      `/rest/v1/organizations?id=eq.${orgB}&select=id,status,organization_translations(name)`,
    );
    expect(publicOrg.status).toBe(200);
    expect((await publicOrg.json())[0].id).toBe(orgB);
  });

  it('allows public staff counts and active direct-link queues without exposing tickets', async () => {
    const count = await request('/rest/v1/rpc/get_queue_operator_count', undefined, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_queue_id: queueA }),
    });
    expect(count.status).toBe(200);
    expect(await count.json()).toBe(1);
    await sql`update queues set status='active' where id=${queueB}`;
    const queue = await request(`/rest/v1/queues_with_content?id=eq.${queueB}&select=id`);
    expect(queue.status).toBe(200);
    expect(await queue.json()).toEqual([{ id: queueB }]);
    expect(await (await request(`/rest/v1/tickets?id=eq.${ticketB}&select=id`)).json()).toEqual([]);
    await sql`update queues set status='paused' where id=${queueB}`;
  });

  it('allows own cover uploads but rejects foreign folders, overwrites, moves and deletes', async () => {
    const pixel = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+1kAAAAASUVORK5CYII=',
      'base64',
    );
    const ownPath = `${a.id}/${imagePath}`;
    const own = await request(`/storage/v1/object/queue-covers/${ownPath}`, a, {
      method: 'POST',
      headers: { 'Content-Type': 'image/png' },
      body: pixel,
    });
    expect(own.status, await own.text()).toBe(200);
    const publicRead = await request(`/storage/v1/object/public/queue-covers/${ownPath}`);
    expect(publicRead.status).toBe(200);
    for (const method of ['POST', 'PUT']) {
      const foreign = await request(`/storage/v1/object/queue-covers/${ownPath}`, b, {
        method,
        headers: { 'Content-Type': 'image/png', 'x-upsert': 'true' },
        body: pixel,
      });
      expect(foreign.status).toBeGreaterThanOrEqual(400);
    }
    const move = await request('/storage/v1/object/move', a, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bucketId: 'queue-covers',
        sourceKey: ownPath,
        destinationKey: `${b.id}/${imagePath}`,
      }),
    });
    expect(move.status).toBeGreaterThanOrEqual(400);
    const removed = await request('/storage/v1/object/queue-covers', b, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: [ownPath] }),
    });
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual([]);
    expect((await request(`/storage/v1/object/public/queue-covers/${ownPath}`)).status).toBe(200);
    const locale = await request(`/storage/v1/object/locales/audit-${imagePath}.json`, a, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(locale.status).toBeGreaterThanOrEqual(400);
  });

  it('denies foreign queue and organization socket subscriptions', async () => {
    expect((await subscribe(a, queueB)).message.type).toBe('error');
    expect((await subscribe(a, orgB, true)).message.type).toBe('error');
  });

  it('delivers only change signals, then closes an already-connected revoked operator', async () => {
    const { ws, message } = await subscribe(operator, queueA);
    expect(message.type).toBe('subscribed');
    const first = next(ws);
    await sql`select pg_notify('arrivio_ticket_change',${JSON.stringify({ queue_id: queueA, ticket_id: ticketB, event: 'audit' })})`;
    expect(await first).toEqual({ type: 'ticket', queueId: queueA, event: 'audit' });
    await sql`update queue_operators set status='inactive' where queue_id=${queueA} and operator_id=${operator.id}`;
    const received: unknown[] = [];
    ws.on('message', (data) => received.push(JSON.parse(String(data))));
    const closed = once(ws, 'close');
    await sql`select pg_notify('arrivio_ticket_change',${JSON.stringify({ queue_id: queueA, event: 'audit' })})`;
    const [code] = await closed;
    expect(code).toBe(1008);
    expect(received).toEqual([]);
  });

  it('rechecks token expiry before delivering the next socket signal', async () => {
    const token = app.jwt.sign(
      { sub: a.id, aud: 'authenticated', role: 'authenticated' },
      { key: config.authJwtSecret || config.supabaseJwtSecret, expiresIn: 3 },
    );
    const { ws, message } = await subscribe({ ...a, token }, queueA);
    expect(message.type).toBe('subscribed');
    const expiresAt =
      JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).exp * 1000;
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, expiresAt - Date.now() + 25)));
    const received: unknown[] = [];
    ws.on('message', (data) => received.push(data));
    const closed = once(ws, 'close');
    await sql`select pg_notify('arrivio_ticket_change',${JSON.stringify({ queue_id: queueA, event: 'audit' })})`;
    const [code] = await closed;
    expect(code).toBe(1008);
    expect(received).toEqual([]);
  });
  it('revokes an already-connected operations socket when the paid entitlement ends', async () => {
    await sql`update account_subscriptions set plan_id='premium',expires_at=null where owner_id=${a.id} and kind='owner'`;
    const { ws, message } = await subscribe(a, orgA, true);
    expect(message.type).toBe('subscribed_operations');
    await sql`update account_subscriptions set plan_id='free' where owner_id=${a.id} and kind='owner'`;
    const received: unknown[] = [];
    ws.on('message', (data) => received.push(data));
    const closed = once(ws, 'close');
    await sql`select pg_notify('arrivio_operations_change',${JSON.stringify({ org_id: orgA })})`;
    const [code] = await closed;
    expect(code).toBe(1008);
    expect(received).toEqual([]);
  });
});
