#!/usr/bin/env node
import { copyFile, mkdir, readFile, stat, unlink, writeFile, chmod } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));
async function secret(path, name) {
  const text = (await readFile(path, 'utf8')).replace(/[\r\n]+$/, '');
  return text.startsWith(name + '=') ? parseEnv(text)[name] : text;
}
try {
  if (process.getuid?.() !== 0) throw new Error('Run as root');
  const [accessFile, secretFile, passwordFile] = process.argv.slice(2);
  if (!accessFile || !secretFile || !passwordFile)
    throw new Error('Pass three protected credential file paths');
  const access = await secret(accessFile, 'AWS_ACCESS_KEY_ID');
  const key = await secret(secretFile, 'AWS_SECRET_ACCESS_KEY');
  const password = (await readFile(passwordFile, 'utf8')).replace(/[\r\n]+$/, '');
  if (!/^[a-f0-9]{32}$/i.test(access) || !/^[a-f0-9]{64}$/i.test(key))
    throw new Error('Invalid S3 key format');
  if (password.length < 16 || /[\r\n]/.test(password))
    throw new Error('Backup password needs 16+ characters without newlines');
  const api = await stat('/etc/attndio/api.env');
  if (api.uid !== 0 || api.mode & 0o077) throw new Error('API configuration is not root-private');
  const target = '/opt/attndio/ops/backup';
  await mkdir(join(target, 'lib'), { recursive: true, mode: 0o755 });
  await mkdir('/var/lib/attndio-backup', { recursive: true, mode: 0o700 });
  await copyFile(join(here, '../production-backup.mjs'), join(target, 'production-backup.mjs'));
  await copyFile(
    join(here, '../lib/backup-retention.mjs'),
    join(target, 'lib/backup-retention.mjs'),
  );
  await writeFile('/etc/attndio/backup-password', password, { flag: 'wx', mode: 0o600 });
  const config = {
    BACKUP_R2_ACCOUNT_ID: 'c089aa438bc9caef8a3da1ee224bb5de',
    BACKUP_R2_BUCKET: 'attndio-backups',
    BACKUP_R2_PREFIX: 'production',
    AWS_ACCESS_KEY_ID: access,
    AWS_SECRET_ACCESS_KEY: key,
    RESTIC_PASSWORD_FILE: '/etc/attndio/backup-password',
    BACKUP_ALERT_EMAIL: 'tanches.work@gmail.com',
    BACKUP_PRUNE_THRESHOLD_BYTES: '5000000000',
    BACKUP_PRUNE_TARGET_BYTES: '4500000000',
    BACKUP_HARD_LIMIT_BYTES: '8000000000',
  };
  await writeFile(
    '/etc/attndio/backup.env',
    Object.entries(config)
      .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
      .join('\n') + '\n',
    { flag: 'wx', mode: 0o600 },
  );
  for (const file of [
    'attndio-backup.service',
    'attndio-backup.timer',
    'attndio-backup-watchdog.service',
    'attndio-backup-watchdog.timer',
  ])
    await copyFile(join(here, file), join('/etc/systemd/system', file));
  for (const file of [
    join(target, 'production-backup.mjs'),
    join(target, 'lib/backup-retention.mjs'),
  ])
    await chmod(file, 0o644);
  for (const path of [accessFile, secretFile, passwordFile]) await unlink(path);
  console.log(
    'Backup utility installed. Credentials root-only. Timers not enabled until first backup and restore checks pass.',
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
