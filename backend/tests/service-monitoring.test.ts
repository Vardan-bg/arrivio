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
      history: [],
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
              usageCheckedAt: new Date(time).toISOString(),
              usage: [
                {
                  metric: 'r2ClassA',
                  used: 12,
                  limit: 1_000_000,
                  unit: 'requests',
                  period: 'monthToDate',
                  estimated: false,
                  secret: 'PRIVATE',
                },
                {
                  metric: 'privateMetric',
                  used: 12,
                  limit: 20,
                  unit: 'requests',
                  period: 'monthToDate',
                },
              ],
              details: [
                { metric: 'servitroNetworkLimit', value: 1000, unit: 'gigabytes' },
                { metric: 'privateDetail', value: 1, unit: 'bytes' },
              ],
            },
          ],
          host: {
            diskFreeBytes: 4_000,
            diskTotalBytes: 10_000,
            memoryFreeBytes: 2_000,
            memoryTotalBytes: 8_000,
            cpuLoad1: 0.3,
            cpuCount: 2,
            uptimeSeconds: 100,
            secret: 'PRIVATE',
          },
          backup: {
            ok: true,
            lastSuccessAt: new Date(time - 3_600_000).toISOString(),
            repositoryBytes: 1_000,
            secret: 'PRIVATE',
          },
          history: [
            {
              at: new Date(time - 120_000).toISOString(),
              diskFreeBytes: 4_000,
              diskTotalBytes: 10_000,
              memoryFreeBytes: 2_000,
              memoryTotalBytes: 8_000,
              cpuLoad1: 0.3,
              repositoryBytes: 1_000,
              r2StorageBytes: 900,
              usage: { r2Storage: 700, pagesBuilds: 2, privateMetric: 99 },
              secret: 'PRIVATE',
            },
            { at: new Date(time - 25 * 60 * 60_000).toISOString(), cpuLoad1: 0.1 },
          ],
        }),
      );
      const fresh = await readServiceMonitoring(path, time);
      expect(fresh.stale).toBe(false);
      expect(JSON.stringify(fresh)).not.toContain('PRIVATE');
      expect(fresh.host?.diskTotalBytes).toBe(10_000);
      expect(fresh.backup?.repositoryBytes).toBe(1_000);
      expect(fresh.services[0].usage).toEqual([
        {
          metric: 'r2ClassA',
          used: 12,
          limit: 1_000_000,
          unit: 'requests',
          period: 'monthToDate',
          estimated: false,
        },
      ]);
      expect(fresh.services[0].details).toEqual([
        { metric: 'servitroNetworkLimit', value: 1000, unit: 'gigabytes' },
      ]);
      expect(fresh.services[0].usageCheckedAt).toBe(new Date(time).toISOString());
      expect(fresh.history[0].r2StorageBytes).toBe(900);
      expect(fresh.history[0].usage).toEqual({ r2Storage: 700, pagesBuilds: 2 });
      expect(fresh.history).toHaveLength(1);
      expect((await readServiceMonitoring(path, time + 601000)).stale).toBe(true);

      await writeFile(
        path,
        JSON.stringify({
          generatedAt: new Date(time).toISOString(),
          services: [],
          host: {
            diskFreeBytes: 11_000,
            diskTotalBytes: 10_000,
            memoryFreeBytes: 2_000,
            memoryTotalBytes: 8_000,
            cpuLoad1: 0.3,
            cpuCount: 2,
            uptimeSeconds: 100,
          },
        }),
      );
      expect((await readServiceMonitoring(path, time)).host).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true });
    }
  });
});
