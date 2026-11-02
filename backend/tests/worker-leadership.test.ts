import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { startWorkerLeadership } from '../src/lib/worker-leadership';

const log = { info: () => {}, warn: () => {} };
const lockName = `attndio:workers:test:${randomUUID()}`;

async function waitFor(predicate: () => boolean, timeoutMs = 5_000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describe('worker leadership (O6)', () => {
  it('runs the schedulers on one replica and fails over when it stops', async () => {
    let firstStarts = 0;
    let firstStops = 0;
    let secondStarts = 0;
    let secondStops = 0;

    const first = startWorkerLeadership({
      log,
      lockName,
      retryMs: 50,
      healthCheckMs: 1_000,
      start: () => {
        firstStarts += 1;
      },
      stop: () => {
        firstStops += 1;
      },
    });
    await waitFor(() => firstStarts === 1);

    const second = startWorkerLeadership({
      log,
      lockName,
      retryMs: 50,
      healthCheckMs: 1_000,
      start: () => {
        secondStarts += 1;
      },
      stop: () => {
        secondStops += 1;
      },
    });

    // The follower must stay idle while the leader holds the advisory lock.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(firstStarts).toBe(1);
    expect(secondStarts).toBe(0);

    await first.stop();
    expect(firstStops).toBe(1);

    await waitFor(() => secondStarts === 1);
    expect(secondStops).toBe(0);

    await second.stop();
    expect(secondStops).toBe(1);
  }, 15_000);
});
