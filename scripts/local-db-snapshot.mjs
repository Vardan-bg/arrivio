#!/usr/bin/env node
// Regenerate the baseline migration (supabase/migrations/20260101000000_baseline.sql)
// from the live database.
//
// The pre-2026-10 migrations were not a linear-replayable history, so the
// baseline is a single schema snapshot of the live DB (source of truth) plus
// cross-schema bits and reference data. `supabase db reset` applies the
// baseline, and every new change appends as a later migration.
//
// Run this only when you want to re-baseline (rare). Normal dev flow is
// `supabase db reset` + new migrations.
//
// Usage: node scripts/local-db-snapshot.mjs
// Requires: docker running, backend/.env with DATABASE_URL (the live project).

import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONTAINER = process.env.LOCAL_DB_CONTAINER || 'supabase_db_arrivio';
const OUT = resolve(root, 'supabase/migrations/20260101000000_baseline.sql');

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

function dump(args) {
  const res = spawnSync('docker', ['exec', CONTAINER, 'pg_dump', ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`pg_dump failed: ${res.stderr}`);
  return res.stdout;
}

// Drop pg_dump's psql-only meta-commands and the managed `supabase_admin`
// default-privilege ACLs + the schema bootstrap (the migration runs against a
// DB that already has `public`).
const SKIP = [
  /^\\restrict/, /^\\unrestrict/, /^\\connect/,
  /^ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin\b/,
  /^ALTER SCHEMA public OWNER TO/,
];
function clean(text) {
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim() !== 'CREATE SCHEMA public;' && !SKIP.some((re) => re.test(l)))
    .join('\n');
}

const remote = readEnv(resolve(root, 'backend/.env')).DATABASE_URL;
if (!remote) {
  console.error('backend/.env is missing DATABASE_URL (needed to snapshot the live schema).');
  process.exit(1);
}

const schema = clean(dump([remote, '--schema-only', '--schema=public']));
const seed = dump([remote, '--data-only', '--schema=public', '--table=public.subscription_plans', '--inserts', '--no-comments'])
  .split(/\r?\n/)
  .filter((l) => l.startsWith('INSERT INTO public.subscription_plans'))
  .join('\n');
const extras = readFileSync(resolve(root, 'supabase/local/extras.sql'), 'utf8').trim();

const out = `-- Baseline schema snapshot of the live database (generated).
--
-- The pre-2026-10 migrations were not a linear-replayable history (several were
-- hand-authored against the live DB; some objects/mutations existed only on live
-- with no migration). This single baseline replaces them: it is the live public
-- schema + cross-schema bits + reference data, so \`supabase db reset\` builds a
-- faithful database. New changes append as later migrations.
--
-- Regenerate with: node scripts/local-db-snapshot.mjs

create extension if not exists "pgcrypto";

${schema}

-- Reference data: subscription_plans
${seed}

-- Cross-schema objects (auth trigger, storage bucket)
${extras}
`;

// Node's writeFileSync emits UTF-8 without BOM (the Supabase CLI rejects a BOM).
writeFileSync(OUT, out);
console.log(`Wrote ${OUT}`);
