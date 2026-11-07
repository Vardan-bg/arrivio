import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertUploadFits,
  cleanupRepository,
  protectedSnapshots,
} from '../lib/backup-retention.mjs';

const snapshot = (day, suffix = 0) => ({
  id: (day * 100 + suffix).toString(16).padStart(64, '0'),
  time: `2026-11-${String(day).padStart(2, '0')}T${String(suffix).padStart(2, '0')}:00:00Z`,
});
const limits = { threshold: 1000, target: 850, hardLimit: 2000, keepDays: 7 };

test('low threshold removes oldest snapshots and preserves seven backed-up days', async () => {
  let inventory = Array.from({ length: 10 }, (_, i) => snapshot(i + 1));
  const removed = [];
  const result = await cleanupRepository(
    {
      size: async () => inventory.length * 110,
      snapshots: async () => inventory,
      remove: async (id) => {
        removed.push(id);
        inventory = inventory.filter((s) => s.id !== id);
      },
    },
    limits,
  );
  assert.deepEqual(removed, [snapshot(1).id, snapshot(2).id, snapshot(3).id]);
  assert.equal(result.beforeBytes, 1100);
  assert.equal(result.afterBytes, 770);
  assert.equal(inventory.length, 7);
});

test('below threshold performs no deletes', async () => {
  const result = await cleanupRepository(
    {
      size: async () => 999,
      snapshots: async () => {
        throw new Error('Unexpected list');
      },
      remove: async () => {
        throw new Error('Unexpected delete');
      },
    },
    limits,
  );
  assert.deepEqual(result.deleted, []);
});

test('extra runs on one day do not displace older daily recovery points', () => {
  const inventory = [
    snapshot(7, 1),
    snapshot(7, 2),
    ...Array.from({ length: 7 }, (_, i) => snapshot(i + 1)),
  ];
  const protectedIds = protectedSnapshots(inventory);
  assert.equal(protectedIds.size, 7);
  assert(protectedIds.has(snapshot(1).id));
  assert(protectedIds.has(snapshot(7, 2).id));
  assert(!protectedIds.has(snapshot(7, 1).id));
});

test('refuses to delete protected backups even if they exceed the threshold', async () => {
  await assert.rejects(
    cleanupRepository(
      {
        size: async () => 1200,
        snapshots: async () => Array.from({ length: 7 }, (_, i) => snapshot(i + 1)),
        remove: async () => {
          throw new Error('Must not delete');
        },
      },
      limits,
    ),
    /protected restore points/,
  );
});

test('a deletion failure stops cleanup rather than deleting newer snapshots', async () => {
  let calls = 0;
  await assert.rejects(
    cleanupRepository(
      {
        size: async () => 1200,
        snapshots: async () => Array.from({ length: 9 }, (_, i) => snapshot(i + 1)),
        remove: async () => {
          calls++;
          throw new Error('Remote failure');
        },
      },
      limits,
    ),
    /Remote failure/,
  );
  assert.equal(calls, 1);
});

test('rejects unsafe retention and projected upload before spending storage', async () => {
  await assert.rejects(cleanupRepository({}, { ...limits, keepDays: 1 }), /at least seven/);
  assert.throws(() => assertUploadFits(700_000_000, 300_000_000, 1_000_000_000), /Upload refused/);
  assert.doesNotThrow(() => assertUploadFits(100_000_000, 100_000_000, 1_000_000_000));
});
