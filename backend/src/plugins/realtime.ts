import { WebSocketServer, type WebSocket } from 'ws';
import fastifyPlugin from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import { sql } from '../db';
import { getOrgRole } from '../lib/orgs';
import { hasFeature } from '../lib/entitlements';

const queueSockets = new Map<string, Set<WebSocket>>();
const operationsSockets = new Map<string, Set<WebSocket>>();
const subscriptions = new WeakMap<
  WebSocket,
  { expiresAt: number; allowed: () => Promise<boolean> }
>();

async function queueSubscriptionAllowed(queueId: string, userId: string): Promise<boolean> {
  const [access] = await sql<{ allowed: boolean }[]>`
    select exists(select 1 from queues q where q.id=${queueId} and (
      q.owner_id=${userId}
      or exists(select 1 from queue_operators qo where qo.queue_id=q.id and qo.operator_id=${userId} and qo.status='active')
      or exists(select 1 from queue_monitors qm join profiles p on p.email=qm.email where qm.queue_id=q.id and p.id=${userId})
      or exists(select 1 from tickets t where t.queue_id=q.id and t.user_id=${userId} and t.status not in ('cancelled','completed','no_show'))
      or exists(select 1 from slot_watches sw where sw.queue_id=q.id and sw.user_id=${userId} and sw.active)
      or (q.visibility='listed' and q.status='active')
    )) as allowed`;
  return access?.allowed === true;
}

function addSocket(queueId: string, ws: WebSocket, sockets = queueSockets) {
  let set = sockets.get(queueId);
  if (!set) {
    set = new Set();
    sockets.set(queueId, set);
  }
  set.add(ws);
  ws.once('close', () => {
    set!.delete(ws);
    if (set!.size === 0) sockets.delete(queueId);
  });
}

async function broadcast(queueId: string, message: unknown, sockets = queueSockets) {
  const set = sockets.get(queueId);
  if (!set) return;
  const data = JSON.stringify(message);
  await Promise.all(
    [...set].map(async (ws) => {
      if (ws.readyState !== ws.OPEN) return;
      const access = subscriptions.get(ws);
      try {
        // Recheck at delivery: a connected socket cannot retain revoked staff or
        // expired subscription/token access. Fail closed on DB/authorization errors.
        if (!access || Date.now() >= access.expiresAt || !(await access.allowed())) {
          ws.close(1008, 'subscription access expired');
          return;
        }
        if (ws.readyState === ws.OPEN) ws.send(data);
      } catch {
        ws.close(1008, 'subscription access denied');
      }
    }),
  );
}

async function startDbListener(app: FastifyInstance) {
  const shiftsPending = new Set<string>();
  let shiftFlush: ReturnType<typeof setTimeout> | undefined;
  await sql.listen('arrivio_ticket_change', (payload) => {
    try {
      const ev = JSON.parse(payload) as { queue_id?: string; ticket_id?: string; event?: string };
      if (!ev.queue_id) return;
      if (ev.event === 'shift') {
        shiftsPending.add(ev.queue_id);
        if (!shiftFlush)
          shiftFlush = setTimeout(() => {
            shiftFlush = undefined;
            const queues = [...shiftsPending];
            shiftsPending.clear();
            for (const queueId of queues) void broadcast(queueId, { type: 'shift', queueId });
          }, 50);
        return;
      }
      app.log.debug({ queueId: ev.queue_id, event: ev.event }, 'ticket change');
      void broadcast(ev.queue_id, {
        type: 'ticket',
        queueId: ev.queue_id,
        event: ev.event ?? 'change',
      });
    } catch (err) {
      app.log.warn({ err }, 'bad notify payload');
    }
  });
  await sql.listen('arrivio_attendance_change', (payload) => {
    try {
      const ev = JSON.parse(payload) as {
        queue_id?: string;
        occurrence_id?: string;
        event?: string;
      };
      if (!ev.queue_id) return;
      app.log.debug(
        { queueId: ev.queue_id, occurrenceId: ev.occurrence_id, event: ev.event },
        'attendance change',
      );
      void broadcast(ev.queue_id, {
        type: 'attendance',
        queueId: ev.queue_id,
        occurrenceId: ev.occurrence_id ?? null,
        event: ev.event ?? 'change',
      });
    } catch (err) {
      app.log.warn({ err }, 'bad attendance notify payload');
    }
  });
  const operationsPending = new Set<string>();
  let operationsFlush: ReturnType<typeof setTimeout> | undefined;
  await sql.listen('arrivio_operations_change', (payload) => {
    try {
      const ev = JSON.parse(payload) as { org_id?: string };
      if (!ev.org_id) return;
      // One transaction can emit a notify per row (a bulk cancel touches every
      // ticket: the close UPDATE plus the new event row), and each signal makes
      // the owner's client refetch the whole timeline. Coalesce per org over a
      // short window — the same guard the slot-freed listener needs — so a bulk
      // change produces one broadcast instead of one per row. The trigger stays
      // un-narrowed: an effective_to-only close of a prior-day row changes
      // today's unresolved-service view and must still signal.
      operationsPending.add(ev.org_id);
      if (operationsFlush) return;
      operationsFlush = setTimeout(() => {
        operationsFlush = undefined;
        const orgs = [...operationsPending];
        operationsPending.clear();
        for (const orgId of orgs)
          void broadcast(orgId, { type: 'operations', orgId }, operationsSockets);
      }, 50);
    } catch (err) {
      app.log.warn({ err }, 'bad operations notify payload');
    }
  });
  app.log.info('listening for ticket, attendance and operations changes (pg_notify)');
}

let listenerStarted = false;

async function realtimePlugin(app: FastifyInstance) {
  let server: WebSocketServer | undefined;
  // HTTP close waits for upgraded sockets, so these must close before it starts.
  app.addHook('preClose', async () => {
    if (!server) return;
    const closing = new Promise<void>((resolve, reject) => {
      server!.close((error) => (error ? reject(error) : resolve()));
    });
    for (const client of server.clients) client.terminate();
    await closing;
  });
  app.addHook('onListen', async () => {
    const wss = new WebSocketServer({ server: app.server, path: '/ws' });
    server = wss;
    wss.once('close', () => {
      if (server === wss) server = undefined;
    });

    wss.on('connection', (ws) => {
      let subscribed = false;
      let subscribing = false;

      const timeout = setTimeout(() => {
        if (!subscribed) {
          ws.send(JSON.stringify({ type: 'error', message: 'subscribe message required' }));
          ws.close();
        }
      }, 5000);
      ws.once('close', () => clearTimeout(timeout));

      ws.on('message', async (raw) => {
        let msg: { type?: string; queueId?: string; orgId?: string; token?: string };
        try {
          msg = JSON.parse(String(raw));
        } catch {
          return;
        }
        const operations = msg.type === 'subscribe_operations';
        const scopeId = operations ? msg.orgId : msg.queueId;
        if ((!operations && msg.type !== 'subscribe') || !scopeId || !msg.token) return;
        // Bind each socket once; overlapping async subscribe messages must not
        // register multiple scopes under a single authorization callback.
        if (subscribed || subscribing) return;
        subscribing = true;
        if (!/^[0-9a-f-]{36}$/.test(scopeId)) {
          ws.send(JSON.stringify({ type: 'error', message: 'invalid queue id' }));
          ws.close();
          return;
        }
        let userId = '';
        let expiresAt = Infinity;
        try {
          // The secret resolver is a function, so verify resolves async —
          // without await, `sub` is a Promise and every subscribe is rejected.
          const payload = await app.jwt.verify<{ sub?: string; exp?: number }>(msg.token);
          userId = payload.sub ?? '';
          if (typeof payload.exp === 'number') expiresAt = payload.exp * 1000;
        } catch {
          userId = '';
        }
        if (!userId) {
          ws.send(JSON.stringify({ type: 'error', message: 'invalid token' }));
          ws.close();
          return;
        }
        if (operations) {
          try {
            if (
              (await getOrgRole(scopeId, userId)) !== 'owner' ||
              !(await hasFeature(userId, 'owner', 'operations_overview'))
            ) {
              ws.send(JSON.stringify({ type: 'error', message: 'operations access denied' }));
              ws.close();
              return;
            }
            clearTimeout(timeout);
            subscribed = true;
            subscriptions.set(ws, {
              expiresAt,
              allowed: async () =>
                (await getOrgRole(scopeId, userId)) === 'owner' &&
                (await hasFeature(userId, 'owner', 'operations_overview')),
            });
            addSocket(scopeId, ws, operationsSockets);
            ws.send(JSON.stringify({ type: 'subscribed_operations', orgId: scopeId }));
          } catch {
            ws.send(JSON.stringify({ type: 'error', message: 'subscription failed' }));
            ws.close();
          }
          return;
        }
        try {
          if (!(await queueSubscriptionAllowed(scopeId, userId))) {
            ws.send(JSON.stringify({ type: 'error', message: 'queue access denied' }));
            ws.close();
            return;
          }
        } catch {
          ws.send(JSON.stringify({ type: 'error', message: 'subscription failed' }));
          ws.close();
          return;
        }
        clearTimeout(timeout);
        subscribed = true;
        subscriptions.set(ws, {
          expiresAt,
          allowed: () => queueSubscriptionAllowed(scopeId, userId),
        });
        addSocket(scopeId, ws);
        ws.send(JSON.stringify({ type: 'subscribed', queueId: msg.queueId }));
      });
    });

    if (!listenerStarted) {
      listenerStarted = true;
      await startDbListener(app);
    }
  });
}

export const realtime = fastifyPlugin(realtimePlugin, { name: 'attndio-realtime' });

export const _internal = { queueSockets, broadcast };
