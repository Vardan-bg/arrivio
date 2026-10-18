import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const root = fileURLToPath(new URL('../', import.meta.url));
dotenv.config({ path: new URL('../.env.local', import.meta.url), override: true });
const db = new URL(process.env.DATABASE_URL || 'http://missing');
const api = new URL(process.env.SUPABASE_URL || 'http://missing');
if (![db, api].every((url) => ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))) {
  throw new Error(
    'Tenant audit requires backend/.env.local with local Docker Postgres and Supabase',
  );
}
const clientEnv = new URL('../../.env.local', import.meta.url);
if (!process.env.TENANT_AUDIT_ANON_KEY && existsSync(clientEnv)) {
  const values = dotenv.parse(readFileSync(clientEnv));
  if (values.EXPO_PUBLIC_SUPABASE_URL !== process.env.SUPABASE_URL) {
    throw new Error(
      'Client/backend Supabase planes differ; set TENANT_AUDIT_ANON_KEY explicitly for local transport tests',
    );
  }
  process.env.TENANT_AUDIT_ANON_KEY = values.EXPO_PUBLIC_SUPABASE_ANON_KEY;
}
if (!process.env.TENANT_AUDIT_ANON_KEY)
  throw new Error('Set TENANT_AUDIT_ANON_KEY to the local anon/publishable API key');
const result = spawnSync(
  process.execPath,
  [
    fileURLToPath(new URL('../node_modules/vitest/vitest.mjs', import.meta.url)),
    'run',
    '--config',
    'tests/vitest.config.ts',
    'tests/tenant-isolation.test.ts',
    'tests/tenant-catalog.test.ts',
    'tests/tenant-transport.test.ts',
    'tests/rls.test.ts',
    'tests/attendance.integration.test.ts',
  ],
  {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      TENANT_AUDIT_TRANSPORT: '1',
      ATTENDANCE_INTEGRATION: '1',
      AMERIA_VPOS_CLIENT_ID: 'local-audit',
      AMERIA_VPOS_USERNAME: 'local-audit',
      AMERIA_VPOS_PASSWORD: 'local-audit',
    },
  },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
