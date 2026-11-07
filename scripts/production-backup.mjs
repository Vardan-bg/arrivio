#!/usr/bin/env node
// Linux operator utility. Never restore into the configured production database.
import { createHash } from 'node:crypto';
import { createReadStream, openSync, closeSync } from 'node:fs';
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { assertUploadFits, cleanupRepository } from './lib/backup-retention.mjs';

const env = process.env;
const root = env.BACKUP_STATE_DIR || '/var/lib/attndio-backup';
const statusPath = join(root, 'status.json');
const host = 'attndio-production';
const tag = 'attndio-production';
const limits = {
  threshold: Number(env.BACKUP_PRUNE_THRESHOLD_BYTES || 5_000_000_000),
  target: Number(env.BACKUP_PRUNE_TARGET_BYTES || 4_500_000_000),
  hardLimit: Number(env.BACKUP_HARD_LIMIT_BYTES || 8_000_000_000),
  keepDays: 7,
};
const maxSourceBytes = Number(env.BACKUP_MAX_SOURCE_BYTES || 2_000_000_000);

function log(event, details = {}) {
  console.log(JSON.stringify({ event, ...details }));
}
function required(name) {
  if (!env[name]) throw new Error(`Missing ${name}`);
  return env[name];
}
function toolEnvironment() {
  const account = required('BACKUP_R2_ACCOUNT_ID');
  const bucket = required('BACKUP_R2_BUCKET');
  const prefix = env.BACKUP_R2_PREFIX || 'production';
  if (
    !/^[a-f0-9]{32}$/.test(account) ||
    !/^[a-z0-9][a-z0-9-]+$/.test(bucket) ||
    !/^[a-z0-9][a-z0-9-]+$/.test(prefix)
  )
    throw new Error('Invalid repository location');
  const endpoint = `https://${account}.r2.cloudflarestorage.com`;
  return {
    ...env,
    AWS_ACCESS_KEY_ID: required('AWS_ACCESS_KEY_ID'),
    AWS_SECRET_ACCESS_KEY: required('AWS_SECRET_ACCESS_KEY'),
    RESTIC_PASSWORD_FILE: required('RESTIC_PASSWORD_FILE'),
    RESTIC_REPOSITORY: `s3:${endpoint}/${bucket}/${prefix}`,
    RESTIC_CACHE_DIR: join(root, 'cache'),
    AWS_DEFAULT_REGION: 'auto',
    RCLONE_CONFIG_BACKUP_TYPE: 's3',
    RCLONE_CONFIG_BACKUP_PROVIDER: 'Cloudflare',
    RCLONE_CONFIG_BACKUP_ACCESS_KEY_ID: env.AWS_ACCESS_KEY_ID,
    RCLONE_CONFIG_BACKUP_SECRET_ACCESS_KEY: env.AWS_SECRET_ACCESS_KEY,
    RCLONE_CONFIG_BACKUP_ENDPOINT: endpoint,
    RCLONE_CONFIG_BACKUP_REGION: 'auto',
  };
}

async function run(command, args, { inputFile, outputFile, extraEnv = {} } = {}) {
  const input = inputFile ? openSync(inputFile, 'r') : 'ignore';
  const output = outputFile ? openSync(outputFile, 'wx', 0o600) : 'pipe';
  try {
    return await new Promise((resolvePromise, reject) => {
      const child = spawn(command, args, {
        env: { ...toolEnvironment(), ...extraEnv },
        stdio: [input, output, 'pipe'],
        timeout: 2 * 60 * 60 * 1000,
      });
      let stdout = '';
      child.stdout?.on('data', (chunk) => {
        stdout += chunk;
        if (stdout.length > 16 * 1024 * 1024) child.kill();
      });
      // Remote/provider stderr can contain connection details; keep it out of logs and alerts.
      child.stderr.on('data', () => {});
      child.on('error', () => reject(new Error(`${command} could not start`)));
      child.on('close', (code) =>
        code === 0 ? resolvePromise(stdout) : reject(new Error(`${command} failed`)),
      );
    });
  } finally {
    if (typeof input === 'number') closeSync(input);
    if (typeof output === 'number') closeSync(output);
  }
}

async function repositorySize() {
  // Count the entire dedicated bucket; cleanup may only touch our verified repository.
  const remote = `backup:${env.BACKUP_R2_BUCKET}`;
  const info = JSON.parse(
    await run('rclone', [
      'size',
      remote,
      '--json',
      '--config',
      '/dev/null',
      '--retries',
      '1',
      '--low-level-retries',
      '2',
      '--max-duration',
      '5m',
    ]),
  );
  if (!Number.isSafeInteger(info.bytes) || info.bytes < 0)
    throw new Error('Invalid repository size');
  return info.bytes;
}
const snapshots = async () =>
  JSON.parse(await run('restic', ['snapshots', '--json', '--host', host, '--tag', tag]));
const adapter = {
  size: repositorySize,
  snapshots,
  remove: (id) => run('restic', ['forget', id, '--prune', '--max-unused', '0']),
};

async function saveStatus(data) {
  await writeFile(statusPath + '.new', JSON.stringify(data), { mode: 0o600 });
  await rename(statusPath + '.new', statusPath);
}
async function status() {
  try {
    return JSON.parse(await readFile(statusPath, 'utf8'));
  } catch {
    return {};
  }
}
async function alert() {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
    headers: {
      Authorization: `Bearer ${required('RESEND_API_KEY')}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `attndio-backup-${createHash('sha256').update(root).digest('hex').slice(0, 8)}-${new Date().toISOString().slice(0, 10)}`,
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM || 'attnd.io <noreply@attnd.io>',
      to: [required('BACKUP_ALERT_EMAIL')],
      subject: 'attnd.io backup needs attention',
      text: 'A daily attnd.io backup failed or no successful backup was recorded in the last 30 hours.\nInspect attndio-backup.service and the backup status file on the VPS. Existing protected recovery points were preserved. No credentials are included in this alert.',
    }),
  });
  if (!response.ok) throw new Error('Backup alert delivery failed');
}

async function hash(file) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return digest.digest('hex');
}
async function prepareSource(directory) {
  const payload = join(directory, 'payload');
  await mkdir(join(payload, 'storage'), { recursive: true, mode: 0o700 });
  const require = createRequire(
    join(env.BACKUP_APP_ROOT || '/opt/attndio/current', 'backend/package.json'),
  );
  const sql = require('postgres')(required('DATABASE_URL'), { max: 1, prepare: false });
  let objects;
  let extensions;
  const counts = {};
  try {
    await sql.begin('isolation level repeatable read read only', async (tx) => {
      const [{ snapshot }] = await tx`select pg_export_snapshot() as snapshot`;
      const [{ size }] = await tx`select pg_database_size(current_database())::float8 as size`;
      if (size > maxSourceBytes) throw new Error('Database exceeds source-size guard');
      objects =
        await tx`select bucket_id,name,metadata from storage.objects order by bucket_id,name`;
      extensions =
        await tx`select e.extname,n.nspname as schema,e.extversion from pg_extension e join pg_namespace n on n.oid=e.extnamespace order by e.extname`;
      for (const table of [
        'profiles',
        'organizations',
        'queues',
        'tickets',
        'attendance_records',
        'payment_intents',
        'email_log',
        'language_resources',
      ]) {
        const exists = await tx`select to_regclass(${'public.' + table}) as name`;
        if (exists[0].name)
          counts[table] = Number((await tx`select count(*) as count from ${tx(table)}`)[0].count);
      }
      const url = new URL(required('DATABASE_URL'));
      const pgEnv = {
        PGHOST: url.hostname,
        PGPORT: url.port || '5432',
        PGUSER: decodeURIComponent(url.username),
        PGPASSWORD: decodeURIComponent(url.password),
        PGDATABASE: url.pathname.slice(1),
        PGSSLMODE: 'require',
        PGCONNECT_TIMEOUT: '20',
      };
      await run(
        env.BACKUP_PG_DUMP || '/usr/lib/postgresql/17/bin/pg_dump',
        [
          '--format=custom',
          '--no-owner',
          '--no-acl',
          '--schema=public',
          '--schema=auth',
          '--schema=storage',
          '--schema=supabase_migrations',
          `--snapshot=${snapshot}`,
        ],
        { outputFile: join(payload, 'database.dump'), extraEnv: pgEnv },
      );
    });
  } finally {
    await sql.end();
  }
  let sourceBytes = (await stat(join(payload, 'database.dump'))).size;
  const storage = [];
  for (const object of objects) {
    const expected = Number(object.metadata?.size);
    if (!Number.isSafeInteger(expected) || expected < 0 || sourceBytes + expected > maxSourceBytes)
      throw new Error('Storage exceeds source-size guard or has invalid metadata');
    const filename = createHash('sha256')
      .update(object.bucket_id + '/' + object.name)
      .digest('hex');
    const url =
      required('SUPABASE_URL').replace(/\/$/, '') +
      '/storage/v1/object/authenticated/' +
      [object.bucket_id, ...object.name.split('/')].map(encodeURIComponent).join('/');
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(120_000),
      headers: {
        apikey: required('SUPABASE_SERVICE_ROLE_KEY'),
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      },
    });
    if (!response.ok || !response.body) throw new Error('Storage download failed');
    const destination = join(payload, 'storage', filename);
    // Enforce a byte ceiling while streaming, including when remote metadata is stale.
    const { Transform } = await import('node:stream');
    const { createWriteStream } = await import('node:fs');
    let downloaded = 0;
    await pipeline(
      Readable.fromWeb(response.body),
      new Transform({
        transform(chunk, encoding, callback) {
          downloaded += chunk.length;
          callback(
            sourceBytes + downloaded > maxSourceBytes
              ? new Error('Storage stream exceeded source guard')
              : null,
            chunk,
          );
        },
      }),
      createWriteStream(destination, { flags: 'wx', mode: 0o600 }),
    );
    if (downloaded !== expected)
      throw new Error('Storage changed during backup; retry on next run');
    sourceBytes += downloaded;
    storage.push({
      bucket: object.bucket_id,
      name: object.name,
      file: filename,
      bytes: downloaded,
      sha256: await hash(destination),
    });
  }
  const configPath = env.BACKUP_API_ENV || '/etc/attndio/api.env';
  const configStat = await stat(configPath);
  if (configStat.uid !== 0 || configStat.mode & 0o077)
    throw new Error('API config must be root-private');
  await copyFile(configPath, join(payload, 'api.env'));
  await chmod(join(payload, 'api.env'), 0o600);
  const manifest = {
    format: 1,
    createdAt: new Date().toISOString(),
    counts,
    databaseSha256: await hash(join(payload, 'database.dump')),
    extensions,
    storage,
  };
  await writeFile(join(payload, 'manifest.json'), JSON.stringify(manifest), { mode: 0o600 });
  const archive = join(directory, 'attndio.tar');
  await run('tar', ['-cf', archive, '-C', directory, 'payload']);
  return { archive, bytes: (await stat(archive)).size, objects: storage.length };
}

async function backup() {
  const previous = await status();
  // systemd's flock prevents concurrent timer/manual runs. Repository locks remain enabled too.
  const directory = await mkdtemp(join(root, 'run-'));
  let stage = 'prepare';
  try {
    const source = await prepareSource(directory);
    stage = 'capacity';
    await cleanupRepository(adapter, limits);
    assertUploadFits(await repositorySize(), source.bytes, limits.hardLimit);
    stage = 'upload';
    const result = await run(
      'restic',
      [
        'backup',
        '--stdin',
        '--stdin-filename',
        'attndio.tar',
        '--host',
        host,
        '--tag',
        'attndio-pending',
        '--json',
      ],
      { inputFile: source.archive },
    );
    const summary = result
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
      .find((item) => item.message_type === 'summary');
    if (!/^[a-f0-9]{8,64}$/.test(summary?.snapshot_id || ''))
      throw new Error('Missing uploaded snapshot');
    stage = 'verify';
    await run('restic', ['check', '--read-data']);
    const roundtrip = join(directory, 'roundtrip.tar');
    await run('restic', ['dump', summary.snapshot_id, '/attndio.tar'], { outputFile: roundtrip });
    if ((await hash(roundtrip)) !== (await hash(source.archive)))
      throw new Error('Backup roundtrip mismatch');
    // Only verified snapshots enter the retention inventory and its seven-day protection.
    await run('restic', ['tag', '--add', tag, '--remove', 'attndio-pending', summary.snapshot_id]);
    stage = 'cleanup';
    const cleanup = await cleanupRepository(adapter, limits);
    const report = {
      ok: true,
      lastSuccessAt: new Date().toISOString(),
      sourceBytes: source.bytes,
      repositoryBytes: await repositorySize(),
      objects: source.objects,
      deletedSnapshots: cleanup.deleted.length,
    };
    await saveStatus(report);
    log('backup_complete', report);
  } catch {
    await saveStatus({
      ...previous,
      ok: false,
      failedAt: new Date().toISOString(),
      failedStage: stage,
    });
    await alert();
    throw new Error(`Backup failed during ${stage}; private details omitted`);
  } finally {
    if (dirname(directory) !== resolve(root) || !directory.startsWith(join(root, 'run-')))
      throw new Error('Unexpected staging cleanup path');
    await rm(directory, { recursive: true, force: true });
  }
}

async function main() {
  if (process.platform !== 'linux' || process.getuid() !== 0)
    throw new Error('Run as root on Linux');
  await mkdir(root, { recursive: true, mode: 0o700 });
  const command = process.argv[2];
  if (command === 'init') {
    await run('restic', ['init']);
    log('repository_initialized');
  } else if (command === 'run') await backup();
  else if (command === 'verify') {
    await run('restic', ['check', '--read-data']);
    log('repository_verified');
  } else if (command === 'cleanup')
    log('cleanup_complete', await cleanupRepository(adapter, limits));
  else if (command === 'watchdog') {
    const current = await status();
    if (
      !current.ok ||
      !Number.isFinite(Date.parse(current.lastSuccessAt)) ||
      Date.now() - Date.parse(current.lastSuccessAt) > 30 * 60 * 60 * 1000
    ) {
      await alert();
      log('backup_watchdog_alert');
    } else log('backup_watchdog_ok');
  } else throw new Error('Use init, run, verify, cleanup, or watchdog');
}
if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url))
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
