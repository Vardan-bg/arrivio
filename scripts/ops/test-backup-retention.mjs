#!/usr/bin/env node
// Explicit, disposable R2 integration test. It never points at the production prefix.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { cleanupRepository, protectedSnapshots } from '../lib/backup-retention.mjs';

const bucket = process.env.BACKUP_R2_BUCKET;
const account = process.env.BACKUP_R2_ACCOUNT_ID;
assert.equal(bucket, 'attndio-backups');
assert.match(account || '', /^[a-f0-9]{32}$/);
const prefix = 'retention-test-' + Date.now();
const remote = `backup:${bucket}/${prefix}`;
const endpoint = `https://${account}.r2.cloudflarestorage.com`;
const env = {
  ...process.env,
  RESTIC_REPOSITORY: `s3:${endpoint}/${bucket}/${prefix}`,
  AWS_DEFAULT_REGION: 'auto',
  RCLONE_CONFIG_BACKUP_TYPE: 's3',
  RCLONE_CONFIG_BACKUP_PROVIDER: 'Cloudflare',
  RCLONE_CONFIG_BACKUP_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID,
  RCLONE_CONFIG_BACKUP_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY,
  RCLONE_CONFIG_BACKUP_ENDPOINT: endpoint,
  RCLONE_CONFIG_BACKUP_REGION: 'auto',
};
function run(command, args, input) {
  try {
    return execFileSync(command, args, {
      env,
      input,
      encoding: input ? undefined : 'utf8',
      timeout: 120_000,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch {
    throw new Error(`Test ${command} failed; private output omitted`);
  }
}
const size = async () =>
  JSON.parse(run('rclone', ['size', remote, '--json', '--config', '/dev/null', '--retries', '1']))
    .bytes;
const snapshots = async () => JSON.parse(run('restic', ['snapshots', '--json']));
const checksum = (value) => createHash('sha256').update(value).digest('hex');
const directory = await mkdtemp('/var/lib/attndio-backup/test-');
try {
  run('restic', ['init']);
  let latest;
  for (let day = 1; day <= 9; day++) {
    latest = randomBytes(128 * 1024);
    run(
      'restic',
      [
        'backup',
        '--stdin',
        '--stdin-filename',
        'fixture.bin',
        '--host',
        'attndio-production',
        '--tag',
        'attndio-production',
        '--time',
        `2026-10-${String(day).padStart(2, '0')} 02:15:00`,
      ],
      latest,
    );
  }
  const original = await snapshots();
  const protectedIds = protectedSnapshots(original);
  const beforeBytes = await size();
  // Half of an intentionally tiny artificial quota, below the actual test repository size.
  const threshold = beforeBytes - 1;
  const limits = {
    threshold,
    target: beforeBytes - 32 * 1024,
    hardLimit: beforeBytes * 2,
    keepDays: 7,
  };
  const report = await cleanupRepository(
    {
      size,
      snapshots,
      remove: async (id) => run('restic', ['forget', id, '--prune', '--max-unused', '0']),
    },
    limits,
  );
  assert(report.deleted.length > 0, 'Threshold must actually delete an old snapshot');
  const remaining = await snapshots();
  for (const id of protectedIds) assert(remaining.some((snapshot) => snapshot.id === id));
  assert(report.afterBytes <= limits.target);
  run('restic', ['check', '--read-data']);
  const restored = run('restic', ['dump', 'latest', '/fixture.bin'], Buffer.alloc(0));
  assert.equal(checksum(restored), checksum(latest));
  const proof = {
    testPrefix: prefix,
    artificialQuotaBytes: threshold * 2,
    thresholdBytes: threshold,
    ...report,
    retainedSnapshots: remaining.length,
    sevenDailyRestorePointsPreserved: true,
    restoreHashMatches: true,
  };
  await writeFile(
    '/var/lib/attndio-backup/retention-test-proof.json',
    JSON.stringify(proof, null, 2),
    { mode: 0o600 },
  );
  console.log(JSON.stringify(proof, null, 2));
} finally {
  if (
    !/^retention-test-[0-9]+$/.test(prefix) ||
    !remote.startsWith('backup:attndio-backups/retention-test-')
  )
    throw new Error('Refusing unexpected test cleanup target');
  run('rclone', ['purge', remote, '--config', '/dev/null', '--retries', '1']);
  await rm(directory, { recursive: true, force: true });
}
