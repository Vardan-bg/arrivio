import { WebSocketServer, type WebSocket } from 'ws';
import fastifyPlugin from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import { sql } from '../db';

const queueSockets = new Map<string, Set<WebSocket>>();

function addSocket(queueId: string, ws: WebSocket) {
  let set = queueSockets.get(queueId);
  if (!set) {
    set = new Set();
    queueSockets.set(queueId, set);
  }
  set.add(ws);
  ws.once('close', () => {
    set!.delete(ws);
    if (set!.size === 0) queueSockets.delete(queueId);
  });
}

function broadcast(queueId: string, message: unknown) {
  const set = queueSockets.get(queueId);
  if (!set) return;
  const data = JSON.stringify(message);
  for (const ws of set) {
    if (ws.readyState === ws.OPEN) ws.send(data);
  }
}

async function startDbListener(app: FastifyInstance) {
  await sql.listen('arrivio_ticket_change', (payload) => {
    try {
      const ev = JSON.parse(payload) as { queue_id?: string; ticket_id?: string; event?: string };
      if (!ev.queue_id) return;
      app.log.debug({ queueId: ev.queue_id, event: ev.event }, 'ticket change');
      broadcast(ev.queue_id, { type: 'ticket', queueId: ev.queue_id, ticketId: ev.ticket_id ?? null, event: ev.event ?? 'change' });
    } catch (err) {
      app.log.warn({ err }, 'bad notify payload');
    }
  });
  app.log.info('listening for ticket changes (pg_notify)');
}

let listenerStarted = false;

async function realtimePlugin(app: FastifyInstance) {
  app.addHook('onListen', async () => {
    const wss = new WebSocketServer({ server: app.server, path: '/ws' });

    wss.on('connection', (ws) => {
      let subscribed = false;

      const timeout = setTimeout(() => {
        if (!subscribed) {
          ws.send(JSON.stringify({ type: 'error', message: 'subscribe message required' }));
          ws.close();
        }
      }, 5000);

      ws.on('message', (raw) => {
        let msg: { type?: string; queueId?: string; token?: string };
        try {
          msg = JSON.parse(String(raw));
        } catch {
          return;
        }
        if (msg.type !== 'subscribe' || !msg.queueId || !msg.token) return;
        if (!/^[0-9a-f-]{36}$/.test(msg.queueId)) {
          ws.send(JSON.stringify({ type: 'error', message: 'invalid queue id' }));
          ws.close();
          return;
        }
        let verified = false;
        try {
          app.jwt.verify(msg.token);
          verified = true;
        } catch {
          verified = false;
        }
        if (!verified) {
          ws.send(JSON.stringify({ type: 'error', message: 'invalid token' }));
          ws.close();
          return;
        }
        clearTimeout(timeout);
        subscribed = true;
        addSocket(msg.queueId, ws);
        ws.send(JSON.stringify({ type: 'subscribed', queueId: msg.queueId }));
      });
    });

    if (!listenerStarted) {
      listenerStarted = true;
      await startDbListener(app);
    }
  });
}

export const realtime = fastifyPlugin(realtimePlugin, { name: 'arrivio-realtime' });

export const _internal = { queueSockets, broadcast };
