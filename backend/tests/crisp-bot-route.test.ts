import Fastify, { type FastifyRequest, type FastifyReply } from 'fastify';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { crispBot, crispBotReady, parseCrispEvent } from '../src/lib/crisp-bot';
import { isAdmin } from '../src/lib/orgs';
import { crispBotRoutes } from '../src/routes/crisp-bot';
import { getCrispBotControl, setCrispBotsEnabled } from '../src/lib/crisp-bot-settings';
import {
  readSupportAccountContext,
  signSupportAccountContext,
} from '../src/lib/support-account-context';
vi.mock('../src/lib/crisp-bot-settings', () => ({
  getCrispBotControl: vi.fn(async () => ({ enabled: true, revision: '0' })),
  setCrispBotsEnabled: vi.fn(async (_website: string, enabled: boolean) => ({
    enabled,
    revision: '1',
  })),
}));
vi.mock('../src/lib/support-account-context', () => ({
  readSupportAccountContext: vi.fn(async () => ({ roles: ['user'], subscriptions: {} })),
  signSupportAccountContext: vi.fn(() => 'signed-backend-context'),
}));
vi.mock('../src/lib/orgs', () => ({ isAdmin: vi.fn(async () => true) }));
vi.mock('../src/lib/crisp-bot', () => ({
  validWebhookKey: (actual: unknown, expected: string) => actual === expected,
  crispBotReady: vi.fn(() => true),
  parseCrispEvent: vi.fn(() => ({ event: 'message:send' })),
  crispBot: {
    ingest: vi.fn(async () => 'accepted'),
    maintain: vi.fn(),
    processNext: vi.fn(),
    setEnabled: vi.fn(async () => true),
  },
}));
let app: ReturnType<typeof Fastify>;
beforeEach(async () => {
  vi.clearAllMocks();
  vi.mocked(isAdmin).mockResolvedValue(true);
  vi.mocked(crispBotReady).mockReturnValue(true);
  vi.mocked(parseCrispEvent).mockReturnValue({ event: 'message:send' } as never);
  vi.mocked(crispBot.ingest).mockResolvedValue('accepted');
  app = Fastify();
  app.decorate('requireAuth', async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.headers.authorization !== 'Bearer test')
      return reply.code(401).send({ error: 'unauthorized' });
    request.userId = 'admin';
  });
  await crispBotRoutes(app);
});
afterEach(async () => {
  await app.close();
  vi.useRealTimers();
});
it('never starts the live conversation worker inside a test app', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  await app.ready();
  await vi.advanceTimersByTimeAsync(2100);
  expect(crispBot.processNext).not.toHaveBeenCalled();
  expect(crispBot.maintain).not.toHaveBeenCalled();
});
const hook = () =>
  app.inject({
    method: 'POST',
    url: `/api/support/crisp/hooks?key=${config.crispBot.webhookKey}`,
    payload: { event: 'message:send' },
  });
it('requires an authenticated platform admin to read or change global bot settings', async () => {
  const url = '/api/admin/support-bot/settings';
  for (const method of ['GET', 'PATCH'] as const) {
    const options = { method, url, ...(method === 'PATCH' ? { payload: { enabled: false } } : {}) };
    expect((await app.inject(options)).statusCode).toBe(401);
    vi.mocked(isAdmin).mockResolvedValue(false);
    expect(
      (await app.inject({ ...options, headers: { authorization: 'Bearer test' } })).statusCode,
    ).toBe(403);
  }
  expect(getCrispBotControl).not.toHaveBeenCalled();
  expect(setCrispBotsEnabled).not.toHaveBeenCalled();
});
it('loads and saves the global setting without exposing configuration secrets', async () => {
  const options = {
    url: '/api/admin/support-bot/settings',
    headers: { authorization: 'Bearer test' },
  };
  const loaded = await app.inject(options);
  expect(loaded.json()).toEqual({ enabled: true, configured: true });
  expect(loaded.headers['cache-control']).toBe('no-store');
  const saved = await app.inject({ ...options, method: 'PATCH', payload: { enabled: false } });
  expect(saved.json()).toEqual({ enabled: false, configured: true });
  expect(setCrispBotsEnabled).toHaveBeenCalledWith(config.crispBot.websiteId, false);
  expect((await app.inject({ ...options, method: 'PATCH', payload: {} })).statusCode).toBe(400);
});
it('issues context only from the authenticated account and binds it to one Crisp session', async () => {
  const input = {
    method: 'POST' as const,
    url: '/api/support/crisp/context',
    payload: { session: 'session_test' },
  };
  expect((await app.inject(input)).statusCode).toBe(401);
  expect(readSupportAccountContext).not.toHaveBeenCalled();
  const result = await app.inject({ ...input, headers: { authorization: 'Bearer test' } });
  expect(result.statusCode).toBe(200);
  expect(result.headers['cache-control']).toBe('no-store');
  expect(result.json()).toEqual({ token: 'signed-backend-context' });
  expect(readSupportAccountContext).toHaveBeenCalledWith('admin');
  expect(signSupportAccountContext).toHaveBeenCalledWith(
    { roles: ['user'], subscriptions: {} },
    config.crispBot.websiteId,
    'session_test',
    config.crispBot.encryptionKey,
  );
  expect(
    (
      await app.inject({
        ...input,
        payload: { session: '../other' },
        headers: { authorization: 'Bearer test' },
      })
    ).statusCode,
  ).toBe(400);
});
it('requires the webhook URL secret before parsing or persisting any event', async () => {
  const result = await app.inject({
    method: 'POST',
    url: '/api/support/crisp/hooks?key=wrong',
    payload: {},
  });
  expect(result.statusCode).toBe(401);
  expect(crispBot.ingest).not.toHaveBeenCalled();
});
it('acknowledges only after durable ingestion and never runs generation inline', async () => {
  let release!: () => void;
  vi.mocked(crispBot.ingest).mockImplementationOnce(
    () =>
      new Promise<'accepted'>((resolve) => {
        release = () => resolve('accepted');
      }),
  );
  let completed = false;
  const pending = hook().then((value: { statusCode: number }) => {
    completed = true;
    return value;
  });
  await vi.waitFor(() => expect(crispBot.ingest).toHaveBeenCalled());
  expect(completed).toBe(false);
  expect(crispBot.processNext).not.toHaveBeenCalled();
  release();
  expect((await pending).statusCode).toBe(200);
});
it('returns a failure when persistence fails without exposing error content', async () => {
  vi.mocked(crispBot.ingest).mockRejectedValueOnce(new Error('private visitor content or key'));
  const result = await hook();
  expect(result.statusCode).toBe(503);
  expect(result.body).not.toContain('private');
});
it('does not ingest when disabled or payload is invalid', async () => {
  vi.mocked(crispBotReady).mockReturnValue(false);
  expect((await hook()).json()).toMatchObject({ disabled: true });
  vi.mocked(crispBotReady).mockReturnValue(true);
  vi.mocked(parseCrispEvent).mockReturnValueOnce(null);
  expect((await hook()).statusCode).toBe(400);
  expect(crispBot.ingest).not.toHaveBeenCalled();
});
it('enforces authentication and admin permission before changing durable bot state', async () => {
  const url = '/api/admin/support-bot/conversations/session_test';
  expect((await app.inject({ method: 'POST', url, payload: { enabled: true } })).statusCode).toBe(
    401,
  );
  vi.mocked(isAdmin).mockResolvedValue(false);
  expect(
    (
      await app.inject({
        method: 'POST',
        url,
        headers: { authorization: 'Bearer test' },
        payload: { enabled: true },
      })
    ).statusCode,
  ).toBe(403);
  expect(crispBot.setEnabled).not.toHaveBeenCalled();
  vi.mocked(isAdmin).mockResolvedValue(true);
  expect(
    (
      await app.inject({
        method: 'POST',
        url,
        headers: { authorization: 'Bearer test' },
        payload: { enabled: false },
      })
    ).statusCode,
  ).toBe(200);
  expect(crispBot.setEnabled).toHaveBeenCalledWith('session_test', false);
});
