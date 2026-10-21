import Fastify, { type FastifyRequest } from 'fastify';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../src/db', () => ({ sql: vi.fn(async () => [{ code: 'zh-CN' }]) }));
vi.mock('../src/lib/ai', () => ({ aiConfigured: vi.fn(() => true) }));
vi.mock('../src/lib/aiJobs', () => ({
  enqueueLocaleJob: vi.fn(),
  MAX_LOCALES_PER_JOB: 50,
  parseLocaleList: (value: unknown) => (Array.isArray(value) ? value : []),
}));
vi.mock('../src/lib/orgs', () => ({ isAdmin: vi.fn(async () => true) }));
vi.mock('../src/lib/textTranslate', () => ({ resolveTextTranslators: () => [{ id: 'google' }] }));

import { enqueueLocaleJob } from '../src/lib/aiJobs';
import { translateRoutes } from '../src/routes/translate';

let app: ReturnType<typeof Fastify>;
beforeEach(async () => {
  vi.clearAllMocks();
  vi.mocked(enqueueLocaleJob).mockResolvedValue({ id: 'job-1' } as Awaited<
    ReturnType<typeof enqueueLocaleJob>
  >);
  app = Fastify();
  app.decorate('requireAuth', async (request: FastifyRequest) => {
    request.userId = 'admin';
  });
  await translateRoutes(app);
});
afterEach(async () => {
  await app.close();
});

it.each([true, false, 'true', undefined])(
  'forwards an explicit boolean Force setting: %s',
  async (force) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      payload: { locales: ['zh-CN'], useAi: false, force },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ jobId: 'job-1' });
    expect(enqueueLocaleJob).toHaveBeenCalledWith('admin', {
      locales: ['zh-CN'],
      useAi: false,
      force: force === true,
    });
  },
);

it('returns a conflict when another locale generation already owns the worker', async () => {
  vi.mocked(enqueueLocaleJob).mockRejectedValue(new Error('locale_translation_in_progress'));
  const response = await app.inject({
    method: 'POST',
    url: '/api/admin/translate-locales',
    payload: { locales: ['zh-CN'], force: true },
  });
  expect(response.statusCode).toBe(409);
  expect(response.json()).toEqual({ error: 'locale_translation_in_progress' });
});
