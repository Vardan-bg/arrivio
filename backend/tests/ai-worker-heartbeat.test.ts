import { afterEach, expect, it, vi } from 'vitest';
vi.mock('../src/db', () => {
  const query = Object.assign(
    vi.fn(async () => [{ ok: true }]),
    {
      reserve: vi.fn(() => new Promise(() => {})),
      listen: vi.fn(async () => {}),
    },
  );
  return { sql: query };
});
vi.mock('../src/lib/heartbeat', () => ({ reportHeartbeat: vi.fn() }));
import { startAiJobScheduler, stopAiJobScheduler } from '../src/lib/aiJobs';
import { reportHeartbeat } from '../src/lib/heartbeat';
afterEach(() => {
  stopAiJobScheduler();
  vi.useRealTimers();
});
it('reports liveness during a long queue pass and stops monitoring on shutdown', async () => {
  vi.useFakeTimers();
  startAiJobScheduler({ error: vi.fn() } as never);
  await vi.advanceTimersByTimeAsync(31_000);
  expect(reportHeartbeat).toHaveBeenCalledWith('aiJobs', 'ok');
  const count = vi.mocked(reportHeartbeat).mock.calls.length;
  stopAiJobScheduler();
  await vi.advanceTimersByTimeAsync(31_000);
  expect(reportHeartbeat).toHaveBeenCalledTimes(count);
});
