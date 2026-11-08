import { afterEach, expect, it, vi } from 'vitest';
const control = vi.hoisted(() => ({ finishPass: undefined as undefined | (() => void) }));
vi.mock('../src/db', () => {
  const reserved = Object.assign(
    vi.fn(async () => [{ locked: false }]),
    { release: vi.fn() },
  );
  const query = Object.assign(
    vi.fn(async () => [{ ok: true }]),
    {
      reserve: vi.fn(
        () =>
          new Promise((resolve) => {
            control.finishPass = () => resolve(reserved);
          }),
      ),
      listen: vi.fn(async () => {}),
    },
  );
  return { sql: query };
});
vi.mock('../src/lib/heartbeat', () => ({ reportHeartbeat: vi.fn() }));
import { startAiJobScheduler, stopAiJobScheduler, drainAiJobScheduler } from '../src/lib/aiJobs';
import { reportHeartbeat } from '../src/lib/heartbeat';
afterEach(() => {
  stopAiJobScheduler();
  vi.useRealTimers();
});
it('keeps heartbeat independent and drains in-flight database work before shutdown', async () => {
  vi.useFakeTimers();
  startAiJobScheduler({ error: vi.fn() } as never);
  await vi.advanceTimersByTimeAsync(31_000);
  expect(reportHeartbeat).toHaveBeenCalledWith('aiJobs', 'ok');
  const count = vi.mocked(reportHeartbeat).mock.calls.length;
  let drained = false;
  const draining = drainAiJobScheduler().then(() => {
    drained = true;
  });
  await Promise.resolve();
  expect(drained).toBe(false);
  control.finishPass!();
  await draining;
  expect(drained).toBe(true);
  await vi.advanceTimersByTimeAsync(31_000);
  expect(reportHeartbeat).toHaveBeenCalledTimes(count);
});
