import Fastify from 'fastify';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { expect, it, vi } from 'vitest';

vi.mock('../src/db', () => ({ sql: { listen: vi.fn(async () => ({})) } }));
vi.mock('../src/lib/orgs', () => ({ getOrgRole: vi.fn() }));
vi.mock('../src/lib/entitlements', () => ({ hasFeature: vi.fn() }));

import { realtime } from '../src/plugins/realtime';

it('also closes cleanly when the HTTP server was already stopped', async () => {
  const app = Fastify();
  await app.register(realtime);
  await app.listen({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((resolve, reject) => {
    app.server.close((error) => (error ? reject(error) : resolve()));
  });
  await expect(app.close()).resolves.toBeUndefined();
});

it('closes HTTP and an open realtime connection without waiting for the client', async () => {
  const app = Fastify();
  await app.register(realtime);
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('Missing test listener');
  const client = new WebSocket(`ws://127.0.0.1:${address.port}/ws`);
  await once(client, 'open');
  const clientClosed = once(client, 'close');
  const closing = app.close();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const closed = await Promise.race([
      closing.then(() => true),
      new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), 500); }),
    ]);
    expect(closed).toBe(true);
    await clientClosed;
    expect(client.readyState).not.toBe(WebSocket.OPEN);
  } finally {
    clearTimeout(timer);
    client.terminate();
    await closing;
  }
});
