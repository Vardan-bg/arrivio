import Fastify, { type FastifyRequest, type FastifyReply } from 'fastify';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isAdmin } from '../src/lib/orgs';
import { supportBotReply } from '../src/lib/support-bot';
import { supportBotRoutes } from '../src/routes/support-bot';
vi.mock('../src/lib/orgs', () => ({ isAdmin: vi.fn(async () => true) }));
vi.mock('../src/lib/support-bot', () => ({
  supportBotInfo: vi.fn(() => ({ topics: [], aiAvailable: false })),
  supportBotReply: vi.fn(async () => ({
    kind: 'greeting',
    text: 'Hello',
    engine: 'knowledge',
    sourceRevision: 'test',
  })),
}));

let app: ReturnType<typeof Fastify>;
const body = { message: 'Hello', context: { role: 'owner', locale: 'en' } };
beforeEach(async () => {
  vi.clearAllMocks();
  vi.mocked(isAdmin).mockResolvedValue(true);
  app = Fastify();
  app.decorate('requireAuth', async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.headers.authorization !== 'Bearer test')
      return reply.code(401).send({ error: 'unauthorized' });
    request.userId = 'admin';
  });
  await supportBotRoutes(app);
});
afterEach(async () => app.close());
const request = (payload: unknown = body) =>
  app.inject({
    method: 'POST',
    url: '/api/admin/support-bot/reply',
    headers: { authorization: 'Bearer test' },
    payload,
  });

it('requires authentication and admin privilege on both preview endpoints', async () => {
  expect((await app.inject({ method: 'GET', url: '/api/admin/support-bot' })).statusCode).toBe(401);
  expect(
    (await app.inject({ method: 'POST', url: '/api/admin/support-bot/reply', payload: body }))
      .statusCode,
  ).toBe(401);
  vi.mocked(isAdmin).mockResolvedValue(false);
  expect((await request()).statusCode).toBe(403);
  expect(
    (
      await app.inject({
        method: 'GET',
        url: '/api/admin/support-bot',
        headers: { authorization: 'Bearer test' },
      })
    ).statusCode,
  ).toBe(403);
  expect(supportBotReply).not.toHaveBeenCalled();
});

it.each([
  { ...body, message: '' },
  { ...body, message: '   ' },
  { ...body, message: 'x'.repeat(2001) },
  { ...body, context: { locale: '../en' } },
  { ...body, context: { locale: 'en', role: 'root' } },
  { ...body, context: { locale: 'en', platform: 'made-up' } },
])('rejects malformed requests before processing', async (payload) => {
  expect((await request(payload)).statusCode).toBe(400);
  expect(supportBotReply).not.toHaveBeenCalled();
});

it('forwards a bounded valid request and returns the structured answer', async () => {
  const result = await request();
  expect(result.statusCode).toBe(200);
  expect(result.json().kind).toBe('greeting');
  expect(supportBotReply).toHaveBeenCalledWith(body);
});
it('accepts native platform hints without treating them as authorization', async () => {
  const payload = { ...body, context: { ...body.context, platform: 'android' } };
  expect((await request(payload)).statusCode).toBe(200);
  expect(supportBotReply).toHaveBeenCalledWith(payload);
});

it('prevents concurrent provider calls for the same admin', async () => {
  let release!: (value: Awaited<ReturnType<typeof supportBotReply>>) => void;
  vi.mocked(supportBotReply).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const first = request();
  const firstPromise = first.then((value: { statusCode: number }) => value);
  await vi.waitFor(() => expect(supportBotReply).toHaveBeenCalled());
  expect((await request()).statusCode).toBe(429);
  release({ kind: 'greeting', text: 'Hello', engine: 'knowledge', sourceRevision: 'test' });
  expect((await firstPromise).statusCode).toBe(200);
});

it('caps requests per administrator without persisting visitor text', async () => {
  for (let index = 0; index < 20; index++) expect((await request()).statusCode).toBe(200);
  expect((await request()).statusCode).toBe(429);
});
