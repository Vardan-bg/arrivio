import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { readServiceMonitoring } from '../src/lib/service-monitoring';

describe('monitoring snapshot boundary', () => {
  it('marks missing data stale', async () => {
    expect(await readServiceMonitoring('/does-not-exist')).toEqual({
      generatedAt: null,
      stale: true,
      services: [],
    });
  });
  it('filters private fields and expires old observations', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'monitoring-'));
    try {
      const path = join(dir, 'status.json');
      const time = Date.now();
      await writeFile(
        path,
        JSON.stringify({
          generatedAt: new Date(time).toISOString(),
          secret: 'PRIVATE',
          services: [
            {
              id: 'sentry',
              name: 'Sentry',
              status: 'attention',
              token: 'PRIVATE',
              unresolvedReturned: 2,
              checks: [],
            },
          ],
        }),
      );
      const fresh = await readServiceMonitoring(path, time);
      expect(fresh.stale).toBe(false);
      expect(JSON.stringify(fresh)).not.toContain('PRIVATE');
      expect((await readServiceMonitoring(path, time + 601000)).stale).toBe(true);
    } finally {
      await rm(dir, { recursive: true });
    }
  });
});
