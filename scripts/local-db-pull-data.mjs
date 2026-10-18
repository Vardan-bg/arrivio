#!/usr/bin/env node
// Pull all live data (auth.users + the public schema) into the local Docker
// Postgres. Use after `supabase db reset` when you want realistic data instead
// of an empty database.
//
// Copying `auth.users` preserves the bcrypt password hashes the backend checks
// on /api/auth/login, so live accounts keep working locally.
//
// Load runs with `session_replication_role = replica` so FK/trigger order does
// not matter and the auth/profile triggers don't double-insert.
//
// Usage: node scripts/local-db-pull-data.mjs
// Requires: docker running, local stack up, backend/.env with DATABASE_URL (live).

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONTAINER = process.env.LOCAL_DB_CONTAINER || 'supabase_db_arrivio';

// Pulled live accounts keep their real passwords. These documented dev/test
// personas are the exception: their password is reset to `testpass123` so
// AGENTS.md and the e2e sign-in round-trip (e2e/home.spec.ts) stay valid.
const DEV_TEST_EMAILS = ['tester.vasya.pupkin@gmail.com'];
const DEV_TEST_PASSWORD = 'testpass123';

function readEnv(path) {
  const out = {};
  let text = '';
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return out;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

function run(cmd, args, input) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', input, maxBuffer: 256 * 1024 * 1024 });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (${res.status})\n${res.stderr}`);
  return res.stdout || '';
}

const psqlLocal = (sql) =>
  run('docker', ['exec', '-i', CONTAINER, 'psql', '-v', 'ON_ERROR_STOP=1', '-q', '-U', 'postgres', '-d', 'postgres'], sql);

const remote = readEnv(resolve(root, 'backend/.env')).DATABASE_URL;
if (!remote) {
  console.error('backend/.env is missing DATABASE_URL (needed to read live data).');
  process.exit(1);
}

const dump = (args) => run('docker', ['exec', CONTAINER, 'pg_dump', remote, ...args]);

console.log('Dumping live data (auth.users + public schema)...');
const authData = dump(['--data-only', '--table=auth.users']);
const publicData = dump(['--data-only', '--schema=public']);

const tables = run('docker', [
  'exec', CONTAINER, 'psql', '-t', '-A', '-U', 'postgres', '-d', 'postgres', '-c',
  "select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by table_name;",
]).trim().split(/\r?\n/).filter(Boolean);

const truncateList = ['auth.users', ...tables.map((t) => `public.${t}`)].join(', ');

const emailList = DEV_TEST_EMAILS.map((e) => `'${e}'`).join(', ');
const resetDevPasswords = `update auth.users set encrypted_password = crypt('${DEV_TEST_PASSWORD}', gen_salt('bf', 10)) where email in (${emailList});`;

const script = [
  'set session_replication_role = replica;',
  `truncate table ${truncateList} cascade;`,
  authData,
  publicData,
  'set search_path = public, extensions;',
  resetDevPasswords,
  'set session_replication_role = default;',
].join('\n');

console.log(`Loading into local (${tables.length} public tables)...`);
psqlLocal(script);
console.log(`Live data pulled into the local database (dev passwords reset: ${DEV_TEST_EMAILS.join(', ')}).`);
