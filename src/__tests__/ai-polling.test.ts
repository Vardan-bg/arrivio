import { getAiJob, getLatestLocaleJob, waitForAiJob } from '@/lib/api/ai';
import { apiFetch } from '@/lib/api-client';

jest.mock('@/lib/api-client', () => ({ apiFetch: jest.fn() }));

const mockedFetch = jest.mocked(apiFetch);

beforeEach(() => {
  mockedFetch.mockReset();
});

describe('ai job polling URLs', () => {
  it('requests the compact job by default and details only on demand', async () => {
    mockedFetch.mockResolvedValue({ job: { id: 'j1', status: 'done' } } as never);
    await getAiJob('j1');
    expect(mockedFetch).toHaveBeenCalledWith('/api/ai/jobs/j1', { signal: expect.anything() });
    mockedFetch.mockClear();
    await getAiJob('j1', { details: true });
    expect(mockedFetch).toHaveBeenCalledWith('/api/ai/jobs/j1?details=1', {
      signal: expect.anything(),
    });
  });

  it('passes details=1 on the locale-job list only when asked', async () => {
    mockedFetch.mockResolvedValue({ job: null } as never);
    await getLatestLocaleJob();
    expect(mockedFetch).toHaveBeenCalledWith(
      '/api/ai/jobs?purpose=translate.locales',
      expect.anything(),
    );
    mockedFetch.mockClear();
    await getLatestLocaleJob({ details: true });
    expect(mockedFetch).toHaveBeenCalledWith(
      '/api/ai/jobs?purpose=translate.locales&details=1',
      expect.anything(),
    );
  });

  it('re-evaluates details on every waitForAiJob poll', async () => {
    let details = true;
    mockedFetch
      .mockResolvedValueOnce({ job: { id: 'j1', status: 'running' } } as never)
      .mockResolvedValueOnce({ job: { id: 'j1', status: 'done' } } as never);
    const job = await waitForAiJob('j1', {
      intervalMs: 1,
      details: () => details,
      onUpdate: () => {
        // Panel closed after the first poll: the next request must drop the
        // heavy payload.
        details = false;
      },
    });
    expect(job.status).toBe('done');
    expect(mockedFetch).toHaveBeenNthCalledWith(1, '/api/ai/jobs/j1?details=1', {
      signal: expect.anything(),
    });
    expect(mockedFetch).toHaveBeenNthCalledWith(2, '/api/ai/jobs/j1', {
      signal: expect.anything(),
    });
  });
});
