import Fastify, { type FastifyRequest } from 'fastify';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/db', () => ({ sql: vi.fn(async () => []) }));
vi.mock('../src/lib/aiJobs', () => ({
  getAiJob: vi.fn(),
  AI_LOCALES_PURPOSE: 'translate.locales',
}));
vi.mock('../src/lib/orgs', () => ({ isAdmin: vi.fn(async () => true) }));
import { sql } from '../src/db';
import { getAiJob } from '../src/lib/aiJobs';
import { isAdmin } from '../src/lib/orgs';
import { aiJobRoutes } from '../src/routes/ai-jobs';
const id = '11111111-1111-4111-8111-111111111111';
let app: ReturnType<typeof Fastify>;
beforeEach(async () => {
  vi.clearAllMocks();
  vi.mocked(isAdmin).mockResolvedValue(true);
  vi.mocked(getAiJob).mockResolvedValue({
    id,
    purpose: 'translate.locales',
    user_id: 'admin',
  } as never);
  app = Fastify();
  app.decorate('requireAuth', async (request: FastifyRequest) => {
    request.userId = 'admin';
  });
  await aiJobRoutes(app);
});
afterEach(async () => {
  await app.close();
});
it('requests cooperative stop without deleting checkpoint data', async () => {
  const result = await app.inject({ method: 'POST', url: `/api/ai/jobs/${id}/stop` });
  expect(result.statusCode).toBe(200);
  expect(
    (sql as unknown as { mock: { calls: [TemplateStringsArray][] } }).mock.calls[0][0].join(''),
  ).toContain("jsonb_set(input, '{cancelRequested}'");
});
it('rejects stop from a non-admin', async () => {
  vi.mocked(isAdmin).mockResolvedValue(false);
  expect((await app.inject({ method: 'POST', url: `/api/ai/jobs/${id}/stop` })).statusCode).toBe(
    403,
  );
  expect(sql).not.toHaveBeenCalled();
});
it('does not stop an unrelated entity job', async () => {
  vi.mocked(getAiJob).mockResolvedValue({ id, purpose: 'translate.entity' } as never);
  expect((await app.inject({ method: 'POST', url: `/api/ai/jobs/${id}/stop` })).statusCode).toBe(
    404,
  );
  expect(sql).not.toHaveBeenCalled();
});
