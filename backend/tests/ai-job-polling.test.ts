import Fastify, { type FastifyRequest } from 'fastify';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getAiJob, getLatestLocaleJob } from '../src/lib/aiJobs';
import { aiJobRoutes } from '../src/routes/ai-jobs';

vi.mock('../src/db', () => ({ sql: vi.fn(async () => []) }));
vi.mock('../src/lib/aiJobs', () => ({
  getAiJob: vi.fn(),
  getLatestLocaleJob: vi.fn(),
  getLatestEntityJob: vi.fn(),
  canTranslateEntity: vi.fn(async () => false),
  parseLocaleList: vi.fn((raw: unknown) =>
    Array.isArray(raw) ? raw.filter((v) => typeof v === 'string') : [],
  ),
  AI_LOCALES_PURPOSE: 'translate.locales',
}));
vi.mock('../src/lib/orgs', () => ({ isAdmin: vi.fn(async () => true) }));

const id = '11111111-1111-4111-8111-111111111111';
/** A running locale job with the fat payloads: file contents plus per-key
 *  failure records carrying rejected candidate strings (`previous`). */
const runningJob = {
  id,
  purpose: 'translate.locales',
  user_id: 'admin',
  status: 'running',
  // Slim rows carry input -> 'locales' as input_locales, not the full input.
  input_locales: ['hy'],
  result: {
    files: { hy: { common: { loading: 'Բեռնում' } } },
    progress: {
      completed: [],
      errors: {},
      currentLocale: 'hy',
      total: 1,
      chunksDone: 3,
      chunksTotal: 17,
      failures: {
        hy: {
          'common.open': {
            category: 'untranslated',
            issue: 'untranslated Latin words: web',
            previous: 'web բացել',
            attempts: 1,
            providers: [],
            promptVersion: 1,
            updatedAt: '2026-11-10T00:00:00.000Z',
          },
          'common.save': {
            category: 'script',
            issue: 'script issue',
            previous: 'хранить',
            attempts: 2,
            providers: [],
            promptVersion: 1,
            updatedAt: '2026-11-10T00:00:00.000Z',
          },
        },
      },
    },
  },
  error: null,
  provider: null,
  model: null,
  attempts: 1,
  max_attempts: 3,
  created_at: new Date(),
  started_at: new Date(),
  finished_at: null,
};

let app: ReturnType<typeof Fastify>;
beforeEach(async () => {
  vi.clearAllMocks();
  app = Fastify();
  app.decorate('requireAuth', async (request: FastifyRequest) => {
    request.userId = 'admin';
  });
  await aiJobRoutes(app);
});
afterEach(async () => {
  await app.close();
});

it('compacts a running job by default: file keys only and a failures summary', async () => {
  vi.mocked(getAiJob).mockResolvedValue(runningJob as never);
  const result = await app.inject({ method: 'GET', url: `/api/ai/jobs/${id}` });
  expect(result.statusCode).toBe(200);
  const { job } = result.json() as {
    job: {
      locales: number;
      result: {
        files: Record<string, unknown>;
        progress: { failures: { total: number; categories: Record<string, number> } };
      };
    };
  };
  expect(job.locales).toBe(1);
  expect(job.result.files).toEqual({ hy: true });
  expect(job.result.progress.failures.total).toBe(2);
  expect(job.result.progress.failures.categories).toEqual({ untranslated: 1, script: 1 });
  expect(JSON.stringify(job.result)).not.toContain('previous');
});

it('returns the full running payload only with ?details=1', async () => {
  vi.mocked(getAiJob).mockResolvedValue(runningJob as never);
  const result = await app.inject({ method: 'GET', url: `/api/ai/jobs/${id}?details=1` });
  expect(result.statusCode).toBe(200);
  const { job } = result.json() as {
    job: { result: { files: Record<string, unknown>; progress: { failures: unknown } } };
  };
  expect(job.result.files).toEqual({ hy: { common: { loading: 'Բեռնում' } } });
  const failures = job.result.progress.failures as Record<
    string,
    Record<string, { previous?: string }>
  >;
  expect(failures.hy['common.open'].previous).toBe('web բացել');
});

it('keeps a finished job full without details', async () => {
  vi.mocked(getAiJob).mockResolvedValue({ ...runningJob, status: 'failed' } as never);
  const result = await app.inject({ method: 'GET', url: `/api/ai/jobs/${id}` });
  const { job } = result.json() as {
    job: { status: string; result: { files: Record<string, unknown> } };
  };
  expect(job.status).toBe('failed');
  expect(job.result.files).toEqual({ hy: { common: { loading: 'Բեռնում' } } });
});

it('compacts the locale-job list by default and honors ?details=1', async () => {
  vi.mocked(getLatestLocaleJob).mockResolvedValue(runningJob as never);
  const compact = await app.inject({
    method: 'GET',
    url: '/api/ai/jobs?purpose=translate.locales',
  });
  expect(compact.statusCode).toBe(200);
  expect(JSON.stringify(compact.json())).not.toContain('previous');
  expect(JSON.stringify(compact.json())).not.toContain('Բեռնում');

  vi.clearAllMocks();
  const full = await app.inject({
    method: 'GET',
    url: '/api/ai/jobs?purpose=translate.locales&details=1',
  });
  expect(full.statusCode).toBe(200);
  expect(JSON.stringify(full.json())).toContain('web բացել');
});
