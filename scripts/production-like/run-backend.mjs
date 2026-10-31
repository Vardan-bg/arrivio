#!/usr/bin/env node
/**
 * Start the compiled backend in the production-like rehearsal:
 *
 *   NODE_ENV=production
 *   ENV_FILE=.env.production.local   (never `.env.local`)
 *   NODE_EXTRA_CA_CERTS=.tmp/production-like/tls/ca.pem
 *
 * The backend guard in backend/src/app.ts refuses to start on dev origins,
 * wildcard CORS, mock payments, sandbox email redirects or a missing
 * encryption key. Build first:
 *
 *   npm --prefix backend run build
 *   npm run prodlike:backend
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { ROOT } from '../production-env.mjs';

const backendDir = join(ROOT, 'backend');
const entry = join(backendDir, 'dist', 'server.js');
if (!existsSync(entry)) {
  console.error('[prodlike] backend/dist/server.js is missing; run: npm --prefix backend run build');
  process.exit(1);
}

const env = {
  ...process.env,
  NODE_ENV: 'production',
  ENV_FILE: process.env.ENV_FILE?.trim() || '.env.production.local',
};
if (!env.NODE_EXTRA_CA_CERTS) {
  const ca = join(ROOT, '.tmp', 'production-like', 'tls', 'ca.pem');
  if (existsSync(ca)) env.NODE_EXTRA_CA_CERTS = ca;
}

if (existsSync(join(backendDir, '.env.local'))) {
  console.log('[prodlike] backend/.env.local exists but production mode ignores it');
}
console.log(`[prodlike] starting backend with ENV_FILE=${env.ENV_FILE}`);

const child = spawn(process.execPath, ['dist/server.js'], {
  cwd: backendDir,
  env,
  stdio: 'inherit',
});
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal));
}
